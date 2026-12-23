// A PC and a phone, signed in to the same account on a real sync server on this PC. npm run test:sync
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, open, MIN } from './harness.mjs';
import { serve } from '../../server/local.mjs';
let srv, sim; before(async () => { srv = await serve(8795); sim = await start({ sync: srv.url }); }); after(async () => { await sim.stop(); await srv.stop(); });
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

test('first sign-in on the phone: the PC\'s day arrives, the phone\'s own task is kept', async () => {
  const [pc, ph] = await pair('one@x.test', { tasks: [{ id: 'a', title: 'Send invoice', time: '11:00', date: '2027-01-11' }], settings: { focus: 50 } }, { tasks: [{ id: 'b', title: 'Buy milk', time: '', date: '2027-01-11' }] });
  for (const p of [pc, ph]) { const s = await S(p); assert.deepEqual(s.tasks.map(x => x.title).sort(), ['Buy milk', 'Send invoice']); assert.equal(s.settings.focus, 50); assert.deepEqual(p.errors, []); }
  assert.ok(ph.scheduled().some(x => x.body === 'Send invoice')); // and the phone will ring for it
  await ph.page.locator('#plan [aria-label="Buy milk"]').click(); await add(pc, 'Call Ana', '15:00'); await settle(pc, ph);
  assert.ok((await S(pc)).done['2027-01-11'].includes('b')); assert.ok(ph.scheduled().some(x => x.body === 'Call Ana'));
  await pc.close(); await ph.close();
});
test('ticked on the PC: gone from the phone\'s alerts', async () => {
  const [pc, ph] = await pair('two@x.test', { tasks: [{ id: 'a', title: 'Send invoice', time: '09:02', date: '2027-01-11' }] });
  await pc.run(2 * MIN); await ph.run(2 * MIN); assert.equal(await ph.page.locator('#toastText').textContent(), 'Send invoice');
  await pc.page.locator('#toastActs .tick').click(); await settle(pc, ph);
  assert.ok(await ph.page.locator('#toast').isHidden()); assert.ok(!ph.scheduled().some(x => x.body === 'Send invoice'));
  await pc.close(); await ph.close();
});
test('one focus timer: started on the phone, runs on the PC, paused there, counted once', async () => {
  const [pc, ph] = await pair('three@x.test');
  await ph.page.locator('#toggle').click(); await settle(ph, pc); const run = p => p.page.evaluate(() => document.body.classList.contains('running'));
  assert.ok(await run(pc)); for (let i = 0; i < 26; i++) { await pc.run(MIN); await ph.run(MIN); } await settle(pc, ph);
  for (const p of [pc, ph]) { const s = await S(p); assert.equal(s.pomo.phase, 'short'); assert.equal(s.stats['2027-01-11'].sessions, 1); assert.equal(s.log.filter(x => x.kind === 'focus').length, 1); }
  await pc.page.locator('#toggle').click(); await settle(pc, ph); assert.equal(await run(ph), false);
  await pc.close(); await ph.close();
});
test('PC away from desk: focus started on the phone is left alone', async () => {
  const [pc, ph] = await pair('four@x.test'); await pc.page.evaluate(() => { window.simIdle = 900; }); await pc.run(20000);
  await ph.page.locator('#toggle').click(); await settle(ph, pc); await pc.run(MIN); await settle(pc, ph);
  assert.ok(await ph.page.evaluate(() => document.body.classList.contains('running'))); await pc.close(); await ph.close();
});
test('offline edits on both sides meet later; nothing is lost', async () => {
  const [pc, ph] = await pair('five@x.test'); await ph.ctx.setOffline(true);
  await add(ph, 'From phone'); await add(pc, 'From PC'); await settle(pc, ph); await ph.ctx.setOffline(false); await ph.page.evaluate(() => dispatchEvent(new Event('online'))); await settle(pc, ph); await settle(pc, ph);
  for (const p of [pc, ph]) assert.deepEqual((await S(p)).tasks.map(x => x.title).sort(), ['From PC', 'From phone']); await pc.close(); await ph.close();
});
