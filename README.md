# Tiro às Latas

A shooting gallery at a Christmas fair, for the browser: knock tin cans off the shelves with a baseball bat or a
bolt-action sniper rifle before the 30-second round runs out.

**Play it:** https://9dot5.github.io/tiro-as-latas/ · **Watch the bot play:** https://9dot5.github.io/tiro-as-latas/?bot=1

![The booth: a normal can, an armoured can, a golden can and a hostage can](docs/booth.png)

It can be installed from the browser menu, and it plays without internet after the first visit.

Plain HTML, SVG, CSS and JavaScript. No framework, no build step, no dependencies. It runs from `file://`
too: download the folder and open `index.html`.

## How to play
- **START** (or Enter). A round lasts 30 s.
- **1** / **2** or the mouse wheel switches between BAT and AWP.
- **BOT** (or **B**) starts a demo player. A click on the booth takes over from it. Its rounds do not count as records.
- **MÚSICA** (or **N**) turns the Christmas music on or off, and **+ MP3** plays your own files instead. They are
  not sent anywhere, and they are not kept after you close the page. **M** turns the sound effects on or off.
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

## Accessibility
- **The whole game works with the keyboard.** The arrows choose a target, **F** or **Space** fires, and Tab reaches
  every button.
- **Screen readers** hear the chosen target, the penalties, the last 10 seconds and the result.
- **Reduced motion** (a system setting) stops the snow, the lights, the screen shake and the flashes.
- Opening a panel pauses the round.

## Any screen size
<img src="docs/phone.png" alt="The game on a phone held upright" width="260">

- The buttons and panels use [Bootstrap](https://getbootstrap.com) (MIT), served from this repo. CSS places them around
  the booth: on both sides when the screen is wide, above and below it when it is tall.
- `js/layout.js` moves the drawn scene so that the booth and the boards land on the boxes CSS left for them. The rules
  keep their own coordinates, so a round is the same on every screen.
- Tested from 320×568 to 3840×2160, in both orientations, with every button at least 38 px high.

## Sign-in and privacy
The game asks for no name, email or account, and there is no server. The player chooses:

- **Temporary session.** The data is encrypted with AES-256-GCM in `sessionStorage`, under a random key that scripts
  cannot export. It ends when the tab closes or after 30 minutes without use.
- **Private credential.** An anonymous passkey (WebAuthn) created on the player's device under a random name. The page
  checks the signature, challenge, origin, user verification and counter. The records are encrypted with a key derived
  from that passkey (PRF extension), and the key stays in memory only.

**Game keys.** SESSÃO can give the player a key of about 50 characters, also as a QR code. It opens the same game (records,
name and settings) later or on another device. There is no server, so the key is the save itself: it is a snapshot, it is
not encrypted, and whoever has it can open it. It holds no personal data beyond the name on the sign.

A Content Security Policy blocks every web request from the page to other sites. The only connection it can open is the
duel below, and only when the player starts one.

## Duel between two devices
Two devices on the same Wi-Fi play the same round, each seeing the other's score live. There is no server in the middle.

1. One device presses DUELO and shows a QR code. The other opens it with its camera app.
2. The second device shows an answer code, which the first one reads with its camera. The links can also be copied and pasted.
3. When both press Pronto, the round starts on both.

- The game uses a WebRTC data channel, encrypted from device to device. Each code carries the fingerprint of a one-time
  certificate, so nobody in between can take the other's place without changing the codes.
- The codes contain the device's local network address (browsers often hide it behind a random name), so share them only
  with the opponent.
- No STUN or TURN server is used: both devices must be on the same network. Some public Wi-Fi networks block devices
  from reaching each other.
- There is no referee. Each device reports its own score, so a modified game could cheat. Both rounds start from the same
  seed, but the targets drift apart as the players hit different things.

**Limits.** This protects the player's own data in their browser. It does not control who can open the game: the code
is public and the check runs in the page. Accounts that a site can trust, such as Google sign-in, need a server to
verify them; that is a later step. Every site under `9dot5.github.io` shares one browser origin.

## Engineering notes
- **The rules are separate from the drawing.** `gameState.js` has no DOM. It advances on `update(dt)` and
  emits events that the renderer and the audio consume.
  - It is deterministic for a seed (mulberry32), so a round can be replayed and unit-tested.
  - Hit-stop and slow motion are time scales inside the state, not tricks in the renderer.
- **Every sound is synthesised** with the Web Audio API, through oscillators, filtered noise and a
  compressor. The music is synthesised too, so there are no audio files.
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
| `js/storage.js` | Best score, games played and settings, kept through the vault. |
| `js/card.js` | Result card on a canvas; PNG download and copy. |
| `js/can.js` | The default can (SVG) and the sign title. |
| `js/bot.js` | The demo player's decisions, from the game state only. |
| `js/music.js` | Christmas tunes on a small synth (public-domain melodies), and uploaded songs. |
| `js/vault.js` | Anonymous sign-in and encryption. |
| `js/duel.js` | Direct connection between two devices, its compact codes, and the checks on the rival's messages. |
| `js/duel-ui.js` | The duel panel, the camera, and the flow of a duel. |
| `js/qr.js` | QR code encoder. |
| `js/vendor/jsQR.js` | QR reader, from [cozmo/jsQR](https://github.com/cozmo/jsQR) (Apache-2.0), loaded only when the browser has none of its own. |
| `js/layout.js` | Fits the scene to the screen. |
| `js/savekey.js` | Game keys: a saved game in a short code. |
| `js/decor.js` | Snow, lights, bunting and the rest of the fair. |
| `sw.js` | Offline copy of the game. Run `node tools/build-sw.js` after changing any file. |
| `js/main.js` | Input, frame loop, wiring. `window.TAN.game` is the live game. |

## Tests
- `node tests/gameState.test.js` checks the rules and the bot (22 tests, no browser).
- `node tests/vault.test.js` checks the sign-in and the encryption, including forged and replayed sign-ins (12 tests).
- `PLAYWRIGHT_CORE=<path> node tests/browser-features.js [url]` checks the sign-in with a virtual passkey device, the
  music (including that sound comes out), a round played with the keyboard only, and a round without internet.
- `node tests/duel.test.js` checks the duel codes, the messages and the QR encoder, including damaged and hostile input (6 tests).
- `PLAYWRIGHT_CORE=<path> node tests/browser-duel.js [url] [edge|firefox] [edge|firefox]` plays a duel between two browsers.
- `node tests/savekey.test.js` checks the game keys (5 tests).
- `PLAYWRIGHT_CORE=<path> node tests/browser-responsive.js [url]` checks the page and plays by touch on 16 screen sizes.
- `node tools/build-sw.js --check` checks that the offline copy matches the files.
- `node tests/calibrate.js` runs the simulated players used to set the rank thresholds.
- `PLAYWRIGHT_CORE=<path to playwright-core> node tests/browser-smoke.js [url]` plays a full round in Edge
  with real mouse clicks. It checks the card, the download, the copy, `?name=`, and that the console stays
  free of errors.

## Author
Rui Silva ([@9dot5](https://github.com/9dot5)), built with Claude Code as a pair programmer.
