# Prompts: a new stage background

Two files per stage, in this order (the image is the reference for the video):

1. `background.png`: the still background (stage select preview, and the fallback when the video can't play)
2. `background.mp4` (optional): the same scene, looping, played behind the fight

Fill in the `[brackets]` before sending.

**Standard: everything is 16:9.** The still stays at the generator's full resolution, never
shrunk: on a 1440p screen the background is drawn about 3200 px wide, so anything smaller gets
stretched and loses detail. It can be `background.jpg` (the generator's file as is) or
`background.png` (a png wins over a jpg). The video is **1920 × 1080**: it's stretched a little
on big screens, but stays light to decode. Reference stage: `public/stages/sala-de-ensaio`. `stage.json` has `"width": 640`. The game scales the picture to the stage width (640 × 360 game
px, see `drawStage` in `src/engine/stage.ts`) and pins it to the bottom of the 480 × 270 screen.
So the top quarter is hidden, and a jump lifts the camera up to 32 px (`CAM_Y_MAX` in
`src/scenes/fight.ts`) to show some of it; `drawStage` keeps the area above the screen darkened
like the top of the screen, so the life bars stay readable during jumps. Image and video generators make 16:9 natively, and
the still and the video share the same floor line.

## Layout

![layout guide](background-guide.png)

`tools/background-guide.png` is a white perspective sheet of a room: floor grid, back wall and
ceiling converging to the horizon, people drawn at the right size for their depth, and the
game's zones on top (regenerate it with `python3 tools/background_guide.py`). Attach it to the
image prompt as a layout reference.

| Zone (from the top)  | What goes there                                                                                                         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 0–16%                | Never on screen: plain dark ceiling or sky, fading to near black at the top edge                                        |
| 16–25%               | Shown only during jumps: more ceiling, no bright lights                                                                 |
| 25–39%               | Behind the life bars: dark and quiet                                                                                    |
| 39–92%               | Calm band behind the fighters' bodies: no bright spots or busy detail (eye-catching things go to the sides and up high) |
| 35%                  | Where the ceiling meets the back wall (behind the life bars)                                                            |
| 58%                  | Horizon, at eye level: every standing person's head lines up just above it                                              |
| about 76%            | Where the back wall meets the floor; background people stand here                                                       |
| **92%**              | **Floor line**: the fighters' feet. The floor is empty from edge to edge                                                |
| left and right 12.5% | Only seen when the camera reaches that end of the stage                                                                 |

- **The floor line** is at **92%** of the height, the same on every stage (`FLOOR` = 240 in
  `src/core/config.ts`; y = 660 in the still, y = 825 in the video). If the picture comes out a bit
  off, fix the picture (crop or shift it): the floor height can't be changed per stage.
- **Scale of people.** A 1.75 m fighter is about 133 game px tall (`PX_PER_CM` × `FIGHTER_SCALE` in
  `src/core/config.ts`): about **37% of the picture's height**. People in the background stand
  further back, so they must be clearly smaller: about **20% at the back wall**, and **25% at
  most** for anyone standing closer. Anyone close to 37% looks like they're in the fight. With
  the camera at eye level, the heads of standing people all line up just above the horizon
  (58%): only their feet move up the floor as they get further away.
- The camera scrolls sideways across the extra width, so the scene must make sense as one wide
  panorama with no single centered subject.

---

## 1. Still image (`background.png`)

Pick **16:9** and the highest resolution the generator offers. Attach:

1. `tools/background-guide.png` (the layout)
2. an existing `background.png` as a style reference, so all stages look like the same game
3. optionally, a photo of the real place

```
A background stage for a retro 16-bit arcade fighting game (Street Fighter II / Darkstalkers era): detailed hand-painted pixel art, rich but limited palette, in the style of the attached stage background. 16:9 image.

Follow the attached layout guide for where things go, but do not draw any of its lines, labels, colors or figures: it is only a map.

Place: [PLACE, e.g. "a medieval tavern", "a neon nightclub", "the music school rehearsal room in the attached photo"]. Mood: [MOOD, e.g. "warm candlelight", "cold blue moonlight"]. Music theme: [MUSIC DETAIL, e.g. "an old lute on the wall, barrels, a small stage in the corner"]. Main colors: [2–3 COLORS].

Composition:
- A wide side-on view seen from the front at eye level, like a fighting-game stage: a back wall or skyline, and a flat floor running across the whole bottom of the image.
- One-point perspective as in the layout guide: the camera is at eye level, the horizon at about 58% of the image height, the ceiling meets the back wall at about 35%, and the back wall meets the floor at about 76%. In front of it, the floor continues toward the viewer down to the bottom edge.
- Floor line: the fighters' feet go at about 92% of the image height. The floor there and in front of the back wall is plain, clear and empty from left to right, with nothing standing on it. A subtle texture (planks, tiles, stone) is fine.
- The top quarter of the image is plain ceiling or sky that gets darker toward the top edge, ending almost black. No bright lights there.
- Keep the area behind where the fighters stand calm and mid-toned, with no bright lights or small busy details. Put the eye-catching props and light sources toward the left and right sides and up high on the walls.
- No single centered subject: the camera pans left and right across the scene.
- People: [NONE, or e.g. "a few patrons sitting at tables along the back wall", "a student band on a low riser against the back wall"]. They are background extras, standing at the back wall or behind a barrier, never on the front floor. Scale: two fighters will stand on the front floor at about 37% of the image height each, so anyone in the background must be clearly smaller: about a fifth of the image height at the back wall, a quarter at most closer in. Standing people's heads all line up at the horizon, as in the layout guide. Draw them dimmer and less saturated than the foreground; no one faces the viewer as a main character.
- No text, logos, brand names, signs with letters, UI, borders or frames.
```

### Fit it to the game

Copy the generator's file as it is, without resizing or re-encoding:

```bash
cp ~/Downloads/<id>.jpeg public/stages/<id>/background.jpg
```

Only if it isn't 16:9, crop the sides (never scale), keeping the full height so the floor line
stays where it is:

```bash
ffmpeg -i ~/Downloads/<id>.jpeg -vf "crop=ih*16/9:ih:(iw-ih*16/9)/2:0" -q:v 2 public/stages/<id>/background.jpg
```

### People too close? Expand the canvas

If the background people look as big as the fighters, don't regenerate the scene: make the canvas
bigger and let the generator fill only the borders. The game scales every background to the same
stage width, so a canvas 25% bigger makes everything in the image 80% as big next to the
fighters, and pasting the original back keeps its full detail.

```bash
python3 tools/bg_frames.py expand ~/Downloads/<image>.jpeg            # -> <image>-expand.png + .json
```

Send the `-expand.png` to the generator as an image edit:

```
Fill the flat gray border around the picture by extending the same place outward, in the exact same 16-bit pixel-art style, colors and lighting. Do not change, move, crop or redraw anything inside the existing picture. Keep the 16:9 shape. Top: continue the ceiling or sky, darker toward the top edge. Bottom: continue the same floor toward the viewer, completely empty. Sides: continue the walls with a calm detail or two. No new people, no text, logos, borders or frames. One seamless image.
```

Then paste the original back over the filled middle:

```bash
python3 tools/bg_frames.py merge ~/Downloads/<filled>.jpeg ~/Downloads/<image>.jpeg ~/Downloads/<image>-final.jpg \
  --layout ~/Downloads/<image>-expand.json
```

`--scale 1.4` makes everything about 70% as big.

## 2. Animation (`background.mp4`, optional)

### From still frames (recommended)

This is how Sala de Ensaio was made. In Google Flow, give it the finished still and ask for
variations of the same image where only the people move a little (the room, camera and framing
stay identical). Download about **8 frames** into one folder: short, steady cycles of small
pose changes read better than many unrelated poses, like arcade background extras. Then:

```bash
python3 tools/bg_frames.py frames ~/Downloads/<folder> public/stages/<id>
```

It checks the frames line up (a shifted or zoomed frame would make the room jitter), keeps the
room from one frame and pastes only what moves from the others (so walls and floor can't
flicker), picks the loop order with the smallest steps between neighbors, and writes:

- `background.mp4`: 1920 × 1080, 8 fps (`--fps`), looping
- `background.jpg`: the cleanest frame at full resolution, used as the still

It also prints a `colors.top` for `stage.json`. More than 8 frames in the folder: it picks the 8
that loop best (`--count` to change).

### From a video generator

Use an image-to-video generator with the finished still at full resolution. Pick **16:9**, the
highest resolution and a short clip (4–8 s). If the generator has a start/end frame mode (Kling,
Google Flow), put **the same image as both start and end frame**: the camera can't drift, nobody
walks off, and the loop is seamless on its own.

```
Animate this fighting-game stage background as a seamless ambient loop. The camera is completely static: no pan, zoom, tilt or shake. Keep the pixel-art style, the composition and the colors exactly as in the image.

Only small ambient motion: [MOTION, e.g. "candle flames flicker, smoke drifts slowly, lights pulse gently", "neon signs flicker, a disco ball turns, the crowd sways in place"]. People already in the image stay where they are and only move a little in place (sway, nod, raise a mug): they don't walk around, grow, or come toward the camera. The front floor stays still and empty. No new people appear, nothing enters or leaves the frame. No text. No sound.
```

In Kling, put `camera movement, zoom, pan, shake, people walking, new people, text, morphing,
changing size` in the negative prompt.

With a start/end frame loop, encode at 1080p and drop the audio:

```bash
ffmpeg -i ~/Downloads/<id>.mp4 -vf "scale=1920:1080:flags=lanczos" -an -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart public/stages/<id>/background.mp4
```

Otherwise make it ping-pong so the loop doesn't jump:

```bash
ffmpeg -i ~/Downloads/<id>.mp4 -filter_complex "[0:v]scale=1920:1080:flags=lanczos,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1[out]" \
  -map "[out]" -an -crf 18 -pix_fmt yuv420p -movflags +faststart public/stages/<id>/background.mp4
```

---

## Into the game

`public/stages/<id>/stage.json` (the lore is player-facing, so it's in Portuguese):

```json
{
  "name": "[NOME DO PALCO]",
  "floor": 240,
  "width": 640,
  "music": "../sala-de-ensaio/music.mp3",
  "lore": "[Cerca de duas frases sobre o lugar, em português.]",
  "colors": { "top": "#140a08", "bottom": "#3a1c10", "floor": "#24140e", "floorLine": "#c8742c" }
}
```

- Add `<id>` to `public/stages/index.json`.
- `floor` (100–270): run `npm run dev`, start a fight and nudge it until the feet touch the
  drawn floor.
- `colors` are only used when the image is missing (and `top` behind the life bars if a jump
  ever reaches past the picture): `bg_frames.py frames` prints a `top` taken from the picture.
- If the fighters don't stand out, change `BG_TINT` in `src/engine/stage.ts` rather than darkening the image.
- The fighters are tinted by the room's light, measured from the background's brightest spots. If
  those are a bright floor or a whiteboard rather than lamps, the tint looks off: set `"light"` to
  the color of the room's lamps (`"#ff8a5c"`), or a list of colors from left to right. Only the
  hue counts; `"#ffffff"` means no tint.

`npm test` checks `stage.json` (fields, `width` and `floor` ranges) but not the image or video
size: check the still is 16:9 with `file public/stages/<id>/background.jpg` and the video is
1920 × 1080 with `ffprobe -v error -show_entries stream=width,height public/stages/<id>/background.mp4`.
