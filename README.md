<div align="center">

# DROPReplay

**Turn a Fortnite `.replay` file into an interactive 3D reconstruction of the match, in your browser.**

[![CI](https://github.com/JadeSCRIPTZ/DROPReplay/actions/workflows/ci.yml/badge.svg)](https://github.com/JadeSCRIPTZ/DROPReplay/actions/workflows/ci.yml)
![node](https://img.shields.io/badge/node-%E2%89%A520-informational)
![license](https://img.shields.io/badge/license-MIT-blue)

### **[▶ Open the live site](https://jadescriptz.github.io/DROPReplay/)** · [Try Demo Mode directly](https://jadescriptz.github.io/DROPReplay/?demo)

<img src="docs/screenshots/overview.png" alt="DROPReplay viewer in Demo Mode" width="900">

<sub>Screenshot: <b>Demo Mode</b> (synthetic data, clearly labelled in the app). Real replays contain real players' names, so none are shown here.</sub>

</div>

---

## The one rule

> **Only what is inside the replay is shown.** Positions, rotations, eliminations, teams, placements and the storm are read from the file. Whatever a replay does not contain is shown as *unavailable*, never invented. Anything derived is labelled as derived, and the synthetic demo is labelled synthetic everywhere.

## Features

- **Real parsing** with [`fortnite-replay-parser`](https://github.com/xNocken/replay-reader) (pinned to a GitHub master commit; the npm release is from 2023 and lacks later fixes), including a custom recorder that keeps the full **movement history** of every player (the stock parser only keeps the last position) and reads `TeamIndex` / `Place` / `SquadId`, which the replay declares but the stock parser skips.
- **3D viewer** (React Three Fiber): instanced low-poly humanoids with poses driven by real pawn state (running, skydiving, parachute, knocked, crouched, vehicle), team colours, name tags, trails, storm circle, event markers, map dots that stay visible when zoomed out.
- **Six camera modes**: Free, Follow, Third person, Top down, Cinematic (automatic framing of the action) and Spectator (auto-switches to the killer when the followed player goes out). Smooth transitions, focus, reset.
- **One match clock** for everything: players, rotations, states, eliminations, storm. Drag-to-seek, 0.25×–4×, ±10 s, previous/next elimination, restart, fullscreen. Seeking backwards or forwards is stateless and safe (unit-tested).
- **Panels**: player list (search, team filter, sort, visibility toggle, per-player stats), event timeline (click to seek + focus + details), match statistics, map/assets.
- **Terrain from data**: a ground heightmap inferred from where grounded players actually stood (unwalked areas are interpolated and drawn darker). You can add your own map texture and `.glb` models. **No Fortnite assets are bundled or redistributed.**
- **Demo Mode**: a synthetic match that exercises every feature when you have no replay at hand.
- **`.dropreplay` files**: export a parsed replay and open it anywhere without a server (see the hosted-site section). Imports are validated strictly, so a corrupted or malicious file cannot crash the viewer.
- **Private by design**: no account; parsing happens on your own backend; uploaded files are deleted the moment parsing ends; your library lives in your browser (IndexedDB).

<table>
<tr>
<td><img src="docs/screenshots/third-person.png" alt="Third person camera"></td>
<td><img src="docs/screenshots/top-down-stats.png" alt="Top-down map and statistics"></td>
</tr>
<tr><td align="center"><sub>Third person, with the selected player's full path</sub></td><td align="center"><sub>Top-down map with the Stats tab</sub></td></tr>
</table>

## The hosted site (GitHub Pages)

**https://jadescriptz.github.io/DROPReplay/** is the full web app, deployed automatically from `main` by [`pages.yml`](.github/workflows/pages.yml).

GitHub Pages only serves static files, so the Node server that reads raw `.replay` files cannot run there. What works on the hosted site:

| | Hosted site | With your local server connected |
|---|---|---|
| **Demo Mode** (synthetic match) | yes | yes |
| Open a **`.dropreplay`** file (an already parsed replay) | yes, fully in your browser | yes |
| Export any open replay as `.dropreplay` | yes | yes |
| Open a raw **`.replay`** | no | yes |

**Parse once, view anywhere.** Run the server locally, open a real replay, press the download icon in the viewer header (or on a library card) to save a `.dropreplay` file. That file holds the parsed match (players, tracks, events, storm; ~1.5 MB for a 20 MB replay) and opens on the hosted site, or on any copy of the app, with no server and no upload. It contains player names exactly as shown in the viewer, so share it like you would share the replay itself.

**Use the hosted site as the interface for your own server.** Click the status chip in the top bar, enter `http://127.0.0.1:8787`, and allow the site in your server's `.env`:

```bash
echo "CORS_ORIGIN=https://jadescriptz.github.io" > .env
npm start
```

Your replay then goes straight from your browser to *your* machine. Only connect servers you trust, because the replay file is uploaded to whichever server you enter (the app warns you when it is not a local address). Browsers differ in how they treat a public site talking to `localhost` (Chrome may show a "local network access" prompt; Safari can block it), so if connecting fails, run the app locally (`npm run dev`) or use the `.dropreplay` route instead.

**Why isn't the parser in the browser?** Two reasons. Every compressed replay is decompressed with [`ooz-wasm`](https://github.com/SnosMe/ooz-wasm), which is licensed GPL-3.0-or-later, and shipping it inside a published web bundle would make that bundle subject to the GPL, which is a licensing decision for the project owner. And the parsing library depends on Node APIs (`fs`, `crypto`, dynamic `require`), so a browser port is a real rewrite rather than a flag.

## Quick start

Requires **Node.js 20+** (developed on 22).

```bash
git clone https://github.com/JadeSCRIPTZ/DROPReplay.git
cd DROPReplay
npm install

# Development: API on :8787, web app with hot reload on :5173
npm run dev
# open http://localhost:5173
```

Production-style, single process:

```bash
npm run build      # builds web/dist
npm start          # serves API + built web app on http://127.0.0.1:8787
```

Don't have a replay? Click **Demo mode**. Replays are usually in `%LOCALAPPDATA%\FortniteGame\Saved\Demos`.

### Optional: real replays for the tests

```bash
npm run fixtures   # downloads two public replays (17.21 server-side, 17.40 client-side)
```

They are not committed (about 100 MB, and not ours to redistribute).

## What is extracted

Verified against two real replays: a **client-side 17.40** recording and a **server-side 17.21** recording.

| Information | Source | Notes |
|---|---|---|
| Player positions & facing over time | `ReplicatedMovement` of every player pawn | Stored at up to 10 Hz per player. Long gaps hold position instead of faking slow movement. Teleports split the track. |
| Pawn state | `bIsSkydiving`, `bIsParachuteOpen`, `bIsDBNO`, `bIsCrouched`, `Vehicle`, `bIsDying` | Drives poses and statuses. |
| Names, bot flag, kills | Player state | Names are decoded by the parser. |
| Teams, squads, placements | Player state (custom export) | `Place` is recorded **per player**; a duo partner can keep an earlier placement. Shown exactly as recorded. |
| Eliminations & knockdowns | Replay event records | **Only in client-side recordings.** Victim and killer are linked to players. Weapon codes the parser cannot name are shown as "Unmapped weapon code N". |
| Deaths (derived) | `bIsDying` pawn state | Used **only** where there are no event records. Validated against real elimination events: fires 0–3.7 s before them, never after. Labelled *derived*; no killer information. |
| Storm circles | `SafeZoneIndicator` | Aligned to the replay clock via the game-state clock. |
| Recording player's own stats | `AthenaMatchStats` | Accuracy, damage, materials… for the recorder only. |
| Terrain | Inferred from footprints | Real data, but not the real map. |

**Not available, and never faked:** per-player damage (replays store it only for the recorder), the real map and buildings, killer identity in server-side recordings, and players that were never replicated to the recording client (listed in the panel, not drawn). The app tells you exactly what a given replay lacks (*Stats → Data availability* and *Notes about this replay*).

Client vs server recordings, as measured here:

| | client 17.40 | server 17.21 |
|---|---|---|
| Players with positions | 98 of 163 | 96 of 114 (all humans) |
| Elimination / knockdown records | 98 / 51 | none |
| Parse time (this machine) | ~3 s | ~13 s |
| Stored samples | 55k | 603k |

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| `Space` | Play / pause | `1`–`6` | Camera modes |
| `←` `→` | Seek 5 s (`Shift`: 30 s) | `F` | Focus selected player |
| `,` `.` | Step 0.1 s | `[` `]` | Previous / next player |
| `N` / `P` | Next / previous elimination | `R` | Reset camera |
| `-` `+` | Playback speed | `G` / `T` | Grid / cycle trails |
| `Esc` | Deselect | Double-click | Focus the selected player |

Mouse: drag rotates, wheel zooms, right-drag pans (Top down: drag pans). Click a player (model or dot) to select.

## How it works

```
 .replay ──upload──▶ Express ──fork──▶ parser process ──▶ normalized ReplayData + Float32 tracks
                       │                  (one per parse)        │
                       └─ deletes upload                         ▼
                                                  browser: IndexedDB library ─▶ React Three Fiber viewer
```

1. The browser uploads the file (real byte progress). The server checks the extension, size and the file's magic number and writes it under a random name.
2. A job queue starts one **child process per replay**. The parsing library is a singleton that refuses concurrent parses and can use gigabytes, so isolation keeps Express responsive and a crash harmless.
3. The adapter wraps the library's default handlers and adds listeners that record every pawn's transform and state with the replay clock. Output is normalized into one model (`shared/src/types.ts`).
4. The browser downloads JSON (players, events, storm, capabilities, warnings) plus one binary `Float32Array` of samples, stores both in IndexedDB, and the viewer samples it every frame.

More detail: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · [`docs/DATA_FORMAT.md`](docs/DATA_FORMAT.md) (coordinate systems, binary layout, interpolation policy) · [`docs/PARSERS.md`](docs/PARSERS.md) (swapping parsers).

## Configuration

Copy `.env.example` to `.env`. Everything is optional.

| Variable | Default | |
|---|---|---|
| `PORT` / `HOST` | `8787` / `127.0.0.1` | Where the server listens |
| `MAX_UPLOAD_MB` | `300` | Largest accepted replay |
| `REPLAY_PARSER` | `xnocken` | Parser adapter |
| `WORKER_MAX_HEAP_MB` | `4096` | Heap limit of the parser process |
| `PARSE_CONCURRENCY` | `1` | Simultaneous parses |
| `SAMPLE_INTERVAL_SEC` | `0.1` | Stored movement resolution |
| `RESULT_TTL_MIN` / `MAX_STORED_RESULTS` | `30` / `6` | In-memory result retention |
| `UPLOAD_RATE_LIMIT` | `60` | Uploads per IP per 15 min |
| `CORS_ORIGIN` | – | Comma-separated origins allowed to use this server from another site, e.g. `https://jadescriptz.github.io` |
| `SERVE_WEB` | `true` | Serve `web/dist` from the server |

## API

| | |
|---|---|
| `GET /api/health` | Status, parser id, upload limit |
| `POST /api/replays` | `multipart/form-data`, field `replay` → `202 { jobId }` |
| `GET /api/jobs/:id` | `{ status, stage, progress, message, error? }` (poll) |
| `GET /api/jobs/:id/result` | Normalized `ReplayData` JSON |
| `GET /api/jobs/:id/tracks` | `application/octet-stream` Float32 samples (6 floats per sample) |
| `DELETE /api/jobs/:id` | Free the result |

Errors are `{ "error": { "code", "message" } }` and never contain filesystem paths or stack traces.

## Project layout

```
shared/src/        types + constants shared by server and web (the data contract)
server/src/
  parsers/         adapter interface, registry, xNocken adapter (recorder, normalizer)
  jobs/            job queue, forked worker
  routes/ app.ts   Express API
web/src/
  core/            coordinates, track sampler, playback clock, storm, demo generator (no React)
  viewer/          React Three Fiber scene: players, terrain, storm, trails, cameras, overlays
  ui/              dashboard, panels, playback bar
  state/           zustand store + the single playback engine
```

## Testing

```bash
npm run typecheck
npm test                     # unit + API tests; real-replay tests run if fixtures are present
npm run fixtures && npm test # include integration tests on real replays
npm run build && npm start   # then, in another terminal:
CHROMIUM_PATH=/path/to/chrome npm run e2e   # real-browser smoke test (WebGL)
```

What is covered: the coordinate transform (including handedness), the sampler (seek in any order, no extrapolation, gap handling, despawns), the playback clock, storm interpolation, terrain winding, demo invariants, the parser recorder (decimation, teleports, flag changes), API validation and cleanup, and integration tests asserting counts and consistency on two **real** replays (players, placements, 98 eliminations, 51 knockdowns, event/track clock alignment, derived-death labelling, storm timing).

## Performance

Measured in headless Chromium with a *software* renderer (no GPU, about 4 fps, so only the numbers that don't depend on the GPU are meaningful): with **96 players visible, trails and labels for everyone, at 4× speed**, the per-frame JavaScript cost of the player layer was **under 1 ms**, with **15 draw calls** and ~50k triangles. All players share a handful of instanced meshes; playback never triggers a React render (the timeline and clock write straight to the DOM); GPU geometry/texture counts stay flat and the JS heap settles after repeated replay switches.

## Privacy & legal

- No account, no analytics, no third-party requests. Fonts are bundled. The hosted build also ships a Content Security Policy that only lets it talk to itself and to the server you connect.
- Uploaded files are deleted as soon as parsing finishes (and on startup after a crash). Parsed results live in server memory for `RESULT_TTL_MIN` and in *your* browser's IndexedDB.
- No Fortnite artwork or models are included. The terrain is procedural or inferred; bring your own textures and models if you want a recognizable island.
- DROPReplay is an unofficial fan tool, not affiliated with or endorsed by Epic Games. Fortnite is a trademark of Epic Games, Inc.

## Troubleshooting

- **"Server offline"** – start the backend (`npm run dev` or `npm start`).
- **"could not be parsed … unsupported build"** – the replay may be corrupted, or from a Fortnite build newer than the parser supports. **This project was verified only on builds 17.21 and 17.40**; the JavaScript parser has had little maintenance since early 2025, so recent builds may fail or lack data. See [`docs/PARSERS.md`](docs/PARSERS.md) for the C# fallback path.
- **Out of memory on a huge replay** – raise `WORKER_MAX_HEAP_MB`.
- **Few players are drawn** – client-side recordings only contain players that were replicated to the recorder; the player panel says "Not tracked".
- **Slow viewer** – lower the browser zoom/window size; the renderer caps pixel ratio at 1.75.

## Credits

Built on [xNocken/replay-reader](https://github.com/xNocken/replay-reader) (MIT), with [Shiqan/FortniteReplayDecompressor](https://github.com/Shiqan/FortniteReplayDecompressor) (MIT) as the reference for wire types and as the documented fallback. The two sample replays used by the tests come from xNocken's demo project.

## License

[MIT](LICENSE) for this project's own code.

Third-party note (not legal advice): the parser depends on [`ooz-wasm`](https://github.com/SnosMe/ooz-wasm) (**GPL-3.0-or-later**) for Oodle decompression. In this project it only runs on the server and is installed from npm, not bundled into the web app or redistributed in this repository. If you ever bundle the parser into something you distribute (for example a browser or desktop build), the GPL's terms apply to that distribution.
