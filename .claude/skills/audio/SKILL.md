---
name: audio
description: Add or fix sounds: announcer voice lines, a teacher's name call or hit sounds, the arcade echo/reverb effect, synthesized SFX, menu or stage music. Use when the user sends recordings (often phone .mp4/.m4a) or asks to change how something sounds.
---

# Audio

## Recordings → game files

Always run new voice recordings through the cleaner. It needs ffmpeg:

```sh
tools/clean-voice.sh input.mp4 public/announcer/lutem.mp3            # auto trim
tools/clean-voice.sh input.mp4 out.mp3 0.40 1.75                     # manual trim (s) if auto picks wrong
```

It runs high-pass, denoise and gate, keeps the most energetic speech segment, applies EQ and compression,
normalizes to -16 LUFS, limits peaks, adds fades, and writes mono 160k mp3. It prints the detected start and end and the gain. If the
trim cut a word, re-run with manual times (`ffprobe` gives the duration).

**Keep the files dry.** Echo, reverb and pitch are applied at runtime in `src/engine/announcer.ts`.
To change the effect, edit the constants at the top of that file (pitch semitones, echo time and feedback,
reverb length, pre-delay, EQ, exciter, extra send for "big" lines). Don't bake effects into the mp3s.

## Where each sound goes

| What                            | File                                           | Wiring                                                        |
| ------------------------------- | ---------------------------------------------- | ------------------------------------------------------------- |
| Announcer line                  | `public/announcer/<line>.mp3`                  | key in `public/announcer/announcer.json`                      |
| Teacher's name (said on select) | `public/fighters/<id>/sounds/nome.mp3`         | `"sounds": {"select": "sounds/nome.mp3"}`                     |
| Teacher hit/attack/ko/win       | `public/fighters/<id>/sounds/*.mp3`            | `sounds.attack/special/hit/ko/win` (`SoundKey` in `types.ts`) |
| Winner line                     | `public/announcer/venceu-<fighter-folder>.mp3` | key `venceu-<id>`                                             |
| Menu music                      | `public/menu/music.mp3`                        | `"music"` in `public/game.json`                               |
| Stage music                     | `public/stages/<id>/music.mp3`                 | `"music"` in stage.json                                       |

Line keys the game looks for: `round-1..N`, `round-final` (optional), `lutem`, `nocaute`, `tempo`,
`empate`, `perfeito`, `venceu-<id>`, `contagem-3/2/1`, `eita`, `oloko` (picked at random for "COMBO MONSTRO!").
A missing line stays silent. `npm test` fails if announcer.json points at a missing file.

## Code facts

- Recordings are decoded in an `OfflineAudioContext`, so they load before the first user gesture. Pitch shifting is
  `pitchShift()` in `src/engine/pitch.ts` (resample + WSOLA, pure, tested in `tests/pitch.test.ts`).
- Browsers block audio until a key, click or touch. **A gamepad button doesn't count.** `StartScene`
  ("INSIRA UMA FICHA") exists for this.
- `src/engine/sfx.ts`: all synthesized SFX (hits by `power` 0..1, block, clash, special, knockout, `boom`,
  menu `blip`/`confirmHit`). They are used when a teacher has no file for that `SoundKey`.
  `blip`/`confirmHit` also fire the gamepad menu rumble via `onMenuSound`.
- Volumes come from `settings.ts` (`musicLevel()`/`sfxLevel()`). The options screen changes them live.

## Video audio

Background videos must be silent (`-an`). See the `content` skill for the loop recipe.
