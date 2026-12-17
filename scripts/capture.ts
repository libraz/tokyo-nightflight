/**
 * @file Browser capture harness: serves the app with vite, drives headed Chrome over CDP
 * through each shot of a matrix, and writes PNGs plus `summary.json` under
 * `backup/captures/<label>/`.
 *
 *   node scripts/capture.ts --matrix smoke|quick|full [--label <name>] [--against <label>]
 *     [--only <checkpoint,checkpoint>] [--query <key=value&key=value>]
 *   node scripts/capture.ts --compare <labelA> <labelB>
 *
 * Exit codes: 0 pass, 1 page errors or a failed judgement, 2 software renderer,
 * 3 Chrome or GPU differs from the `--against` capture.
 */
import { type ChildProcess, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import {
  compareAgainst,
  EXIT_FAILED,
  EXIT_OK,
  EXIT_SOFTWARE_RENDERER,
  FRAMES_PER_SHOT,
  type FrameSamples,
  hasNetworkFailure,
  isSoftwareRenderer,
  type Load,
  type LoadResult,
  type MatrixName,
  type ShotKind,
  type ShotResult,
  type Summary,
  shotMatrix,
  trimmedMean,
  validateSummary,
} from './capture-stats.ts';

const ROOT = join(import.meta.dirname, '..');
const CAPTURES = join(ROOT, 'backup', 'captures');
const PORT = 5199;
/** Reloads allowed when remote tiles fail to fetch; the tile host is outside our control. */
const LOAD_RETRIES = 2;
const ORIGIN = `http://localhost:${PORT}`;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const CHROME_FLAGS = [
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-timer-throttling',
  '--mute-audio',
  '--no-first-run',
];
const READY_TIMEOUT_MS = 180_000;
const STEP_TIMEOUT_MS = 120_000;
const MOVING_MS = 20_000;
const POLL_MS = 250;
/** Fixed clock per time of day, so the environment and the Skytree schedule repeat. */
const CLOCK: Record<string, string> = {
  night: '2026-12-14T21:00:00+09:00',
  day: '2026-12-14T12:00:00+09:00',
};

interface Args {
  matrix: MatrixName;
  label: string;
  against?: string;
  compare?: [string, string];
  /** Desktop viewport override, `WxH`; used to check that frame cost tracks pixel count. */
  size?: [number, number];
  /** Checkpoint names the matrix is restricted to. */
  only?: string[];
  /** Extra page parameters appended to every load, for A/B runs of a URL switch. */
  query?: string;
}

/** Desktop viewport in CSS pixels at DPR 1; large enough that frame cost tracks GPU load. */
let desktopSize: [number, number] = [2560, 1440];
let extraQuery: string | undefined;

function parseArgs(argv: string[]): Args {
  const value = (flag: string) => {
    const index = argv.indexOf(flag);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const compareIndex = argv.indexOf('--compare');
  const matrix = (value('--matrix') ?? 'smoke') as MatrixName;
  if (!['smoke', 'quick', 'full'].includes(matrix)) throw new Error(`unknown matrix ${matrix}`);
  const size = value('--size')?.match(/^(\d+)x(\d+)$/);
  if (value('--size') !== undefined && !size) throw new Error('--size takes WxH');
  const only = value('--only');
  return {
    only: only === undefined ? undefined : only.split(',').filter(Boolean),
    query: value('--query'),
    size: size ? [Number(size[1]), Number(size[2])] : undefined,
    matrix,
    label: value('--label') ?? matrix,
    against: value('--against'),
    compare: compareIndex >= 0 ? [argv[compareIndex + 1], argv[compareIndex + 2]] : undefined,
  };
}

/** Minimal CDP client over one browser WebSocket, with flattened target sessions. */
class Cdp {
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  private readonly listeners: ((method: string, params: unknown, session?: string) => void)[] = [];

  private readonly socket: WebSocket;

  private constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id !== undefined) {
        const waiter = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) waiter?.reject(new Error(`${message.error.message}`));
        else waiter?.resolve(message.result);
      } else {
        for (const listener of this.listeners) {
          listener(message.method, message.params, message.sessionId);
        }
      }
    });
  }

  static async connect(url: string): Promise<Cdp> {
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', reject, { once: true });
    });
    return new Cdp(socket);
  }

  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
  ): Promise<T> {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
    });
  }

  on(listener: (method: string, params: unknown, session?: string) => void): void {
    this.listeners.push(listener);
  }

  close(): void {
    this.socket.close();
  }
}

const children: ChildProcess[] = [];

function stopChildren(): void {
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
  }
}

async function startVite(): Promise<void> {
  // Another server on the port would answer for ours, with its own sources and dependency cache.
  const occupied = await fetch(ORIGIN).then(
    () => true,
    () => false,
  );
  if (occupied) throw new Error(`${ORIGIN} is already serving; stop that server first`);
  const vite = spawn(
    join(ROOT, 'node_modules', '.bin', 'vite'),
    ['--port', String(PORT), '--strictPort'],
    { cwd: ROOT, stdio: 'ignore' },
  );
  children.push(vite);
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (vite.exitCode !== null) throw new Error(`vite exited with ${vite.exitCode}`);
    try {
      if ((await fetch(ORIGIN)).ok) return;
    } catch {
      // Not listening yet.
    }
    await delay(POLL_MS);
  }
  throw new Error('vite did not start');
}

async function startChrome(): Promise<string> {
  const profile = mkdtempSync(join(tmpdir(), 'nightflight-capture-'));
  const chrome = spawn(
    CHROME,
    [
      ...CHROME_FLAGS,
      `--user-data-dir=${profile}`,
      '--remote-debugging-port=0',
      '--window-size=1400,1000',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  children.push(chrome);
  const portFile = join(profile, 'DevToolsActivePort');
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (chrome.exitCode !== null) throw new Error(`Chrome exited with ${chrome.exitCode}`);
    if (existsSync(portFile)) {
      const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
      if (port && path) return `ws://127.0.0.1:${port}${path}`;
    }
    await delay(POLL_MS);
  }
  throw new Error('Chrome did not open a debugging port');
}

/** Pins `Date.now()` and argument-less `new Date()` to `iso`. */
function clockScript(iso: string): string {
  return `(() => {
    const fixed = ${Date.parse(iso)};
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...args) { if (args.length === 0) super(fixed); else super(...args); }
      static now() { return fixed; }
    }
    globalThis.Date = FixedDate;
  })();`;
}

function loadUrl(load: Load): string {
  const query = [`probe`, `paused`, `at=${load.checkpoint.at}`];
  if (load.time === 'day') query.push('time=day');
  if (load.profile === 'mobile') query.push('quality=low');
  if (extraQuery) query.push(extraQuery);
  return `${ORIGIN}/?${query.join('&')}`;
}

class Page {
  readonly errors: string[] = [];

  private readonly cdp: Cdp;
  readonly session: string;
  readonly targetId: string;

  constructor(cdp: Cdp, session: string, targetId: string) {
    this.cdp = cdp;
    this.session = session;
    this.targetId = targetId;
    cdp.on((method, raw, session) => {
      if (session !== this.session) return;
      const params = raw as Record<string, never>;
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
        const args = params.args as { value?: unknown; description?: string }[];
        const text = args.map((arg) => arg.description ?? String(arg.value)).join(' ');
        this.errors.push(`console.error: ${text}`);
      } else if (method === 'Runtime.exceptionThrown') {
        const details = params.exceptionDetails as {
          text: string;
          exception?: { description?: string };
        };
        this.errors.push(`exception: ${details.exception?.description ?? details.text}`);
      } else if (method === 'Log.entryAdded') {
        const entry = params.entry as { level: string; source: string; text: string };
        if (entry.level === 'error' && entry.source !== 'network') {
          this.errors.push(`log: ${entry.text}`);
        }
      }
    });
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}) {
    return this.cdp.send<T>(method, params, this.session);
  }

  /** Evaluates `expression` in the page and returns its value. */
  async evaluate<T>(expression: string, awaitPromise = false): Promise<T> {
    const result = await this.send<{
      result: { value?: T };
      exceptionDetails?: { text: string; exception?: { description?: string } };
    }>('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      throw new Error(details.exception?.description ?? details.text);
    }
    return result.result.value as T;
  }

  probe<T>(expression: string, awaitPromise = false): Promise<T> {
    return this.evaluate<T>(`window.__nightflightProbe.${expression}`, awaitPromise);
  }

  async waitFor(expression: string, timeout = STEP_TIMEOUT_MS): Promise<void> {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (await this.evaluate<boolean>(expression)) return;
      await delay(POLL_MS);
    }
    throw new Error(`timed out waiting for ${expression}`);
  }

  async screenshot(file: string): Promise<void> {
    const { data } = await this.send<{ data: string }>('Page.captureScreenshot', {
      format: 'png',
    });
    writeFileSync(file, Buffer.from(data, 'base64'));
  }

  /** Waits for `frames` new measured frames and returns their samples. */
  async measureFrames(frames: number): Promise<FrameSamples> {
    const start = await this.probe<number>('frameCount');
    await this.waitFor(`window.__nightflightProbe.frameCount >= ${start + frames}`);
    return this.probe<FrameSamples>(`frameSamples(${frames})`);
  }
}

async function openPage(cdp: Cdp, load: Load): Promise<Page> {
  const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
    url: 'about:blank',
  });
  const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
    targetId,
    flatten: true,
  });
  const page = new Page(cdp, sessionId, targetId);
  await page.send('Runtime.enable');
  await page.send('Log.enable');
  await page.send('Page.enable');
  // A background tab reports document.hidden, which stops the frame loop.
  await page.send('Page.bringToFront');
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: clockScript(CLOCK[load.time]),
  });
  if (load.profile === 'mobile') {
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 3,
      mobile: true,
    });
    await page.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  } else {
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: desktopSize[0],
      height: desktopSize[1],
      deviceScaleFactor: 1,
      mobile: false,
    });
  }
  return page;
}

async function captureLoad(cdp: Cdp, load: Load, directory: string): Promise<LoadResult> {
  const url = loadUrl(load);
  const page = await openPage(cdp, load);
  const result: LoadResult = {
    id: load.id,
    url,
    revealedBy: null,
    info: null,
    photoShare: null,
    lampMap: null,
    loadAverage: [],
    shots: [],
    errors: page.errors,
  };
  const shoot = async (kind: ShotKind, samples: FrameSamples): Promise<ShotResult> => {
    const image = `${load.id}-${kind}.png`;
    await page.screenshot(join(directory, image));
    return {
      kind,
      frames: samples.costs.length,
      meanCost: trimmedMean(samples.costs),
      meanSubmit: trimmedMean(samples.submits),
      meanCalls: trimmedMean(samples.calls),
      meanTriangles: trimmedMean(samples.triangles),
      image,
    };
  };
  try {
    await page.send('Page.navigate', { url });
    await page.waitFor(`!!document.querySelector('.overlay-start')`);
    await page.evaluate(`document.querySelector('.overlay-start').click()`);
    await page
      .waitFor(
        `!!window.__nightflightProbe && (window.__nightflightProbe.ready || ` +
          `(window.__nightflightProbe.revealedBy ?? 'stable') !== 'stable')`,
        READY_TIMEOUT_MS,
      )
      .catch(async (error: Error) => {
        // Name the condition that held the page back.
        const state = await page.evaluate<string>(
          `JSON.stringify({ hidden: document.hidden, probe: !!window.__nightflightProbe, ` +
            `revealedBy: window.__nightflightProbe?.revealedBy, ` +
            `frames: window.__nightflightProbe?.frameCount })`,
        );
        throw new Error(`${error.message} ${state}`);
      });
    result.revealedBy = await page.probe<string | null>('revealedBy');
    if (result.revealedBy !== 'stable') throw new Error(`revealed by ${result.revealedBy}`);

    await page.probe('compileAll()', true);
    await page.probe('setPaused(true)');
    result.shots.push(await shoot('static', await page.measureFrames(FRAMES_PER_SHOT)));
    result.drawBreakdown = await page.probe('drawBreakdown()', true);

    await page.probe('setWireframe(true)');
    await page.waitFor('window.__nightflightProbe.wireframeIdle');
    result.shots.push(await shoot('wireframe', await page.measureFrames(FRAMES_PER_SHOT)));
    await page.probe('setWireframe(false)');

    if (load.time === 'night') {
      const start = await page.probe<number>('frameCount');
      await page.probe('setPaused(false)');
      await delay(MOVING_MS);
      const frames = (await page.probe<number>('frameCount')) - start;
      result.shots.push(
        await shoot('moving', await page.probe<FrameSamples>(`frameSamples(${frames})`)),
      );
      await page.probe('setPaused(true)');
    }

    result.info = await page.probe('info()');
    result.photoShare = await page.probe<number | null>('photoShare()');
    result.lampMap = await page.probe('lampMap()');
  } catch (error) {
    page.errors.push(`harness: ${(error as Error).message}`);
  } finally {
    result.loadAverage = loadavg();
    await cdp.send('Target.closeTarget', { targetId: page.targetId }).catch(() => undefined);
  }
  return result;
}

async function capture(args: Args): Promise<number> {
  const directory = join(CAPTURES, args.label);
  mkdirSync(directory, { recursive: true });
  await startVite();
  const cdp = await Cdp.connect(await startChrome());
  try {
    const { product } = await cdp.send<{ product: string }>('Browser.getVersion');
    const summary: Summary = {
      label: args.label,
      matrix: args.matrix,
      chrome: product,
      renderer: '',
      loads: [],
    };
    for (const load of shotMatrix(args.matrix, args.only)) {
      console.log(`capturing ${load.id}`);
      let result = await captureLoad(cdp, load, directory);
      for (let retry = 1; retry <= LOAD_RETRIES && hasNetworkFailure(result.errors); retry++) {
        console.log(`  network failure; retry ${retry}`);
        result = await captureLoad(cdp, load, directory);
      }
      summary.loads.push(result);
      const info = result.info as { renderer?: string } | null;
      if (!summary.renderer && info?.renderer) summary.renderer = info.renderer;
      for (const error of result.errors) console.log(`  ${error}`);
      for (const shot of result.shots) {
        console.log(
          `  ${shot.kind}: ${shot.meanCost.toFixed(2)} ms (submit ${shot.meanSubmit?.toFixed(2)} ms, ` +
            `${Math.round(shot.meanCalls ?? 0)} calls, ${Math.round(shot.meanTriangles ?? 0)} tris) ` +
            `over ${shot.frames} frames`,
        );
      }
      writeFileSync(join(directory, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
    }

    console.log(`renderer: ${summary.renderer}`);
    if (isSoftwareRenderer(summary.renderer)) return EXIT_SOFTWARE_RENDERER;
    const problems = validateSummary(summary);
    for (const problem of problems) console.log(`problem: ${problem}`);
    if (problems.length > 0) return EXIT_FAILED;
    if (!args.against) return EXIT_OK;
    const comparison = compareAgainst(CAPTURES, summary, args.against);
    console.log(`against ${args.against}: ${comparison.message}`);
    writeFileSync(
      join(directory, `against-${args.against}.json`),
      `${JSON.stringify(comparison, null, 2)}\n`,
    );
    return comparison.exitCode;
  } finally {
    cdp.close();
  }
}

/** Writes side-by-side JPEGs of the PNGs two captures share. */
async function compare([a, b]: [string, string]): Promise<number> {
  const output = join(CAPTURES, 'compare');
  mkdirSync(output, { recursive: true });
  const left = join(CAPTURES, a);
  const right = join(CAPTURES, b);
  if (!existsSync(left) || !existsSync(right)) {
    console.log(`missing capture ${existsSync(left) ? b : a}`);
    return EXIT_FAILED;
  }
  const shared = readdirSync(left).filter(
    (file) => file.endsWith('.png') && existsSync(join(right, file)),
  );
  for (const file of shared) {
    const before = sharp(join(left, file));
    const { width = 0, height = 0 } = await before.metadata();
    const after = await sharp(join(right, file)).resize(width, height).toBuffer();
    await sharp({
      create: { width: width * 2, height, channels: 3, background: '#000' },
    })
      .composite([
        { input: await before.toBuffer(), left: 0, top: 0 },
        { input: after, left: width, top: 0 },
      ])
      .jpeg({ quality: 90 })
      .toFile(join(output, `${a}-${b}-${file.replace(/\.png$/, '.jpg')}`));
  }
  console.log(`${shared.length} comparisons in ${output}`);
  return shared.length > 0 ? EXIT_OK : EXIT_FAILED;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  if (args.size) desktopSize = args.size;
  extraQuery = args.query;
  if (args.compare) return compare(args.compare);
  return capture(args);
}

process.on('SIGINT', () => {
  stopChildren();
  process.exit(130);
});

main()
  .then((code) => {
    stopChildren();
    process.exit(code);
  })
  .catch((error) => {
    console.error(error);
    stopChildren();
    process.exit(EXIT_FAILED);
  });
