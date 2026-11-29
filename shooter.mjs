// fighting-shots.mjs — play-tests Rooftop Rumble in headless Chromium
// (start a match, throw punches, check a round can end), then takes the
// four entry screenshots from the game's own deterministic ?shot= scenes.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE = 'http://localhost:8128';
const OUT = '/home/hatch/workspace/makefun/fighting/fighting-entry/screenshots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const errors = [];
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });

// --- Interaction test ------------------------------------------------------
await page.goto(BASE + '/', { waitUntil: 'load' });
await page.waitForTimeout(600);
console.log('menu visible ->', await page.evaluate(() => getComputedStyle(document.getElementById('menu')).display));
await page.click('#startBtn');
await page.waitForTimeout(1500);
console.log('screen after start ->', await page.evaluate(() => window.__game.screen));
console.log('phase after intro wait ->', await page.evaluate(() => window.__game.phase));
// walk forward and punch a few times (CPU may drift, so close the gap first)
await page.evaluate(() => { window.__game.p2.x = window.__game.p1.x + 70; window.__game.p2.vx = 0; });
await page.keyboard.down('KeyF');
await page.waitForTimeout(120);
await page.keyboard.up('KeyF');
await page.waitForTimeout(300);
console.log('p2 hp after 1 punch ->', await page.evaluate(() => window.__game.p2.hp));
for (let i = 0; i < 5; i++) {
  await page.evaluate(() => { window.__game.p2.x = window.__game.p1.x + 70; });
  await page.keyboard.down('KeyF');
  await page.waitForTimeout(120);
  await page.keyboard.up('KeyF');
  await page.waitForTimeout(300);
}
console.log('p2 hp after punches ->', await page.evaluate(() => window.__game.p2.hp));
console.log('p1 meter ->', await page.evaluate(() => window.__game.p1.meter));
// special: give meter, fire, check a projectile exists
await page.evaluate(() => { window.__game.p1.meter = 100; window.__game.p2.x = window.__game.p1.x + 300; });
await page.keyboard.down('KeyH');
await page.waitForTimeout(120);
await page.keyboard.up('KeyH');
await page.waitForTimeout(500);
console.log('projectiles after special ->', await page.evaluate(() => window.__game.projectiles.length));
console.log('p1 meter after special ->', await page.evaluate(() => window.__game.p1.meter));
// force a KO path: switch P2 to human control (no input = stands still),
// put P2 next to P1, unblocked, at 2 hp, then kick
await page.evaluate(() => {
  const g = window.__game;
  g.mode = 'versus';
  g.p2.hp = 2; g.p2.x = g.p1.x + 70; g.p2.blocking = false; g.p2.state = 'idle';
  g.p1.state = 'idle'; g.p1.move = null;
});
await page.keyboard.down('KeyG');
await page.waitForTimeout(150);
await page.keyboard.up('KeyG');
await page.waitForTimeout(400);
console.log('phase after KO hit ->', await page.evaluate(() => window.__game.phase));
await page.waitForTimeout(2600);
console.log('round after KO ->', await page.evaluate(() => window.__game.round + '/' + window.__game.phase));
console.log('interaction errors:', errors.length ? errors : 'none');

// --- The four entry screenshots ---------------------------------------------
const shots = [
  ['1-select.jpg', 'select'],
  ['2-dojo.jpg', 'dojo'],
  ['3-special.jpg', 'special'],
  ['4-ko.jpg', 'ko'],
];
for (const [file, scene] of shots) {
  await page.goto(`${BASE}/?shot=${scene}&seed=1`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__shotReady === true, null, { timeout: 10000 });
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/${file}`, type: 'jpeg', quality: 82 });
  console.log('shot ->', file);
}
await browser.close();
console.log('done; shot errors:', errors.length ? errors : 'none');
if (errors.length) process.exitCode = 2;
