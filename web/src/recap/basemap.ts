import { Map as LibreMap, setWorkerCount, setWorkerUrl } from 'maplibre-gl';
import type { LayerSpecification, StyleSpecification, VectorTileSource } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import type { CameraPose } from './journey';

setWorkerUrl(workerUrl);

/** Phones end a page that uses much memory, without a word, so everything that holds on to it is kept small there. */
export const onPhone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 1024;
if (onPhone) setWorkerCount(1);
/** Tiles kept after they leave the frame. Hundreds of them cost over a gigabyte. */
const LEAN_TILES = 20;
const PREVIEW_TILES = 200;

export const MAP_CREDIT = '© OpenStreetMap contributors · OpenMapTiles · OpenFreeMap';
const TILE_SOURCE = 'https://tiles.openfreemap.org/planet';
/** Every output size shares one layout size, so a preview shows the same map detail as the export. */
const LAYOUT_SHORT_EDGE = 720;

export interface MapPalette {
  land: string; water: string; green?: string; urban?: string; ice?: string; road: string; minorRoad?: string; rail?: string;
  border: string; region?: string; coast?: string; building?: string; roadScale?: number;
}

function buildStyle(p: MapPalette): StyleSpecification {
  const source = 'map';
  const k = p.roadScale ?? 1;
  const width = (low: number, high: number) => (
    ['interpolate', ['exponential', 1.5], ['zoom'], 6, low * k, 14, high * k] as unknown as number
  );
  const roads = (classes: string[]) => ['match', ['get', 'class'], classes, true, false] as never;
  const layers: (LayerSpecification | false)[] = [
    { id: 'land', type: 'background', paint: { 'background-color': p.land } },
    !!p.green && { id: 'green', type: 'fill', source, 'source-layer': 'landcover', filter: ['match', ['get', 'class'], ['wood', 'grass'], true, false], paint: { 'fill-color': p.green, 'fill-opacity': 0.75, 'fill-antialias': false } },
    { id: 'ice', type: 'fill', source, 'source-layer': 'landcover', filter: ['==', ['get', 'class'], 'ice'], paint: { 'fill-color': p.ice ?? p.land, 'fill-antialias': false } },
    !!p.urban && { id: 'urban', type: 'fill', source, 'source-layer': 'landuse', filter: ['match', ['get', 'class'], ['residential', 'commercial', 'industrial', 'retail'], true, false], paint: { 'fill-color': p.urban, 'fill-opacity': 0.7, 'fill-antialias': false } },
    { id: 'water', type: 'fill', source, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': p.water } },
    !!p.coast && { id: 'coast', type: 'line', source, 'source-layer': 'water', minzoom: 3, filter: ['match', ['get', 'class'], ['ocean', 'lake'], true, false], paint: { 'line-color': p.coast, 'line-width': 1.4, 'line-opacity': ['step', ['zoom'], 0, 3.2, 1] } },
    { id: 'river', type: 'line', source, 'source-layer': 'waterway', filter: ['==', ['get', 'class'], 'river'], paint: { 'line-color': p.coast ?? p.water, 'line-width': width(0.4, 3) } },
    !!p.building && { id: 'building', type: 'fill', source, 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': p.building } },
    !!p.minorRoad && { id: 'minor', type: 'line', source, 'source-layer': 'transportation', minzoom: 11, filter: roads(['secondary', 'tertiary', 'minor']), paint: { 'line-color': p.minorRoad, 'line-width': width(0.15, 2) } },
    { id: 'road', type: 'line', source, 'source-layer': 'transportation', minzoom: 5, filter: roads(['motorway', 'trunk', 'primary']), layout: { 'line-join': 'round' }, paint: { 'line-color': p.road, 'line-width': width(0.45, 4.2) } },
    !!p.rail && { id: 'rail', type: 'line', source, 'source-layer': 'transportation', minzoom: 8, filter: roads(['rail']), paint: { 'line-color': p.rail, 'line-width': width(0.3, 1.6), 'line-dasharray': [4, 2] } },
    !!p.region && { id: 'region', type: 'line', source, 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 4], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': p.region, 'line-width': 0.9, 'line-dasharray': [3, 2] } },
    { id: 'border', type: 'line', source, 'source-layer': 'boundary', filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]], paint: { 'line-color': p.border, 'line-width': 1.3 } },
  ];
  return { version: 8, sources: { [source]: { type: 'vector', url: TILE_SOURCE } }, layers: layers.filter((l): l is LayerSpecification => l !== false) };
}

export class MapUnavailableError extends Error {}

/** Browsers slow the timers of a tab in the background to one a second or worse. A worker's keep time. */
let ticker: Worker | null | undefined;
let waiting: (() => void)[] = [];
function pause(ms: number): Promise<void> {
  if (ticker === undefined) {
    try {
      ticker = new Worker(URL.createObjectURL(new Blob(['onmessage=(e)=>setTimeout(()=>postMessage(0),e.data)'], { type: 'text/javascript' })));
      ticker.onmessage = () => { const ready = waiting; waiting = []; ready.forEach((done) => done()); };
      ticker.onerror = () => { ticker = null; const ready = waiting; waiting = []; ready.forEach((done) => done()); };
    } catch { ticker = null; }
  }
  return new Promise((done) => { if (ticker) { waiting.push(done); ticker.postMessage(ms); } else setTimeout(done, ms); });
}
/** How long one frame waits for its tiles, how long once the server is known to be stuck, and how much of that a film can bear. */
const TILE_WAIT_MS = 12_000;
const STUCK_WAIT_MS = 400;
const STUCK_TOTAL_MS = 30_000;
const HURRIED_WAIT_MS = 15;
const SOURCE_WAIT_MS = 15_000;
const SOURCE_TRIES = 3;

/** One off-screen map, repainted on demand for whichever moment is being drawn. */
export class Basemap {
  private readonly map: LibreMap;
  private readonly container = document.createElement('div');
  private readonly shortEdge: number;
  private lastError = '';
  private stuck = false;
  private stuckFor = 0;

  constructor(palette: MapPalette, width: number, height: number, pose: CameraPose, lean = onPhone) {
    const ratio = Math.min(width, height) / LAYOUT_SHORT_EDGE;
    this.shortEdge = LAYOUT_SHORT_EDGE;
    this.container.setAttribute('aria-hidden', 'true');
    Object.assign(this.container.style, {
      position: 'fixed', left: '-10000px', top: '0', width: `${width / ratio}px`, height: `${height / ratio}px`,
    });
    document.body.append(this.container);
    this.map = new LibreMap({
      container: this.container, style: buildStyle(palette), interactive: false, attributionControl: false,
      ...this.view(pose), minZoom: -2, maxZoom: 18, pixelRatio: ratio, maxCanvasSize: [width, height],
      transformConstrain: (center, zoom) => ({ center, zoom }),
      fadeDuration: 0, renderWorldCopies: true, maxTileCacheSize: lean ? LEAN_TILES : PREVIEW_TILES,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
    });
    this.map.on('error', (event) => { this.lastError = event.error?.message ?? 'map error'; });
  }

  private view(pose: CameraPose): { center: [number, number]; zoom: number } {
    return {
      center: [pose.x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * pose.y))) * 180) / Math.PI],
      zoom: Math.log2(this.shortEdge / (512 * pose.span)),
    };
  }

  /** Paints immediately with whatever has loaded. Used by the live preview. */
  paint(pose: CameraPose): HTMLCanvasElement {
    this.map.jumpTo(this.view(pose));
    if (this.map.isStyleLoaded() !== undefined) this.map.redraw();
    return this.map.getCanvas();
  }

  /**
   * Paints once every visible tile has arrived. Used by the export. A tile that never comes must not cost
   * the whole film, so after a while the frame is drawn with the coarser map already loaded there.
   */
  async paintComplete(pose: CameraPose, signal?: AbortSignal): Promise<HTMLCanvasElement> {
    let started = performance.now();
    let tries = 1;
    this.lastError = '';
    this.map.jumpTo(this.view(pose));
    for (;;) {
      signal?.throwIfAborted();
      this.map.redraw();
      const source = this.map.getSource<VectorTileSource>('map');
      // A source that failed to load also counts as loaded, and would leave the film without a map.
      if (source?.vectorLayerIds && this.map.isStyleLoaded() && this.map.isSourceLoaded('map') && this.map.areTilesLoaded()) { this.stuck = false; break; }
      const waited = performance.now() - started;
      if (source?.vectorLayerIds) {
        const patience = !this.stuck ? TILE_WAIT_MS : this.stuckFor < STUCK_TOTAL_MS ? STUCK_WAIT_MS : HURRIED_WAIT_MS;
        if (waited > patience) { this.stuck = true; this.stuckFor += waited; break; }
      } else if (waited > (this.lastError ? 3_000 : SOURCE_WAIT_MS)) {
        // Without the source's own description there is no map at all. Ask again before giving up.
        if (tries >= SOURCE_TRIES) throw new MapUnavailableError(this.lastError);
        tries += 1;
        started = performance.now();
        this.lastError = '';
        source?.setUrl(TILE_SOURCE);
      }
      await pause(4);
    }
    this.map.redraw();
    return this.map.getCanvas();
  }

  dispose(): void {
    this.map.remove();
    this.container.remove();
  }
}
