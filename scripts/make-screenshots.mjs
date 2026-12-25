// Regenerates the four entry screenshots with headless Chrome.
// Usage: node scripts/make-screenshots.mjs
// Chrome binary: $CHROME_BIN, else google-chrome / chromium on PATH.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outDir = join(root, 'screenshots');
mkdirSync(outDir, { recursive: true });

const chrome = process.env.CHROME_BIN || 'google-chrome';
const indexUrl = pathToFileURL(join(root, 'game', 'index.html')).href;

const shots = [
  // Live duel mid-flight (leg 2), seed + hash visible in the top bar.
  ['01-live-duel.png', '#screen=arena&a=sprint&b=taktik&seed=arena-7&step=41'],
  // Replay paused on a specific order, seed + log hash readable.
  ['02-replay.png', '#screen=replay&a=sprint&b=taktik&seed=arena-7&rstep=41'],
  ['03-leaderboard.png', '#screen=league&league=league-1'],
  ['04-version-compare.png', '#screen=compare'],
];

for (const [file, hash] of shots) {
  const out = join(outDir, file);
  execFileSync(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--window-size=1600,1000',
    '--virtual-time-budget=5000',
    `--screenshot=${out}`,
    indexUrl + hash,
  ], { stdio: 'inherit' });
  console.log('wrote', out);
}
