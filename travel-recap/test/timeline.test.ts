import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {parseLegs, type Leg} from '../src/csv';
import {buildSchedule, groupTrips} from '../src/timeline';

const trip = parseLegs(readFileSync('test/fixtures/trip.csv', 'utf8'));
const sintra = {name: 'Sintra', at: [-9.3817, 38.8029] as [number, number]};
const dayTrip: Leg[] = [
  {...trip[1], trip: 'Sintra', tripDates: '10 May', mode: 'train', from: trip[4].to, to: sintra, toCountry: 'PT'},
  {...trip[1], trip: 'Sintra', tripDates: '10 May', mode: 'train', from: sintra, to: trip[4].to, toCountry: 'PT'},
];

test('groupTrips keeps date order and splits on the title', () => {
  expect(groupTrips([...trip, ...dayTrip]).map((t) => t.legs)).toEqual([[0, 1, 2, 3, 4], [5, 6]]);
});
test('the schedule never exceeds 1785 frames (59.5 s)', () => {
  // 20 distinct trips of 5 legs: copies with one title would group into a single trip.
  const many = Array.from({length: 20}, (_, i) => trip.map((l) => ({...l, trip: `trip ${i}`}))).flat();
  const s = buildSchedule(many);
  expect(s.trips).toHaveLength(20);
  expect(s.durationInFrames).toBeLessThanOrEqual(1785);
  expect(Math.min(...s.legs.map((l) => l.frames))).toBeGreaterThan(0);
});
test('legs follow each other and the outro comes last', () => {
  const s = buildSchedule(trip);
  s.legs.slice(1).forEach((l, i) => expect(l.start).toBeGreaterThan(s.legs[i].start + s.legs[i].frames - 1));
  expect(s.outroStart).toBeGreaterThanOrEqual(s.trips.at(-1)!.end);
  expect(s.legs[0].frames).toBeGreaterThan(s.legs[1].frames); // the Lisbon flight outlasts the 34 km hop
});
test('a single short trip is not stretched to the full budget', () => {
  const s = buildSchedule(trip);
  expect(s.durationInFrames / 30).toBeGreaterThan(9);
  expect(s.durationInFrames / 30).toBeLessThan(13);
});
test('a year with too many legs for 59.5 s fails with the trip title', () => {
  // A 400-hop road trip: its gaps alone take most of the year's frames.
  const hops: Leg[] = Array.from({length: 400}, (_, i) => ({...dayTrip[0], trip: 'Road trip', tripDates: '1–9 Jul', date: `2026-07-0${1 + (i % 9)}`}));
  expect(() => buildSchedule([...trip, ...hops])).toThrow(/Road trip.*frames/);
});
test('a stay pauses in proportion to the days spent there', () => {
  const s = buildSchedule(trip);
  const stay = s.legs.map((l) => l.stay);
  expect(stay[0]).toBe(0); // Milan: on to Como the same day
  expect(stay[1]).toBeGreaterThan(stay[2]); // Como 6 days, Verona 2
  expect(stay[2]).toBeGreaterThan(0);
  expect(stay[4]).toBe(0); // the last leg ends the trip
  s.legs.slice(1).forEach((l, i) => expect(l.start).toBeGreaterThanOrEqual(s.legs[i].start + s.legs[i].frames + s.legs[i].stay));
});
test('a year that ends away holds its last stop for the days left in the year', () => {
  const moves = parseLegs(readFileSync('test/fixtures/moves.csv', 'utf8'));
  const s = buildSchedule(moves);
  expect(s.legs.at(-1)!.stay).toBeGreaterThan(0); // Marrakesh, 20–31 Dec
  expect(s.legs[2].stay).toBe(0); // the move to Madrid: a trip that is not the year's last has no last stay
  expect(s.legs[5].stay).toBe(0); // back in Madrid from Copenhagen
});
