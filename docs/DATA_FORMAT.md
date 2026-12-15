# Data format and findings

Everything here was verified against real replays (client-side build 17.40, server-side build 17.21) unless marked **assumption**.

## 1. What a replay contains (and how it is read)

A `.replay` file is a chunked, optionally encrypted/compressed recording of the game's network traffic. `fortnite-replay-parser` decompresses it and replays the packets through a model of the game's replicated objects.

Facts that shaped the design:

- **The stock parser keeps only the latest state.** Its default pawn handler overwrites properties on a per-player object, so after parsing you only have each player's *last* position. DROPReplay therefore passes its own `handleEventEmitter`, calls the library's default handlers (so players, game state, etc. still work) and adds listeners on the pawn property export that record `ReplicatedMovement.location/rotation` together with `timeSeconds`, plus pawn flags.
- **Checkpoint shortcuts are left off** (`useCheckpoints`/`fastForward`), because they skip packets and would discard movement history.
- **The parser is a singleton** and throws on concurrent parses, so every parse runs in its own child process.
- **Team and placement fields are declared by the replay but not read by the stock parser.** The library's debug dump (`notReadingGroups`) lists `TeamIndex`, `Place`, `SquadId` on `FortPlayerStateAthena`. DROPReplay adds a custom NetFieldExport for them (`readByte`, `readByte`, `readInt32`; wire types follow the C# FortniteReplayDecompressor). The result is plausible on real data: placements pair up in duos and trios, 52 distinct teams in a duo lobby of 100 humans plus bots.
- **Event records exist only in client-side recordings.** The 17.21 server replay has zero `playerElim` events.
- **Event times are milliseconds on the same clock as `timeSeconds`.** Checked by comparing each victim's last tracked sample with its elimination event: victims tracked until death line up within ~1 s.
- **`UniqueId` links events to players** (149 of 149 elimination victims matched). Account ids are used only inside the parser process and are not sent to the browser.
- **Locations are world-absolute** in these builds (bounding boxes, lobby island and bus altitude ≈ 80 000 cm all make sense). Teleport-like jumps exist, so a segment is split when a sample moves > 50 m at > 150 m/s.

### Client vs server recordings

| | Client recording | Server recording |
|---|---|---|
| Positions | Only players replicated to the recorder (98 of 163 here) | Everyone relevant (96 of 96 humans here) |
| Elimination / knockdown records | Yes | No |
| Match stats events | Recorder's own | none seen |

## 2. Coordinate systems

All data in `ReplayData` and in the track buffer uses **Unreal units (cm)**: X = north/forward, Y = east/right, Z = up, **left-handed**. Yaw is degrees; 0 faces +X, positive turns clockwise seen from above.

Three.js is right-handed, Y-up, metres. The conversion lives in exactly one module, `web/src/core/coords.ts`:

```
three.x =  ue.y * 0.01      (east)
three.y =  ue.z * 0.01      (up)
three.z = -ue.x * 0.01      (south; north is -Z)
rotation.y = -yaw (radians)
```

Because UE is left-handed this map has determinant −1 by necessity; what matters is that it preserves compass directions (north up, east right on a top-down map). `web/test/core.test.ts` checks this, including that a model facing −Z at `rotation.y = 0` faces north and that UE yaw 90° faces east.

### Pawn location is the capsule centre (**assumption**)

An Unreal character's actor location is the centre of its collision capsule, not its feet. The viewer draws feet `PAWN_CAPSULE_HALF_HEIGHT_CM = 88` below the sample and the server subtracts the same amount when inferring ground height, so models stand on the inferred ground. 88 cm is Unreal's default half-height; Fortnite's exact value was not verified. This is purely visual and never alters extracted positions. Change the constant in `shared/src/constants.ts` if you know better.

## 3. Normalized model

See [`shared/src/types.ts`](../shared/src/types.ts), the single contract between parser adapters and the viewer. Highlights:

- `ReplayData.meta` – file, build, duration, playlist, counts, parser, decimation interval; `source: 'replay' | 'demo'`.
- `ReplayData.capabilities` – booleans for what this replay actually contained. The UI is driven by these.
- `ReplayData.warnings` – human-readable caveats for this replay.
- `PlayerInfo.segments` – index ranges into the track buffer. A player can have several segments (despawns, teleports, relevancy loss).
- `ReplayEvent.source` – `event-chunk` (real record), `pawn-state` (derived), `safezone`, or `demo`. `positionSource` says how a position was obtained (`victim-track` = the victim's nearest tracked sample, never extrapolated beyond 10 s) or is `null`.
- `GroundHeightmap.source` – `replay-footprints` or `procedural` (demo).

## 4. Track buffer

A single little-endian `Float32Array`, **6 floats per sample**, grouped by player (contiguous within a segment, time-ascending):

| index | meaning |
|---|---|
| 0 | time, seconds on the replay clock |
| 1–3 | x, y, z in UE cm |
| 4 | yaw in degrees |
| 5 | state flags (integer stored as float) |

Flags (`shared/src/constants.ts`): `SKYDIVING=1`, `PARACHUTE=2`, `DBNO=4`, `VEHICLE=8`, `DYING=16`, `CROUCHED=32`.

Samples are decimated to at most one per `SAMPLE_INTERVAL_SEC` (default 0.1 s) per pawn, but a sample is always kept when flags change, yaw changes by more than 25°, a segment starts/ends, or after a teleport. At despawn the last position is held until the despawn time.

## 5. Interpolation policy

`TrackData.sample(player, t)` (`web/src/core/trackData.ts`):

1. Outside every segment of the player → **no data** (the player is hidden). It never extrapolates.
2. Inside a segment, between two samples → linear position, shortest-arc yaw.
3. A pawn that stands still sends no updates, so a gap longer than `HOLD_GAP_SEC` (2 s) is treated as "stood still, then moved": the previous position is **held**, and the move happens during the last `GLIDE_SEC` (0.25 s) before the next sample. This avoids fake slow drifting.
4. State flags come from the earlier sample until the next one is reached.

Lookups cache the last index, so forward playback is O(1) and a seek is O(log n). Results do not depend on the order of queries (tested).

## 6. Derived data and how it is validated

- **Derived deaths** come from `bIsDying` on the pawn, **only for players with no elimination record** (typically server-side recordings). Validation on the client replay, where both exist: for the 23 victims whose pawn state was observable, `bIsDying` fires 0 to 3.7 s before the elimination event (median 0.9 s) and never after. On the server replay, 95 of 96 humans have a derived death; the one without is the sole survivor, and their two dead teammates share placement #1.
- **Placement** is `Place` exactly as the replay records it for each player. In duos a player who died earlier can keep an earlier placement than their partner (6 singletons and 4 inconsistent teams in the client sample), so team tables show the *best* member placement and say so.
- **Ground heightmap**: median Z of grounded samples (not skydiving, parachuting, in a vehicle, knocked or dying; vertical speed < 4 m/s; after the aircraft launches) per grid cell (cell size is chosen so the grid is about 128 cells across; 16 m for the client sample), then the capsule offset is removed; empty cells are filled by diffusion and flagged `observed = 0`. It is real data, but it is not the real terrain and is labelled as such in the UI.
- **Storm**: `SafeZoneIndicator` snapshots (carrying forward properties that did not change) mapped from world time to replay time with the median of `ReplicatedWorldTimeSeconds − timeSeconds` over all game-state updates.

## 7. Known limits

- Verified builds: 17.21 and 17.40. Newer builds may fail or lack data; the adapter reports `PARSE_FAILED` with a readable message instead of guessing.
- Weapon ids the parser does not map are shown as `Unmapped weapon code N`.
- Per-player damage, inventory, building and materials are not extracted.
- Vehicles are shown by a seated pose, not as vehicle models.
