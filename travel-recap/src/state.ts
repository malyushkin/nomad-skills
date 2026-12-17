import * as turf from '@turf/turf';
import type {Feature, FeatureCollection, LineString, Point} from 'geojson';
import type {Mode, Pt} from './config';
import {startOf, type Leg} from './csv';
import {clamp01, legProgress} from './ease';
import {legKm, legLine} from './geometry';
import {groupTrips, stayDays, type Schedule} from './timeline';

export type FrameState = {
  lines: FeatureCollection<LineString, {mode: Mode}>;
  // rank orders label placement (lower wins a collision): 0 the current trip's stops, 1 homes (where a trip starts), 2 the rest.
  stops: FeatureCollection<Point, {name: string; side: 'left' | 'right'; rank: number}>;
  vehicle: Feature<Point, {mode: Mode; bearing: number}> | null;
  km: number;
  days: number;
  countries: {code: string; at: number}[];
  // Fill opacity for every country of the year, 0 before arrival: Studio scrubs backwards too.
  fills: Record<string, number>;
  header: {title: string; dates: string} | null;
};

const cache = new WeakMap<Leg, {line: Feature<LineString>; length: number}>();
function geometry(leg: Leg) {
  let g = cache.get(leg);
  if (!g) {
    const line = legLine(leg);
    g = {line, length: turf.length(line)};
    cache.set(leg, g);
  }
  return g;
}

export function stateAt(frame: number, legs: Leg[], schedule: Schedule): FrameState {
  const start = startOf(legs);
  const lines: Feature<LineString, {mode: Mode}>[] = [];
  const stops = new Map<string, {at: Pt; side: 'left' | 'right'}>([[start.name, {at: start.at, side: 'right'}]]);
  const countries = [{code: start.country, at: 0}];
  let vehicle: FrameState['vehicle'] = null;
  let km = 0;
  legs.forEach((leg, i) => {
    const slot = schedule.legs[i];
    const p = legProgress(frame, slot, leg.mode);
    if (p <= 0) return;
    const {line, length} = geometry(leg);
    const part = turf.lineSliceAlong(line, 0, Math.max(0.001, length * p));
    lines.push(turf.lineString(part.geometry.coordinates, {mode: leg.mode}));
    km += legKm(leg) * p;
    if (p >= 1) {
      if (leg.toCountry && !countries.some((c) => c.code === leg.toCountry)) countries.push({code: leg.toCountry, at: slot.start + slot.frames});
      if (!stops.has(leg.to.name)) stops.set(leg.to.name, {at: leg.to.at, side: leg.labelSide});
    } else {
      const head = part.geometry.coordinates.at(-1) as Pt;
      const back = turf.along(line, Math.max(0, length * p - 1)).geometry.coordinates as Pt;
      vehicle = turf.point(head, {mode: leg.mode, bearing: turf.bearing(back, head)});
    }
  });
  const fills: Record<string, number> = {};
  for (const code of [start.country, ...legs.map((l) => l.toCountry)].filter(Boolean)) {
    const c = countries.find((c) => c.code === code);
    fills[code] = c ? 0.32 * clamp01((frame - c.at) / 15) : 0;
  }
  const trips = groupTrips(legs);
  // A trip's days run from its first leg's date to its last leg's, both inclusive: the first day counts during
  // the first leg, the rest during the stays, from one leg's date to the next's, the way km do during legs.
  let days = 0;
  trips.forEach((trip, t) => {
    trip.legs.forEach((i, j) => {
      const slot = schedule.legs[i];
      if (j === 0) days += clamp01((frame - slot.start) / slot.frames);
      const d = stayDays(legs, trips, t, j);
      if (d === 0) return;
      const end = slot.start + slot.frames;
      const q = slot.stay > 0 ? clamp01((frame - end) / slot.stay) : frame >= end ? 1 : 0;
      days += d * q;
    });
  });
  const k = schedule.trips.findIndex((t) => frame >= t.start && frame < t.end);
  const trip = k < 0 ? null : trips[k];
  const current = new Set(trip?.legs.flatMap((i) => [legs[i].from.name, legs[i].to.name]));
  const homes = new Set(trips.map((t) => legs[t.legs[0]].from.name));
  const rank = (name: string) => (homes.has(name) ? 1 : current.has(name) ? 0 : 2);
  return {
    lines: turf.featureCollection(lines),
    stops: turf.featureCollection([...stops].map(([name, s]) => turf.point(s.at, {name, side: s.side, rank: rank(name)}))),
    vehicle,
    km,
    days,
    countries,
    fills,
    header: trip && {title: trip.title, dates: trip.dates},
  };
}
