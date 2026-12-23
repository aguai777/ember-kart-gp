// EMBER KART GP entry builder for make.fun (Node 22, no build step).
//
// Copies game/ and screenshots/ into the output directory and writes
// dossier.json there with the vendored buildDossier, under the bounty's
// caps. Run it with:
//
//   node main.ts
//
// The output directory is $MAKEFUN_OUTPUT_DIR when set, else /output.

import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const repoDir: string = dirname(fileURLToPath(import.meta.url));
const outputDir: string = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

if (outputDir === resolve(repoDir)) {
  throw new Error('MAKEFUN_OUTPUT_DIR must not be the repository directory itself');
}

// Fail early with a plain message if the entry is incomplete, instead of
// copying half an entry and letting the dossier builder complain later.
if (!existsSync(join(repoDir, 'game', 'index.html'))) {
  throw new Error('game/index.html is missing: the game is a static page under game/');
}
const screenshotCount: number = readdirSync(join(repoDir, 'screenshots'))
  .filter((name: string) => /\.(png|jpe?g)$/i.test(name)).length;
if (screenshotCount < 3 || screenshotCount > 4) {
  throw new Error(`screenshots/ must hold 3 or 4 PNG/JPEG images, found ${screenshotCount}`);
}

// Start from a clean slate for the parts this entry owns, so a stale file
// from an earlier build can never leak into the dossier.
mkdirSync(outputDir, { recursive: true });
for (const part of ['game', 'screenshots', 'dossier.json']) {
  rmSync(join(outputDir, part), { recursive: true, force: true });
}

cpSync(join(repoDir, 'game'), join(outputDir, 'game'), { recursive: true });
cpSync(join(repoDir, 'screenshots'), join(outputDir, 'screenshots'), { recursive: true });

const dossier: Uint8Array = buildDossier(outputDir, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});
writeFileSync(join(outputDir, 'dossier.json'), dossier);

console.log(`EMBER KART GP: wrote game/, ${screenshotCount} screenshots and dossier.json (${dossier.length} bytes) to ${outputDir}`);
