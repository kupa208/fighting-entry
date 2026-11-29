# Rooftop Rumble

[![Bounty](https://make.fun/badge/best-two-player-fighting-game-20261129-1200.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200)
[![Rank](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/rank.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200)
[![Repo rank](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/kupa208/fighting-entry/rank.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200)
[![Reward](https://make.fun/badge/best-two-player-fighting-game-20261129-1200/kupa208/fighting-entry/reward.svg)](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200)

A two-player fighting game for the make.fun bounty
[Make the best two-player fighting game](https://make.fun/bounty/best-two-player-fighting-game-20261129-1200).

Two fighters, one rooftop. **Rooftop Rumble** is a complete fighting game
that runs offline in a desktop browser from its own static files — no
libraries, no build step, no network. Punch, kick, block and build meter
for a special; first to 2 rounds takes the match.

## What's in the game

- **Two fighters**: KAZE, The Swift Wind (fast jabs, Gale Bolt special)
  and BRUNO, The Mountain (slow, heavy hits, Ember Wave special).
- **Real fighting-game systems**: punch/kick/special with startup, active
  and recovery frames; block with chip damage; jumps, hitstun, knockback,
  hitstop freeze frames, screen shake, particles and floating damage text;
  a meter that builds as you fight and spends 50 on a special projectile.
- **Two ways to play**: VS CPU (a CPU opponent that approaches, blocks,
  jumps in and spends meter) or local 2-player on one keyboard.
- **Three arenas**: Dojo, Rooftop dusk and Neon street, each with its own
  palette, skyline and details.
- **Best of 3 rounds** with a 60-second timer and round-win pips.
- Synthesized WebAudio sound: punches, kicks, blocks, specials and K.O.
  No audio files.

## Layout

- `main.ts` — the hand-in program (Node 22): copies the game into the
  output directory and writes the dossier via the kit's
  `vendor/makefun-game.ts`, which is byte-for-byte the kit's own file.
- `game/` — the playable game: `index.html` plus `src/main.js` (loop,
  input, rendering, arenas, deterministic `?shot=` scenes),
  `src/fighters.js` (fighters, moves, CPU brain) and `src/audio.js`.
- `screenshots/` — four renders of the game's own deterministic `?shot=`
  scenes: the title/select screen, a mid-fight punch landing in the
  dojo, a special projectile connecting on the rooftop, and a K.O. on
  Neon street.
- `serve.ts` — a tiny local server for playing the game.

## Play it locally

```sh
node serve.ts        # then open http://localhost:8080
```

P1: A/D move · W jump · S block · F punch · G kick · H special.
P2: ←/→ move · ↑ jump · ↓ block · , punch · . kick · / special.
Space pauses.

## License

MIT — see `LICENSE`.
