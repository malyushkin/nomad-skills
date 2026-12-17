import {readFileSync} from 'node:fs';
import {expect, test} from 'vitest';
import {parseLegs, startOf} from '../src/csv';

const fixture = readFileSync('test/fixtures/trip.csv', 'utf8');

// Rewrites one data row of the fixture; data row index 0 is CSV row 2 (the header is row 1).
function fixtureWith(index: number, overrides: Record<string, string>): string {
  const lines = fixture.trim().split('\n');
  const header = lines[0].split(',');
  const cells = lines[index + 1].split(',');
  for (const [key, value] of Object.entries(overrides)) cells[header.indexOf(key)] = value;
  lines[index + 1] = cells.join(',');
  return lines.join('\n');
}

test('parses the fixture', () => {
  const legs = parseLegs(fixture);
  expect(legs).toHaveLength(5);
  expect(legs[0]).toMatchObject({mode: 'plane', from: {name: 'Lisbon'}, to: {name: 'Milan'}, toCountry: 'IT'});
  expect(legs[2].labelSide).toBe('right');
  expect(legs[4].from.at).toEqual([11.4041, 47.2692]);
});
test('rejects an unknown mode with its row number', () => {
  expect(() => parseLegs(fixtureWith(2, {mode: 'trian'}))).toThrow(/row 4.*mode/);
});
test('rejects a country that is not two capital letters', () => {
  expect(() => parseLegs(fixtureWith(1, {to_country: 'it'}))).toThrow(/row 3.*to_country/);
});
test('rejects coordinates out of range', () => {
  expect(() => parseLegs(fixtureWith(1, {to_lat: '95'}))).toThrow(/row 3.*to_lat/);
});
test('rejects a leg that does not start where the previous one ended', () => {
  expect(() => parseLegs(fixtureWith(2, {from_lon: '45.8081', from_lat: '9.0852'}))).toThrow(/row 4.*row 3/);
});
test('rejects a row with the wrong number of columns', () => {
  expect(() => parseLegs(fixture.trim() + '\nToo,few')).toThrow(/row 7.*columns/);
});
test('rejects a stop whose coordinates differ from an earlier row of the year', () => {
  // Home with lat/lon swapped where the trip ends: the continuity check looks only inside a trip.
  expect(() => parseLegs(fixtureWith(4, {to_lon: '38.7223', to_lat: '-9.1393'}))).toThrow(/row 6.*Lisbon.*row 2/);
  const twoTrips = fixture.trim() + '\n' + fixture.trim().split('\n').slice(1).map((l) => l.replace(/^[^,]*/, 'again').replaceAll('2026-', '2027-')).join('\n');
  const conflict = twoTrips.replace(/(again,.*?,)Milan,8\.7281,45\.6306/, '$1Milan,9.1900,45.4642');
  expect(() => parseLegs(conflict)).toThrow(/row 7.*Milan.*row 2/);
});
test('rejects a title typo that splits a trip', () => {
  // The part before the typo ends in Milan, away from where it started, and shares the trip's dates.
  expect(() => parseLegs(fixtureWith(1, {trip: 'Milan · Como'}))).toThrow(/row 3.*dates.*Milan.*typo/);
  expect(() => parseLegs(fixtureWith(4, {trip: 'Innsbruck'}))).toThrow(/row 6.*dates.*Innsbruck.*typo/);
});
// An invented year: home in Lisbon, a move to Madrid in March, Copenhagen via Frankfurt, the year's end in Marrakesh.
const moves = readFileSync('test/fixtures/moves.csv', 'utf8');
test('a trip starts where the trip before it ended, so home can move mid-year', () => {
  expect(parseLegs(moves)).toHaveLength(7);
  expect(startOf(parseLegs(moves))).toEqual({name: 'Lisbon', at: [-9.1393, 38.7223], country: 'PT'});
  const lines = moves.trim().split('\n');
  lines[3] = lines[3].replace('2026-03-01,Lisbon,-9.1393,38.7223', '2026-03-01,Porto,-8.6291,41.1579');
  expect(() => parseLegs(lines.join('\n'))).toThrow(/row 4.*start.*Lisbon/);
});
test('the start needs a country: some row must go there', () => {
  const lines = moves.trim().split('\n');
  const away = [lines[0], ...lines.slice(3)].join('\n');
  expect(() => startOf(parseLegs(away))).toThrow(/Lisbon.*country/);
});
test('an empty country marks a connection between two flights, kept out of the count', () => {
  expect(parseLegs(moves)[3]).toMatchObject({to: {name: 'Frankfurt'}, toCountry: ''});
  expect(() => parseLegs(moves.replace(',PT,train,\nMadrid', ',,train,\nMadrid'))).toThrow(/row 3.*to_country.*connection/);
  expect(() => parseLegs(moves.replace(',MA,plane,', ',,plane,'))).toThrow(/row 8.*to_country.*connection/);
});
test('a year may end away from home', () => {
  expect(parseLegs(moves).at(-1)).toMatchObject({to: {name: 'Marrakesh'}});
  expect(parseLegs(fixture.trim().split('\n').slice(0, 5).join('\n'))).toHaveLength(4);
});
test('rejects a header that does not match the columns', () => {
  // Swapped lon/lat in the header would still parse for longitudes within ±90.
  const swapped = fixture.replace('from_lon,from_lat', 'from_lat,from_lon');
  expect(() => parseLegs(swapped)).toThrow(/row 1.*header/);
});
test('rejects a date that is not a real ISO day', () => {
  expect(() => parseLegs(fixtureWith(1, {date: '25 Jan'}))).toThrow(/row 3.*date/);
  expect(() => parseLegs(fixtureWith(1, {date: '2026-02-30'}))).toThrow(/row 3.*date/);
});
test('rejects a date earlier than the row before', () => {
  expect(() => parseLegs(fixtureWith(2, {date: '2026-01-01'}))).toThrow(/row 4.*date.*row 3/);
});
test('the year starts at the first row\'s from, with the country of a leg that goes there', () => {
  expect(startOf(parseLegs(fixture))).toEqual({name: 'Lisbon', at: [-9.1393, 38.7223], country: 'PT'});
});
test('rejects a CSV with only the header', () => {
  expect(() => parseLegs(fixture.split('\n')[0])).toThrow(/no legs/);
});
// Pin: passes before the change too (trim drops the BOM, the split takes \r\n).
test('parses an Excel export with a BOM and CRLF line ends', () => {
  expect(parseLegs('\uFEFF' + fixture.replaceAll('\n', '\r\n'))).toHaveLength(5);
});
test('rejects a trip_dates typo, which would split the trip and miscount days', () => {
  expect(() => parseLegs(fixtureWith(1, {trip_dates: '10 – 21 Apr'}))).toThrow(/row 3.*title.*Milan.*typo/);
});
test('two trips in a row may share a title or dates when the first one came home', () => {
  const lines = fixture.trim().split('\n');
  const again = lines.slice(1).map((l) => l.replace('10 – 20 Apr', '1 – 9 May').replaceAll('2026-04-', '2026-05-'));
  expect(parseLegs([...lines, ...again].join('\n'))).toHaveLength(10);
});
