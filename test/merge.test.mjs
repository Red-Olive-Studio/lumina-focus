import test from 'node:test';
import assert from 'node:assert/strict';
import { stamp, merge, apply, flatten, equal, prune } from '../web/merge.js';
const t0 = +new Date(2027, 0, 11, 9);
const S0 = () => ({ settings: { focus: 25, volume: 70 }, guards: { night: true, warm: 16 }, meals: [{ id: 'l', title: 'Lunch', time: '12:30' }], reminders: [{ id: 'w', text: 'Water', every: 45, on: true }], tasks: [{ id: 'v', title: 'Vitamins', time: '09:00', daily: true }],
  cals: [], timers: [], snooze: [], done: {}, stats: {}, hidden: {}, notes: {}, log: [], quietUntil: 0, pomo: { phase: 'focus', round: 1, left: 1500, running: false } });
const dev = () => ({ S: S0(), rec: {} });
const note = (d, t) => { [d.rec] = stamp(d.rec, d.S, t); };
const swap = (a, b, t) => { note(a, t); note(b, t); const m = merge(a.rec, b.rec, t); for (const d of [a, b]) { d.rec = merge(d.rec, m, t); apply(d.rec, d.S, t); } };

test('sync: edits on two devices both survive, removals too, device settings stay put', () => {
  const a = dev(), b = dev(); swap(a, b, t0);
  a.S.tasks.push({ id: 'x', title: 'Call' }); a.S.settings.volume = 10; b.S.settings.focus = 50; b.S.tasks = b.S.tasks.filter(x => x.id !== 'v'); b.S.done['2027-01-11'] = ['meal:l'];
  swap(a, b, t0 + 1000);
  for (const d of [a, b]) { assert.deepEqual(d.S.tasks.map(x => x.id), ['x']); assert.equal(d.S.settings.focus, 50); assert.deepEqual(d.S.done, { '2027-01-11': ['meal:l'] }); }
  assert.equal(a.S.settings.volume, 10); assert.equal(b.S.settings.volume, 70);
});
test('sync: a timer that just ended elsewhere still rings here; a sleep timer never travels', () => {
  const a = dev(), b = dev(); a.S.timers = [{ id: 't', endsAt: t0 + 1000, label: 'Tea' }, { id: 'sleep', power: 'shutdown', endsAt: t0 + 9e6 }]; swap(a, b, t0);
  assert.deepEqual(b.S.timers.map(x => x.id), ['t']);
  a.S.timers = a.S.timers.slice(1); swap(a, b, t0 + 1000);
  assert.deepEqual(b.S.timers.map(x => x.id), ['t']); assert.deepEqual(a.S.timers.map(x => x.id), ['sleep']);
});
test('sync: the latest tap on the focus timer wins over a phase that ran out by itself', () => {
  const a = dev(), b = dev(); swap(a, b, t0);
  a.S.pomo = { ...a.S.pomo, running: true, endsAt: t0 + 5e5, from: t0, ts: t0 + 9000 }; b.S.pomo = { ...b.S.pomo, phase: 'short', running: true, endsAt: t0 + 3e5, from: t0, ts: t0 + 5000 };
  swap(a, b, t0 + 10000); assert.equal(b.S.pomo.phase, 'focus'); assert.equal(a.S.pomo.endsAt, b.S.pomo.endsAt);
});
test('sync: old history leaves by itself and is not taken for a removal; unknown records from a newer Lumina are kept', () => {
  const a = dev(); a.S.log = [{ at: t0, text: 'Focus' }]; note(a, t0); a.rec['goal/1'] = { v: 'x', t: 5 };
  a.S.log = []; note(a, t0 + 9 * 864e5); assert.ok(!Object.keys(a.rec).some(k => k.startsWith('log/'))); assert.deepEqual(a.rec['goal/1'], { v: 'x', t: 5 });
});
test('sync: 3 devices, 3000 random edits in any order always end up the same', () => {
  let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  const ds = [dev(), dev(), dev()]; let t = t0;
  for (let i = 0; i < 3000; i++) {
    const S = ds[rnd(3)].S, id = 'i' + rnd(12); t += rnd(5000);
    [() => { S.tasks = S.tasks.filter(x => x.id !== id); }, () => S.tasks.some(x => x.id === id) ? (S.tasks.find(x => x.id === id).title = 'T' + i) : S.tasks.push({ id, title: 'n' + i, time: '' }),
      () => { const d = S.done['2027-01-11'] ||= []; d.includes(id) ? d.splice(d.indexOf(id), 1) : d.push(id); }, () => { S.settings.focus = 10 + rnd(50); }, () => { S.notes[id] = { at: t, title: id, text: 'x' + i }; }, () => { delete S.notes[id]; },
      () => { S.stats['2027-01-11'] = { focus: (S.stats['2027-01-11']?.focus || 0) + 60, sessions: 0, breaks: 0 }; }, () => { S.pomo = { ...S.pomo, running: true, endsAt: t + 1e5, from: t, ts: t }; }][rnd(8)]();
    if (rnd(3) === 0) swap(ds[rnd(3)], ds[rnd(3)], t);
  }
  for (const [a, b] of [[0, 1], [1, 2], [0, 2], [0, 1]]) swap(ds[a], ds[b], t += 1000);
  assert.ok(equal(ds[0].rec, ds[1].rec) && equal(ds[1].rec, ds[2].rec));
  assert.ok(equal(flatten(ds[0].S, t), flatten(ds[2].S, t))); assert.equal(stamp(ds[0].rec, ds[0].S, t)[1], 0); // and it settles: nothing left to send
});
test('sync: a removal beats a change made at the same moment; a form open during sync keeps its task', () => {
  const x = { 'task/a': { v: { title: 'A' }, t: 5 } }, y = { 'task/a': { v: null, t: 5 } };
  assert.equal(merge(x, y, t0)['task/a'].v, null); assert.equal(merge(y, x, t0)['task/a'].v, null);
  const a = dev(), b = dev(); swap(a, b, t0); const held = a.S.tasks[0]; b.S.tasks[0].title = 'New'; swap(a, b, t0 + 9);
  assert.equal(a.S.tasks[0], held); assert.equal(held.title, 'New');
});
test('sync: pause that ran out is not a change; a timer that rang elsewhere is not sent back', () => {
  const a = dev(); a.S.quietUntil = t0 + 1000; a.S.timers = [{ id: 't', endsAt: t0 + 2000, label: 'Tea' }]; note(a, t0);
  assert.equal(stamp({ ...a.rec, 'timer/t': { v: null, t: t0 + 1 } }, a.S, t0 + 1500)[1], 0);
});
test('sync: devices with different clocks agree on old history without sending it back and forth', () => {
  const rec = { [`log/${t0}/Focus`]: { v: { at: t0, text: 'Focus' }, t: 1 } }, late = t0 + 8 * 864e5 + 30000;
  assert.ok(equal(merge({}, rec, late), prune(rec, late))); // nothing to push
});
test('sync: 3 devices with clocks up to 5 minutes off, days offline and midnight carry-overs: all agree, nothing is lost', () => {
  for (let run = 1; run <= 40; run++) {
    let seed = run * 7919, t = t0; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
    const ds = [dev(), dev(), dev()].map((d, i) => ({ ...d, skew: [0, -5, 5][i] * 60000 })), removed = new Set(), all = new Set(); let server = {};
    const sync = d => { const at = t + d.skew; note(d, at); d.rec = merge(d.rec, server, at); server = merge(server, d.rec, at); apply(d.rec, d.S, at); };
    for (let i = 0; i < 400; i++) {
      const d = ds[rnd(3)], S = d.S, x = S.tasks[rnd(S.tasks.length || 1)]; t += rnd(40) ? rnd(6e5) : rnd(3 * 864e5);
      [() => { const id = 'n' + i; all.add(id); S.tasks.push({ id, title: id, time: '', date: '2027-01-11' }); }, () => { if (x) x.title = 'e' + i; }, () => { if (x && !x.daily) { removed.add(x.id); S.tasks = S.tasks.filter(y => y !== x); } },
        () => { note(d, t + d.skew); for (const y of S.tasks) if (!y.daily) { y.since ??= y.date; y.date = new Date(t).toISOString().slice(0, 10); } d.rec = stamp(d.rec, S, t + d.skew, 1)[0]; }, // carried over by itself
        () => { if (x) x.spent = (x.spent || 0) + 60; }, () => sync(d), () => sync(d)][rnd(7)]();
    }
    for (let r = 0; r < 3; r++) ds.forEach(sync);
    const [a, b, c] = ds.map(d => JSON.stringify(d.S.tasks.map(x => [x.id, x.title, x.date, x.spent]).sort())); assert.equal(a, b, 'run ' + run); assert.equal(b, c, 'run ' + run);
    for (const id of all) if (!removed.has(id)) assert.ok(ds[0].S.tasks.some(x => x.id === id), `run ${run}: ${id} lost`);
  }
});
