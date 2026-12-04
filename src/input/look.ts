import type { Input } from './input';

/** Radians of turn per pixel of mouse movement. */
const SENS = 0.0026;

/**
 * Mouse-look for the behind-the-shoulder view: while the pointer is locked to the canvas, moving the
 * mouse turns the survivor. Clicking the canvas during play (re)takes the lock; losing it mid-run
 * (the browser's Escape, a tab switch) calls `onLost` so the game can pause.
 */
export function attachLook(input: Input, canvas: HTMLCanvasElement, active: () => boolean, onLost: () => void) {
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch' || document.pointerLockElement !== canvas) return;
    input.yaw += e.movementX * SENS;
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch' && active() && document.pointerLockElement !== canvas) lockPointer(canvas);
  });
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement !== canvas && active()) onLost();
  });
}

/** Must run inside a user gesture (click, key). A refusal is fine: clicking the canvas tries again. */
export function lockPointer(canvas: HTMLCanvasElement) {
  if (document.pointerLockElement === canvas) return;
  try {
    const r = canvas.requestPointerLock() as unknown;
    if (r instanceof Promise) r.catch(() => {});
  } catch { /* not allowed here; the next click on the canvas retries */ }
}

export function unlockPointer() {
  if (document.pointerLockElement) document.exitPointerLock();
}
