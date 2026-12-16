export type Mode = 'plane' | 'train' | 'car' | 'bus' | 'boat';
export type Pt = [number, number]; // lon, lat

export const FPS = 30;
export const MAX_FRAMES = 1785; // 59.5 s: Instagram splits or cuts a story past 60 s

// Route colours by mode; ground modes are dashed.
export const COLOR: Record<Mode, string> = {
  plane: '#ff7a59',
  train: '#5b74ff',
  car: '#c87890',
  bus: '#c87890',
  boat: '#5b74ff',
};
export const PALETTE = {land: '#2e3137', water: '#121316', border: '#50545d', country: '#868a93', city: '#a3a6ae'};
export const VISITED = '#9276c8';

// Each user brings a Protomaps API key that allows http://localhost:8765, hence --port=8765 on render.
export function tilesUrl(key: string | undefined): string {
  if (!key) throw new Error('set REMOTION_PROTOMAPS_KEY in .env');
  return `https://api.protomaps.com/tiles/v4/{z}/{x}/{y}.mvt?key=${key}`;
}
export const GLYPHS = 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf';
