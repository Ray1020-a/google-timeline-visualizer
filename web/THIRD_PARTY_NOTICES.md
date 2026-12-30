# Third-party notices

Timeline Visualizer for the web uses Mediabunny 1.55.1 by Vanilagy and
contributors. Mediabunny is licensed under the Mozilla Public License 2.0.

- Source code: https://github.com/Vanilagy/mediabunny/tree/v1.55.1
- License: https://www.mozilla.org/MPL/2.0/

Timeline Visualizer does not modify Mediabunny source files. Vite includes the
needed Mediabunny modules in the generated browser JavaScript bundle.

MapLibre GL JS 6.23.1 is licensed under BSD-3-Clause. Its license and bundled
third-party notices (including `bidi-js` 1.1.0 and `zustand` 5.1.1 under MIT)
are included in `public/third-party-notices.txt`.

- Source code: https://github.com/maplibre/maplibre-gl-js/tree/v6.23.1
- CARTO Positron basemap and linked CARTO logo: https://carto.com/brand/
- Map data: https://www.openstreetmap.org/copyright

## Recap page (`/recap/`)

- Basemap: OpenFreeMap (https://openfreemap.org/), OpenMapTiles schema
  (https://openmaptiles.org/), data (c) OpenStreetMap contributors (ODbL).
  The credit is burned into every frame.
- `public/recap/places.json` is derived from GeoNames cities15000
  (https://www.geonames.org/, CC BY 4.0; filtered, merged and renamed), Wikidata
  labels (CC0), and taiwan-atlas township boundaries (MIT). Conversion to
  Traditional Chinese at build time uses opencc-js (MIT and Apache-2.0).
- `public/recap/audio/*.m4a`: original soundtracks. Sources are listed in
  `scripts/recap/score/README.md`. They are for use as finished music in recap
  videos and are not offered as loops, samples or a music library.
