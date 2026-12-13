import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attachGestures } from '../src/gestures.ts';

interface Recorded {
  looks: [number, number][];
  pinches: number[];
  resets: number;
}

function surface() {
  const target = new EventTarget();
  const recorded: Recorded = { looks: [], pinches: [], resets: 0 };
  attachGestures(
    {
      addEventListener: (type, listener) => target.addEventListener(type, listener),
      setPointerCapture: () => {},
    },
    {
      look: (dx, dy) => recorded.looks.push([dx, dy]),
      pinch: (ratio) => recorded.pinches.push(ratio),
      reset: () => recorded.resets++,
    },
  );
  const send = (
    type: string,
    pointerId: number,
    clientX: number,
    clientY: number,
    timeStamp: number,
    pointerType = 'touch',
  ) => {
    const event = new Event(type);
    Object.defineProperties(event, {
      pointerId: { value: pointerId },
      pointerType: { value: pointerType },
      clientX: { value: clientX },
      clientY: { value: clientY },
      timeStamp: { value: timeStamp },
    });
    target.dispatchEvent(event);
  };
  return { recorded, send, target };
}

test('one pointer dragging looks around by the moved distance', () => {
  const { recorded, send } = surface();
  send('pointerdown', 1, 100, 100, 0);
  send('pointermove', 1, 130, 90, 16);
  send('pointermove', 1, 140, 95, 32);
  send('pointerup', 1, 140, 95, 48);
  assert.deepEqual(recorded.looks, [
    [30, -10],
    [10, 5],
  ]);
  assert.equal(recorded.resets, 0);
});

test('two pointers pinching report the spread ratio and do not look', () => {
  const { recorded, send } = surface();
  send('pointerdown', 1, 100, 100, 0);
  send('pointerdown', 2, 200, 100, 10);
  send('pointermove', 2, 300, 100, 20);
  send('pointermove', 1, 50, 100, 30);
  assert.deepEqual(recorded.looks, []);
  assert.deepEqual(recorded.pinches, [2, 1.25]);
});

test('a quick second tap close to the first resets the view; a slow or far one does not', () => {
  const { recorded, send } = surface();
  const tap = (x: number, time: number) => {
    send('pointerdown', 1, x, 100, time);
    send('pointerup', 1, x, 100, time + 60);
  };
  tap(100, 0);
  tap(110, 200);
  assert.equal(recorded.resets, 1);
  tap(100, 1000);
  tap(100, 1600);
  tap(300, 1800);
  assert.equal(recorded.resets, 1);
});

test('a pinch or a drag never counts toward a double tap', () => {
  const { recorded, send } = surface();
  send('pointerdown', 1, 100, 100, 0);
  send('pointerdown', 2, 200, 100, 5);
  send('pointerup', 2, 200, 100, 40);
  send('pointerup', 1, 100, 100, 50);
  send('pointerdown', 1, 100, 100, 100);
  send('pointermove', 1, 140, 100, 120);
  send('pointerup', 1, 140, 100, 160);
  send('pointerdown', 1, 100, 100, 200);
  send('pointerup', 1, 100, 100, 240);
  assert.equal(recorded.resets, 0);
});

test('mouse double clicks reset through the browser event, not the tap detector', () => {
  const { recorded, send, target } = surface();
  for (const time of [0, 150]) {
    send('pointerdown', 1, 100, 100, time, 'mouse');
    send('pointerup', 1, 100, 100, time + 50, 'mouse');
  }
  assert.equal(recorded.resets, 0);
  target.dispatchEvent(new Event('dblclick'));
  assert.equal(recorded.resets, 1);
});
