import {MAX_FRAMES} from './config';
import type {Leg} from './csv';
import {legKm} from './geometry';

export type Trip = {title: string; dates: string; legs: number[]};
export type Schedule = {
  durationInFrames: number;
  // stay: frames held at the leg's destination before the trip's next leg, for the days spent there
  legs: {start: number; frames: number; stay: number}[];
  trips: {start: number; end: number}[];
  outroStart: number;
};

const INTRO = 45;
const OUTRO = 105;
const CAMERA_MOVE = 12; // at the start of each trip
const GAP = 3; // after each leg; stays carry the real pauses
const UNIT_MAX = 1.2; // frames per weight point: a short year is not stretched to 59.5 s
const MIN_LEG = 2; // a year with too many legs runs out of frames
const LEG_FLOOR = 15; // sqrt(km) floor: a 225 km hop and a 2 km hop get the same time, enough to read
const LEG_CEIL = 30; // sqrt(km) ceiling: flights over 900 km stop growing, so they cannot starve the hops
const STAY_PER_DAY = 6; // a stay's weight per day spent at the stop
const STAY_MAX = 42; // a week or more holds about a second

export function groupTrips(legs: Leg[]): Trip[] {
  const trips: Trip[] = [];
  legs.forEach((leg, i) => {
    const last = trips.at(-1);
    if (last && last.title === leg.trip && last.dates === leg.tripDates) last.legs.push(i);
    else trips.push({title: leg.trip, dates: leg.tripDates, legs: [i]});
  });
  return trips;
}

// Days at a leg's destination before the trip's next leg. A year that ends away (a trip still on in late December)
// holds its last stop for the days left in the year.
export function stayDays(legs: Leg[], trips: Trip[], t: number, j: number): number {
  const trip = trips[t];
  const i = trip.legs[j];
  const next = trip.legs[j + 1];
  const day = (d: string) => Date.parse(d) / 86_400_000;
  if (next !== undefined) return day(legs[next].date) - day(legs[i].date);
  const endsAway = t === trips.length - 1 && legs[i].to.name !== legs[trip.legs[0]].from.name;
  return endsAway ? day(`${legs[i].date.slice(0, 4)}-12-31`) - day(legs[i].date) : 0;
}

// Every leg and every stay shares the frames left after the intro, outro, camera moves and gaps, by weight:
// a leg by sqrt(km) clamped to 15..30, a stay by the days until the trip's next leg (7 days hold; 1 day,
// barely). Everything rounds down, so the total never passes MAX_FRAMES.
export function buildSchedule(legs: Leg[]): Schedule {
  const trips = groupTrips(legs);
  const legWeight = (i: number) => Math.min(LEG_CEIL, Math.max(Math.sqrt(legKm(legs[i])), LEG_FLOOR));
  const stayWeight = (t: number, j: number) => Math.min(STAY_MAX, STAY_PER_DAY * Math.max(0, stayDays(legs, trips, t, j)));
  let weight = 0;
  let fixed = INTRO + OUTRO;
  trips.forEach((trip, t) => {
    fixed += CAMERA_MOVE + GAP * trip.legs.length;
    trip.legs.forEach((i, j) => (weight += legWeight(i) + stayWeight(t, j)));
  });
  const unit = Math.min(UNIT_MAX, (MAX_FRAMES - fixed) / weight);
  if (Math.floor(LEG_FLOOR * unit) < MIN_LEG) {
    const big = trips.reduce((a, b) => (b.legs.length > a.legs.length ? b : a));
    throw new Error(`trip "${big.title}" has ${big.legs.length} legs: the year's ${legs.length} legs do not fit in ${MAX_FRAMES} frames; merge short hops in the CSV`);
  }
  const schedule: Schedule = {durationInFrames: 0, legs: [], trips: [], outroStart: 0};
  let cursor = INTRO;
  trips.forEach((trip, t) => {
    let at = cursor + CAMERA_MOVE;
    trip.legs.forEach((i, j) => {
      const frames = Math.floor(legWeight(i) * unit);
      const stay = Math.floor(stayWeight(t, j) * unit);
      schedule.legs.push({start: at, frames, stay});
      at += frames + stay + GAP;
    });
    schedule.trips.push({start: cursor, end: at});
    cursor = at;
  });
  schedule.outroStart = cursor;
  schedule.durationInFrames = cursor + OUTRO;
  return schedule;
}
