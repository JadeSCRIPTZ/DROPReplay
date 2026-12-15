# Architecture

```
┌────────────────────────── browser ──────────────────────────┐        ┌──────────────── server (Node) ────────────────┐
│ Dashboard ─▶ api/client.ts ──upload (XHR progress)──────────┼───────▶│ Express: helmet CSP, rate limit, multer(disk)  │
│   ▲  poll job ◀─────────────────────────────────────────────┼────────│ validate ext/size/magic, random file name      │
│   │                                                          │        │ JobManager (queue, TTL, cleanup)               │
│ IndexedDB library (data JSON + Float32 buffer)               │        │      │ fork (one child per replay, own heap)   │
│   │                                                          │        │      ▼                                         │
│   ▼                                                          │        │ parser adapter (xNocken) ─▶ recorder ─▶ normalize
│ core/: coords · TrackData · PlaybackEngine · storm · status  │◀───────│ ReplayData JSON + tracks.bin                   │
│   ▼                                                          │        └────────────────────────────────────────────────┘
│ viewer/ (R3F): terrain · players · trails · storm · events · cameras · DOM tags/picker
│ ui/: panels · playback bar · overlays                        │
└──────────────────────────────────────────────────────────────┘
```

## Module boundaries

| Layer | Knows about | Does not know about |
|---|---|---|
| `shared/` | nothing (types and constants only) | React, Node, Three |
| `server/parsers/*` | the parsing library, `shared` | Express, the viewer |
| `server/jobs`, `routes`, `app.ts` | adapters via the registry | parser internals |
| `web/core/*` | `shared`, plain math | React, Three scene objects |
| `web/viewer/*` | `core`, store, Three/R3F | panels |
| `web/ui/*` | `core`, store, engine | Three internals |

`web/core` has no React, which is why the time/seek/interpolation logic is unit-tested in plain Node.

## The match clock

`PlaybackEngine` (`web/src/core/playback.ts`) holds `time`, `speed`, `playing`. It is ticked **once per rendered frame** by `ClockDriver`, the first `useFrame` in the scene. Everything reads `engine.time`: player sampling, storm, event markers, trails, name tags, camera. There is no other clock. Stalls (background tabs) are clamped so playback cannot jump.

`time` is not reactive. React reads it through `usePlaybackTime(hz)`, which polls and re-renders at a throttled rate for the few components that need it (panels at 4–5 Hz). The timeline fill, the playhead and the clock label are written straight to the DOM from `requestAnimationFrame`, so **playback causes no React renders** in the playback bar.

## Rendering

- **Players**: one `InstancedMesh` per body part (torso, head, visor, backpack, two legs, two arms) plus canopy and grave meshes, shared by all players. Each frame `PlayersLayer` samples every visible player, builds part matrices from pose (derived from real flags and speed), and compacts visible players into the instance range. Result: ~15 draw calls total regardless of player count.
- **Map dots**: a `Points` object with a small shader (fixed pixel size, fades near the camera) so players remain findable when zoomed out.
- **Picking** is in screen space (nearest projected player within a few pixels), identical for models and dots, and never fights the orbit controls.
- **Name tags** are a pooled DOM overlay positioned imperatively each frame: crisp text, no font download, no React renders.
- **Shaders** that bypass three's materials include its log-depth chunks, because the canvas uses a logarithmic depth buffer (needed for a near plane of 1 m and a far plane of 90 km).
- **Terrain** is a displaced grid built from the normalized heightmap with a world-space grid drawn in the fragment shader. A winding test guards against back-face culling.
- **Disposal**: every geometry, material and texture a layer creates is disposed in its effect cleanup. Measured: GPU geometry/texture counts stay constant across repeated replay switches.

## Camera system (`viewer/CameraRig.tsx`)

| Mode | Implementation |
|---|---|
| Free | `OrbitControls` (rotate / zoom / right-drag pan) |
| Follow | Orbit controls whose target (and camera) are moved by a damped delta toward the selected player, so the user's orbit offset is preserved |
| Third person | Controls disabled; camera placed behind the player's facing, damped; drag changes yaw/pitch, wheel changes distance; pulls back while skydiving |
| Top down | Orbit controls with rotation locked straight down (polar ≈ 0), left/right drag pan; frames the whole map |
| Cinematic | Orbits the most relevant thing: a nearby elimination if there is one, else the selection, else a rotating pick of present players; distance/height adapt to state |
| Spectator | Third person that, when the followed player disappears, jumps to their killer (from the events) or the nearest player |

Mode switches animate over 0.9 s of **wall-clock** time (not frames), so they feel the same on slow machines. Orbit-controlled modes start from the previous look-at so nothing jumps.

## Server

- **Isolation**: one `child_process.fork` per replay with `--max-old-space-size`, advanced (structured clone) IPC so the 14 MB Float32 result is passed without JSON.
- **Lifecycle**: `queued → parsing → done | error`; uploads are removed in a `finally`; stale uploads are purged at startup; results expire by sliding TTL and a max count.
- **Hardening**: random server-side file names, display name sanitised, extension + magic-number + size checks, rate limit on uploads, strict CSP, generic 500s, parser errors scrubbed of anything path-like. A test asserts that no job payload contains the upload directory.

## Performance notes

- Parse (this machine): client 17.40, 20 MB: ~3 s. Server 17.21, 82 MB, 1.19 M pawn updates: ~13 s; end-to-end through the browser (upload, parse, download 14 MB, open): ~21 s.
- Decimation to 10 Hz reduces 1.0 M raw samples to 603 k (14.5 MB).
- Player layer: < 1 ms of JavaScript per frame with 96 visible players, all trails, all labels, 4× speed.
- Trails are capped (120 players × 1024 points, 30 k segments) and drawn as one `LineSegments`.
