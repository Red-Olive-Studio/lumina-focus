// Editing, repeating, carrying over, focus on a task, and the start and end of a workday. Part of npm run test:sim
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, open, MIN } from './harness.mjs';
let sim; before(async () => { sim = await start(); }); after(() => sim.stop());
const T = s => Date.parse(`2027-01-${s}:00+03:00`), H = 60 * MIN, calm = { settings: { coach: false }, reminders: [], meals: [], guards: { sleep: false, night: false, screen: false } };
const S = p => p.page.evaluate(() => { dispatchEvent(new Event('pagehide')); return JSON.parse(localStorage.lumina); }), names = p => p.seen.map(x => x.text);
const day = (at, state = {}, device = 'desk') => open(sim, { device, at: T(at), state: { ...calm, ...state } });
const one = (x = {}) => ({ id: 'a', title: 'Send invoice', time: '11:00', date: '2027-01-11', ...x });

test('edit: a missed task moved to a later time rings again, once', async () => {
  const p = await day('11T10:59', { tasks: [one()] }); await p.run(3 * MIN);
  await p.page.getByRole('button', { name: 'Edit Send invoice' }).click(); assert.equal(await p.page.locator('#aTitle').inputValue(), 'Send invoice');
  await p.page.locator('#aWhen').fill('11:30'); await p.page.locator('#aAdd').click(); await p.run(H);
  const s = await S(p); assert.equal(s.tasks.length, 1); assert.equal(s.tasks[0].time, '11:30'); assert.equal(names(p).filter(x => x === 'Send invoice').length, 2); assert.deepEqual(p.errors, []); await p.close();
});
test('edit: a name that looks like a command stays a name', async () => {
  const p = await day('11T09:00', { tasks: [one({ title: '20m tea every monday', time: '' })] });
  await p.page.getByRole('button', { name: /^Edit 20m/ }).click(); await p.page.locator('#aWhen').fill('12:00'); await p.page.locator('#aAdd').click();
  const s = await S(p); assert.equal(s.tasks[0].title, '20m tea every monday'); assert.equal(s.tasks[0].daily, false); assert.equal(s.timers.length, 0); await p.close();
});
test('repeat on Mondays: rings on Monday, not on Tuesday', async () => {
  const p = await day('11T09:00', { tasks: [one({ daily: true, days: [1] })] }); await p.run(3 * H); assert.deepEqual(names(p), ['Send invoice']); await p.close();
  const q = await day('12T09:00', { tasks: [one({ daily: true, days: [1] })] }); await q.run(3 * H); assert.deepEqual(names(q), []); await q.close();
});
test('phone: the weekday repeat is scheduled on its own days only', async () => {
  const p = await day('11T09:00', { tasks: [one({ daily: true, days: [1, 4] })] }, 'phone'); await p.run(1000);
  assert.deepEqual(p.scheduled().filter(x => x.body === 'Send invoice').map(x => x.at), [T('11T11:00'), T('14T11:00')]); await p.close();
});
test('an unfinished task comes along overnight as a to-do; a finished one leaves', async () => {
  const p = await day('11T22:00', { tasks: [one(), one({ id: 'b', title: 'Done one' })], done: { '2027-01-11': ['b'] } }); await p.run(10 * H);
  const s = await S(p); assert.deepEqual(s.tasks.map(x => [x.id, x.date, x.time, x.since]), [['a', '2027-01-12', '', '2027-01-11']]);
  assert.match(await p.page.locator('#plan').innerText(), /since Mon/); await p.close();
});
test('focus on a task: its name, its time, and it lets go when ticked', async () => {
  const p = await day('11T09:00', { tasks: [one({ time: '' })] }); await p.page.getByRole('button', { name: 'Focus on Send invoice' }).click(); await p.run(26 * MIN);
  let s = await S(p); assert.equal(s.tasks[0].spent, 1500); assert.equal(s.log.at(-1).text, 'Focus: Send invoice'); await p.run(5 * MIN);
  assert.equal(await p.page.locator('#head').textContent(), 'Focus: Send invoice');
  await p.page.locator('#plan [aria-label="Send invoice"]').click(); s = await S(p); assert.equal(s.pomo.task, undefined); assert.ok(s.pomo.running); await p.close();
});
test('workday: a push to start (twice at most), a look back, and move to tomorrow', async () => {
  const p = await day('11T08:55', { settings: { coach: true }, tasks: [one({ time: '' })] }); await p.run(8.5 * H);
  assert.equal(names(p).filter(x => /Ready to start\? First up: Send invoice/.test(x)).length, 2);
  await p.run(40 * MIN); await p.page.getByRole('button', { name: 'Move to tomorrow' }).click();
  assert.equal((await S(p)).tasks[0].date, '2027-01-12'); await p.close();
});
test('workday: no push when you did start, and none on Sunday', async () => {
  const p = await day('11T08:55', { settings: { coach: true }, tasks: [] }); await p.page.locator('#toggle').click(); await p.run(4 * H); assert.ok(!names(p).some(x => /Ready/.test(x))); await p.close();
  const q = await day('17T08:55', { settings: { coach: true }, tasks: [one({ time: '', date: '2027-01-17' })] }); await q.run(10 * H); assert.deepEqual(names(q), []); await q.close();
});
test('PC asleep during focus: the night is not counted as focus, and lands on the right day', async () => {
  const p = await day('11T22:50', { tasks: [one({ time: '' })] }); await p.page.getByRole('button', { name: 'Focus on Send invoice' }).click(); await p.run(MIN);
  await p.page.clock.setSystemTime(T('12T08:00')); await p.run(2000); const s = await S(p);
  assert.ok(s.tasks[0].spent <= 1500); assert.equal(Math.round(s.stats['2027-01-11'].focus), 1500); assert.ok(!(s.stats['2027-01-12']?.focus)); await p.close();
});
test('phone: Done tapped the next morning completes yesterday\'s task', async () => {
  const p = await day('11T20:55', { tasks: [one({ time: '21:00' })] }, 'phone'); await p.sleep(11 * H);
  await p.page.evaluate(() => window.onNative({ type: 'act', act: 'done', id: 'a', key: '2027-01-11', text: 'Send invoice' })); await p.run(1000);
  assert.doesNotMatch(await p.page.locator('#plan').innerText(), /Send invoice/); await p.close();
});
test('typing a weekday repeat: the preview says the day and the time', async () => {
  const p = await day('11T09:00'); await p.page.locator('#fab').click(); await p.page.locator('#aTitle').fill('Invoices every tuesday 10:00');
  assert.equal(await p.page.locator('#aPreview').textContent(), 'Tue at 10:00: Invoices'); await p.close();
});
test('timeline: only the next body reminder; PC: Join shows without pointing at the row', async () => {
  const t = +T('11T10:20'), p = await day('11T10:20', { reminders: [['water', 45], ['posture', 20], ['walk', 30]].map(([id, every]) => ({ id, icon: '', text: id, every, on: true })), cals: [{ id: 'c', name: 'Work', url: 'sample' }], cal: { at: t, events: [{ start: t + 10 * MIN, end: t + 40 * MIN, title: 'Review', cal: 'Work', join: 'https://meet.example/x' }] } });
  assert.equal(await p.page.locator('#plan .it.remind').count(), 1); assert.match(await p.page.locator('#plan .it.remind').innerText(), /posture/i);
  await p.page.mouse.move(0, 0); assert.equal(await p.page.locator('.join').evaluate(e => getComputedStyle(e).opacity), '1'); await p.close();
});
test('week page: a Mon/Thu habit is listed on other days, and unplanned days don\'t look missed', async () => {
  const p = await day('12T10:00', { tasks: [one({ title: 'Gym', time: '', daily: true, days: [1, 4] })] }); await p.page.locator('#openWeek').click();
  const li = p.page.locator('#wHabits li', { hasText: 'Gym' }); assert.equal(await li.locator('i').count(), 7); assert.equal(await li.locator('i.off').count(), 5); await p.close();
});
test('PC, away at lunch: back at the desk the meeting that starts now is on top, not the lunch alert', async () => {
  const t = +T('11T12:25'), p = await day('11T12:25', { meals: [{ id: 'l', title: 'Lunch', time: '12:30' }], cals: [{ id: 'c', name: 'Work', url: 'sample' }], cal: { at: t, events: [{ start: +T('11T13:00'), end: +T('11T14:00'), title: 'Client', cal: 'Work' }] } });
  await p.page.evaluate(() => { window.simIdle = 600; }); await p.run(30 * MIN);
  assert.match(await p.page.locator('#toastText').textContent(), /Client at 13:00/); await p.close();
});
