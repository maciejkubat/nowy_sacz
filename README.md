# Nowy Sącz — a winter evening at a Polish railway station

An interactive 16:9 3D scene built with [Three.js](https://threejs.org/) (r170). You can walk around a snowy Polish railway station at dusk, watch an EN57 electric multiple unit arrive and depart, buy things from vending machines, and listen to fully synthesized sound and music.

Every texture, sound and note of music is generated procedurally at runtime. The project has no image, model or audio files.

## Running

The page uses ES modules, so it has to be served over HTTP rather than opened as a file.

```sh
npm install          # only needed if node_modules/ is missing
python -m http.server 8123
```

Then open <http://localhost:8123> and click the start card. Any static file server works in place of Python. Once `node_modules/three` is installed, no internet connection is needed.

A modern desktop browser with WebGL 2 is required. Chrome or Edge is recommended.

## Controls

| Key | Action |
|---|---|
| W A S D / arrows | Walk |
| Mouse | Look around (pointer lock) |
| Shift | Run |
| Space | Jump |
| E | Use the vending machine you are facing |
| T | Summon the train |
| C | Toggle the cinematic camera |
| M | Toggle music |
| V | Toggle spoken announcements |
| H | Hide or show the HUD |
| Q | Cycle render quality |
| Esc | Pause and release the mouse |

## What's in the scene

**Station**
- A brick station building with side wings, a clock tower that shows the real local time, and an illuminated "NOWY SĄCZ" name.
- A cast-iron platform canopy with a wooden ceiling, fretwork valance, pendant lamps, icicles and a Christmas garland.
- A side platform and an island platform with tactile strips, ramps, benches, bins, shelters, posters and platform clocks.
- Two LED departure boards that follow the train's real state.
- Three tracks with sleepers, rail clips, a buffer stop and a level crossing.
- Catenary masts and wires, plus entry and exit signals that change aspect.
- Freight coal wagons, a RUCH newspaper kiosk, a Christmas tree and a graffiti-covered concrete fence.

**Surroundings**
- Snow-covered terrain with sparkle, falling snow that stays out of covered areas, and thousands of instanced spruces.
- A village with lit windows and smoking chimneys, distant town lights and a mountain ring.
- A procedural sky with twilight gradient, stars, clouds and the moon.

**Train**
- A three-car EN57 in regional livery, with an interior, seats, seated passengers and lit windows that cast light onto the platform.
- It brakes into the station, opens sliding doors, waits with announcements and door warnings, then departs. Wheels turn, the pantograph sparks, and the headlights have lens flares.

**People**
- A crowd of passengers who wait on the platforms, board and alight through the doors, and walk off toward the building or the crossing. Their breath shows in the cold air.

**Vending machines**
- A drinks machine, a snack machine with turning spirals, a coffee machine with pouring and steam, and a ticket machine with an on-screen ticket and printing slot.
- Each purchase is animated and deducted from a 50 zł card balance shown in the HUD.

## Audio

All sound is synthesized with the Web Audio API and spatialized with HRTF panning.

- **Ambience:** wind gusts, distant town rumble, vending machine hum, tower bells on the quarter hour, crows and a far-off freight horn.
- **Train:** rolling rumble, rail-joint clacks, motor whine, brake squeal, the EN57 compressor, horn, door hiss and thud, and pantograph sparks.
- **Footsteps** that change with the surface: concrete, snow, wood, metal or ballast.
- **Announcements:** the classic three-note station gong, followed by Polish speech through `speechSynthesis` with Polish and English subtitles. Music ducks under announcements.
- **Music:** an original E-minor piano piece in the spirit of Chopin's Prelude Op. 28 No. 4, with a soft pad and celesta.

Spoken announcements need a Polish voice installed in the browser or operating system. Without one, the gong and subtitles still play.

## Rendering

- ACES tone mapping and exponential fog.
- A post-processing chain of render, sanitize, bloom, output and a vignette-and-grain grade, using a half-float multisampled target.
- A moonlight shadow map that follows the camera.
- A pool of point lights assigned to the nearest lamps, with distance fade.
- Static geometry merged per material, and instancing for repeated objects.

## Project structure

```
index.html        Page layout, 16:9 letterboxed stage, loading screen, start card, HUD, import map
src/main.js       Renderer, lighting, post-processing, cinematic camera, input, modes and main loop
src/util.js       Math helpers, noise, geometry batcher, collider registry, layout constants
src/textures.js   All procedural canvas textures, signs, departure board and train liveries
src/world.js      Sky, terrain, mountains, forest, village, town lights, snowfall and smoke
src/station.js    Tracks, platforms, building, canopies, lamps, signals, catenary and props
src/train.js      EN57 train model, doors, interior, lights and arrival/departure state machine
src/vending.js    Vending machines, products, purchase logic and animations
src/npc.js        Passenger crowd behaviour
src/player.js     First-person controller with collisions, jumping, footsteps and head bob
src/audio.js      Audio engine, sound effects, announcements and the music generator
```

## Debug options

- `?shot` in the URL hides the start card and sets `window.__ready` for automated screenshots.
- `window.__dbg` exposes the scene, camera, train, player, audio and other objects, plus `setMode()` and `startAudio()`.
- `window.__timeScale` speeds up or slows down simulation time.
- `window.__direct = true` renders without post-processing.

## Notes

- The passengers are simple low-poly figures.
- The station is inspired by Nowy Sącz but is not an accurate reconstruction.
