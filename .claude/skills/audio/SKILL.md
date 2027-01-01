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

**Keep the files dry.** Echo and reverb are applied at runtime in `src/engine/announcer.ts`.
To change the effect, edit the constants at the top of that file (echo time and feedback,
reverb length, pre-delay, EQ, exciter, fake-stereo width, extra send for "big" lines). Don't bake effects into the mp3s.

## Where each sound goes

| What                            | File                                           | Wiring                                                                                                         |
| ------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Announcer line                  | `public/announcer/<line>.mp3`                  | key in `public/announcer/announcer.json`                                                                       |
| Teacher's name (said on select) | `public/fighters/<id>/sounds/nome.mp3`         | `"sounds": {"select": "sounds/nome.mp3"}`                                                                      |
| Teacher hit/attack/ko/win       | `public/fighters/<id>/sounds/*.mp3`            | `sounds.attack/special/super/rush/hit/ko/win` (`SoundKey`)                                                     |
| Teacher's shouts                | `public/fighters/<id>/sounds/voice-*.mp3`      | `sounds.voiceLight/voiceMedium/voiceHeavy/voiceSpecial/voiceProjectile/voiceRising/voiceRush/voiceHit/voiceKo` |
| Winner line                     | `public/announcer/venceu-<fighter-folder>.mp3` | key `venceu-<id>`                                                                                              |
| Fight SFX (hits, swings, fall)  | `public/sfx/<kind>-<n>.mp3`                    | lists per kind in `public/sfx/sfx.json`                                                                        |
| Menu music                      | `public/menu/music.mp3`                        | `"music"` in `public/game.json`                                                                                |
| Fighter select music            | `public/menu/select.mp3`                       | `"selectMusic"` in `public/game.json`                                                                          |
| Stage music                     | `public/stages/<id>/music.mp3`                 | `"music"` in stage.json                                                                                        |

A teacher sound is one file or a list of takes (`"special": ["sounds/special-1.mp3", ...]`: random pick, never
the same twice in a row). `super` is the MAX special (falls back to `special`); with neither, the shared
`public/sfx/special-*` takes play. Teacher files skip the SFX bus and its compressor and play at 0.9, the shared
specials at 0.35: master teacher specials to about **-20 LUFS** (peak limited to -1 dB), not with `clean-sfx.sh`'s
peak normalize, or they come out ~8 dB louder. Tio Gui: electric sparks and power
beams; Chamy: lute, guitar and orchestra.
`rush` is the teacher's own spinning-rush sound, cut to the spin's length (about -23 LUFS, it plays along with
`special`); without it the shared `spin` plays.

**3D sound**: in a fight, a fighter's shouts and effects go through HRTF panners moved every frame to their place on the
screen (`placeFighter`, `SPOT_SPREAD` in `audio.ts`; effects: `playFrom` in `sfx.ts`). Blows, blocks and parries sound from
whoever takes them. Not placed: the cinematic sounds (`WIDE`), clashes, the full meter, the echoes, announcer, music, menus.

**MAX call** (never a normal special): the teacher's `super`, their shout with echo, the cinematic impact and the
`sub-drop` recording (cut from 0.66 s of ElevenLabs' `DSGNBoom`, lightly saturated so small speakers give its harmonics).

**Shouts** (`voice*` keys) play over the other sounds, one at a time per fighter, on most attacks (fewer in a flurry) and some hits: odds and
pauses are in `src/core/shouts.ts`, playback in `src/scenes/fight/shouts.ts`. Missing kinds fall back:
`voiceProjectile` / `voiceRising` / `voiceRush` → `voiceSpecial` → `voiceHeavy` → `voiceMedium` → `voiceLight`, `voiceKo` → `voiceHit`; no pain recorded = silent when hit.
The K.O. and MAX special shouts get an arcade echo at runtime (`SHOUT_ECHO_*` in `src/engine/audio.ts`): use the longest take for the K.O. Cut each take by hand from the recording at -18 LUFS:
`DRY=1 LUFS=-18 tools/clean-voice.sh takes.ogg public/fighters/<id>/sounds/voice-hit-1.mp3 2.74 3.14`.
`DRY=1` takes the room's echo off (`tools/dereverb.py`; the game adds none to the other teacher sounds). Skip the first take of a
WhatsApp voice note: it has background hum until the phone's noise reduction kicks in.
`PUNCH=1` makes a shout heavier (chest, attack, saturation, and the treble WhatsApp takes away; never change a teacher's pitch). `tools/cut-shouts-tio-gui.sh` re-cuts all of Tio Gui's.
An attack's shout is delayed so its loudest moment lands with the blow (`landIn`, from the attack's startup).
Levels are evened as they play: every shout at `SHOUT_LEVEL` (`audio.ts`), every `hit-*` take at `HIT_LEVEL` (`sfx.ts`),
about equal in the game. Files needn't match, but cut a hit's lead-in: it should peak within 60 ms.
End the cut 0.09 s after the voice stops (that's the fade): the room's answer comes later, and `DRY=1` misses it.
Start the cut right at the voice (10 ms before it at most), or the shout lands after the whoosh and the blow.

**Layered mixes**: `tools/mix_sfx.py` builds the ElevenLabs-based takes (Tio Gui `special-1..3`, `super-1..2`, `rush`;
Chamy `special-1..3`, `super-1..2`, `rush`; shared `jump`, `parry`, `clash-2`, `hit-heavy-6..7`, `hit-medium-5..6`)
from `~/Downloads/sfx`. Edit a layer's dB in `RECIPES` and re-run: `uv run --with numpy tools/mix_sfx.py --only chamy/sounds/super-1`.

Line keys the game looks for: `round-1..N`, `round-final` (optional), `lutem`, `nocaute`, `tempo`,
`empate`, `perfeito`, `venceu-<id>`, `contagem-3/2/1`, `eita`, `oloko` (one picked at random every 5 combo hits, "COMBO MONSTRO!").
A missing line stays silent. `npm test` fails if announcer.json points at a missing file.

## Code facts

- Recordings are decoded in an `OfflineAudioContext`, so they load before the first user gesture. They play at their
  recorded pitch (no pitch shifting).
- Browsers block audio until a key, click or touch. **A gamepad button doesn't count.** `StartScene`
  ("INSIRA UMA FICHA") exists for this.
- Downloaded SFX: `tools/clean-sfx.sh in.mp3 public/sfx/hit-heavy-6.mp3 [max_s]` (trims silence, mono, peak -1 dB),
  then add it to `sfx.json` (several takes per kind = random pick, never the same twice in a row).
  Kinds: `hit-light/medium/heavy` (by damage) and `swing-light/heavy`: `punch()`/`swing()` synthesize if the kind
  has no files. Every other kind is recording only (silent without files): `block`, `clash`, `special` (teachers
  without their own), `fall` (KO, 0.45 s after the blow), `impact` (KO, intro badge, new challenger, "LUTEM!"), `impact-big`
  (intro slam), `boom` (perfect), `logo` (splash), `slash`, `whoosh` (`len` cuts it short),
  `jump` (leaving the floor), `parry` (a blade ring under the synthesized parry), `spin` (the spinning rush of a teacher without `rush`: starts when it advances, cut to the spin's length), `meter-full` (a fighter's special meter reaches the top: `meterFull` event), `guitar` (an Em strum, once in the intro; `stab(semitones, vol, dur)`), `coin` (insert coin), `victory` (rock-guitar jingle under "X venceu!", with a stereo echo and hall reverb baked in: mix in 32-bit float and turn it down before `clean-sfx.sh`, whose peak reading caps at 0 dB), `riser` (`riserTo(dur)`
  lines its cut-off up with the next hit; the file must end at the cut). Stereo: `CH=2 tools/clean-sfx.sh ...`.
  `block-1..4` are made from `hit-light-1..3` and `hit-medium-1` (pitched up 20%, lows cut below ~900 Hz, boost at
  3.2 kHz, 0.22 s): `ffmpeg -i hit.mp3 -af "asetrate=44100*1.2,aresample=44100,highpass=f=900:poles=2,highpass=f=900:poles=2,equalizer=f=3200:t=q:w=1:g=4,atrim=0:0.22,afade=t=out:st=0.06:d=0.16" b.wav`
  then `tools/clean-sfx.sh b.wav public/sfx/block-N.mp3 0.22`.
  Gains: the `vol` passed at each call site, plus the `*_GAIN` constants in `sfx.ts`.
- `src/engine/sfx.ts`: the menu `blip`, `confirmHit` and `cancelHit` (every back action) stay synthesized on purpose. Teacher files
  (`SoundKey`) win over all of these. `blip`/`confirmHit` also fire the gamepad menu rumble via `onMenuSound`.
- Everything (music too) connects to `mixOutput()` in `audio.ts`, not
  `ac.destination`. Pausing the fight calls `pauseMusic(true, true)`: the mix rings out in a hall reverb
  (`TAIL_*` constants). The convolver exists only while the tail rings. Teacher sounds are decoded `AudioBuffer`s through the same mix.
- Music (`src/engine/music.ts`) is decoded whole and looped as an `AudioBuffer`, so the loop has no gap if the file is cut
  exactly. Encode stage loops with ffmpeg/libmp3lame straight from the WAV: its tag lets browsers trim the MP3 padding.
  Only the last song played stays decoded (about 23 MB a minute).
- The menu theme has two versions of the same length, `menu/music.mp3` (busy: title, options, credits) and `menu/select.mp3`
  (quieter: fighter select), run together as layers of one `MusicTrack`; `playMusic(track, layer)` crossfades. Render both
  from the same loop region and turn both down by the same amount, or their balance changes.
  `"musicLoopFrom"` in `game.json` (seconds) is where the loop goes back to: the intro before it plays once per start.
  Now 2 bars at 168 BPM (2.857143); update it with every new render (0 or no key = loops whole).
- Volumes come from `settings.ts` (`musicLevel()`/`sfxLevel()`). The options screen changes them live.

## Video audio

Background videos must be silent (`-an`). See the `content` skill for the loop recipe.
