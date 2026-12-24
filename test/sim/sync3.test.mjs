// Sync with the web version open twice, and with a restored copy. npm run test:sync
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { start, open } from './harness.mjs';
import { serve } from '../../server/local.mjs';
let srv, sim; before(async () => { srv = await serve(8799); sim = await start({ sync: srv.url }); }); after(async () => { await sim.stop(); await srv.stop(); });
const at = Date.parse('2027-01-11T09:00:00+03:00'), calm = { reminders: [], meals: [], guards: { sleep: false, night: false, screen: false }, settings: { coach: false } };
const titles = p => p.evaluate(() => JSON.parse(localStorage.lumina).tasks.map(x => x.title).sort());
const settle = async (...ps) => { for (let i = 0; i < 8; i++) { for (const p of ps) await p.clock.runFor(1100); await new Promise(r => setTimeout(r, 120)); } };
async function sign(page, how) {
  await page.click('#openSettings'); await page.click('#account > summary');
  await page.fill('#signin [name=email]', 'two@x.test'); await page.fill('#signin [name=password]', 'four quiet words here');
  await page.click(`#signin button[value=${how}]`);
  await page.waitForSelector('#signedIn', { state: 'visible', timeout: 20000 }); await page.click('#closeSettings');
}
const add = async (page, title) => { await page.click('#fab'); await page.fill('#aTitle', title); await page.click('#aAdd'); };

test('two tabs signed in, and a copy put back: every device ends up with the same day', async () => {
  const a = await open(sim, { device: 'browser', at, state: { ...calm, tasks: [] } }), ph = await open(sim, { at, state: { ...calm, tasks: [] } });
  await add(a.page, 'Old one'); await sign(a.page, 'up');
  const b = await a.ctx.newPage(); await b.clock.install({ time: at + 40000 }); await b.goto(sim.url);
  await sign(ph.page, 'in'); await settle(a.page, b, ph.page);
  await add(b, 'From the second tab'); await settle(a.page, b, ph.page);
  assert.deepEqual(await titles(ph.page), ['From the second tab', 'Old one']);

  await a.page.click('#openSettings'); await a.page.click('details.sect:has(#copySave) > summary');
  const [dl] = await Promise.all([a.page.waitForEvent('download'), a.page.click('#copySave')]), copy = fs.readFileSync(await dl.path());
  await a.page.click('#closeSettings');
  await a.page.click('#plan [aria-label="Remove Old one"]'); await settle(a.page, b, ph.page);
  for (const p of [a.page, b, ph.page]) assert.deepEqual(await titles(p), ['From the second tab'], 'removed stays removed everywhere');

  await a.page.click('#openSettings'); await a.page.setInputFiles('#copyFile', { name: 'c.json', mimeType: 'application/json', buffer: copy });
  await Promise.all([a.page.waitForEvent('load'), a.page.click('#askOk')]); await settle(a.page, b, ph.page);
  for (const p of [a.page, b, ph.page]) assert.deepEqual(await titles(p), ['From the second tab', 'Old one']);
  assert.deepEqual([...a.errors, ...ph.errors], []);
  await a.close(); await ph.close();
});
