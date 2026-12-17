import type {Mode, Pt} from './config';

export type Stop = {name: string; at: Pt};
export type Leg = {
  trip: string;
  tripDates: string;
  date: string;
  from: Stop;
  to: Stop;
  toCountry: string;
  mode: Mode;
  labelSide: 'left' | 'right';
};

const COLUMNS = 'trip,trip_dates,date,from,from_lon,from_lat,to,to_lon,to_lat,to_country,mode,label_side'.split(',');
const MODES = ['plane', 'train', 'car', 'bus', 'boat'];

// Plain comma split: the data has no quoted commas.
export function parseLegs(csv: string): Leg[] {
  const lines = csv.trim().split(/\r?\n/);
  if (lines[0].trim() !== COLUMNS.join(',')) throw new Error(`row 1: header is not ${COLUMNS.join(',')}`);
  if (lines.length < 2) throw new Error('no legs: the CSV has only a header');
  const legs: Leg[] = [];
  // One coordinate per stop name for the whole year.
  const seen = new Map<string, {at: Pt; row: number}>();
  const checkSeen = (stop: Stop, row: number) => {
    const first = seen.get(stop.name);
    if (!first) seen.set(stop.name, {at: stop.at, row});
    else if (!sameStop(stop, {name: stop.name, at: first.at})) {
      throw new Error(`row ${row}: ${fmt(stop)} differs from row ${first.row}, ${fmt({name: stop.name, at: first.at})}`);
    }
  };
  let tripStart: Stop | undefined;
  lines.slice(1).forEach((line, i) => {
    const row = i + 2;
    const cells = line.split(',');
    if (cells.length !== COLUMNS.length) throw new Error(`row ${row}: ${cells.length} columns, expected ${COLUMNS.length}`);
    const c = Object.fromEntries(COLUMNS.map((k, j) => [k, cells[j].trim()]));
    const fail = (col: string, why: string) => {
      throw new Error(`row ${row}: ${col} "${c[col]}" ${why}`);
    };
    const num = (col: string, limit: number) => {
      const v = Number(c[col]);
      if (c[col] === '' || !Number.isFinite(v) || Math.abs(v) > limit) fail(col, `is not a number within ±${limit}`);
      return v;
    };
    if (!MODES.includes(c.mode)) fail('mode', `is not one of ${MODES.join(', ')}`);
    if (c.to_country !== '' && !/^[A-Z]{2}$/.test(c.to_country)) fail('to_country', 'is not two capital letters');
    if (!['', 'left', 'right'].includes(c.label_side)) fail('label_side', 'is not left, right or empty');
    for (const col of ['trip', 'trip_dates', 'date', 'from', 'to']) if (c[col] === '') fail(col, 'is empty');
    if (!isIsoDay(c.date)) fail('date', 'is not a YYYY-MM-DD day');
    if (legs.length && c.date < legs.at(-1)!.date) fail('date', `is earlier than row ${row - 1}, ${legs.at(-1)!.date}`);
    const leg: Leg = {
      trip: c.trip,
      tripDates: c.trip_dates,
      date: c.date,
      from: {name: c.from, at: [num('from_lon', 180), num('from_lat', 90)]},
      to: {name: c.to, at: [num('to_lon', 180), num('to_lat', 90)]},
      toCountry: c.to_country,
      mode: c.mode as Mode,
      labelSide: c.label_side === 'left' ? 'left' : 'right',
    };
    const prev = legs.at(-1);
    if (prev && sameTrip(prev, leg) && !sameStop(prev.to, leg.from)) {
      throw new Error(`row ${row}: from ${fmt(leg.from)} is not where row ${row - 1} ended, ${fmt(prev.to)}`);
    }
    // A trip starts where the one before it ended: home, or a new home after a move.
    if (prev && !sameTrip(prev, leg)) {
      // timeline.ts groups trips by title and dates, so a typo in either splits a trip. The part before the split
      // then ends away from where it started, which a trip does only when the person moves.
      const shared = prev.trip === leg.trip ? 'title' : prev.tripDates === leg.tripDates ? 'dates' : '';
      if (shared && !sameStop(prev.to, tripStart!)) {
        throw new Error(`row ${row}: trip "${leg.trip}" has the ${shared} of the trip before it, which ended in ${prev.to.name}, away from where it started; a typo in the title or dates?`);
      }
      if (!sameStop(prev.to, leg.from)) throw new Error(`row ${row}: trip "${leg.trip}" does not start in ${fmt(prev.to)}, where the trip before it ended`);
    }
    if (!prev || !sameTrip(prev, leg)) tripStart = leg.from;
    checkSeen(leg.from, row);
    checkSeen(leg.to, row);
    legs.push(leg);
  });
  // An empty country marks a connection airport the person does not count as a visit.
  legs.forEach((leg, i) => {
    const next = legs[i + 1];
    if (leg.toCountry === '' && (leg.mode !== 'plane' || !next || !sameTrip(leg, next) || next.mode !== 'plane')) {
      throw new Error(`row ${i + 2}: to_country is empty, but ${leg.to.name} is not a connection between two flights of one trip`);
    }
  });
  return legs;
}

// Where the year starts: the first trip's start. The CSV has no from_country, so its country comes from a later
// leg that goes there.
export function startOf(legs: Leg[]): {name: string; at: Pt; country: string} {
  const {name, at} = legs[0].from;
  const back = legs.find((l) => l.to.name === name);
  if (!back) throw new Error(`the year starts in ${name}, but no row goes there, so its country is unknown`);
  return {name, at, country: back.toCountry};
}

function sameTrip(a: Leg, b: Leg): boolean {
  return a.trip === b.trip && a.tripDates === b.tripDates;
}

// Round-tripping through Date rejects days like 2026-02-30.
function isIsoDay(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
}

function sameStop(a: Stop, b: Stop): boolean {
  return a.name === b.name && Math.abs(a.at[0] - b.at[0]) < 1e-4 && Math.abs(a.at[1] - b.at[1]) < 1e-4;
}

function fmt(s: Stop): string {
  return `${s.name} [${s.at.join(', ')}]`;
}
