import { Matrix4, type PerspectiveCamera } from 'three';

const SETTLE_SECONDS = 0.8;
const SETTLE_CYCLES = 2;

/** Tracks the quiet startup window and the optional preview warm-up before reveal. */
export class StartupSettlement {
  private idleSince = 0;
  private idleCycle = 0;
  private previewWarming = false;
  private readonly previewWorld = new Matrix4();
  private readonly previewProjection = new Matrix4();

  get warmingPreview(): boolean {
    return this.previewWarming;
  }

  /** Returns how much of the startup quiet period has elapsed. */
  update(
    elapsed: number,
    cycle: number,
    busy: boolean,
    canPreview: boolean,
    camera: PerspectiveCamera,
  ): number {
    if (this.previewWarming) {
      if (
        !canPreview ||
        !this.previewWorld.equals(camera.matrixWorld) ||
        !this.previewProjection.equals(camera.projectionMatrix)
      ) {
        this.reset(elapsed, cycle);
        return 0;
      }
      return this.stability(elapsed, cycle);
    }

    if (busy) {
      this.reset(elapsed, cycle);
      return 0;
    }

    const stability = this.stability(elapsed, cycle);
    if (canPreview && cycle - this.idleCycle >= SETTLE_CYCLES && stability < 1) {
      this.previewWorld.copy(camera.matrixWorld);
      this.previewProjection.copy(camera.projectionMatrix);
      this.previewWarming = true;
    }
    return stability;
  }

  private stability(elapsed: number, cycle: number): number {
    return Math.min(
      (elapsed - this.idleSince) / SETTLE_SECONDS,
      (cycle - this.idleCycle) / SETTLE_CYCLES,
    );
  }

  private reset(elapsed: number, cycle: number): void {
    this.idleSince = elapsed;
    this.idleCycle = cycle;
    this.previewWarming = false;
  }
}
