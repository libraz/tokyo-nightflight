# ![Tokyo Night Flight — 東京夜間飛行](docs/images/tokyo-night-flight.jpg)

[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Data license](https://img.shields.io/badge/data-ODbL--1.0-blue)](public/data/LICENSE.txt)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-blue?logo=typescript)](https://www.typescriptlang.org/)
[![three.js](https://img.shields.io/badge/three.js-r187-black?logo=three.js)](https://threejs.org/)
[![Demo](https://img.shields.io/badge/demo-tokyo--nightflight.libraz.net-2563eb)](https://tokyo-nightflight.libraz.net/)

Tokyo Night Flight flies a camera over central Tokyo at night, in your browser. It is a static three.js page. The buildings are the real ones, from Japan's PLATEAU open 3D city model, and the route loops from Odaiba past Tokyo Tower, Shibuya, Shinjuku, the Imperial Palace and Tokyo Skytree.

[Live demo](https://tokyo-nightflight.libraz.net/)

> An experiment, built as a trial of Astra 6.3.

## What it does

- LOD2 buildings for the 23 special wards, re-shaded with procedural lit windows and red obstruction lights on the tall ones.
- Lamp-lit roads, traffic, track, station platforms and trains, drawn from OpenStreetMap geometry.
- The bay and rivers reflect the scene, and waves stretch each light into a vertical streak.
- An open steel-frame Tokyo Tower, Tokyo Skytree's lighting themes, and Rainbow Bridge.
- One sun altitude drives all lighting. By day the ground is aerial photography.
- Cloud, cirrus, moon and stars, with bloom and tone mapping on top.

## Screenshots

<p align="center">
  <a href="docs/images/rainbow-bridge.jpg"><img src="docs/images/rainbow-bridge.jpg" width="49%" alt="Moonlight over Rainbow Bridge and Tokyo Bay"></a>
  <a href="docs/images/tokyo-skytree.jpg"><img src="docs/images/tokyo-skytree.jpg" width="49%" alt="Tokyo Skytree illuminated in blue above the city"></a>
  <br>
  <a href="docs/images/shinjuku.jpg"><img src="docs/images/shinjuku.jpg" width="49%" alt="The high-rises of Shinjuku at night"></a>
  <a href="docs/images/tokyo-tower-day.jpg"><img src="docs/images/tokyo-tower-day.jpg" width="49%" alt="Tokyo Tower and Shiba Park in daylight"></a>
</p>

## Getting started

The [demo](https://tokyo-nightflight.libraz.net/) needs nothing installed. To run it locally, Node 24 and Yarn 4 are pinned in `mise.toml`.

```sh
yarn install
yarn dev        # http://localhost:5173
yarn build      # static site in dist/
yarn data       # regenerate public/data/ from OpenStreetMap tiles
yarn tiles      # mirror the PLATEAU tiles to storage of your own
```

`yarn data` is only needed to change the area or pick up newer map data. The generated files are committed, because the street-level rendering is tuned against that snapshot.

The page does not load buildings from PLATEAU directly. `yarn tiles` downloads the tilesets once, scales their textures down to the size the page draws them at, gzips them, and uploads the result with rclone; `src/datasets.ts` points at that copy. Run it only to host a copy of your own, and see the header of `scripts/mirror-tiles.ts` for the steps.

| Input        | Action                |
| ------------ | --------------------- |
| Drag         | Look around           |
| Double-click | Reset the view        |
| Wheel        | Change speed          |
| Space        | Pause                 |
| T            | Switch day and night  |
| H            | Hide or show the text |

The menu button in the corner lists these controls and the data credits, and switches language. Text is English or Japanese, following the browser; `?lang=ja` or `?lang=en` in the URL picks one.

## Data and credits

| What                      | Source                                                                                                                                                                                  | Terms                                                                                                             |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Buildings, bridges        | [PLATEAU](https://www.mlit.go.jp/plateau/), Ministry of Land, Infrastructure, Transport and Tourism                                                                                     | PLATEAU site policy (CC BY 4.0 compatible). Modified: textures scaled down, re-shaded here. Served from a mirror. |
| Roads, rail, water, parks | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, via [OpenFreeMap](https://openfreemap.org) tiles in the © [OpenMapTiles](https://www.openmaptiles.org/) schema | ODbL 1.0. Stored in `public/data/`.                                                                               |
| Aerial photographs        | [GSI Tiles](https://maps.gsi.go.jp/development/ichiran.html), Geospatial Information Authority of Japan                                                                                 | GSI terms, attribution required. Loaded at run time.                                                              |

Bundled software is listed in [`public/THIRD-PARTY-NOTICES.txt`](public/THIRD-PARTY-NOTICES.txt).

This project is not affiliated with the operators of Tokyo Tower or Tokyo Skytree. Their names are used only to label the places on the route.

## License

[MIT](LICENSE) for the source code. The files in `public/data/` are derived from OpenStreetMap and are under the [ODbL 1.0](public/data/LICENSE.txt) instead.
