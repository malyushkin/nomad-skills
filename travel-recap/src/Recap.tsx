import * as turf from '@turf/turf';
import type {FeatureCollection} from 'geojson';
import * as maplibregl from 'maplibre-gl';
import {type GeoJSONSource, type Map} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {useEffect, useRef, useState} from 'react';
import {AbsoluteFill, spring, staticFile, useCurrentFrame, useDelayRender, useVideoConfig} from 'remotion';
import {cameraAt, framingPoints, maxZoomFor, type Cam} from './camera';
import {COLOR, GLYPHS, PALETTE as P, tilesUrl, VISITED, type Mode, type Pt} from './config';
import {startOf, type Leg} from './csv';
import {flag} from './geometry';
import {icon} from './icons';
import {stateAt} from './state';
import type {Schedule} from './timeline';

export type RecapProps = {csv: string; legs: Leg[]; schedule: Schedule};

const MODES: Mode[] = ['plane', 'train', 'car', 'bus', 'boat'];
const NAME = ['coalesce', ['get', 'name:en'], ['get', 'name']];
const FONT = 'system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';
const PADDING = {top: 600, bottom: 660, left: 150, right: 150}; // keeps routes clear of the header and counters

// Mercator: MapLibre 6's globe projection draws no land fills in headless ANGLE renders.
// A dark base map on Protomaps tiles.
const style = {
  version: 8,
  projection: {type: 'mercator'},
  glyphs: GLYPHS,
  // maxzoom 8: closer frames (up to zoom 10.5) overzoom the z8 tiles; z9 tiles drew black water shards over land.
  sources: {base: {type: 'vector', tiles: [tilesUrl(process.env.REMOTION_PROTOMAPS_KEY)], maxzoom: 8}},
  layers: [
    {id: 'bg', type: 'background', paint: {'background-color': P.water}},
    {id: 'earth', type: 'fill', source: 'base', 'source-layer': 'earth', paint: {'fill-color': P.land}},
    {id: 'water', type: 'fill', source: 'base', 'source-layer': 'water', paint: {'fill-color': P.water}},
    {
      id: 'country', type: 'line', source: 'base', 'source-layer': 'boundaries',
      filter: ['<=', ['get', 'kind_detail'], 2],
      paint: {'line-color': P.border, 'line-width': 1.6},
    },
    {
      id: 'countries', type: 'symbol', source: 'base', 'source-layer': 'places',
      filter: ['==', ['get', 'kind'], 'country'],
      layout: {'text-field': ['upcase', NAME], 'text-font': ['Noto Sans Medium'], 'text-size': 22,
        'text-letter-spacing': 0.12, 'text-max-width': 6},
      paint: {'text-color': P.country, 'text-halo-color': P.water, 'text-halo-width': 1},
    },
  ],
} as unknown as maplibregl.StyleSpecification;

maplibregl.setWorkerUrl(URL.createObjectURL(new Blob(
  [`import "https://unpkg.com/maplibre-gl@${maplibregl.getVersion()}/dist/maplibre-gl-worker.mjs";`],
  {type: 'text/javascript'},
)));

const camFor = (map: Map, pts: Pt[], padding = PADDING): Cam => {
  const b = pts.reduce((acc, p) => acc.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
  const c = map.cameraForBounds(b, {padding, maxZoom: maxZoomFor(pts)})!;
  const center = maplibregl.LngLat.convert(c.center!);
  return {center: [center.lng, center.lat], zoom: c.zoom!};
};

export const Recap = ({legs, schedule}: RecapProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const {delayRender, continueRender} = useDelayRender();
  const [map, setMap] = useState<Map | null>(null);
  const cams = useRef<{legs: Cam[]; overview: Cam} | null>(null);
  const [loading] = useState(() => delayRender('Loading map'));
  const s = stateAt(frame, legs, schedule);

  useEffect(() => {
    if (!ref.current) return;
    let live = true;
    const start = startOf(legs);
    const m = new maplibregl.Map({
      container: ref.current,
      style,
      center: start.at,
      zoom: 4,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      canvasContextAttributes: {preserveDrawingBuffer: true},
    });
    m.on('load', async () => {
      const icons = await Promise.all(MODES.map(icon));
      // Natural Earth 50m shapes under the water layer, so their coarser coastline is clipped by Protomaps water.
      const visitedCodes = new Set([start.country, ...legs.map((l) => l.toCountry)].filter(Boolean));
      const shapes: FeatureCollection = await (await fetch(staticFile('ne_50m_admin_0_countries.geojson'))).json();
      shapes.features = shapes.features.filter((f) => visitedCodes.has(f.properties!.code));
      if (!live) return;
      MODES.forEach((mode, i) => m.addImage(mode, icons[i], {pixelRatio: 2}));
      m.addSource('visited', {type: 'geojson', data: shapes, promoteId: 'code'});
      m.addLayer({id: 'visited', type: 'fill', source: 'visited',
        paint: {'fill-color': VISITED, 'fill-opacity': ['coalesce', ['feature-state', 'a'], 0]}}, 'water');
      m.addSource('lines', {type: 'geojson', data: turf.featureCollection([])});
      m.addSource('stops', {type: 'geojson', data: turf.featureCollection([])});
      m.addSource('vehicle', {type: 'geojson', data: turf.featureCollection([])});
      m.addLayer({id: 'ground', type: 'line', source: 'lines', filter: ['!=', ['get', 'mode'], 'plane'],
        layout: {'line-cap': 'round', 'line-join': 'round'},
        paint: {'line-color': ['match', ['get', 'mode'], 'train', COLOR.train, 'boat', COLOR.boat, 'bus', COLOR.bus, COLOR.car],
          'line-width': 7, 'line-dasharray': [1.2, 1.4]}});
      m.addLayer({id: 'air', type: 'line', source: 'lines', filter: ['==', ['get', 'mode'], 'plane'],
        layout: {'line-cap': 'round', 'line-join': 'round'},
        paint: {'line-color': COLOR.plane, 'line-width': 7}});
      m.addLayer({id: 'stop-dots', type: 'circle', source: 'stops',
        paint: {'circle-color': '#ffffff', 'circle-radius': 9, 'circle-stroke-color': P.water, 'circle-stroke-width': 4}});
      m.addLayer({id: 'stop-names', type: 'symbol', source: 'stops',
        layout: {'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 2, 26, 5, 36],
          // label_side is the first choice; a label that would collide moves to the other side or hides,
          // the current trip's stops winning (rank 0).
          'symbol-sort-key': ['get', 'rank'],
          'text-variable-anchor-offset': ['match', ['get', 'side'],
            'left', ['literal', ['right', [-0.9, 0], 'left', [0.9, 0]]],
            ['literal', ['left', [0.9, 0], 'right', [-0.9, 0]]]],
          'text-allow-overlap': false},
        paint: {'text-color': '#f1f2f4', 'text-halo-color': P.water, 'text-halo-width': 2.5}});
      m.addLayer({id: 'vehicle', type: 'symbol', source: 'vehicle',
        layout: {'icon-image': ['get', 'mode'], 'icon-size': 1.1, 'icon-allow-overlap': true,
          'icon-rotate': ['case', ['==', ['get', 'mode'], 'plane'], ['get', 'bearing'], 0],
          'icon-rotation-alignment': 'map', 'icon-ignore-placement': true}});
      cams.current = {
        legs: framingPoints(legs).map((pts) => camFor(m, pts)),
        // More room on the right: the year's eastmost stops can carry long labels.
        overview: camFor(m, [start.at, ...legs.map((l) => l.to.at)], {...PADDING, right: 250}),
      };
      m.jumpTo(cameraAt(0, schedule, cams.current.legs, cams.current.overview));
      m.once('idle', () => {
        setMap(m);
        continueRender(loading);
      });
    });
    // Studio runs this twice in dev and again on every hot reload: each run would add a WebGL map.
    return () => {
      live = false;
      m.remove();
      setMap(null);
    };
  }, [continueRender, legs, loading, schedule]);

  useEffect(() => {
    if (!map || !cams.current) return;
    const handle = delayRender(`Frame ${frame}`);
    for (const [code, a] of Object.entries(s.fills)) map.setFeatureState({source: 'visited', id: code}, {a});
    (map.getSource('lines') as GeoJSONSource).setData(s.lines);
    (map.getSource('stops') as GeoJSONSource).setData(s.stops);
    (map.getSource('vehicle') as GeoJSONSource).setData(turf.featureCollection(s.vehicle ? [s.vehicle] : []));
    map.jumpTo(cameraAt(frame, schedule, cams.current.legs, cams.current.overview));
    map.once('idle', () => continueRender(handle));
    map.triggerRepaint();
    // s is derived from frame.
  }, [continueRender, delayRender, frame, map]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <AbsoluteFill style={{backgroundColor: P.water, fontFamily: FONT}}>
      <div ref={ref} style={{position: 'absolute', width: 1080, height: 1920}} />
      <div style={{position: 'absolute', top: 0, left: 0, right: 0, height: 560, padding: '150px 90px 0',
        background: `linear-gradient(${P.water} 55%, ${P.water}00)`}}>
        <div style={{color: P.country, fontSize: 30, letterSpacing: '0.24em', fontWeight: 600}}>TRAVEL RECAP</div>
        <div style={{color: '#ffffff', fontSize: 170, fontWeight: 800, letterSpacing: '-0.04em', lineHeight: 1}}>
          {legs[0]?.date.slice(0, 4)}
        </div>
        {s.header && (
          <>
            <div style={{color: '#f1f2f4', fontSize: 44, fontWeight: 600, marginTop: 28, lineHeight: 1.2}}>{s.header.title}</div>
            <div style={{color: P.city, fontSize: 34, marginTop: 6}}>{s.header.dates}</div>
          </>
        )}
      </div>
      <div style={{position: 'absolute', bottom: 0, left: 0, right: 0, height: 640, padding: '0 90px 170px',
        display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
        background: `linear-gradient(${P.water}00, ${P.water} 40%)`}}>
        <div style={{display: 'flex', alignItems: 'flex-end', gap: 72}}>
          {[['COUNTRIES', String(s.countries.length)], ['KILOMETRES', Math.round(s.km).toLocaleString('en-US')], ['DAYS', String(Math.round(s.days))]].map(([k, v]) => (
            <div key={k}>
              <div style={{color: P.country, fontSize: 28, letterSpacing: '0.2em', fontWeight: 600}}>{k}</div>
              <div style={{color: '#ffffff', fontSize: 110, fontWeight: 700, fontVariantNumeric: 'tabular-nums', lineHeight: 1.05}}>{v}</div>
            </div>
          ))}
        </div>
        <div style={{display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 22, minHeight: 64}}>
          {s.countries.map((c) => (
            <span key={c.code} style={{fontSize: 56, lineHeight: 1, display: 'inline-block',
              transform: `scale(${spring({frame: frame - c.at, fps, config: {damping: 11}})})`}}>
              {flag(c.code)}
            </span>
          ))}
        </div>
      </div>
      <div style={{position: 'absolute', bottom: 70, left: 90, color: P.border, fontSize: 20}}>
        Map data © OpenStreetMap · Protomaps
      </div>
    </AbsoluteFill>
  );
};
