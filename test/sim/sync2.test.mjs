// A PC and a phone, signed in to the same account on a real sync server on this PC. npm run test:sync. The second half: the server allows 20 sign-ins a minute
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, open, MIN } from './harness.mjs';
import { serve } from '../../server/local.mjs';
let srv, sim; before(async () => { srv = await serve(8793); sim = await start({ sync: srv.url }); }); after(async () => { await sim.stop(); await srv.stop(); });
const at = Date.parse('2027-01-11T09:00:00+03:00'), calm = { reminders: [], meals: [], guards: { sleep: false, night: false, screen: false } };
const S = p => p.page.evaluate(() => { dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.lumina); });
const settle = async (...ps) => { for (let i = 0; i < 8; i++) { for (const p of ps) await p.run(1100); await new Promise(r => setTimeout(r, 120)); } };
const said = p => p.page.locator('#accSay').textContent();
async function sign(p, how, email, pw = 'four quiet words here') {
  await p.page.locator('#openSettings').click(); if (!await p.page.locator('#account').evaluate(d => d.open)) await p.page.locator('#account summary').first().click();
  await p.page.locator('#signin [name=email]').fill(email); await p.page.locator('#signin [name=password]').fill(pw);
  await p.page.locator(`#signin button[value=${how}]`).click();
  await p.page.waitForFunction(() => !document.querySelector('#signin button').disabled, null, { polling: 100 }).catch(() => {});
  for (let i = 0; i < 80 && await p.page.locator('#signin button').first().isDisabled(); i++) await new Promise(r => setTimeout(r, 100));
  await p.page.locator('#closeSettings').click();
}
const pair = async (name, a = {}, b = {}) => { const pc = await open(sim, { device: 'desk', at, state: { ...calm, tasks: [], ...a } }), ph = await open(sim, { at, state: { ...calm, tasks: [], ...b } }); await sign(pc, 'up', name); await sign(ph, 'in', name); await settle(pc, ph); return [pc, ph]; };
const add = async (p, title, when = '') => { await p.page.locator('#fab').click(); await p.page.locator('#aTitle').fill(title); if (when) await p.page.locator('#aWhen').fill(when); await p.page.locator('#aAdd').click(); };
const box = p => p.page.locator('#plan').innerText();
const later = async (p, ms) => { await p.page.clock.setSystemTime(await p.now() + ms); await p.run(1000); };

test('wrong password, taken email, and sign out: clear words, data stays', async () => {
  const [pc, ph] = await pair('six@x.test', { tasks: [{ id: 'a', title: 'Keep me', time: '', date: '2027-01-11' }] }); await ph.close();
  const q = await open(sim, { at, state: { ...calm, tasks: [] } });
  await sign(q, 'in', 'six@x.test', 'not the password'); assert.equal(await said(q), 'Wrong email or password.');
  await sign(q, 'up', 'SIX@x.test'); assert.match(await said(q), /already an account/); await q.close();
  await pc.page.locator('#openSettings').click(); await pc.page.locator('#signOut').click(); await pc.page.locator('#askOk').click(); await settle(pc);
  const l = await pc.page.evaluate(() => JSON.parse(localStorage['lumina:sync'])); assert.ok(!l.token && !l.key); assert.equal((await S(pc)).tasks[0].title, 'Keep me'); await pc.close();
});
test('phone closed for two days: what was done, renamed or removed on the PC stays that way', async () => {
  const mk = (id, title) => ({ id, title, time: '', date: '2027-01-11' }), [pc, ph] = await pair('seven@x.test', { settings: { coach: false }, tasks: [mk('x', 'Done one'), mk('y', 'Old name'), mk('z', 'Removed')] });
  await ph.ctx.setOffline(true); await pc.page.locator('#plan [aria-label="Done one"]').click();
  await pc.page.getByRole('button', { name: 'Edit Old name' }).click(); await pc.page.locator('#aTitle').fill('New name'); await pc.page.locator('#aAdd').click();
  await pc.page.locator('#plan .it', { hasText: 'Removed' }).hover(); await pc.page.locator('#plan [aria-label="Remove Removed"]').click(); await settle(pc);
  for (const p of [pc, ph]) await later(p, 48 * 60 * MIN); await settle(pc, ph); // the phone rolls over before it hears anything
  await ph.ctx.setOffline(false); await ph.page.evaluate(() => dispatchEvent(new Event('online'))); await settle(pc, ph); await settle(pc, ph);
  for (const p of [pc, ph]) { assert.deepEqual((await S(p)).tasks.map(x => x.title), ['New name']); assert.match(await box(p), /New name/); assert.doesNotMatch(await box(p), /Done one/); }
  await pc.close(); await ph.close();
});
test('a to-do from last night\'s phone shows on the PC that already started the new day', async () => {
  const [pc, ph] = await pair('eight@x.test'); await pc.ctx.setOffline(true); await add(ph, 'Night idea'); await settle(ph);
  await later(pc, 24 * 60 * MIN); await settle(pc); await pc.ctx.setOffline(false); await pc.page.evaluate(() => dispatchEvent(new Event('online'))); await settle(pc);
  assert.match(await box(pc), /Night idea/); await pc.close(); await ph.close();
});
test('sign-in that breaks off halfway never overwrites the account', async () => {
  const pc = await open(sim, { device: 'desk', at, state: { ...calm, settings: { focus: 50 }, tasks: [] } }); await sign(pc, 'up', 'nine@x.test'); await settle(pc);
  const ph = await open(sim, { at, state: { ...calm, tasks: [] } }); await ph.page.route('**/data?v=0', r => r.abort());
  await sign(ph, 'in', 'nine@x.test'); await ph.run(20000); await settle(ph, pc); assert.equal((await S(pc)).settings.focus, 50);
  await ph.page.unroute('**/data?v=0'); await sign(ph, 'in', 'nine@x.test'); await settle(ph, pc); for (const p of [pc, ph]) assert.equal((await S(p)).settings.focus, 50);
  await pc.close(); await ph.close();
});
test('welcome page: "I already have an account" leads to signing in; focus from both devices is kept', async () => {
  const st = f => ({ '2027-01-11': { focus: f, sessions: 1, breaks: 0 }, '2027-01-10': { focus: 9000 - f, sessions: 1, breaks: 0 } });
  const pc = await open(sim, { device: 'desk', at, state: { ...calm, tasks: [], stats: st(600) } }); await sign(pc, 'up', 'ten@x.test'); await settle(pc);
  const ph = await open(sim, { at, state: { ...calm, tasks: [], stats: st(3000), introSeen: false } }); await ph.page.locator('#introSign').click(); assert.ok(await ph.page.locator('#signin [name=email]').isVisible());
  await ph.page.locator('#closeSettings').click(); await sign(ph, 'in', 'ten@x.test'); await settle(ph, pc);
  for (const p of [pc, ph]) { const s = (await S(p)).stats; assert.equal(s['2027-01-11'].focus, 3000); assert.equal(s['2027-01-10'].focus, 8400); }
  await pc.close(); await ph.close();
});
