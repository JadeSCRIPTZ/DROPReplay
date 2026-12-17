# Parsers

The backend talks to parsers only through one interface (`server/src/parsers/types.ts`):

```ts
interface ReplayParserAdapter {
  id: string; displayName: string; version: string;
  parse(req: ParseRequest): Promise<{ data: ReplayData; tracks: Float32Array }>;
}
```

Select one with `REPLAY_PARSER=<id>`. Adapters are registered lazily in `server/src/parsers/registry.ts` and always run inside the forked worker.

## Built in: `xnocken`

[`fortnite-replay-parser`](https://github.com/xNocken/replay-reader) (JavaScript), **pinned to commit `7da45e4`** of the GitHub repository (June 2025) in `server/package.json`. The npm release (1.4.8, June 2023) predates fixes for unencrypted replays and a header-parsing crash, and the upstream demo project also depends on GitHub master. To update, change the commit hash and re-run `npm run fixtures && npm test`.

What the adapter does (`server/src/parsers/xnocken/`):

- `recorder.ts` – wraps the library's default emitter handlers and adds listeners for pawn properties, pawn despawns, game state and the safe zone. Pawns are tracked per *actor instance* (channels are reused after despawn). Samples are decimated, teleports split segments, flags are recorded as state.
- `normalize.ts` – merges pawn instances into players, links events to players, derives deaths only when no event records exist, aligns the storm to the replay clock, infers bounds and the ground heightmap, computes `capabilities` and `warnings`.
- `adapter.ts` – reads the file, validates the magic number, maps library errors to user-safe messages.

Version handling: the library selects its own per-build behaviour. Verified builds are **17.21 and 17.40**; nothing newer could be tested because no newer replay was available. The upstream JavaScript project has seen little activity since early 2025 while the C# decompressor is actively maintained, so recent Fortnite builds are the main risk. If a build is unsupported the adapter returns `PARSE_FAILED` with a readable message. If it parses but contains no movement, `capabilities.positions` is `false` and the viewer says so.

### Debugging a replay that does not parse or lacks data

```js
const parse = require('fortnite-replay-parser');
await parse(fs.readFileSync('x.replay'), { debug: true });
```

`debug: true` writes `netfieldexports.txt` (what the parser reads) and `notReadingGroups.txt` (what the replay declares but the parser ignores, which is where `TeamIndex`/`Place` were found). Add missing properties with `customNetFieldExports` (see `customNetFieldExports` in `recorder.ts`).

### Licensing note

`fortnite-replay-parser` (MIT) depends on `ooz-wasm` (GPL-3.0-or-later) to decompress replays. That is fine for a server-side parser that you run, but it is the reason the parser is *not* bundled into the static web app. Keep it that way unless you are prepared to distribute the result under the GPL.

## Fallback: C# FortniteReplayDecompressor

[`Shiqan/FortniteReplayDecompressor`](https://github.com/Shiqan/FortniteReplayDecompressor) tracks new Fortnite builds closely and is the usual alternative when the JavaScript parser lags behind. **It is not wired up in this repository.** To add it:

1. Write a small .NET console tool that reads a `.replay` path and prints JSON: players (name, bot flag, team, placement, kills), per-pawn transform samples with timestamps, flags and elimination events.
2. Implement `ReplayParserAdapter` (`id: 'csharp'`) that spawns the tool, reads the JSON, and fills `ReplayData` and the Float32 track buffer. `normalize.ts` is a good template: segments, flags, `capabilities`, `warnings`.
3. Register it in `registry.ts` and set `REPLAY_PARSER=csharp`.

Nothing outside the adapter needs to change.

## Writing an adapter: rules

- Never invent data. If something cannot be read, leave it `null`/empty and set the matching `capabilities` flag to `false` and add a warning.
- Mark derived values (`source: 'pawn-state'`, etc.).
- Keep coordinates in Unreal units; conversion happens only in `web/src/core/coords.ts`.
- Throw `ReplayParseError` with a message that is safe to show (no paths, no stacks).
