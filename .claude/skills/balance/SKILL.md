---
name: balance
description: Check the game's balance with the deterministic CPU × CPU script (tools/balance.ts) and report how a change moved it. Use after ANY change that can touch gameplay (src/core/ rules, AI, config constants, any fighter.json number or box, specials, meter, timing), when asked whether the game is balanced, or before tuning a teacher's stats.
---

# Balance

`npm run balance` plays CPU against CPU: every pair of teachers in `public/fighters/index.json` (mirrors too),
at each CPU level (FÁCIL, NORMAL, DIFÍCIL), 300 games per pairing, sides swapped every other game, the default
match rules (3 rounds, 60 s). Fighters are built as the game's loader builds them (`tools/lib/fighters.ts`:
size from `heightCm` and the idle drawing, boxes fitted to the body, `FIGHTER_SCALE`). The CPUs' randomness is
seeded, so the same code and data always give the same numbers: about 15 s for two teachers.

It prints, per pairing: wins (a-b-draws), a's win %, average damage, hits, blocked hits, throws, specials,
punish counters, match length and the winner's life left; then a **fingerprint** (a hash of every number) and
the comparison with the stored reference `tools/balance.json`:

- `gameplay unchanged`: same fingerprint. The change didn't touch gameplay at all.
- `GAMEPLAY CHANGED`: one line per pairing, old → new wins, with notes for a win-rate move of 10 points or
  more, damage moved by 10% or more, or matches 10 s longer/shorter.

## The rule

After any change to `src/core/`, `src/content/loader.ts` sizing, or a `public/fighters/*/fighter.json`, run
`npm run balance` and **tell the user in the reply**: "gameplay unchanged", or the changed pairings with the
notes (a short table). Do it even when the change wasn't meant to touch gameplay: that's the point.
Then, only once the user accepts the change, `npm run balance -- --save` and include `tools/balance.json` in the
same commit, so the reference always matches the code.

## Reading the numbers

- Noise: with 300 games, a win rate is ±6 points (two standard deviations). A mirror's split shows it: a
  mirror should be close to 50%; 44–56 is noise. Moves smaller than ~10 points between runs of different code
  mean little; the fingerprint still says _something_ changed.
- More games for a closer look: `npm run balance -- --games 1000` (not compared to the reference, which has 300).
- CPU × CPU measures the teachers _as the CPU plays them_: a charge teacher the CPU plays badly looks weaker
  than they are. Check whether the gap is in the stats or in the AI before changing a teacher (e.g. compare
  damage per hit and hits landed; try the change in the script before editing the JSON for real).
- FÁCIL and NORMAL lean on the AI's habits; DIFÍCIL (`skill = 1`) is the fairest test of the teachers.

## Experiments

To try a stat without editing the files, copy `tools/balance.ts` to the scratchpad, change the `def` after
`loadTeacher(id)` (e.g. `def.stats.hp = 100`), run it with `node`, and compare. Never `--save` an experiment.
