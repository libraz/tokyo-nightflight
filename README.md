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
- On 12 commuter rail sections, trains wear line-specific stripes and pause at mapped stops for about 15 seconds.
- On eight mapped sections of the Tokaido and Tohoku Shinkansen, streamlined trains run at different speeds. At Tokyo and Shinagawa, they stop for about 20 seconds where the full train fits on the mapped track. Speeds, stop times and train lengths are illustrative.
- The bay and rivers reflect the scene, and waves stretch each light into a vertical streak.
- An open steel-frame Tokyo Tower, Tokyo Skytree's lighting themes, and Rainbow Bridge in seasonal white floodlights with a short rainbow show.
- Tokyo Skytree follows a three-minute animation based on the [official lighting designs](https://www.tokyo-skytree.jp/about/design/lighting/). The demo rotates full themes daily in Japan time, including overnight, and approximates the sunset show by month. Use `?skytree=auto` to follow the quieter birthstone display from midnight to 06:00 JST. Special events are omitted.
  Append `?at=0.605&paused&skytree=iki` to the page URL to hold the camera while the lights move. Replace `iki` with `miyabi`, `nobori`, `opening` or `late` to preview the other shows.
- Ordinary building facades range from white and beige to brown, dark and metal panel. They weather toward the ground and darken at their foot and along narrow streets.
- Street lamps and signs light the lower floors beside them, and glazing reflects the lit windows across the street.
- A low haze thickens with distance and takes on the colour of the city lights beneath it.
- One sun altitude drives all lighting. Daylight, with aerial photography on the ground, is on the menu's Flight tab.
- Cloud, cirrus, moon and stars, with bloom and tone mapping on top.

## Screenshots

<p align="center">
  <a href="docs/images/rainbow-bridge.jpg"><img src="docs/images/rainbow-bridge.jpg" width="49%" alt="Rainbow Bridge lit in rainbow colours under the moon over Tokyo Bay"></a>
  <a href="docs/images/tokyo-skytree.jpg"><img src="docs/images/tokyo-skytree.jpg" width="49%" alt="Tokyo Skytree lit in gold above the Sumida River"></a>
  <br>
  <a href="docs/images/shinjuku.jpg"><img src="docs/images/shinjuku.jpg" width="49%" alt="The high-rises of Shinjuku and the dark gardens of Shinjuku Gyoen at night"></a>
  <a href="docs/images/wireframe.jpg"><img src="docs/images/wireframe.jpg" width="49%" alt="Rainbow Bridge and the waterfront in the wireframe view"></a>
</p>

## Getting started

The [demo](https://tokyo-nightflight.libraz.net/) needs nothing installed. To run it locally, Node 24 and Yarn 4 are pinned in `mise.toml`.

```sh
yarn install
yarn dev        # http://localhost:5173
yarn build      # static site in dist/
yarn data       # regenerate roads, water and parks from OpenStreetMap
node scripts/park-relief.ts  # regenerate park shading from GSI elevation tiles
yarn tiles      # mirror the PLATEAU tiles to storage of your own
yarn test       # unit tests
yarn capture --matrix quick --label <name>  # screenshots and frame times in headed Chrome
```

`yarn capture` writes to `backup/captures/<name>/`; add `--against <other>` to compare frame times with an earlier run. Frame times drift between runs on the same machine, so compare runs taken back to back.

`yarn data` is only needed to change the area or pick up newer map data. The generated files are committed, because the street-level rendering is tuned against that snapshot.

The page does not load buildings from PLATEAU directly. `yarn tiles` downloads the tilesets once, repacks them into what the page needs (geometry re-encoded with shared vertices, textures scaled down to the size they are drawn at, attributes the page never reads dropped), gzips them, and uploads the result with rclone; `src/datasets.ts` points at that copy. Run it only to host a copy of your own, and see the header of `scripts/mirror-tiles.ts` for the steps.

The page opens on a start screen with a short description and a few notes, which differ between phones and computers; nothing heavy loads until you press Take off. The card then becomes a take-off themed loading screen and cuts to the flight once the city is ready.

| Input                | Action                     |
| -------------------- | -------------------------- |
| Drag                 | Look around                |
| Double-click         | Reset the view             |
| Wheel / pinch        | Change speed               |
| Space / pause button | Pause                      |
| T                    | Switch day and night       |
| H                    | Hide or show the text      |
| W                    | Toggle wireframe rendering |
| P                    | Toggle photo textures      |

Altitude and ground speed show in the upper left, and the name of the district ahead appears in the lower left.

The menu has Flight, Controls and About tabs; phones and tablets skip Controls. Flight shows the current speed in km/h, with − and + buttons and a slider, and has switches for the day view, the wireframe view and photo textures.

On phones and tablets the view stays facing along the route, so the buildings ahead can load before they come into view, and the page renders fewer pixels, keeps a smaller tile cache, and caps the speed at about 360 km/h so loading keeps up. Add `?quality=low` or `?quality=high` to the URL to override the rendering tier the device picks.

Wards with photo textures are drawn with procedural facades by default, leaving the tile cache to the buildings. The photo textures switch in the menu turns them on, as does `?photos=on` in the URL.

Use the BGM button in the lower right to play or pause “Midnight Metropolis” on a loop. Music starts with the Take off press and is on by default. The track was generated with Suno and normalized to −23 LUFS with libsonare.

Controls lists these inputs. About links to the source code, lists the data credits and switches language. The start screen and the menu's GitHub button also link to this repository. Text is English or Japanese, following the browser; `?lang=ja` or `?lang=en` in the URL picks one.

## Data and credits

| What                      | Source                                                                                                                                                                                  | Terms                                                                                                              |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Buildings, bridges        | [PLATEAU](https://www.mlit.go.jp/plateau/), Ministry of Land, Infrastructure, Transport and Tourism                                                                                     | PLATEAU site policy (CC BY 4.0 compatible). Modified: repacked for delivery, re-shaded here. Served from a mirror. |
| Roads, rail, water, parks | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, via [OpenFreeMap](https://openfreemap.org) tiles in the © [OpenMapTiles](https://www.openmaptiles.org/) schema | ODbL 1.0. Stored in `public/data/`.                                                                                |
| Railway track and stops   | © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, via [BBBike’s Tokyo extract](https://download.bbbike.org/osm/bbbike/Tokyo/)                                    | ODbL 1.0. Track tables in `src/shinkansen.ts` and `src/ground/local-runs.ts`.                                      |
| Park shading              | Processed [GSI elevation tiles](https://maps.gsi.go.jp/development/ichiran.html#dem), Geospatial Information Authority of Japan                                                         | Stored in `public/data/park-relief.json`.                                                                          |
| Aerial photographs        | [GSI Tiles](https://maps.gsi.go.jp/development/ichiran.html), Geospatial Information Authority of Japan                                                                                 | GSI terms, attribution required. Loaded at run time; also the reference for the National Diet grounds.             |

Bundled software is listed in [`public/THIRD-PARTY-NOTICES.txt`](public/THIRD-PARTY-NOTICES.txt).

This project is not affiliated with the operators of Tokyo Tower or Tokyo Skytree. Their names are used only to label the places on the route.

## License

[MIT](LICENSE) for the source code. `public/data/ground.json` and `public/data/parks.json` are derived from OpenStreetMap and are under the [ODbL 1.0](public/data/LICENSE.txt) instead.
