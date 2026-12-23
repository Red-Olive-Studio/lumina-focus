// The real app in a real browser, on a fake clock. Needs Chrome: npm run test:sim
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, open, MIN } from './harness.mjs';
let sim; before(async () => { sim = await start(); }); after(() => sim.stop());
const T = s => Date.parse(`2027-01-${s}:00+03:00`), quiet = { settings: { coach: false }, reminders: [], meals: [], guards: { sleep: false, night: false, screen: false } };
const names = p => p.seen.map(x => x.text);

for (const device of ['phone', 'desk']) test(`${device}: everything due at the same minute gets shown`, async () => {
  const t = T('11T12:29'), p = await open(sim, { device, at: t, state: { ...quiet, meals: [{ id: 'l', title: 'Lunch', time: '12:30' }],
    tasks: [{ id: 'a', time: '12:30', title: 'Call bank', date: '2027-01-11', alarm: true }, { id: 'b', time: '12:30', title: 'Send invoice', date: '2027-01-11' }],
    timers: [{ id: 't', label: 'Tea', endsAt: t + MIN }], cals: [{ id: 'c', name: 'Work', url: 'sample' }], cal: { at: t, events: [{ start: t + 11 * MIN, end: t + 41 * MIN, title: 'Standup', cal: 'Work' }] } } });
  await p.run(2 * MIN);
  for (let i = 0; i < 6; i++) if (await p.page.locator('#toastOk').isVisible()) { await p.page.locator('#toastOk').click(); await p.run(1000); }
  for (const x of ['Tea is done', 'Call bank', 'Send invoice', 'Lunch', 'Standup at 12:40']) assert.ok(names(p).includes(x), x);
  assert.deepEqual(p.errors, []); await p.close();
});
test('desk: an unanswered alarm lets later alerts by after it stops ringing, and stays', async () => {
  const p = await open(sim, { device: 'desk', at: T('11T12:29'), state: { ...quiet, tasks: [{ id: 'a', time: '12:30', title: 'Alarm', date: '2027-01-11', alarm: true }, { id: 'b', time: '12:33', title: 'Meeting prep', date: '2027-01-11' }] } });
  await p.run(4 * MIN); assert.deepEqual(names(p), ['Alarm']);
  await p.run(3 * MIN); assert.deepEqual(names(p), ['Alarm', 'Meeting prep', 'Alarm']); await p.close();
});
test('desk: Cancel on a shutdown warning works while other alerts wait', async () => {
  const t = T('11T12:00'), p = await open(sim, { device: 'desk', at: t, state: { ...quiet, tasks: [{ id: 'b', time: '12:01', title: 'Task', date: '2027-01-11' }], timers: [{ id: 'sleep', label: 'Sleep timer', endsAt: t + 6 * MIN, power: 'sleep' }] } });
  await p.run(1.5 * MIN); await p.page.getByRole('button', { name: 'Cancel' }).first().click(); await p.run(10 * MIN);
  const s = await p.page.evaluate(() => { dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.getItem('lumina')); });
  assert.equal(s.power, null); assert.deepEqual(s.timers, []); assert.equal(names(p).filter(x => /PC goes/.test(x)).length, 1); await p.close();
});
test('desk: tomorrow 05:30, before wake-up, rings on time and only once', async () => {
  const p = await open(sim, { device: 'desk', at: T('12T05:00'), state: { ...quiet, tasks: [{ id: 'f', time: '05:30', title: 'Flight', date: '2027-01-12', alarm: true }] } });
  await p.run(40 * MIN); assert.deepEqual(p.seen.map(x => x.text), ['Flight']); assert.ok(Math.abs(p.seen[0].at - T('12T05:30')) < 1000); await p.close();
});
test('adding 05:30 with Tomorrow pressed lands on tomorrow', async () => {
  const p = await open(sim, { device: 'desk', at: T('11T22:00'), state: { ...quiet, tasks: [] } });
  await p.page.locator('#fab').click(); await p.page.locator('#aTitle').fill('Flight'); await p.page.locator('#aWhen').fill('05:30'); await p.page.locator('[data-d="1"]').click();
  assert.equal(await p.page.locator('#aPreview').textContent(), 'Tomorrow at 05:30: Flight');
  await p.page.locator('#aAdd').click();
  assert.equal(await p.page.evaluate(() => JSON.parse(localStorage.getItem('lumina')).tasks[0].date), '2027-01-12'); await p.close();
});
test('phone: back after two hours, focus has gone on and nothing rings again', async () => {
  const p = await open(sim, { at: T('11T09:00'), state: { ...quiet, tasks: [{ id: 'a', time: '10:00', title: 'Call', date: '2027-01-11', alarm: true }] } });
  await p.page.locator('#toggle').click(); await p.run(2000);
  const got = await p.sleep(70 * MIN);
  assert.equal(got.filter(x => x.body === 'Call').length, 3); assert.equal(got.filter(x => /Focus done/.test(x.body)).length, 2);
  assert.ok(await p.page.evaluate(() => document.body.classList.contains('running')));
  assert.match(await p.page.locator('#stats').textContent(), /2 sessions/);
  assert.ok(p.seen.some(x => x.text === 'Call') && p.seen.every(x => !x.ring)); await p.close();
});
test('phone: Done and In 10 min on a notification reach the app', async () => {
  const p = await open(sim, { at: T('11T09:00'), state: { ...quiet, tasks: [{ id: 'a', time: '09:05', title: 'Call', date: '2027-01-11' }] } });
  await p.sleep(6 * MIN);
  await p.page.evaluate(() => window.onNative({ type: 'act', act: 'later', id: 'a', key: '2027-01-11', text: 'Call' })); await p.run(1000);
  assert.equal(p.scheduled().filter(x => x.body === 'Call').length, 1);
  await p.page.evaluate(() => window.onNative({ type: 'act', act: 'done', id: 'a', key: '2027-01-11', text: 'Call' })); await p.run(1000);
  assert.equal(p.scheduled().filter(x => x.body === 'Call').length, 0); await p.close();
});
test('phone: open and idle, the schedule is not rewritten all the time', async () => {
  const p = await open(sim, { at: T('11T02:00') }); await p.run(3 * MIN); const n = p.posts(); await p.run(10 * MIN);
  assert.ok(p.posts() - n <= 1, `${p.posts() - n} rewrites in 10 minutes`); await p.close();
});
test('desk: body reminders come joined, and not during a meeting', async () => {
  const t = T('11T09:00'), rem = (id, text, every) => ({ id, text, every, on: true, icon: '•' });
  const p = await open(sim, { device: 'desk', at: t, state: { ...quiet, reminders: [rem('a', 'Sit', 20), rem('b', 'Walk', 30)], last: { a: t, b: t }, cals: [{ id: 'c', name: 'Work', url: 'sample', lead: -1 }],
    cal: { at: t, events: [{ start: t + 30 * MIN, end: t + 90 * MIN, title: 'Workshop', cal: 'Work' }] } } });
  await p.run(25 * MIN); assert.deepEqual(names(p), ['• Sit · • Walk']);
  await p.run(65 * MIN); assert.equal(p.seen.length, 1);
  await p.run(25 * MIN); assert.equal(p.seen.length, 2); await p.close();
});
