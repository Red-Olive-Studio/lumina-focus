import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneAlerts, focusAhead } from '../web/phone.js';
const MIN = 60000, at = (d, h, m = 0) => +new Date(2027, 0, d, h, m); // 11 January 2027 is a Monday
const state = (x = {}) => ({ timers: [], snooze: [], tasks: [], meals: [], reminders: [], done: {}, hidden: {}, last: {}, quietUntil: 0, cals: [], cal: { events: [] }, ...x,
  settings: { focus: 25, short: 5, long: 15, longEvery: 0, autoNext: true, wake: '07:00', bed: '23:30', prep: 30, taskLead: 0, phoneGap: 60, ...x.settings },
  guards: { night: false, sleep: false, ...x.guards }, pomo: { running: false, phase: 'focus', round: 1, ...x.pomo } });
const get = (s, t, body) => phoneAlerts(s, t).filter(x => x.body === body).map(x => x.at);

test('phone: daily things keep coming on the days after, without opening Lumina', () => {
  const s = state({ tasks: [{ id: 'v', title: 'Vitamins', time: '09:00', daily: true }], done: { '2027-01-11': ['v'] } });
  assert.deepEqual(get(s, at(11, 8), 'Vitamins'), [12, 13, 14, 15, 16, 17].map(d => at(d, 9))); // ticked today
});
test('phone: an alarm before wake-up time rings three times, on its own date', () => {
  const s = state({ tasks: [{ id: 'f', title: 'Flight', time: '05:30', date: '2027-01-12', alarm: true }] });
  assert.deepEqual(get(s, at(11, 22), 'Flight'), [0, 1, 2].map(n => at(12, 5, 30) + n * MIN));
});
test('phone: body reminders are joined, quiet, at most once per gap, and stop at bedtime', () => {
  const s = state({ reminders: [{ id: 'a', on: true, every: 20, text: 'Sit tall' }, { id: 'b', on: true, every: 45, text: 'Water' }] });
  const q = phoneAlerts(s, at(11, 8)).filter(x => /Sit|Water/.test(x.body));
  assert.ok(q.every(x => x.kind === 'quiet') && q.some(x => x.body === 'Sit tall · Water'));
  for (let i = 1; i < q.length; i++) assert.ok(q[i].at - q[i - 1].at >= 60 * MIN);
  assert.ok(q.every(x => { const h = new Date(x.at).getHours(); return h >= 7 && h < 24; }));
  assert.ok(!phoneAlerts(state({ ...s, settings: { phoneGap: 0 } }), at(11, 8)).some(x => /Sit/.test(x.body)));
  assert.ok(phoneAlerts(state({ ...s, quietUntil: at(11, 9) }), at(11, 8)).filter(x => /Sit/.test(x.body))[0].at > at(11, 9));
});
test('phone: snoozes are delivered, unless the task is done by then', () => {
  const s = state({ snooze: [{ id: 'x', text: 'Call', at: at(11, 9) }] });
  assert.deepEqual(get(s, at(11, 8), 'Call'), [at(11, 9)]);
  s.done['2027-01-11'] = ['x'];
  assert.deepEqual(get(s, at(11, 8), 'Call'), []);
});
test('phone: a full calendar never pushes out alarms or today, and the list stays under the iOS limit', () => {
  const events = Array.from({ length: 90 }, (_, i) => ({ start: at(11 + (i % 8), 9, i * 5), end: at(11 + (i % 8), 10, i * 5), title: 'M' + i }));
  const s = state({ cal: { events }, tasks: [{ id: 'f', title: 'Flight', time: '05:30', date: '2027-01-17', alarm: true }], meals: [{ id: 'l', title: 'Lunch', time: '12:30' }] });
  const list = phoneAlerts(s, at(11, 8));
  assert.ok(list.length <= 60 && list.some(x => x.body === 'Flight') && list.some(x => x.body === 'Lunch' && x.at === at(11, 12, 30)));
  assert.ok(list.some(x => /Open Lumina/.test(x.body))); // says so before going silent
});
test('focusAhead: goes on by itself, but not past bedtime, not forever, and not when phases start by hand', () => {
  const P = { running: true, phase: 'focus', round: 1 }, s = state().settings;
  const day = focusAhead({ ...P, endsAt: at(11, 9, 25) }, s, at(11, 9));
  assert.equal(day.length, 12); assert.equal(day.at(-1).stop, 'pause'); assert.equal(day[1].at, at(11, 9, 30));
  assert.ok(focusAhead({ ...P, endsAt: at(11, 23, 20) }, s, at(11, 23)).at(-1).at <= at(12, 0));
  assert.deepEqual(focusAhead({ ...P, endsAt: at(11, 9, 25) }, { ...s, autoNext: false }, at(11, 9)).map(x => x.stop), ['wait']);
});
test('phone: body reminders wait until a meeting is over', () => {
  const s = state({ reminders: [{ id: 'a', on: true, every: 20, text: 'Sit tall' }], cal: { events: [{ start: at(11, 8), end: at(11, 9), title: 'A' }, { start: at(11, 9), end: at(11, 11), title: 'B' }] } });
  assert.equal(get(s, at(11, 8), 'Sit tall')[0], at(11, 11));
});
