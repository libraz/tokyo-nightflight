/**
 * @file Pointer gestures on the canvas, the same for mouse, pen and touch.
 *
 * One pointer dragging looks around, two pointers pinching change the speed, and a
 * double tap (a double click for a mouse) resets the view. A gesture that ever had
 * two pointers never counts as a tap.
 */

/** Movement within this many CSS pixels still counts as a tap. */
const TAP_SLOP = 10;
const TAP_MS = 300;
/** A second tap this soon and this close to the first makes a double tap. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_DISTANCE = 40;

export interface GestureHandlers {
  /** Drag by `dx`, `dy` CSS pixels. */
  look(dx: number, dy: number): void;
  /** Pinch: the ratio of the new finger spread to the previous one. */
  pinch(ratio: number): void;
  reset(): void;
}

/** The parts of a pointer event the gestures read. */
interface PointerInput {
  pointerId: number;
  pointerType: string;
  clientX: number;
  clientY: number;
  timeStamp: number;
}

/** The parts of the canvas the gestures need. */
interface GestureSurface {
  addEventListener(type: string, listener: (event: Event) => void): void;
  setPointerCapture(pointerId: number): void;
}

export function attachGestures(surface: GestureSurface, handlers: GestureHandlers): void {
  const pointers = new Map<number, { x: number; y: number }>();
  let spread = 0;
  let multi = false;
  let down: PointerInput | null = null;
  let moved = false;
  let lastTap: PointerInput | null = null;

  const measureSpread = (): number => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };

  surface.addEventListener('pointerdown', (event) => {
    const input = event as unknown as PointerInput;
    surface.setPointerCapture(input.pointerId);
    pointers.set(input.pointerId, { x: input.clientX, y: input.clientY });
    if (pointers.size === 1) {
      down = input;
      moved = false;
      multi = false;
    } else {
      multi = true;
    }
    spread = pointers.size === 2 ? measureSpread() : 0;
  });

  surface.addEventListener('pointermove', (event) => {
    const input = event as unknown as PointerInput;
    const last = pointers.get(input.pointerId);
    if (!last) return;
    const dx = input.clientX - last.x;
    const dy = input.clientY - last.y;
    last.x = input.clientX;
    last.y = input.clientY;
    if (down && Math.hypot(input.clientX - down.clientX, input.clientY - down.clientY) > TAP_SLOP)
      moved = true;
    if (pointers.size === 1) {
      handlers.look(dx, dy);
    } else if (pointers.size === 2) {
      const next = measureSpread();
      if (spread > 0 && next > 0) handlers.pinch(next / spread);
      spread = next;
    }
  });

  const end = (event: Event, cancelled: boolean): void => {
    const input = event as unknown as PointerInput;
    if (!pointers.delete(input.pointerId)) return;
    spread = pointers.size === 2 ? measureSpread() : 0;
    if (pointers.size > 0) return;

    const tap =
      !cancelled && !multi && !moved && down !== null && input.timeStamp - down.timeStamp <= TAP_MS;
    down = null;
    // A mouse has the browser's own double click.
    if (!tap || input.pointerType === 'mouse') return;
    if (
      lastTap &&
      input.timeStamp - lastTap.timeStamp <= DOUBLE_TAP_MS &&
      Math.hypot(input.clientX - lastTap.clientX, input.clientY - lastTap.clientY) <=
        DOUBLE_TAP_DISTANCE
    ) {
      lastTap = null;
      handlers.reset();
    } else {
      lastTap = input;
    }
  };
  surface.addEventListener('pointerup', (event) => end(event, false));
  surface.addEventListener('pointercancel', (event) => end(event, true));
  surface.addEventListener('dblclick', () => handlers.reset());
}
