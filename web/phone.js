// What the phone has to deliver by itself while Lumina is closed. Pure: saved state in, a list of notifications out.
import { hm, inWindow, since, nowMin, nextPhase, phaseLen, dayKey, keyDate, addDays, clockOf, onDay } from './logic.js';
const MIN = 60000, AHEAD = 12; // focus switches to go through on its own (about 3 hours), then it pauses

// The focus and break switches ahead. Closed, focus goes on by itself, but not into the night and not forever.
// stop: 'wait' = the next phase starts by hand (that setting is off), 'pause' = Lumina pauses focus here.
export function focusAhead(P, s, t) {
  const out = [], awake = ms => inWindow(nowMin(new Date(ms)), hm(s.wake), hm(s.bed)), day = awake(t);
  if (!P.running) return out;
  let { phase, round, endsAt } = P;
  for (;;) {
    const from = phase;
    [phase, round] = nextPhase(phase, round, s);
    const stop = !s.autoNext ? 'wait' : out.length >= AHEAD - 1 || (day && !awake(endsAt)) ? 'pause' : '';
    out.push({ at: endsAt, from, phase, stop });
    if (stop) return out;
    endsAt += phaseLen(phase, s) * 1000;
  }
}
export const PAUSED = 'Focus paused. Open Lumina to go on.';
export const switchText = x => x.stop === 'pause' ? PAUSED : x.from !== 'focus' ? 'Break over. Back to focus.' : x.phase === 'long' ? 'Focus done. Long break.' : 'Focus done. Short break.';

// Body reminders, joined so the phone buzzes at most once per `gap` minutes: "💧 Drink water · 🚶 Stand and walk".
function nudges(S, t, from, to, tr) {
  const gap = +S.settings.phoneGap * MIN, active = t >= from, out = [];
  const rs = S.reminders.filter(r => r.on && r.every >= 1).map(r => ({ r, next: Math.max(active ? (S.last[r.id] ?? t) + r.every * MIN : from + r.every * MIN, S.quietUntil > t ? S.quietUntil + r.every * MIN : 0) }));
  if (!gap || !rs.length) return out;
  const meets = S.cal.events.filter(e => !e.allDay && !e.free && !S.hidden[`ev:${e.start}:${e.title}`] && !S.cals.find(c => c.name === e.cal)?.off).sort((a, b) => a.start - b.start);
  for (let last = -Infinity; ;) {
    let at = Math.max(Math.min(...rs.map(x => x.next)), last + gap);
    for (const e of meets) if (at >= e.start && at < e.end) at = e.end; // not during a meeting
    if (at >= to) return out;
    const due = rs.filter(x => x.next <= at);
    out.push({ at, body: due.map(({ r }) => `${r.icon || ''} ${tr(r.text)}`.trim()).join(' · '), kind: 'quiet' });
    for (const x of due) x.next = at + x.r.every * MIN;
    last = at;
  }
}

// Items: { at, body, kind: 'alarm' | 'alert' | 'quiet', ref, done?: { id, key } }. iOS keeps at most 64, so the list is
// ranked: alarms and timers first, then what's due today and tomorrow, body reminders, and the days after that.
// coach: also the start and the end of the workday (not when a signed-in PC does that already).
export function phoneAlerts(S, t, tr = x => x, max = 60, coach = true) {
  const s = S.settings, g = S.guards, wake = hm(s.wake), all = [];
  const start = new Date(t); start.setHours(0, wake, 0, 0); if (+start > t) start.setDate(start.getDate() - 1);
  const near = +addDays(start, 2); // the end of tomorrow
  const add = (rank, at, body, kind, x = {}) => { if (at > t) all.push({ rank: rank < 0 || at < near ? rank : rank + 3, at, body, kind, ...x }); };
  const done = (key, id) => S.done[key]?.includes(id);
  const task = (x, ms, key) => {
    const lead = x.lead ?? s.taskLead, d = { id: x.id, key };
    add(x.alarm ? -1 : 0, ms, x.title, x.alarm ? 'alarm' : 'alert', { done: d });
    if (lead > 0) add(0, ms - lead * MIN, tr(`${x.title} at ${x.time}`), 'alert');
  };

  for (const tm of S.timers) add(-1, tm.endsAt, tr(`${tm.label || 'Timer'} is done`), 'alarm');
  for (const z of S.snooze) {
    const x = S.tasks.find(y => y.id === z.id), key = z.key ?? dayKey(start);
    if (!z.id || !done(key, z.id)) add(-1, z.at, z.text, x?.alarm ? 'alarm' : 'alert', z.id ? { done: { id: z.id, key } } : {});
  }
  for (const x of focusAhead(S.pomo, s, t)) add(0, x.at, tr(switchText(x)), 'alert');
  for (const x of S.tasks) if (!x.daily && x.time && !done(x.since ?? x.date, x.id)) task(x, +keyDate(x.date) + hm(x.time) * MIN, x.since ?? x.date);
  for (const e of S.cal.events) {
    const c = S.cals.find(y => y.name === e.cal), lead = c?.lead ?? 10;
    if (e.allDay || c?.off || lead < 0 || S.hidden[`ev:${e.start}:${e.title}`]) continue;
    add(0, e.start - lead * MIN, tr(lead ? `${e.title} at ${clockOf(e.start)}` : `${e.title} starts now`), 'alert');
  }
  for (let d = 0; d < 7; d++) {
    const from = addDays(start, d), key = dayKey(from), at = time => { const x = new Date(from); x.setMinutes(x.getMinutes() + since(hm(time), wake)); return +x; };
    for (const x of S.tasks) if (x.daily && x.time && onDay(x, key) && !done(key, x.id)) task(x, at(x.time), key);
    for (const m of S.meals) {
      const id = 'meal:' + m.id, title = m.title || 'Meal';
      if (!m.time || S.hidden[`${id}@${key}`] || done(key, id)) continue;
      add(1, at(m.time), tr(title), 'alert', { done: { id, key } });
      if (+s.prep > 0) add(1, at(m.time) - s.prep * MIN, tr(`Cook or order ${title.toLowerCase()}`), 'alert');
    }
    if (coach && s.coach && s.workDays.includes(keyDate(key).getDay())) {
      if (!S.stats[key]?.focus && !S.pomo.running) add(1, at(s.workAt) + 15 * MIN, tr('Ready to start? Pick one thing and begin.'), 'alert');
      add(1, at(s.workEnd), tr('Workday over. Look back, and plan tomorrow.'), 'alert');
    }
    if (g.night) add(1, at(g.nightAt), tr('Turn on Night light'), 'quiet');
    if (g.sleep) add(1, at(s.bed), tr('Past bedtime. Time to sleep.'), 'quiet');
    if (d < 2) for (const n of nudges(S, t, +from, at(s.bed), tr)) add(2, n.at, n.body, n.kind);
  }

  all.sort((a, b) => a.rank - b.rank || a.at - b.at);
  // An alarm rings three times, a minute apart, until it's answered (only the next few, to leave room).
  const again = all.filter(x => x.kind === 'alarm').slice(0, 4).flatMap(x => [1, 2].map(n => ({ ...x, at: x.at + n * MIN })));
  const room = max - 1 - again.length, dropped = all.slice(room);
  // When the list runs out the phone would go silent without a word, so the last one says so.
  const end = Math.min(+addDays(start, 7), ...dropped.filter(x => x.rank !== 2).map(x => x.at));
  return [...all.slice(0, room), ...again, { at: end, body: tr('Open Lumina so your reminders keep coming.'), kind: 'quiet' }]
    .sort((a, b) => a.at - b.at).map(({ rank, ...x }) => x);
}
