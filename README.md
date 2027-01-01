# Allemande Fighter 🥊🎸

A retro fighting game starring the music school's teachers.
It runs in the browser (desktop and mobile), is written in TypeScript and uses no engine, which keeps the code small and easy to follow.

> The game itself (menus, banners, announcer, validation messages) is in Brazilian Portuguese. Code, comments and docs are in English.

## Getting started

You need [Node.js](https://nodejs.org) 22.18 or newer.

```bash
npm install      # first time only
npm run dev      # opens the game at http://localhost:5173
```

| Command                 | What it does                                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `npm run dev`           | Runs the game locally and reloads when you save a file                                                   |
| `npm test`              | Runs the tests (fight rules + checks of the JSON files and images)                                       |
| `npm run test:watch`    | The tests in watch mode: reruns what changed on every save                                               |
| `npm run test:coverage` | The tests with coverage; fails below 80% (lines, branches, functions) on the game logic                  |
| `npm run typecheck`     | Checks the TypeScript types                                                                              |
| `npm run lint`          | ESLint (`eslint.config.js`)                                                                              |
| `npm run format`        | Formats everything with Prettier (`.prettierrc.json`); `format:check` only checks                        |
| `npm run check`         | Typecheck + lint + format check + tests with coverage. **Run it before every commit** (CI runs the same) |
| `npm run build`         | Builds the final version into `dist/`                                                                    |

Coverage counts the code that can run without a browser: `src/core/`, `src/content/validate.ts`, `src/engine/pitch.ts` and `src/engine/settings.ts`. Screens, canvas drawing and audio are tried by playing the game. `npm run test:coverage` also writes an HTML report to `coverage/index.html`.

`npm install` also turns on a **pre-push hook** (`.githooks/pre-push`) that runs `npm run check` before every `git push` and aborts the push if anything fails. To skip it once: `git push --no-verify`.

While `npm run dev` runs, saving a code file or anything in `public/` (JSON, images, sounds) reloads the page. The game restarts from the first screen.

> Opening `index.html` directly (double-clicking it) doesn't work, because the browser blocks loading the JSON files. Always use `npm run dev`.

## Controls

There are six buttons, as in classic arcade games: **punch and kick, each light, medium and heavy**. Light is fast and deals little damage; heavy is slow to come out, reaches further and deals a lot (and leaves you open if it misses).

The keyboard uses a hitbox-style layout: the left hand moves, the right hand attacks.

|                              | Player 1                                                 | Player 2                                         |
| ---------------------------- | -------------------------------------------------------- | ------------------------------------------------ |
| Move / jump                  | A · S · D, Space to jump (W also jumps)                  | Arrows                                           |
| Light · medium · heavy punch | U · I · O                                                | Numpad 4 · 5 · 6                                 |
| Light · medium · heavy kick  | J · K · L                                                | Numpad 1 · 2 · 3                                 |
| Special key                  | P                                                        | Numpad 0                                         |
| Start / pause                | Enter (Space also confirms in menus)                     | Numpad Enter or Backspace                        |
| Crouch                       | S                                                        | ↓                                                |
| Special: projectile          | ↓ ↘ → + punch                                            | ↓ ↘ → + punch                                    |
| Special: rising uppercut     | → ↓ ↘ + punch                                            | → ↓ ↘ + punch                                    |
| Special: spinning rush       | ↓ ↙ ← + kick                                             | ↓ ↙ ← + kick                                     |
| Block                        | Hold back (crouching: ↙)                                 | Hold back (crouching: ↙)                         |
| Throw (up close)             | Light punch + light kick (U + J); with ← throws backward | Light punch + light kick; with → throws backward |

**Three specials per teacher**, as in Street Fighter:

- **Projectile** (↓ ↘ → + punch): crosses the screen. With light punch it comes out slow; with heavy, fast.
- **Rising uppercut** (→ ↓ ↘ + punch): rises with an uppercut, is invincible at the start, and knocks down. Great against jumpers. But if it misses, you're stuck on landing and can't block. Heavy punch rises higher and deals more.
- **Spinning rush** (↓ ↙ ← + kick): advances spinning and hits up to 3 times; the last hit knocks down. Heavy kick goes further.

Each one has its own cooldown. The special key (P, Numpad 0, LT on the gamepad, **ESP** on mobile) is a shortcut: alone it fires the projectile, with ↓ the uppercut and with ← or → the spin. It's easier, so it deals 20% less damage than the full command.

If you press two attacks together, the stronger one wins.

**The attacks, as in Street Fighter.** Each of the six buttons does a different attack standing, crouching (holding ↓) and jumping, for 18 attacks in total:

- **Standing** (`lp` … `hk`): can be blocked standing or crouching.
- **Crouching** (`clp` … `chk`): punches can be blocked either way; **crouching kicks are low** and can only be blocked **crouching** (↙). The **crouching heavy punch** goes up: it's the anti-air and knocks down whoever comes jumping. The **crouching heavy kick** is the **sweep**: reaches far and knocks down, but leaves you open if it misses.
- **Jumping** (`jlp` … `jhk`): hit from above and can only be blocked **standing**. Holding ↙ gets you hit.
- **Throw**: right next to the opponent, **light punch + light kick** together (the second can be pressed up to 3 frames later). Holding back throws the opponent to the other side; otherwise, forward. It can't be blocked, and it doesn't grab someone who is getting hit, blocking, jumping or down. The hand takes a moment to arrive: if the other isn't close, it whiffs and leaves you open. If both throw at the same time, they break free without damage.
- **Falling and getting up**: the sweep, the throw and any hit on someone in the air knock down. While down and getting up, nothing hits.
- Crouching, the body is lower: high attacks can go over it.

**Bonus stage:** on the title screen, **BÔNUS** puts one teacher in front of a parked car: wreck it within 30 seconds. All the attacks and specials work (and fill the meter for a MAX); throws don't. The car's drawings are `public/bonus/car.webp`, packed by `tools/car_sheet.py`; its big art (the fighter select and the portrait by its life bar) is `public/bonus/art.webp`, with its half-size copy `art-sd.webp`.

**Options:** on the title screen, pick **OPÇÕES** to toggle the old-TV (CRT) filter, let the game fill screens wider than 16:9, such as most phones (**TELA LARGA**: you see more of the stage, but distances and rules stay the same) and set the music and effects volume. The **C** key also toggles the filter. Everything is saved in the browser.

**Gamepad:** just plug it in (in Firefox, press a button for it to show up). The first gamepad connected is 1P, the second is 2P.

|                | In the fight                                                                                | In menus                 |
| -------------- | ------------------------------------------------------------------------------------------- | ------------------------ |
| Stick or D-pad | move / jump / crouch (diagonals come out easily for ↓ ↘ →)                                  | choose                   |
| X · Y · RB     | light · medium · heavy punch                                                                | X confirms               |
| A · B · RT     | light · medium · heavy kick                                                                 | A confirms · B goes back |
| LB             | throw (light punch + kick)                                                                  |                          |
| LT             | direct special, like mobile's **ESP** (alone: projectile; ▼ + LT: uppercut; ◀/▶ + LT: spin) |                          |
| START          | pause                                                                                       | confirm / 2P joins       |
| BACK           |                                                                                             | go back                  |

The gamepad rumbles when you get hit or block, hard on a knockout, and lightly in menus (when changing option and confirming). Buttons held at the moment a menu turns into a fight (or the other way around) only count after release, so the **A** that picked the fighter doesn't come out as a kick. Game sound only turns on with a key, click or touch: the browser doesn't count a gamepad button for that.

**Mobile:** on-screen buttons appear: the 3 punches on top, the 3 kicks below, and **ESP**, which fires the specials directly (doing ↓ ↘ → on touch is hard). To move, tap or slide on the arrow pad on the left (tap → twice to dash). The buttons only show during the fight; in the menus, tap what you want (on the stages, swipe).

---

## ➕ Adding a teacher

1. Copy the `public/fighters/_modelo` folder and rename the copy (e.g. `public/fighters/prof-ana`).
   Use only lowercase letters, numbers and hyphens.
2. Edit the new folder's `fighter.json` (see the fields below).
3. Add the folder name to `public/fighters/index.json`:
   ```json
   ["chamy", "tio-gui", "prof-ana"]
   ```
4. Put the images in the folder (optional: without images, the game draws a placeholder figure with the JSON's colors).
5. Run `npm test`: if something is wrong, the test explains what.

### Key images

All of them are **optional**. If one is missing, the game uses `idle.png` instead (and lays it down on a K.O., for example).

| File                                | When it shows                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `idle.png`                          | Standing, on guard. **The most important one**                                                                                                                                                                                                                                                                                                                                                                  |
| `walk.png`                          | Walking                                                                                                                                                                                                                                                                                                                                                                                                         |
| `jump.png`                          | Jumping                                                                                                                                                                                                                                                                                                                                                                                                         |
| `punch.png`                         | Punching                                                                                                                                                                                                                                                                                                                                                                                                        |
| `kick.png`                          | Kicking                                                                                                                                                                                                                                                                                                                                                                                                         |
| `lp.png` … `hk.png`                 | Optional: one image per attack (light punch `lp`, medium `mp`, heavy `hp`; light kick `lk`, medium `mk`, heavy `hk`). Without them, uses `punch.png` / `kick.png`                                                                                                                                                                                                                                               |
| `crouch.png`                        | Crouching                                                                                                                                                                                                                                                                                                                                                                                                       |
| `clp.png` … `chk.png`               | Crouching attacks. Without them, uses the standing attack **squashed**                                                                                                                                                                                                                                                                                                                                          |
| `jlp.png` … `jhk.png`               | Jumping attacks. Without them, uses the standing attack                                                                                                                                                                                                                                                                                                                                                         |
| `crouchBlock.png` / `crouchHit.png` | Blocking / getting hit while crouching                                                                                                                                                                                                                                                                                                                                                                          |
| `throw.png`                         | Throwing (without it, uses the heavy punch)                                                                                                                                                                                                                                                                                                                                                                     |
| `rising.png` / `rush.png`           | Rising uppercut (without it, uses the crouching heavy punch) / spinning rush (without it, uses the heavy kick, mirrored to look like it's spinning)                                                                                                                                                                                                                                                             |
| `knockdown.png` / `getup.png`       | Down on the floor (without it, uses `ko.png`) / getting up                                                                                                                                                                                                                                                                                                                                                      |
| `special.png`                       | Firing the special                                                                                                                                                                                                                                                                                                                                                                                              |
| `hit.png`                           | Getting hit                                                                                                                                                                                                                                                                                                                                                                                                     |
| `block.png`                         | Blocking                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ko.png`                            | Defeated (lying on the floor)                                                                                                                                                                                                                                                                                                                                                                                   |
| `win.png`                           | Celebrating the win                                                                                                                                                                                                                                                                                                                                                                                             |
| `art.png`                           | Full-body art on the select screen (transparent background, high resolution). Without it, the sprite shows. With `"hudFace": { "x": 344, "y": 32, "size": 187 }` in fighter.json (the face square in art.png, in pixels), the select and fight portraits are crops of this art, and the hair and shoulders spill out of the frame uncut. Without `hudFace`, the portrait is the face cropped from the idle pose |
| `projectile.png`                    | The special's "shot" (without it, a musical note ♪ shows)                                                                                                                                                                                                                                                                                                                                                       |
| `rising-fx.png`                     | Optional: the rising uppercut's trail, a vertical column from the floor to the fist (without it, the game draws a column of fire in the special's color)                                                                                                                                                                                                                                                        |
| `rush-fx.png`                       | Optional: the spinning rush's whirlwind, wide and low, at waist height (without it, the game draws a whirlwind in the special's color)                                                                                                                                                                                                                                                                          |

The effects live **outside** the sprites: the game animates each one separately (the shot flies, the trail rises with the fighter, the whirlwind spins). So in the special poses, draw only the body.

**Rules for the images to line up:**

- All poses with **the same file size** (e.g. 256×256).
- **Transparent background** (PNG).
- The teacher **facing right**. The game mirrors it automatically when they turn around.
- **Feet touching the bottom edge**, centered horizontally.
- The on-screen height is controlled by `spriteHeight` in the JSON.
- If the images are pixel art, keep `"pixelArt": true` in `public/game.json`. If they are smooth drawings, use `false`.
- The menu music is the `"music"` in `public/game.json`, with the path from `public/` (e.g. `"menu/music.mp3"`). `"selectMusic"` (optional) is a quieter version of it for the fighter select: both run together, so it needs exactly the same length. `"musicLoopFrom"` (optional) is the second the loop goes back to, when the song opens with an intro that should play only once.
- The background video of the title and options screens is `"menuVideo"` (e.g. `"menu/background.mp4"`). It loops, without sound; leave it `""` for a black background.

**Tip for generating with AI:** first generate `idle.png` from the photo. Then, for each pose, use that image as a reference and ask for the same person, same outfit and same style, changing only the pose. Example prompt: _"16-bit fighting game pixel art, full body, facing right, transparent background, throwing a punch"_. Generate everything at the same size.

### Sprite sheet (animation with several frames)

Instead of one image per pose, you can use **a single image with all poses in a grid**, `sheet.png`. That allows animation: walking with 4 steps, windup and punch, etc.

```
┌────────┬────────┬────────┬────────┐
│ 0 idle │ 1 walk │ 2 walk │ 3 walk │   frames are numbered from left
├────────┼────────┼────────┼────────┤   to right, top to bottom,
│4 block │   5    │   6    │   7    │   starting at 0
├────────┼────────┼────────┼────────┤
│8 punch │ 9 kick │10 jump │11 spec.│
├────────┼────────┼────────┼────────┤
│ 12     │ 13 hit │ 14 ko  │ 15 win │
└────────┴────────┴────────┴────────┘
```

In `fighter.json`, give the grid and which frame each pose is:

```json
"spriteHeight": 130,
"sheet": {
  "cols": 4,
  "rows": 4,
  "fps": 8,
  "feet": 10,
  "frames": {
    "idle": 0,
    "walk": [1, 2, 3, 2],
    "block": 4,
    "punch": [7, 8],
    "kick": 9,
    "jump": 10,
    "special": 11,
    "hit": 13,
    "ko": 14,
    "win": 15
  }
}
```

| Field           | What it is                                                                                                                                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `cols` / `rows` | Grid columns and rows. Each frame's size is computed automatically (e.g. 1024×1024 at 4×4 = 256 frames)                                         |
| `frames`        | The frame for each pose. A number keeps the pose still; a list animates it                                                                      |
| `fps`           | Animation speed, in frames per second (default 8)                                                                                               |
| `feet`          | How many image pixels are left between the feet and the frame's bottom edge (default 0). Increase it if the teacher is "sinking" into the floor |
| `spriteHeight`  | With a sprite sheet, it's the height of the **whole frame** on screen (not just the body)                                                       |

- `idle` and `walk` loop nonstop. The other poses play once and hold on the last frame.
- `intro` plays while the round is announced (before "LUTEM!"), once, starting half a second in (after the screen transition; keep it to about 1.2 s) and holding its last frame; end it on the guard so it flows into `idle`. Without it, the fighter just stands in `idle`.
- In `punch`, `kick` and `special`, **the last frame in the list is the one where the attack hits**; the earlier ones are the windup.
- Each of the six attacks can have its own frames: `lp`, `mp`, `hp` (light, medium, heavy punch) and `lk`, `mk`, `hk` (kick). Whatever isn't in `frames` uses the `punch` or `kick` ones. E.g.: `"hp": [12, 13, 14]`.
- Crouching (`clp`…`chk`) and jumping (`jlp`…`jhk`) attacks, and the poses `crouch`, `crouchBlock`, `crouchHit`, `throw`, `knockdown` and `getup` also go in `frames`. Without them, the game uses a similar pose: the crouching attack uses the standing one squashed, the air attack uses the standing one, `knockdown` uses `ko`.
- A pose not in `frames` (nor a similar one) uses the `idle` frame.
- The alignment rules are the same as above: facing right, transparent background, feet at the same height in every frame.
- `npm test` warns if the image doesn't divide evenly into the grid or if a frame number doesn't exist.

**With AI:** ask for the whole sheet at once, for example _"16-bit fighting game pixel art sprite sheet, 4×4 grid of equal frames, the same person in all of them, full body, facing right, transparent background. Row 1: on guard, walking (3 steps). Row 2: blocking... "_. Then check the frame numbers and adjust `frames`.

**Crooked sheet?** AI-made sheets almost never come out with an exact grid: the cells have uneven sizes, the feet sit at different heights and effects spill into the neighboring cell. The script below separates each figure, builds a clean grid and puts the feet at the base of each cell (only needs Pillow: `pip install pillow`):

```bash
python3 tools/repack_sheet.py ~/Downloads/sheet.png public/fighters/<id>/sheet.png --cols 4 --rows 5 --jump 7
```

`--jump` is the number of the jump frame, which stays in the air.

With `--each`, every frame gets its lowest pixel at the cell's base, even the air frames (jump, jumping attacks, uppercut): the game is what raises the fighter. That's the right way for the full sheet below.

**Full sheet (64 frames, with the 18 attacks and the 3 specials):** the ready-made AI prompt, with the frame order and the `frames` snippet for `fighter.json`, is in [tools/sprite-prompt.md](tools/sprite-prompt.md). The sheet is generated in 16 strips of 4 poses (in a single image, the figures come out small and without detail), and `tools/build_sheet.py` joins the strips into `sheet.png`, all at the same size:

```bash
python3 tools/build_sheet.py public/fighters/<id>/sheet.png ~/Downloads/<id>-strips/strip*.png
```

The effects (the shot, the uppercut trail, the spin's whirlwind) **don't go in the sprite**: the game draws and animates them separately (see `projectile.png`, `rising-fx.png` and `rush-fx.png` above). At the end it prints how much of the cell the idle pose fills; use that to adjust `spriteHeight` until the fighter is the right size.

### `fighter.json` fields

Only `name` is required. Everything else has a default value (see `src/core/config.ts`).

| Field              | What it is                                                                                                                                                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`             | Name shown in the game                                                                                                                                                                                                 |
| `instrument`       | Shown below the name on the select screen                                                                                                                                                                              |
| `nickname`         | Sobriquet shown under the name on the select screen                                                                                                                                                                    |
| `heightCm`         | The person's real height in cm. The game computes the on-screen size and the collision body on its own, by measuring the drawing (replaces `spriteHeight`)                                                             |
| `build`            | Build: `"slim"`, `"normal"` or `"big"` (changes the collision body width)                                                                                                                                              |
| `height` / `width` | Collision body size, in game pixels (default 80 × 28). If given, it overrides `heightCm` and `build`                                                                                                                   |
| `spriteHeight`     | Height at which the images appear on screen (use `heightCm` instead)                                                                                                                                                   |
| `sheet`            | Optional: sprite sheet with animation (see above)                                                                                                                                                                      |
| `colors`           | Placeholder figure colors (`skin`, `hair`, `shirt`, `pants`)                                                                                                                                                           |
| `stats.hp`         | Life (default 100)                                                                                                                                                                                                     |
| `stats.speed`      | Walking speed (default 2)                                                                                                                                                                                              |
| `stats.jump`       | Jump strength (default 7)                                                                                                                                                                                              |
| `attacks`          | The 18 attacks: standing `lp`, `mp`, `hp`, `lk`, `mk`, `hk`; crouching `clp` … `chk`; jumping `jlp` … `jhk` (see below)                                                                                                |
| `special`          | The projectile: name, damage, speed, cooldown, symbol and color. `size` is the projectile's size on screen (default 28; the hit area grows with it)                                                                    |
| `rising`           | The rising uppercut: `name`, `color`, `damage`, `startup` (frames on the ground), `invuln` (invincible frames), `rise` (rising strength), `forward`, `reach`, `recovery` (frames stuck on landing), `cooldown`, `push` |
| `rush`             | The spinning rush: `name`, `color`, `damage` (per hit), `hits`, `startup`, `duration` (frames advancing), `speed`, `reach`, `y`/`h` (height of the hit area), `recovery`, `cooldown`, `push`                           |
| `quotes.win`       | Victory quote                                                                                                                                                                                                          |
| `sounds`           | The teacher's sounds (see below)                                                                                                                                                                                       |

**Attacks** (counted in frames; the game runs at 60 frames per second):

- `startup`: frames until the attack becomes active. Lower is faster.
- `active`: frames in which the attack can hit.
- `recovery`: frames stuck after the attack. Higher is riskier.
- `damage`: damage.
- `reach`: reach, from the center of the body.
- `y` / `h`: height where the attack hits (from the feet) and the size of that area.
- `push`: how far the attack pushes the opponent.
- `level` (optional): how the attack must be blocked. `"mid"` (standing or crouching, the default for standing attacks), `"low"` (crouching only; default for crouching kicks) or `"overhead"` (standing only; default for jumping attacks).
- `knockdown` (optional): `true` makes the attack knock down (default only on the sweep, `chk`).
- On jumping attacks, `y` can be negative: the hit area starts below the feet (jumping onto the opponent).

To balance: a heavy attack should be slow (larger `startup` and `recovery`).

You only need to give what you want to change; the rest comes from the defaults. **Shortcut:** give only `"punch"` and `"kick"` (the old format) and they become the **medium** punch and kick; the game derives the light (faster, less damage, less reach) and heavy (slower, more damage, more reach) versions on its own:

```json
"attacks": {
  "punch": { "damage": 8 },
  "kick": { "damage": 10, "reach": 46 },
  "hk": { "damage": 18 }
}
```

### Sounds and voices

Record each sound as `.ogg` or `.mp3` inside `sounds/` and point to it in the JSON:

```json
"sounds": {
  "attack": "sounds/hah.ogg",
  "special": "sounds/onda-sonora.ogg",
  "hit": "sounds/ai.ogg",
  "ko": "sounds/nao.ogg",
  "win": "sounds/vitoria.ogg",
  "select": "sounds/nome.ogg"
}
```

`"rush"` (optional) is the teacher's own spinning-rush sound, cut to the length of the spin; without it the shared one plays. Any sound can also be a list of files: a random one plays each time.

`"voiceLight"`, `"voiceMedium"`, `"voiceHeavy"`, `"voiceSpecial"` (or one for each special: `"voiceProjectile"`, `"voiceRising"` for the uppercut, `"voiceRush"` for the spin), `"voiceHit"` and `"voiceKo"` (optional) are the teacher's shouts. Unlike the sounds above, they play on top of the punches and swings, and not every time: most attacks (fewer when many come in a row), some hits taken, and always on specials and the K.O. (the K.O. and the MAX specials with a long arcade echo).

Without a configured sound, the game plays a retro beep. The test warns if a listed file doesn't exist.

`"select"` is the **teacher's name spoken by the announcer** when they're picked on the select screen: it plays with the same arcade echo as the fight lines (see below).

### Announcer

The announcer's recorded lines live in `public/announcer/`, and `announcer.json` names the file for each one:

```json
{
  "round-1": "round-1.mp3",
  "round-2": "round-2.mp3",
  "round-3": "round-3.mp3",
  "lutem": "lutem.mp3",
  "nocaute": "nocaute.mp3"
}
```

The lines the game looks for:

| Line                                     | When it plays                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------------- |
| `round-1`, `round-2`, `round-3`…         | Start of each round                                                           |
| `round-final`                            | On the deciding round, instead of the number (optional)                       |
| `lutem`                                  | "LUTEM!" ("FIGHT!")                                                           |
| `nocaute`, `tempo`                       | End of the round by K.O. or by time                                           |
| `venceu-<teacher folder>`                | Who won the fight, at the end (e.g. `venceu-chamy`)                           |
| `empate`, `perfeito`                     | Drawn round; win without taking a single hit                                  |
| `contagem-3`, `contagem-2`, `contagem-1` | Last 3 seconds on the clock                                                   |
| `eita`, `oloko`                          | "COMBO MONSTRO!" (5 hits in a row); picks at random among the ones that exist |

A line without a recording stays silent (the on-screen banner shows anyway); the game doesn't use the browser's voice.

Record **dry** (no echo), close to the microphone, in a quiet place, and clean it with:

```sh
tools/clean-voice.sh recording.mp4 public/announcer/lutem.mp3
```

The script (needs `ffmpeg`) removes hiss and rumble, trims the silence and the clicks before and after the speech, equalizes, compresses and gives all lines the same loudness, in mono. If the automatic trim gets it wrong, pass the start and end in seconds: `tools/clean-voice.sh input.mp4 output.mp3 0.40 1.75`.

The arcade announcer echo and reverb aren't in the file: the game adds them on the fly (`src/engine/announcer.ts`; the echo and reverb sizes are the constants at the top of the file). The style is a modern fighting game's: the voice gets deeper (the pitch drops without changing the duration), mono, centered, in a large stereo arena reverb, with a subtle echo that bounces from side to side; "Nocaute!" gets more echo and more arena.

---

## 🏟️ Adding a stage

1. Create `public/stages/stage-name/` with a `stage.json`:
   ```json
   {
     "name": "Auditório",
     "floor": 240,
     "width": 640,
     "music": "music.ogg",
     "lore": "Onde as turmas se apresentam no fim do semestre."
   }
   ```
   `lore` (optional) is a short paragraph shown below the name on stage select (about 3 lines fit).
2. Add `background.png` or `background.jpg` (and, if you like, an animated `background.mp4`) and the music.
3. Add the folder name to `public/stages/index.json`.

### The camera and the background

As in arcade fighting games, the stage is **wider than the screen**. The camera follows the point between the two teachers and the background scrolls left and right. The screen always shows 480×270; the screen edge works as a wall (the two are never more than a screen apart).

| Field   | What it is                                                                                                                                                                                          | Default  |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `width` | width of the whole stage, in game pixels (480 to 1440). 480 = static camera                                                                                                                         | 640      |
| `floor` | floor height on screen (100 to 270). Adjust until the feet stand on the drawn floor                                                                                                                 | 240      |
| `light` | color of the room's light on the fighters, e.g. `"#ff8a5c"`, or a list spread from the left edge to the right. Only the hue counts. Without it, it's measured from the background's brightest spots | measured |

### The background (`background.jpg` / `.png` and `background.mp4`)

Backgrounds are **16:9**, with `width` 640. The still stays at the generator's full resolution (never shrink it); the animated `background.mp4` is 1920×1080, with no sound and a static camera, and loops in place of the image (the still shows until it loads, and is the fallback). The picture is scaled to the stage width and pinned to the bottom of the screen: the top quarter is hidden and shows when someone jumps, and the fighters' feet land at about 92% of its height.

Everything else (the perspective layout guide, the prompts, the size of background people, and `tools/bg_frames.py`, which turns AI frames into the looping video) is in [`tools/background-prompt.md`](tools/background-prompt.md). `public/stages/sala-de-ensaio/` is the reference.

Without `background.png`/`.jpg`, the game draws a rehearsal room (brick wall, amplifiers, drum kit and spotlights) using the `colors`, with the stage name on a neon sign. In it, the wall moves slower than the floor, giving depth.

**16-bit music:** one approach that works well is converting the band's song to MIDI and playing it in a tracker with a Mega Drive/Super Nintendo sound, like [Furnace](https://github.com/tildearrow/furnace), then exporting to `.ogg`. Remember to ask each band for permission.

---

## 🌐 Publishing to GitHub Pages

1. Create the repository on GitHub and push the project (`git push`).
2. On GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. On every push to `main`, GitHub runs the tests and, if they pass, publishes the game at
   `https://YOUR-USER.github.io/REPO-NAME/`.

Pull requests also run the tests, but don't publish.
After the first `npm install`, commit `package-lock.json` and replace `npm install` with `npm ci` in `.github/workflows/deploy.yml`.

---

## 🗂️ How the code is organized

```
public/                 ← content (this is what you touch day to day)
  game.json             ← the game's title and subtitle
  fighters/             ← one folder per teacher + index.json
  stages/               ← one folder per stage + index.json
  announcer/            ← recorded announcer lines + announcer.json
  bonus/                ← the bonus stage's car
  menu/                 ← menu music and background video
src/
  core/                 ← game rules, no browser (that's why it can be tested)
    match.ts            ← rounds, time, hits, blocking, projectiles
    car.ts              ← the bonus stage: a teacher against a car
    fighter.ts          ← a fighter's states and moves
    ai.ts               ← the CPU
    motion.ts           ← commands like ↓ ↘ →
    animation.ts        ← which sprite-sheet frame to show
    controls.ts         ← button state and analog stick directions
    config.ts           ← constants and default values
  content/              ← loads and validates the JSON
  engine/               ← keyboard/gamepad/touch, sound and canvas drawing
    sfx.ts              ← synthesized sound effects (intros and "new challenger")
    announcer.ts        ← plays the recorded lines with the arcade echo
    pitch.ts            ← pitch shift for the announcer voice (pure, tested)
    logo.ts             ← the Allemande Fighter emblem (drawn as vectors, from the school's crest)
  scenes/               ← screens: coin, FABCOM intro, opening, select, fight
  main.ts               ← wires everything together
tests/                  ← tests (Vitest)
tools/                  ← sprite-sheet and voice-cleanup scripts
```

The main rule: **`src/core` doesn't know about the browser.** The fight reports what happened ("hit", "K.O.") through events, and it's the fight screen (`scenes/fight.ts`) that plays the sound and draws the spark. That way the rules are tested without opening the game.

### Ideas for later

- Different specials for each teacher (today everyone has the projectile, uppercut and spin)
- Story mode with a sequence of fights

## 📜 License

The game is split in two:

- **The code is open source**, under the [Apache License 2.0](LICENSE): everything in `src/`, `tests/` and `tools/`,
  plus the build and config files (`index.html`, `style.css`, `vite.config.ts` and the like). You may use, change
  and share it under that license's terms.
- **The content is not**: all rights reserved. That covers everything in `public/` (images, sprites, portraits,
  videos, songs, sound effects, voice recordings and the announcer) and the game's text (teacher, move and stage
  names, lore and dialogue), as well as the Allemande name and crest, which belong to the Escola de Música
  Allemande. The voices and faces belong to the people who lent them, and the songs to their artists (see the
  CRÉDITOS screen). Don't copy, reuse or redistribute any of it without permission.

To build on the code, replace the content in `public/` with your own.
