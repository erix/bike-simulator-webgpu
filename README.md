# Campolongo at golden hour (test)

A try-out of newer three.js techniques on the first 1.95 km of the Corvara climb. The training simulator in `../bike-simulator` is not changed by it.

Run `./run.command`, then open http://localhost:8766. Compare with the current look at http://localhost:8766/compare.html.

**Two lights.** Golden hour by default; the **Day light** button (or `?look=day`) gives an afternoon sun, blue sky and softer edges, after the Unreal version, with greyer rock and small trees on the far hills where the aerial photo shows forest (`js/daylight.js`, `js/fartrees.js`; its shadows are baked with `node build/pack.mjs day`).

You see the whole rider from behind, with the model and camera of the Unreal version; the **First person** button, C or `?view=eyes` gives the view over the handlebars.

Keys: space pauses, C changes view, H hides the panels, arrows jump 100 m, drag to look around.
Address options: `?s=1600` start point, `?still` paused, `?plain` no anti-aliasing or glow, `?taa` the old smoothing and motion blur, `?clear` the earlier cloudless sky, `?webgl` WebGL 2 instead of WebGPU, `?pr=1` lower resolution, `?exp=1.4` brighter.

## The full loop

The page rides all five legs (53.5 km), cut into 34 sections of 1.6 km. The next one is built in the background while you ride, and only one or two are in memory. `?s=` is metres round the loop; `?leg=valparola&s=500` is metres into a leg. 

The section data (about 450 MB) is not in the repo. You need macOS (the build uses `sips`), Node and Python 3, and the [old simulator](https://github.com/erix/bike-simulator) checked out beside this folder as `bike-simulator`. Build it (about 620 MB of downloads, kept in `raw/`) with `node build/loop-fetch.mjs` (from the Province of Bolzano) and then `node build/loop-pack.mjs <leg>` for each of campolongo, livinallongo, falzarego, valparola and labadia.

The province's 0.5 m heights cover only the first 3 km of Campolongo, the end of Valparola and La Villa to Corvara. Elsewhere in South Tyrol the ground is at 10 m; on the Veneto side it is coarser still, with drawn meadow where there is no aerial photo.

## The smart bike

**Connect bike** takes a Wahoo KICKR (or another bike that speaks Wahoo Direct Connect) over the home network, not Bluetooth, so it works in any browser. The page's server relays it (`bike.py`, macOS only: it finds the bike with `dns-sd`). The bike's power sets your speed, its cadence turns the legs, and it gets the road's gradient; it goes flat when you pause, and is let go if the page stops asking for 30 s. Close other apps that hold the bike first.

## Screenshots

![Sassongher above Corvara, seen from 1.2 km up the climb](screenshots/webgpu-sassongher.jpg)

### Old and new

Left: the [WebGL simulator](https://github.com/erix/bike-simulator), at its normal quality. Right: this WebGPU test in Day light. Same places on the climb out of Corvara.

| WebGL | WebGPU |
|---|---|
| ![WebGL at 200 m](screenshots/webgl-200m.jpg) | ![WebGPU at 200 m](screenshots/webgpu-200m.jpg) |
| ![WebGL at 700 m](screenshots/webgl-700m.jpg) | ![WebGPU at 700 m](screenshots/webgpu-700m.jpg) |
| ![WebGL at 1.2 km](screenshots/webgl-1200m.jpg) | ![WebGPU at 1.2 km](screenshots/webgpu-1200m.jpg) |
| ![WebGL at 1.6 km](screenshots/webgl-1600m.jpg) | ![WebGPU at 1.6 km](screenshots/webgpu-1600m.jpg) |

### Golden hour

![The same road at 700 m in the evening light](screenshots/webgpu-evening-700m.jpg)

## What is in it

- three.js 0.188 `WebGPURenderer`, all shading written in TSL.
- 0.5 m ground and surface heights from the Province of Bolzano: road profile, terrain, tree positions and heights, house heights.
- 0.25 m aerial photo beside the road.
- Baked once (`build/pack.mjs`): where ridges block the low sun, shadows of trees and roofs, open sky.
- Height-layered haze, AgX colour curve, 4x multisampling, glow.
- Tried and switched off: temporal anti-aliasing with motion blur (`?taa`). It made the forest flicker (0.06 to 0.2% of pixels in the upper half changing every frame on a still picture, against 0.005% now) and left ghost trees in the sky.
- A thinned Poly Haven fir beside the road. Further off, one card per tree that turns to face you, with colour and roundness drawn from that model at start-up (`js/impostor.js`); grass tufts.

## Frame time (Mac mini M4, built-in browser pane not on screen, 2160 x 1215, waiting for the GPU)

Corvara's main street (first 560 m): houses, pavements, lamps, fences and parked cars from the Unreal version's generators (`python3 build/corvara.py`, which reads that project and writes `assets/corvara/`, 68 MB), with balconies, flower boxes and shutter slats simplified. Looks of particular houses were noted there by eye from Mapillary street photos (CC BY-SA 4.0); no photo is used. In the village a frame takes 11 to 14 ms on the Mac.

Far mountains: true shapes and aerial photo around Corvara (see Limitations for the area); elsewhere forest, scree, layered rock and snow worked out in the shader, on a craggier mesh. Houses and the church come from the current simulator's builder (`js/buildings.js`): overhanging roofs, balconies, shutters, roof colours from the photo.

| Point | New | Current `?max` |
|---|---|---|
| 0.04 to 0.3 km (Corvara) | 11 to 14 ms | not measured |
| 0.8 km | 14.8 ms (at 0.7 km) | 26.9 ms |
| 1.2 km | 16.6 ms | 27.7 ms |
| 1.6 km | 13 to 18 ms | 24.0 ms |
| 1.9 km | 15.4 ms | 26.3 ms |

These are times per rendered frame, not an on-screen frame rate; the current simulator was timed through WebGL, the new one through WebGPU.

## Not photo-like yet

- Mountains: within about 5 km of Corvara (x -5.5 to 3.5 km, y -3 to 7.5 km) the shapes are the Province of Bolzano's 2.5 m ground model, thinned to 10 m and drawn at 20 m, with its aerial photo (`node build/mountains.mjs`, then `node build/pack.mjs`). Seen from below, the photo smears on cliffs, so rock there is coloured by rule. Outside that area, and past the province's border, shapes are 64 m data steepened in code.
- The clouds are part of the sky photo, so they stand still and cast no shadows.
- Distant trees are flat cards: their shading does not change as you pass, and they cast no shadows of their own beyond the baked ones.
- All spruces come from one young fir model in three shapes.
- Grass reads as small blobs and speckle close up; fine blades are barely visible.
- The aerial photo has its own midday shadows, which disagree with the evening sun; gravel areas look washed out.
- Houses are built from simple parts, not modelled one by one. Past Corvara, village streets have no pavements or parked cars. No lifts, traffic or other riders.
- Arms and handlebars are the old simple model.

## Not done

On the iPad (Bluefy) it ran in WebGPU at 60 fps, 2688 x 1767, in the one reading taken, before the change of smoothing. No bike connection: the demo rider only. Heights outside the fine data are shifted 2.3 m to meet it.

## Rebuilding

Downloads are kept in `raw/`. `node build/fetch.mjs`, `node build/mountains.mjs` (85 MB), `node build/pack.mjs`, `python3 build/corvara.py`, `node build/fir.mjs`, `node build/vendor.mjs`.
The HDR skies (`kloppenheim_06_puresky` with clouds, `qwantani_sunset_puresky` clear) and grass model were fetched once from Poly Haven into `raw/` and copied to `assets/`.

## Credits

Aerial photo © Autonomous Province of Bolzano, CC BY 4.0. Elevation: Province of Bolzano (terrain model listed CC0 on data.europa.eu; no separate entry found for the surface model). Map © OpenStreetMap contributors (ODbL). Sky, models and textures: Poly Haven (CC0). Older elevation: Terrain Tiles (EU-DEM, Copernicus). three.js: MIT.
