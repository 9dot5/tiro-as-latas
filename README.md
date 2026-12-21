# Tiro às Latas

A fairground shooting-gallery game for the browser: knock tin cans off the shelves with a baseball bat or a
bolt-action sniper rifle before the 30-second round runs out.

**Play it:** https://9dot5.github.io/tiro-as-latas/

![The booth: a normal can, an armoured can, a golden can and a hostage can](docs/booth.png)

Plain HTML, SVG, CSS and JavaScript. No framework, no build step, no dependencies. It runs from `file://`
too: download the folder and open `index.html`.

## How to play
- **START** (or Enter). A round lasts 30 s.
- **1** / **2** or the mouse wheel switches between BAT and AWP. **M** turns the sound on or off.
- **CHANGE FACE**: any image from your disk becomes the face of every target.
- `?name=ZE` changes the sign to `TIRO AO ZE`. You can also change it on the result card, and the game
  remembers it.
- `?seed=123` repeats the same sequence of targets.

| | BAT | AWP |
|---|---|---|
| Cooldown | none (each throw flies ~0.2–0.3 s) | 0.7 s (bolt action) |
| Hit box | wide | exact |
| Points | ×1 | ×3 top shelf, ×2 middle shelf; +50 for a headshot on the top of the can |
| Armour (helmet) | 2 hits | 1 shot |
| Extra | — | goes through cans in a line (COLLATERAL, +200); pops balloons |

**Targets**

| Target | Points | What it does |
|---|---|---|
| Normal can | 100 | — |
| Armoured can | 150 | Wears a helmet. |
| Golden can | 250 | Slides along a shelf. Gives +2 s or double points for 5 s. |
| Hostage can | — | Do not hit it: you lose 3 s and the combo resets. |

**Bonus balloons** rise from below. An AWP shot gives +3 s or 4 s of slow motion. A miss resets the combo.

**Combo:** ×2 from 5 hits in a row, ×3 from 10 and **FEVER** (×4) from 15. In FEVER the Ferris wheel spins
fast and the sign lights change. The last 10 s are **OVERTIME**: the lights blink red and the clock ticks.

At the end, a **result card** shows a rank, the score, accuracy, longest streak and favourite weapon.
**DESCARREGAR PNG** saves it as an image. **COPIAR** copies it to the clipboard; if the browser refuses, it
downloads it instead.

![Result card](docs/card.png)

## Engineering notes
- **The rules are separate from the drawing.** `gameState.js` has no DOM. It advances on `update(dt)` and
  emits events that the renderer and the audio consume.
  - It is deterministic for a seed (mulberry32), so a round can be replayed and unit-tested.
  - Hit-stop and slow motion are time scales inside the state, not tricks in the renderer.
- **Every sound is synthesised** with the Web Audio API, through oscillators, filtered noise and a
  compressor. There are no audio files.
- **Effects work with any image.** Squash and stretch, the dizzy stars and screen shake act on the target's
  group, so they work the same with an uploaded face.
- **The result card is drawn on a canvas.** The default can is an inline SVG data URL, so the PNG export
  works even from `file://`.
- **Rank thresholds are calibrated** with simulated players of different skill (`tests/calibrate.js`).

| File | Role |
|---|---|
| `js/gameState.js` | Rules, spawning, combo, scoring, events. |
| `js/renderer.js` | SVG targets, effects, HUD. |
| `js/audio.js` | Procedural sound effects; mute. |
| `js/storage.js` | `localStorage`: best score, games played, settings. |
| `js/card.js` | Result card on a canvas; PNG download and copy. |
| `js/can.js` | The default can (SVG) and the sign title. |
| `js/main.js` | Input, frame loop, wiring. `window.TAN.game` is the live game. |

## Tests
- `node tests/gameState.test.js` checks the rules (20 tests, no browser).
- `node tests/calibrate.js` runs the simulated players used to set the rank thresholds.
- `PLAYWRIGHT_CORE=<path to playwright-core> node tests/browser-smoke.js [url]` plays a full round in Edge
  with real mouse clicks. It checks the card, the download, the copy, `?name=`, and that the console stays
  free of errors.

## Author
Rui Silva ([@9dot5](https://github.com/9dot5)), built with Claude Code as a pair programmer.
