import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {parseLegs} from '../src/csv';
import {flag, legKm, legLine} from '../src/geometry';

const trip = parseLegs(readFileSync('test/fixtures/trip.csv', 'utf8'));

test('legKm is the great-circle distance', () => {
  expect(legKm(trip[0])).toBeCloseTo(1656, -1); // Lisbon centre → MXP
});
test('a plane line bulges, a ground line is straight', () => {
  expect(legLine(trip[0]).geometry.coordinates).toHaveLength(128);
  expect(legLine(trip[2]).geometry.coordinates).toHaveLength(2);
});
test('a plane line bulges to the left of the course', () => {
  // Lisbon → MXP heads north-east: the middle of the arc lies left of the straight line (positive cross product).
  const [s, e] = [trip[0].from.at, trip[0].to.at];
  const mid = legLine(trip[0]).geometry.coordinates[64];
  expect((e[0] - s[0]) * (mid[1] - s[1]) - (e[1] - s[1]) * (mid[0] - s[0])).toBeGreaterThan(0);
});
test('flag turns a code into its emoji', () => expect(flag('NL')).toBe('🇳🇱'));
