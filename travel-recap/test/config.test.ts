import {expect, test} from 'vitest';
import {tilesUrl} from '../src/config';

test('tilesUrl puts the key into the Protomaps tile URL', () => {
  expect(tilesUrl('k1')).toBe('https://api.protomaps.com/tiles/v4/{z}/{x}/{y}.mvt?key=k1');
});
test('tilesUrl without a key says where to set it', () => {
  expect(() => tilesUrl(undefined)).toThrow('set REMOTION_PROTOMAPS_KEY in .env');
  expect(() => tilesUrl('')).toThrow('set REMOTION_PROTOMAPS_KEY in .env');
});
