import * as turf from '@turf/turf';
import type {Feature, LineString} from 'geojson';
import type {Pt} from './config';
import type {Leg} from './csv';

// Plane: great circle with a small bulge to the left of the course, so short routes still read as flights.
// Ground: a straight line between the stops.
export function legLine(leg: Leg): Feature<LineString> {
  const a = leg.from.at;
  const b = leg.to.at;
  if (leg.mode !== 'plane') return turf.lineString([a, b]);
  const gc = turf.greatCircle(a, b, {npoints: 128}).geometry;
  // A circle that crosses the antimeridian comes back in parts: keep the longest.
  const coords = (gc.type === 'LineString' ? gc.coordinates : longest(gc.coordinates)) as Pt[];
  const d = turf.distance(a, b);
  const side = turf.bearing(a, b) - 90;
  return turf.lineString(
    coords.map((c, i) => {
      const off = Math.sin((Math.PI * i) / (coords.length - 1)) * 0.1 * d;
      return off > 0.01 ? (turf.destination(c, off, side).geometry.coordinates as Pt) : c;
    }),
  );
}

function longest(parts: number[][][]): number[][] {
  return parts.reduce((a, b) => (turf.length(turf.lineString(b)) > turf.length(turf.lineString(a)) ? b : a));
}

export function legKm(leg: Leg): number {
  return turf.distance(leg.from.at, leg.to.at);
}

export function flag(code: string): string {
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
