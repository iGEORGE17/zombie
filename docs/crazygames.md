# CrazyGames submission

Requirements: https://docs.crazygames.com/requirements/intro/
Developer portal: https://developer.crazygames.com/

## 1. Build the upload

```sh
npm run package   # typecheck + build + zip → antidote-run-crazygames.zip
```

Upload the zip (or the contents of `dist/`). `index.html` is at the root, every path is relative, and the bundle is about 5.7 MB in 16 files (a 5.0 MB zip): the three music tracks plus about 740 KB of script (210 KB gzipped), most of it three.js for the 3D renderer.

## 2. Store media (already in `store/`)

| Asset | File | Spec |
|---|---|---|
| Cover, landscape | `store/cover-landscape-1920x1080.png` | 1920×1080, 16:9 |
| Cover, portrait | `store/cover-portrait-800x1200.png` | 800×1200, 2:3 |
| Cover, square | `store/cover-square-800x800.png` | 800×800, 1:1 |
| Preview video, landscape | `store/preview-landscape-1920x1080.mp4` | 1080p 16:9, 18 s, no audio, opens on cover, then three staged beats: shotgun vs. the horde, flamethrower, Kane |
| Preview video, portrait | `store/preview-portrait-1080x1620.mp4` | 1080p 2:3, 18 s, no audio, opens on cover |

Covers show only the title ("Antidote Run" with the "Zombie Outbreak" subtitle): the survivor firing from the middle of a horde closing in from every side, framed tight so it reads at thumbnail size. They are rendered by the game's own 3D renderer (`tools/covers.ts`); the videos are real gameplay recorded with a dev-only autopilot. Regenerate with `npm run media` (or `npm run media -- covers` / `-- videos`); needs Chrome and ffmpeg. The mp4s are not committed.

## 3. Form answers

- **Title:** Antidote Run: Zombie Outbreak (five stages, each unlocked by beating the one before: Dead City, Radio Tower, Quarantine Ward, Harbor Docks, Okoro's Lab)
- **Genre / tags:** Shooting, Zombie, Survival, Top-down, Action
- **Orientation (mobile):** Landscape
- **Platforms:** Desktop and mobile (keyboard + mouse, touch)
- **SDK:** Yes, HTML5 SDK v3
- **Progress save:** Yes, **Data Module**. Cleared stages, best score, fastest clear and stars per stage and difficulty, scrap and upgrades, plus settings. Written to `localStorage` and the SDK data module; the two are merged when the SDK is ready (`src/save/prefs.ts`).
- **Ads:** Midgame ad between runs (when the player presses "Retry" or "Next stage" on the end screen), except the first break of a session, so a new player's first retry is instant. No rewarded ads, no banners.
- **Login:** None. Guests and CrazyGames users play the same way.
- **Language:** English

### Description

> You've been bitten, and the infection climbs every second. Before she vanished, Dr. Ada Okoro split the antidote formula across three journal pages hidden in Lazarus City. Follow the trail page by page, fight through the undead horde and the Ash Crew's armed scavengers, then storm the lab and take the cure from their leader, Kane. Every two Ash Crew you take down powers up your gun, from hot rounds to a triple shot, and you'll want all of it for Kane. Crack open weapon crates for a shotgun, SMG, flamethrower or grenade launcher, and dash through bites, bullets and fire. Grab suppressant vials to hold off the infection and ammo to keep firing; when you run dry, swing the bat. Auto-aim locks onto the nearest threat and on-screen hints always tell you what to do next. Chain kills for a score multiplier, beat the par time and finish with the infection under control to earn all three stars. Every run earns scrap, win or lose, to spend on permanent upgrades: body armour, faster dashes, stronger vials, spare mags and a lighter pack. Your first run each day pays double. On phones you just steer: your survivor fires at the nearest enemy automatically. New to it? Beginner mode gives you a slower horde, 1000 rounds and 12 minutes before you turn.

> Five stages, each with a new threat and its own boss: broadcast the cure from the Radio Tower past the Abomination, recover the original strain from Patient Zero in the Quarantine Ward, fight Vex and his molotov-throwing Torches for the last boat at the rain-soaked Harbor Docks, and face the Matriarch in the fog of Okoro's Lab.

### Controls

> Behind view (default): mouse to look and turn, WASD to move (relative to where you face), click or Space to shoot; aim near a zombie and it locks on
> Overhead view (switch with View on the menu or pause screen): WASD or arrow keys to move, Space or hold the mouse to shoot (auto-aims), point at an enemy to target it
> Shift, E or right mouse button: dash (dodge through attacks)
> Q: swap between the pistol and a special weapon
> T: switch auto-aim on/off (manual aim follows the mouse)
> P: pause (or the pause button under the minimap)
> Touch: left joystick to move; you fire automatically at the nearest enemy in sight; DASH button to dodge; tap the weapon panel to swap weapons; pause button under the minimap

## 4. Compliance checklist

| Requirement | Status |
|---|---|
| Size ≤ 50 MB initial / 250 MB total, ≤ 1500 files (≤ 20 MB for the mobile homepage) | ~5.7 MB, 16 files |
| Relative paths only | `base: './'`; checked in `dist/index.html` |
| No external requests besides the SDK | Fonts and music are bundled; only `sdk.crazygames.com` is requested |
| SDK v3 loaded in `<head>`, `init()` before use | `index.html` (async, so a slow or blocked SDK host can't stall the page), `src/platform/crazygames.ts` waits for it |
| Game works if the SDK is missing, slow, or `disabled` | Every call is guarded; boot never waits on `init()` |
| 3D on every device, never a blank screen | three.js renderer (`src/render3d/`). Phones start on the low tier (no shadows, fewer lights, lower pixel ratio) and desktops drop to it after a few seconds under ~40 fps. Without WebGL2, or if the GPU context is lost, the game switches to the original 2D renderer mid-run |
| No freezes from runtime errors | Each part of a frame (update, sound, render, HUD) runs guarded and the next frame is scheduled first (`src/core/guard.ts`), so one bad frame can't stop the game |
| `gameplayStart` on start/resume, `gameplayStop` on pause/death/win/menu, not on focus loss | `src/main.ts` |
| Midgame ad only at a natural break; game paused + muted during the ad; continues on `adError` | Retry / Next → `platform.midgameAd()`; master bus muted from `adStarted` until `adFinished`/`adError` |
| `muteAudio` setting honoured | `src/audio/engine.ts` silences the master bus whenever `platform.muted`; the context also suspends while the tab is hidden |
| Audio starts only after a user gesture | The `AudioContext` is created and resumed on the first pointer/key/touch (iOS-safe) |
| Progress saved | Data module + `localStorage`, merged on SDK ready |
| `happytime()` used sparingly | Once, on winning |
| No custom fullscreen button | None |
| Escape not used | Pause is P only (Escape exits fullscreen on CrazyGames). In the behind view the mouse is locked for mouse-look; the browser's Escape releases it and the game pauses |
| Page doesn't scroll from arrows/space/wheel; no context menu | `src/input/keyboard.ts` |
| AZERTY / other layouts | Uses physical key codes (ZQSD works on AZERTY) |
| Physics consistent across 60/144/165 Hz | dt-based simulation; particle damping fixed to be dt-based |
| Readable at 800×450 … 1920×1080 | Checked at 800×450, 907×510, 1280×720, 1920×1080, and 800×450 touch; menu switches to two columns on short frames |
| Players reach gameplay in ≤ 1 click | First visit: none. Stage 1 loads straight in behind "Move to start" and the first key, click or touch starts it. Returning players: one click on "Play" |
| Mobile: touch controls, safe-area insets, no text selection | Yes |
| Device type from SDK system info, not touch sniffing | Touch HUD is seeded from `user.systemInfo.device.type` once the SDK is up (`(pointer:coarse)` only as the off-platform fallback); after that, the actual input used switches it |
| Loading events | `loadingStart` at boot, `loadingStop` once the first screen has painted (sent when the SDK is up in time; the game never waits for it) |
| No external links, other branding or third-party ads | None |
| English | Yes |
| PEGI 12 | Stylised top-down shapes, no realistic gore or language; fits PEGI 12 |
| Original content | Original game, story, art and sound effects; music is CC0 (see Credits) |

## 5. Before you submit

1. Run the build through the CrazyGames **QA / preview tool** in the developer portal. Check that the SDK logs show `gameplayStart`/`gameplayStop`, and that the midgame ad on "Run it again" pauses the game and resumes it.
2. Play one run on **Safari** (macOS or iOS): CrazyGames disables games on Safari if they misbehave there.
3. Toggle the CrazyGames mute setting in the QA tool and check the game goes silent and comes back.

### Resubmitting after a Basic Launch rejection

A game that misses most Basic Launch benchmarks goes back in as a **new game** in the developer portal (with the new title, covers and videos), not as an update. Basic Launch then runs for at least 7 days and 500 plays, or ends after 21 days. It is scored on average playtime, D1 retention, conversion (visits that reach 1 minute of play) and CTR.

## 6. Credits

Sound effects are synthesised in code (`src/audio/sfx.ts`). Music, both CC0 (public domain), from OpenGameArt:

- Menu: "EmptyCity: Background Music" by yd, https://opengameart.org/content/emptycity-background-music
- Stages 1–3: "Bio-Hazard (Menu/Stage)" by Centurion_of_war, https://opengameart.org/content/bio-hazard-menustage
- Stages 4–5: "The Plague" by Indieteur, https://opengameart.org/content/the-plague

All three are loudness-normalised MP3 re-encodes in `src/assets/audio/`. The menu track has its trailing silence trimmed, and "The Plague" is cut before its fade-out, so both loop cleanly.
