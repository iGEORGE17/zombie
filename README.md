# Antidote Run

Top-down zombie survival shooter in five stages. In each one you collect three pieces, beat the boss and grab the goal before the infection takes you:

1. **Dead City**: downtown street grid; journal pages → antidote, boss Kane
2. **Radio Tower**: ironworks of long factory halls, dead-end streets and rail lines; relay fuses → broadcast console, spitters, boss the Abomination
3. **Quarantine Ward**: hospital wings round courtyards, street barricades and a fenced isolation zone with two checkpoints; keycards → strain sample, bloaters, boss Patient Zero
4. **Harbor Docks**: container yards, open sea, dock basins and piers out to the goal; fuel canisters → escape boat, molotov-throwing Torches, rain, boss Vex
5. **Okoro's Lab**: an island with a ragged coast, lagoons, jungle and dirt tracks; data drives → cure synthesiser, fog, boss the Matriarch

Water and chain-link fences block movement but not bullets or line of sight.

Combat: auto-aimed pistol that powers up with Ash Crew kills, a dodge-dash (Shift / right-click / DASH) with a short invulnerability window, and four special weapons from crates and drops (shotgun, SMG, flamethrower, grenade launcher; Q swaps). Tuning lives in `src/config.ts` (`DASH`, `WEAPONS`, `SPECIAL_POWER_MULT`).

Every stage scores kills (with a streak multiplier) plus clear, time and health bonuses, and awards up to three stars per difficulty.

## Run

```sh
npm install
npm run dev        # http://localhost:5173 (also exposed on LAN for phone testing)
npm test           # vitest: city generation, reachability, headless sim
npm run build      # typecheck + production build to dist/
npm run preview    # serve dist/
npm run package    # build + zip for CrazyGames upload
npm run media      # render store covers + preview videos into store/ (needs Chrome, ffmpeg)
```

Publishing on CrazyGames: see [docs/crazygames.md](docs/crazygames.md).

## Layout

```
src/
  config.ts        all tuning numbers (player, weapons, enemies, spawner, pickups)
  core/            rng, math, dom helpers, env flags
  world/           city generation, tile queries/collision, baked canvas layers
    layouts/       per-stage map generators (ironworks, campus, harbor, island) on a shared Builder;
                   Dead City's downtown generator stays in city.ts, byte-identical to the original map
  ai/flowfield.ts  BFS distance field every chaser walks down
  game/            simulation: state setup, missions, player, enemies, combat, items, spawner, update
  render/          canvas drawing: world pass, lighting, characters, overlays, minimap
  audio/           WebAudio engine, synthesised SFX, CC0 music, event → sound director
  ui/              DOM HUD, radio log, title/how-to/pause/end screens
  input/           keyboard, mouse, touch stick → one Input object
  stages/          one file per stage (layout + seed + look, pieces, boss, story); STAGES sets the order
  save/            preferences, stage records and stars (localStorage + CrazyGames data module)
  platform/        CrazyGames SDK wrapper (never throws; game runs without it)
  assets/audio/    CC0 music tracks (credits in docs/crazygames.md)
  dev/             dev-only autopilot for video capture (not in production builds)
  main.ts          boot, state machine, frame loop
tools/             store cover page + media capture script
store/             store covers (and generated preview videos)
docs/              CrazyGames submission notes
legacy/            original single-file prototype (reference)
```

The simulation (`game/`, `world/`, `ai/`) never touches the DOM; it reports out through `Hooks` (radio, objective, end) and an event queue (`game.events`: shots, hits, kills, pickups…) that `main.ts` drains each frame into sound and hit-stop, so it runs headless in tests. Cosmetic randomness (particles, casings, splats) uses `game.fxRng`, separate from the run RNG, so effects never change a run.
# zombie
