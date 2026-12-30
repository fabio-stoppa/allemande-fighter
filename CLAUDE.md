# Allemande Fighter: notes for Claude

Browser fighting game, TypeScript + Vite, no engine. Tests run on Vitest (config in the `test` block of `vite.config.ts`;
`npm run test:watch` for watch mode); they use `node:assert/strict` for assertions.

## Commands

- `npm run check`: typecheck + ESLint + Prettier check + tests with an 80% coverage gate (lines, branches, functions
  and statements, on `src/core/**`, `content/validate.ts`, `engine/settings.ts`; set in `vite.config.ts`). Run it after any code change.
  CI runs the same steps. `npm run format` fixes formatting; Prettier skips `public/` (hand-formatted content).
- `.githooks/pre-push` runs `npm run check` before every push (`npm install` enables it via `prepare`).
- New logic in a gated file needs tests, or the coverage gate fails. Browser-only code isn't gated.
- `npm run balance`: CPU × CPU balance report against `tools/balance.json` (see the `balance` skill).
  `npm run measure-hitboxes`: each attack box next to how far its drawing reaches (the art is a reference only).
- `npm run dev`: Vite at http://localhost:5173 (opening index.html directly fails: the JSON fetches are blocked).
- `npm test` also validates everything in `public/` (JSON, images, sounds, announcer lines).

## Language rule

- **Code, comments, docs, test names, tool output: English.**
- **Anything the player or a content author sees stays in Brazilian Portuguese**: menu labels, banners
  ("LUTEM!", "NOCAUTE"), announcer line names, `validate.ts` errors, `loader.ts` errors,
  and the assertion messages in `tests/content.test.ts`. `tests/content.test.ts` checks that the
  validators answer in Portuguese.

## Map (read only the file you need)

- `src/core/`: pure rules, no DOM (testable in Node). `match.ts` rounds/hits/blocking/projectiles, `car.ts` the bonus stage (one fighter × a parked car × the clock),
  `fighter.ts` states and moves, `ai.ts` CPU, `motion.ts` ↓↘→ commands, `animation.ts` sheet frame
  picking, `controls.ts` buttons and stick, `shouts.ts` when a teacher shouts, `stats.ts` each side's numbers for the end screen, `loudness.ts` how loud a recording is, `light.ts` powers lighting the fighters' rims, `config.ts` constants +
  defaults, `types.ts` data shapes.
- `src/content/`: `loader.ts` (browser loading), `validate.ts` (JSON checks, Portuguese messages).
- `src/engine/`: browser side: `input.ts`, `audio.ts`, `music.ts` (a song looped without a gap), `sfx.ts` (synth), `announcer.ts`,
  `render.ts`, `fx.ts` (spawns and moves the fight effects), `vfx.ts` (every effect drawn in code: shots, hits, guards, specials, dust; per-teacher style "vfx"), `ui.ts` (shared UI kit), `stage.ts`, `car.ts` (the bonus car's drawings), `video.ts`, `crt.ts` (WebGL filter), `logo.ts`, `pwa.ts` (registers the service worker, version switch at boot, the update OPÇÕES offers).
- `src/sw/`: the service worker (offline play): `worker.ts` (built to `sw.js`), `cache.ts` (pure helpers, tested).
  `tools/vite-pwa.ts` builds it with the hashed file list and writes `manifest.webmanifest`; the app icons in
  `public/icons/` come from `tools/make_icons.sh` (run it again after changing `public/favicon.svg`). Production build only.
- `src/scenes/`: one file per screen (`credits.ts`: the CRÉDITOS roll; `bonus.ts`: BÔNUS, wrecking the car, built from the pieces in `fight/`, its explosion in `bonus/blast.ts`, its smoke and flames in `bonus/fire.ts`). The two big screens keep their parts in a
  folder of the same name: `fight.ts` (the match, its events, fighters and effects) uses `fight/` (`hud.ts`,
  `pause.ts` with the move list, `banners.ts`, `stats-panel.ts` the numbers on the end screen (the fight's and BÔNUS's), `voice.ts` announcer lines, `shouts.ts` teachers' shouts, `victory.ts` end zoom and backdrop,
  `cut-in.ts` MAX panel, `ghosts.ts` trails, `training.ts`, `specials.ts`); `select.ts` (fighter select and the
  stage/rules flow) uses `select/` (`cover-flow.ts`, `setup-panel.ts` REGRAS, `stage-backdrop.ts`, `text.ts` names).
  `fight.ts` (~900 lines) and `select.ts` (~780) are still long: grep for the method you need and read a range.
- `tests/helpers.ts` has `fighter()`, `fightingMatch()`, `run()`, `tap()`, `placeClose()`: reuse them in new tests.
- Core emits events (`match.step()` returns `MatchEvent[]`); scenes turn them into sound and effects.
  Keep `src/core` free of DOM and audio.

## Skills in `.claude/skills/`

- `sprites`: sprite sheets (AI prompts, build/repack scripts, picks files, size tuning)
- `audio`: voice recordings, the announcer, teacher name calls, synth SFX, music
- `content`: adding a teacher or stage, background images and looping videos
- `commit-by-topic`: splitting a big, interleaved working tree into topic commits
- `credits`: the CRÉDITOS roll in `public/game.json`. **Any change that adds, replaces or removes a voice,
  face, song, sound, art or video (or the tool that made it) updates the credits in the same change.**
- `balance`: `npm run balance`, deterministic CPU × CPU for every pairing and level. **After any change to
  `src/core/` or a fighter.json, run it and say in the reply whether gameplay changed** (and how); after the user
  accepts, `npm run balance -- --save` and commit `tools/balance.json` with the change.

## Token savers

- Binary assets (png/mp3/mp4) are never worth reading. Use `file`, `ffprobe` or the PNG-header
  helper in `tests/content.test.ts` for dimensions.
- `package-lock.json` and `dist/` never need reading.
- The user commits without Co-Authored-By trailers.
