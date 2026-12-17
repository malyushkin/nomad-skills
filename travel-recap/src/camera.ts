import * as turf from '@turf/turf';
import type {Pt} from './config';
import type {Leg} from './csv';
import {clamp01, ease} from './ease';
import {legKm} from './geometry';
import type {Schedule} from './timeline';

export type Cam = {center: Pt; zoom: number};

// Stops this close together may get a close-up.
const CLOSE_KM = 40;
const LONG_KM = 100;

// A flight frames its two airports; a ground leg frames its whole run of consecutive legs in the same trip and mode,
// so short hops between nearby towns do not zoom in and out, while a bus loop between trains gets a frame of its own.
// A run also breaks between a hop under CLOSE_KM and a ride of LONG_KM or more: day trips by bus after a long bus
// ride get their close-up, while a loop of 35 and 45 km hops keeps one frame.
export function framingPoints(legs: Leg[]): Pt[][] {
  const clash = (a: Leg, b: Leg) => Math.min(legKm(a), legKm(b)) < CLOSE_KM && Math.max(legKm(a), legKm(b)) >= LONG_KM;
  const joins = (a: Leg | undefined, b: Leg) => !!a && a.mode !== 'plane' && a.mode === b.mode && a.trip === b.trip && !clash(a, b);
  return legs.map((leg, i) => {
    if (leg.mode === 'plane') return [leg.from.at, leg.to.at];
    let lo = i;
    let hi = i;
    while (joins(legs[lo - 1], legs[lo])) lo--;
    while (joins(legs[hi + 1], legs[hi])) hi++;
    return [legs[lo].from.at, ...legs.slice(lo, hi + 1).map((l) => l.to.at)];
  });
}

// Zoom 7.4 keeps a trip's surroundings in view, but stops a few km apart (Cascais, Estoril) then sit on one dot;
// a frame whose stops all fit within CLOSE_KM (a day trip out of town) may come in to 10.5, overzooming the z8 tiles.
export function maxZoomFor(points: Pt[]): number {
  const [w, s, e, n] = turf.bbox(turf.multiPoint(points));
  return turf.distance([w, s], [e, n]) < CLOSE_KM ? 10.5 : 7.4;
}

const mix = (a: Cam, b: Cam, t: number): Cam => ({
  center: [a.center[0] + (b.center[0] - a.center[0]) * t, a.center[1] + (b.center[1] - a.center[1]) * t],
  zoom: a.zoom + (b.zoom - a.zoom) * t,
});

export function cameraAt(frame: number, schedule: Schedule, legCams: Cam[], overview: Cam): Cam {
  if (frame >= schedule.outroStart) {
    return mix(legCams[legCams.length - 1], overview, ease(clamp01((frame - schedule.outroStart) / 30)));
  }
  for (let i = schedule.legs.length - 1; i >= 0; i--) {
    const l = schedule.legs[i];
    const from = moveStart(i, schedule);
    if (frame >= from) {
      const frames = Math.max(12, Math.min(30, l.start - from + 0.6 * l.frames));
      return mix(legCams[Math.max(0, i - 1)], legCams[i], ease(clamp01((frame - from) / frames)));
    }
  }
  return legCams[0];
}

// A leg's camera move starts when the previous leg and its stay end, or when its trip starts for a trip's first leg,
// so gaps and a trip's opening frames carry the move and a short hop does not snap.
function moveStart(i: number, schedule: Schedule): number {
  const l = schedule.legs[i];
  const prev = schedule.legs[i - 1];
  const trip = schedule.trips.find((t) => l.start >= t.start && l.start < t.end);
  return Math.max(trip?.start ?? l.start, prev ? prev.start + prev.frames + prev.stay : 0);
}
