import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {parseLegs} from '../src/csv';
import {legKm} from '../src/geometry';
import {stateAt} from '../src/state';
import {buildSchedule} from '../src/timeline';

const trip = parseLegs(readFileSync('test/fixtures/trip.csv', 'utf8'));
const schedule = buildSchedule(trip);
const last = schedule.durationInFrames - 1;

test('frame 0: home only, no lines, no header', () => {
  const s = stateAt(0, trip, schedule);
  expect(s.countries).toEqual([{code: 'PT', at: 0}]);
  expect(s.stops.features.map((f) => f.properties.name)).toEqual(['Lisbon']);
  expect(s.lines.features).toHaveLength(0);
  expect(s.header).toBeNull();
});
test('a home that moves mid-year, a connection country and a year that ends away', () => {
  const moves = parseLegs(readFileSync('test/fixtures/moves.csv', 'utf8'));
  const sm = buildSchedule(moves);
  const s0 = stateAt(0, moves, sm);
  expect(s0.stops.features.map((f) => f.properties.name)).toEqual(['Lisbon']);
  expect(s0.countries).toEqual([{code: 'PT', at: 0}]);
  const end = stateAt(sm.durationInFrames - 1, moves, sm);
  expect(end.countries.map((c) => c.code)).toEqual(['PT', 'ES', 'DK', 'MA']); // Frankfurt is a connection
  expect(Object.keys(end.fills)).toEqual(['PT', 'ES', 'DK', 'MA']);
  expect(end.days).toBeCloseTo(3 + 1 + 4 + 12); // Marrakesh counts 20–31 Dec
  const rank = Object.fromEntries(end.stops.features.map((f) => [f.properties.name, f.properties.rank]));
  expect(rank).toEqual({Lisbon: 1, Porto: 2, Madrid: 1, Frankfurt: 2, Copenhagen: 2, Marrakesh: 2});
});
test('countries arrive in order with their arrival frame', () => {
  const s = stateAt(last, trip, schedule);
  expect(s.countries.map((c) => c.code)).toEqual(['PT', 'IT', 'AT']);
  expect(s.countries[1].at).toBe(schedule.legs[0].start + schedule.legs[0].frames);
});
test('a repeated stop is drawn once', () => {
  const twice = [...trip, ...trip];
  const s2 = buildSchedule(twice);
  const names = stateAt(s2.durationInFrames - 1, twice, s2).stops.features.map((f) => f.properties.name);
  expect(names.filter((n) => n === 'Lisbon')).toHaveLength(1);
  expect(names).toHaveLength(5);
});
test('km at the end is the sum of legKm', () => {
  expect(stateAt(last, trip, schedule).km).toBeCloseTo(trip.reduce((a, l) => a + legKm(l), 0), 3);
});
test('header shows the trip during it and nothing in the outro', () => {
  expect(stateAt(schedule.legs[2].start, trip, schedule).header).toEqual({
    title: 'Milan · Como · Verona · Innsbruck',
    dates: '10 – 20 Apr',
  });
  expect(stateAt(schedule.outroStart + 1, trip, schedule).header).toBeNull();
});
test('the vehicle rides the head of the current leg and is gone between legs', () => {
  const l = schedule.legs[2];
  const s = stateAt(l.start + Math.floor(l.frames / 2), trip, schedule);
  expect(s.vehicle?.properties.mode).toBe('train');
  expect(s.vehicle?.geometry.coordinates).toEqual(s.lines.features.at(-1)!.geometry.coordinates.at(-1));
  expect(stateAt(l.start + l.frames + 1, trip, schedule).vehicle).toBeNull();
});
test('labels take their side from the leg that reached the stop', () => {
  const s = stateAt(last, trip, schedule);
  const side = Object.fromEntries(s.stops.features.map((f) => [f.properties.name, f.properties.side]));
  expect(side).toEqual({Lisbon: 'right', Milan: 'right', Como: 'left', Verona: 'right', Innsbruck: 'left'});
});
test('label rank: the current trip first, then home, then the rest of the year', () => {
  const twoTrips = [...trip, ...trip.map((l) => ({...l, trip: 'again', tripDates: '21 Apr'}))];
  const s2 = buildSchedule(twoTrips);
  const rank = (frame: number) =>
    Object.fromEntries(stateAt(frame, twoTrips, s2).stops.features.map((f) => [f.properties.name, f.properties.rank]));
  expect(rank(s2.legs[7].start)).toEqual({Lisbon: 1, Milan: 0, Como: 0, Verona: 0, Innsbruck: 0});
  expect(rank(s2.legs[2].start)).toEqual({Lisbon: 1, Milan: 0, Como: 0});
  expect(rank(s2.outroStart + 1)).toEqual({Lisbon: 1, Milan: 2, Como: 2, Verona: 2, Innsbruck: 2});
});
test('days count up during each stay, like km', () => {
  const end = (i: number) => schedule.legs[i].start + schedule.legs[i].frames;
  const como = schedule.legs[1]; // arrived 10 Apr, on to Verona 16 Apr
  expect(stateAt(0, trip, schedule).days).toBe(0);
  expect(stateAt(end(0), trip, schedule).days).toBeCloseTo(1); // left home on 10 Apr
  expect(stateAt(end(1), trip, schedule).days).toBeCloseTo(1);
  const during = stateAt(end(1) + Math.floor(como.stay / 2), trip, schedule).days;
  expect(during).toBeGreaterThan(1);
  expect(during).toBeLessThan(7);
  expect(stateAt(schedule.legs[2].start, trip, schedule).days).toBeCloseTo(7); // 16 Apr
  expect(stateAt(last, trip, schedule).days).toBeCloseTo(11); // back on 20 Apr
});
test('days add up across trips, a day trip counts as one', () => {
  const dayTrip = [trip[0], trip[4]].map((l) => ({...l, trip: 'Day trip', tripDates: '22 Apr', date: '2026-04-22'}));
  const both = [...trip, ...dayTrip];
  const s2 = buildSchedule(both);
  expect(stateAt(s2.durationInFrames - 1, both, s2).days).toBeCloseTo(12);
});
test('every country of the year has a fill, 0 until the traveller arrives, so scrubbing back clears it', () => {
  // PT is home: filled from the start. In Studio a frame only sets these fills, so a missing 0 would keep
  // a later frame's fill when scrubbing backwards.
  expect(stateAt(0, trip, schedule).fills).toEqual({PT: 0, IT: 0, AT: 0});
  expect(stateAt(15, trip, schedule).fills.PT).toBeCloseTo(0.32);
  expect(stateAt(last, trip, schedule).fills).toEqual({PT: 0.32, IT: 0.32, AT: 0.32});
});
