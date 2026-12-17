import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {cameraAt, framingPoints, maxZoomFor, type Cam} from '../src/camera';
import {parseLegs} from '../src/csv';
import {buildSchedule, type Schedule} from '../src/timeline';

const trip = parseLegs(readFileSync('test/fixtures/trip.csv', 'utf8'));
const schedule = buildSchedule(trip);
const legCams: Cam[] = trip.map((_, i) => ({center: [i, i], zoom: i}));
const overview: Cam = {center: [10, 10], zoom: 2};

test('a ground run is framed as one', () => {
  const f = framingPoints(trip);
  expect(f[2]).toEqual(f[3]); // Como → Verona frames like Verona → Innsbruck
  expect(f[2]).toHaveLength(3);
  expect(f[1]).toHaveLength(2); // Milan → Como, 34 km, is a short hop: a frame of its own
  expect(f[0]).toHaveLength(2); // a flight frames its two airports
});
test('short hops after a long ride in the same mode get a frame of their own', () => {
  // Lisbon → Porto by train, a train out to Matosinhos and back, the train home.
  const stop = (name: string, lon: number, lat: number) => ({name, at: [lon, lat] as [number, number]});
  const lis = stop('Lisbon', -9.1393, 38.7223);
  const opo = stop('Porto', -8.6291, 41.1579);
  const mat = stop('Matosinhos', -8.69, 41.1844);
  const hop = (from: typeof lis, to: typeof lis) => ({...trip[1], trip: 'Porto', mode: 'train' as const, from, to});
  const f = framingPoints([hop(lis, opo), hop(opo, mat), hop(mat, opo), hop(opo, lis)]);
  expect(f[1]).toEqual([opo.at, mat.at, opo.at]);
  expect(f[2]).toEqual(f[1]);
  expect(maxZoomFor(f[1])).toBe(10.5);
  expect(f[0]).toEqual([lis.at, opo.at]);
  expect(f[3]).toEqual([opo.at, lis.at]);
});
test('a change of mode starts a new run', () => {
  // Lisbon → Cascais by train, a bus loop to Estoril and Sintra, back by train: the loop is framed on its own.
  const at = (lon: number, lat: number) => [lon, lat] as [number, number];
  const stop = (name: string, p: [number, number]) => ({name, at: p});
  const lis = stop('Lisbon', at(-9.1393, 38.7223));
  const cas = stop('Cascais', at(-9.4215, 38.6979));
  const est = stop('Estoril', at(-9.3977, 38.7057));
  const sin = stop('Sintra', at(-9.3817, 38.8029));
  const hop = (from: typeof lis, to: typeof lis, mode: 'train' | 'bus') => ({...trip[1], trip: 'Cascais', mode, from, to});
  const f = framingPoints([hop(lis, cas, 'train'), hop(cas, est, 'bus'), hop(est, sin, 'bus'), hop(sin, cas, 'bus'), hop(cas, lis, 'train')]);
  expect(f[1]).toEqual([cas.at, est.at, sin.at, cas.at]);
  expect(f[2]).toEqual(f[1]);
  expect(f[0]).toEqual([lis.at, cas.at]);
});
test('hops under 100 km keep one run, so a loop around a town does not zoom in and out', () => {
  // Lisbon → Setúbal is about 31 km, Setúbal → Évora about 86 km: still one frame.
  const stop = (name: string, lon: number, lat: number) => ({name, at: [lon, lat] as [number, number]});
  const lis = stop('Lisbon', -9.1393, 38.7223);
  const set = stop('Setúbal', -8.8926, 38.5244);
  const evo = stop('Évora', -7.9097, 38.5714);
  const hop = (from: typeof lis, to: typeof lis) => ({...trip[1], trip: 'Alentejo', mode: 'car' as const, from, to});
  const f = framingPoints([hop(lis, set), hop(set, evo), hop(evo, lis)]);
  expect(f[0]).toEqual([lis.at, set.at, evo.at, lis.at]);
  expect(f[2]).toEqual(f[0]);
});
test('only stops within 40 km of each other let the camera past zoom 7.4', () => {
  expect(maxZoomFor([[-9.4215, 38.6979], [-9.3977, 38.7057], [-9.3817, 38.8029]])).toBe(10.5); // Cascais, Estoril, Sintra
  expect(maxZoomFor([[-9.1393, 38.7223], [-8.8926, 38.5244]])).toBe(10.5); // Lisbon → Setúbal, about 31 km
  expect(maxZoomFor(framingPoints(trip)[2])).toBe(7.4);
  expect(maxZoomFor([[-9.1393, 38.7223], [-8.6859, 39.2369]])).toBe(7.4); // Lisbon → Santarém, about 70 km
});
test("the intro holds the first leg's camera", () => {
  expect(cameraAt(0, schedule, legCams, overview)).toEqual(legCams[0]);
});
test('a leg eases from the previous camera to its own, starting when the previous leg ends', () => {
  const p = schedule.legs[1];
  const l = schedule.legs[2];
  expect(cameraAt(p.start + p.frames, schedule, legCams, overview)).toEqual(legCams[1]);
  expect(cameraAt(l.start, schedule, legCams, overview).zoom).toBeGreaterThan(1);
  expect(cameraAt(l.start + l.frames, schedule, legCams, overview)).toEqual(legCams[2]);
});
test('a short leg still gets at least 12 frames of camera move', () => {
  // A 60-frame flight, then a 4-frame hop.
  const s: Schedule = {legs: [{start: 45, frames: 60, stay: 0}, {start: 111, frames: 4, stay: 0}], trips: [{start: 33, end: 200}], outroStart: 200, durationInFrames: 305};
  const z = cameraAt(105 + 10, s, legCams, overview).zoom;
  expect(z).toBeGreaterThan(0);
  expect(z).toBeLessThan(1);
  expect(cameraAt(105 + 12, s, legCams, overview)).toEqual(legCams[1]);
});
test("a trip's first leg moves the camera from the trip's start", () => {
  const twoTrips = [...trip, ...trip.map((l) => ({...l, trip: 'again'}))];
  const s2 = buildSchedule(twoTrips);
  const cams: Cam[] = twoTrips.map((_, i) => ({center: [i, i], zoom: i}));
  expect(cameraAt(s2.trips[1].start, s2, cams, overview)).toEqual(cams[4]);
  const z = cameraAt(s2.trips[1].start + 6, s2, cams, overview).zoom;
  expect(z).toBeGreaterThan(4);
  expect(z).toBeLessThan(5);
});
test('the camera holds on the stop during a stay and moves after it', () => {
  const p = schedule.legs[1]; // Como, six days
  expect(p.stay).toBeGreaterThan(0);
  expect(cameraAt(p.start + p.frames + p.stay - 1, schedule, legCams, overview)).toEqual(legCams[1]);
  expect(cameraAt(p.start + p.frames + p.stay + 3, schedule, legCams, overview).zoom).toBeGreaterThan(1);
});
test('the outro ends on the overview', () => {
  expect(cameraAt(schedule.durationInFrames - 1, schedule, legCams, overview)).toEqual(overview);
});
