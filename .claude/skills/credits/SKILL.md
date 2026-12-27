---
name: credits
description: Keep the CRÉDITOS roll (public/game.json "credits") in step with the game. Use whenever a change adds, replaces or removes something someone made or lent (a teacher's voice or face, a song, sound effects, sprites, art, videos, a tool such as an AI generator), and when asked to change the credits or the license.
---

# Credits

The CRÉDITOS screen (`src/scenes/credits.ts`) rolls the sections of `"credits"` in `public/game.json`, in
order, and nothing else: teachers and stages are **not** added automatically. Each section is
`{ "title": "...", "names": ["...", ...] }`; the title is shown upper case, and an empty name (`""`) leaves a
small space inside a section (used between the songs). Everything shown is in Brazilian Portuguese.
`public/` is hand-formatted (Prettier skips it); keep one short section per line when it fits.

## When to touch it

Check the credits in the same change whenever one of these happens, and say what you changed (or that
nothing needed changing):

| Change                                         | Credits section                                                                                              |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| New teacher (voice recordings, photo/face)     | a "<Teacher>: voz e rosto" section with the person's full name                                               |
| Teacher removed                                | drop their "voz e rosto" section                                                                             |
| Stage or menu music added, replaced or removed | "Músicas": `"<Stage>: \"<Song>\" (<Band>)"`, then the musicians                                              |
| The user's own songs replace the Suno tracks   | "Músicas" entry under "Fabio Stoppa"; drop the Suno line once no Suno track is left; "Trilha original" stays |
| New sound effects from another source/creator  | "Efeitos sonoros" (source, then creators, a few per line)                                                    |
| Sprites/art/videos made with another tool      | "Sprites e artes" / "Vídeos de fundo"                                                                        |
| New collaborator (playtesters, thanks, etc.)   | a new section, e.g. "Testadores", "Agradecimentos especiais"                                                 |

Find where a file came from in the originals in `~/Projects/allemande-fighter-media/downloads` (private, don't
publish): `ffprobe -v error -show_entries format_tags <file>` shows the artist and "made with suno"; Pixabay
sounds are named `<creator>-<name>-<id>.mp3`. When the source or a name's spelling isn't known, ask the user
instead of guessing: these are real people.

## Fixed facts

- Fabio Stoppa: direção, direção de arte, design, programação (com a ajuda de Claude Code) and trilha original.
- Guilherme da Matta Marsi is Tio Gui (voice and face) and also plays in Lumme//Prismo ("Bleed", Ovis Aries).
- Alexandre Chamy da Costa São José is Chamy (voice and face) and also plays in Oaklore ("Bear Dance", Carvalho Retorcido).
- The stages play Fabio Stoppa's remixes of both songs: "Eletric Bard StoppMix" (Bear Dance) and "Replicant StoppMix"
  (Bleed), credited under each song's musicians; the bands' originals are in the media backup.
- Sala de Ensaio plays Fabio Stoppa's "Band Practice Medley", which quotes eight rock songs (listed in "Músicas",
  in playing order). The menu theme (both versions) is Fabio Stoppa's own; no Suno track is left.
- Use each person's full name everywhere it appears.
- The last section is "Licença" (code Apache 2.0, content all rights reserved); keep it last and in step
  with the "📜 License" section of `README.md` and the `LICENSE` file.

## After editing

`npm test` validates `game.json`. Run `npm run dev` and open CRÉDITOS to see that long lines fit (the screen is
480 px wide; split a line with " · " groups if it gets long).
