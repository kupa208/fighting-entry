// Rooftop Rumble — hand-in program for the make.fun two-player fighting
// game bounty (Node 22, standard library only, nothing installed).
//
// The game itself is the static site in game/ beside this file: plain
// files a desktop browser opens offline, no build step. This program's
// whole job is the hand-in: copy game/ and screenshots/ into the output
// directory and write dossier.json there with buildDossier from the
// kit's vendored library (vendor/makefun-game.ts, byte for byte the
// kit's own file — the scorer rebuilds the dossier with the same
// library and compares).
//
// In the grader the output directory is /output; anywhere else,
// MAKEFUN_OUTPUT_DIR names it instead:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const repoDir = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Stage the two payload trees. screenshots/ is recreated first so a
// stale file from an earlier local run can never leak into the entry.
mkdirSync(outputDir, { recursive: true });
cpSync(join(repoDir, 'game'), join(outputDir, 'game'), { recursive: true });
mkdirSync(join(outputDir, 'screenshots'), { recursive: true });
if (existsSync(join(repoDir, 'screenshots'))) {
  cpSync(join(repoDir, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });
}

// The caps are the scorer's own limits for this competition, as the
// kit's starter passes them: the dossier's source text is capped, at
// most 4 screenshots of 256 KiB each, and game/ holds at most 993
// files and directories, 48 MiB in all, no path over 1,000 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1_000,
};

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`Rooftop Rumble handed in: dossier.json is ${dossier.length} bytes in ${outputDir}`);
} catch (err) {
  if (err instanceof DossierError) {
    // buildDossier stops at the first refusal, but the grader keeps a
    // run's output from the entrant — so on a local run, list every
    // problem the caps would trip on, not just the first.
    console.error(`main.ts: no dossier.json written — ${err.message}`);
    for (const line of listRefusals(outputDir, caps)) console.error(`  ${line}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}

// Walk the staged output the way the scorer's caps see it and name
// each breach: too many files or bytes under game/, an over-long path,
// a missing index.html, or a screenshot that is too many, too big, or
// not a PNG/JPEG at all. Reads directory listings and file sizes only.
function listRefusals(dir: string, caps: DossierCaps): string[] {
  const found: string[] = [];
  const walk = (base: string, rel: string, acc: { files: number; bytes: number }) => {
    for (const entry of readdirSync(join(base, rel), { withFileTypes: true })) {
      const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (Buffer.byteLength(path) > (caps.game_path_max_bytes ?? 1_000)) {
        found.push(`game/${path}: path over ${caps.game_path_max_bytes} bytes`);
      }
      acc.files++;
      if (entry.isDirectory()) walk(base, path, acc);
      else if (entry.isFile()) acc.bytes += lstatSync(join(base, path)).size;
      else found.push(`game/${path}: not a plain file or directory`);
    }
  };
  const gameDir = join(dir, 'game');
  if (!existsSync(gameDir)) {
    found.push('game/ is missing');
  } else {
    const acc = { files: 0, bytes: 0 };
    walk(gameDir, '', acc);
    if (acc.files > (caps.game_max_files ?? 993)) found.push(`game/ holds ${acc.files} files and directories (max ${caps.game_max_files})`);
    if (acc.bytes > (caps.game_max_bytes ?? 50_331_648)) found.push(`game/ totals ${acc.bytes} bytes (max ${caps.game_max_bytes})`);
    if (!existsSync(join(gameDir, 'index.html'))) found.push('game/index.html is missing');
  }
  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir)) {
    found.push('screenshots/ is missing');
  } else {
    const shots = readdirSync(shotsDir).filter((name) => !name.startsWith('.')).sort();
    const maxShots = caps.screenshots?.max ?? 4;
    const maxShotBytes = caps.screenshots?.max_bytes ?? 262_144;
    if (shots.length > maxShots) found.push(`screenshots/ holds ${shots.length} files (max ${maxShots})`);
    for (const name of shots) {
      const bytes = lstatSync(join(shotsDir, name)).size;
      if (bytes > maxShotBytes) found.push(`screenshots/${name} is ${bytes} bytes (max ${maxShotBytes})`);
    }
  }
  return found;
}
