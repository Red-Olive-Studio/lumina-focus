// Nothing typed gets lost, and the first day starts clean.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, open } from './harness.mjs';
let sim; before(async () => { sim = await start(); }); after(() => sim.stop());
const at = +new Date('2026-12-24T10:00:00+03:00');
const add = async (page, title, when) => { await page.click('#fab'); await page.fill('#aTitle', title); await page.fill('#aWhen', when); await page.click('#aAdd'); };
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('lumina')));
const toast = page => page.evaluate(() => document.getElementById('toast').hidden ? '' : document.getElementById('toastText').textContent);

test('two tabs: neither writes over what the other added or removed', async () => {
  const s = await open(sim, { device: 'browser', at });
  const b = await s.ctx.newPage();
  await b.clock.install({ time: at + 5000 }); await b.goto(sim.url); await b.clock.runFor(2000);
  await add(s.page, 'From tab A', '18:00'); await s.run(2000); await b.clock.runFor(2000);
  await add(b, 'From tab B', '19:00'); await b.clock.runFor(2000); await s.run(2000);
  const titles = async () => (await saved(s.page)).tasks.map(x => x.title);
  assert.ok((await titles()).includes('From tab A') && (await titles()).includes('From tab B'), String(await titles()));
  assert.match(await s.page.innerText('#home'), /From tab B/); // and the other tab shows it
  await s.page.click('button[aria-label="Remove From tab A"]'); await s.run(2000); await b.clock.runFor(40000);
  assert.ok(!(await titles()).includes('From tab A'), 'a removed task stays removed');
  await s.close();
});

test('storage full: the day is still saved without the calendar cache, and if even that fails it says so', async () => {
  const s = await open(sim, { device: 'browser', at, state: { cals: [{ id: 'c', name: 'Work', url: 'https://calendar.example/a.ics' }], cal: { at, events: [{ start: at + 36e5, end: at + 72e5, title: 'X'.repeat(3000), allDay: false, cal: 'Work' }] } } });
  const limit = n => s.page.evaluate(n => { window.real ||= Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'lumina' && v.length > n) throw new DOMException('full', 'QuotaExceededError'); return window.real.call(this, k, v); }; }, n);
  const size = await s.page.evaluate(() => localStorage.getItem('lumina').length);
  assert.ok(size > 3000, 'the cache is in there');
  await limit(size - 500);
  await add(s.page, 'Still saved', '15:00'); await s.run(1000);
  assert.ok((await saved(s.page)).tasks.some(x => x.title === 'Still saved'));
  assert.doesNotMatch(await toast(s.page), /Not saved/);
  await limit(10);
  await add(s.page, 'Cannot be saved', '16:00'); await s.run(1000);
  assert.match(await toast(s.page), /Not saved/);
  await s.close();
});

test('a brand new Lumina: nothing over the intro, and nothing from before it was installed is "missed"', async () => {
  const ctx = await sim.browser.newContext({ serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'Europe/Istanbul', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.clock.install({ time: at }); await page.goto(sim.url); await page.clock.runFor(3000);
  assert.equal(await toast(page), '');
  await page.click('#introGo'); await page.clock.runFor(2000);
  assert.doesNotMatch(await page.innerText('#plan'), /missed|Vitamins/);
  await page.clock.setSystemTime(at + 864e5); await page.clock.runFor(2000); // the next day is as usual
  assert.match(await page.innerText('#plan'), /Vitamins/);
  await ctx.close();
});

test('Turkish: reminder buttons are read in Turkish; a calendar link needs no name', async () => {
  const s = await open(sim, { at, lang: 'tr' });
  assert.equal(await s.page.locator('button[aria-label="Yapıldı, yeniden saymaya başla: 🪑 Dik otur"]').count(), 1);
  await s.page.click('#openSettings'); await s.page.click('details.sect:has(#addCal) > summary');
  await s.page.fill('#addCal [name=url]', 'https://calendar.example/a.ics'); await s.page.click('#addCal button'); await s.run(1000);
  assert.deepEqual((await saved(s.page)).cals.map(c => c.name), ['Takvim']);
  await s.close();
});
