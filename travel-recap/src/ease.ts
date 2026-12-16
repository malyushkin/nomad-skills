import {Easing} from 'remotion';
import type {Mode} from './config';

export const ease = Easing.bezier(0.645, 0.045, 0.355, 1);
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

// Planes take off and land smoothly; ground legs use a softer curve, as in the spike.
export function legProgress(frame: number, leg: {start: number; frames: number}, mode: Mode): number {
  const p = clamp01((frame - leg.start) / leg.frames);
  return mode === 'plane' ? ease(p) : Easing.inOut(Easing.quad)(p);
}
