// Eight invented digital workers live one workday (PC) and three days (phone, mostly closed) in the real app, on a fake clock.
// It measures what Lumina does to them: what arrives, what is lost, how often they're interrupted. It can't measure whether they like it.
// npm run personas            this version
// SIM_WEB=path npm run personas   another version's web folder, to compare
import { start, open, MIN } from './harness.mjs';
const D = '2027-01-11', D2 = '2027-01-12', H = 60 * MIN;
const T = (time, d = 0) => Date.parse(`${D}T${time}:00+03:00`) + d * 24 * H;
const daily = (title, time) => ({ id: title, title, time, daily: true }), once = (title, time, date = D, alarm = false) => ({ id: title + date, title, time, date, alarm });
// must: what this person can't afford to miss. pc / away: at the PC, and breaks from it. opens: when they look at the phone app.
const PEOPLE = [
  { name: 'Remote developer', pc: ['09:00', '18:00'], away: [['12:30', '13:15']], opens: ['08:30', '13:00', '21:00'], focus: true, set: { focus: 50, short: 10 },
    tasks: [daily('Vitamins', '09:00'), once('Deploy', '16:00')], meet: [['Standup', '10:00', 15], ['Sprint review', '15:00', 60]] },
  { name: 'Freelance designer', pc: ['10:00', '19:30'], away: [['13:30', '14:15'], ['17:00', '17:20']], opens: ['09:30', '14:00', '20:00'], focus: true,
    tasks: [once('Send invoice', '11:00'), once('Client A draft', '14:30'), once('Client B feedback', '14:30'), once('Client C call prep', '16:45')], meet: [['Client C', '17:30', 45]], timers: [['Export', '10:40']] },
  { name: 'Project manager', pc: ['08:30', '18:00'], away: [['12:15', '13:00']], opens: ['08:00', '12:20', '18:30'],
    tasks: [once('Status report', '15:00'), once('Approve budget', '12:00')], meet: [['Leads', '09:00', 30], ['Team A', '09:30', 30], ['Team B', '10:00', 60], ['Hiring', '11:00', 60], ['Client', '13:00', 60], ['Risk', '14:00', 30], ['1:1 Ece', '15:00', 30], ['1:1 Can', '15:30', 30], ['Wrap-up', '17:00', 30]] },
  { name: 'Social media creator', opens: ['09:00', '19:00'], // phone only
    tasks: [once('Post reel', '12:00', D, true), once('Post story', '18:00', D, true), once('Post reel', '12:00', D2, true), daily('Reply to comments', '20:00')], meet: [['Brand call', '14:00', 30]], timers: [['Render', '09:45']] },
  { name: 'Night-shift support agent', pc: ['22:00', '06:00'], away: [['02:00', '02:30']], opens: ['16:00', '02:10'], wake: '15:00', bed: '07:30',
    meals: [['Breakfast', '15:30'], ['Shift meal', '02:00'], ['Dinner', '21:00']], tasks: [daily('Medicine', '03:00'), once('Handover', '05:45', D2, true)], meet: [['Shift start', '22:00', 15]] },
  { name: 'Video editor', pc: ['11:00', '21:00'], away: [['14:00', '15:00'], ['18:00', '18:45']], opens: ['10:30', '14:10', '18:10', '22:00'],
    tasks: [once('Upload cut', '20:00', D, true)], meet: [['Director review', '16:00', 45]], timers: [['Render 1', '14:40'], ['Render 2', '18:30']] },
  { name: 'Writer with ADHD', pc: ['09:00', '16:00'], away: [['11:00', '11:20'], ['12:30', '13:20']], opens: ['08:00', '11:05', '16:30', '21:30'], focus: true, set: { focus: 15, taskLead: 10 },
    tasks: [daily('Medication', '08:30'), daily('Evening dose', '20:00'), once('Take laundry out', '11:15', D, true), once('Therapy', '17:00', D, true), once('School run', '15:30', D, true), once('Pay rent', '10:00')], meet: [['Editor call', '14:00', 30]] },
  { name: 'Frequent-flyer consultant', pc: ['08:00', '17:00'], away: [['12:00', '13:00']], opens: ['07:30', '18:00'],
    tasks: [once('Airport taxi', '04:30', D2, true), once('Check in online', '18:00')], meet: [['Workshop', '09:00', 180], ['Debrief', '16:00', 30]] },
];

function setup(p, at) {
  const events = [0, 1, 2].flatMap(d => (p.meet || []).map(([title, time, len]) => ({ start: T(time, d), end: T(time, d) + len * MIN, title, cal: 'Work', allDay: false })));
  const meals = (p.meals || [['Breakfast', '08:30'], ['Lunch', '12:30'], ['Dinner', '19:00']]).map(([title, time]) => ({ id: title, title, time }));
  return { tasks: structuredClone(p.tasks), meals, settings: { wake: p.wake || '07:00', bed: p.bed || '23:30', ...p.set }, cals: [{ id: 'c', name: 'Work', url: 'sample' }], cal: { at, events },
    timers: (p.timers || []).map(([label, time]) => ({ id: label, label, endsAt: T(time) })).filter(x => x.endsAt > at) };
}
// Everything with a time that they put in themselves: [what the alert says, when it's needed].
function wanted(p, from, to) {
  const out = [], put = (re, at) => at > from + MIN && at < to - MIN && out.push([re, at]);
  for (const x of p.tasks) x.daily ? [0, 1, 2, 3].forEach(d => put(x.title, T(x.time, d))) : put(x.title, Date.parse(`${x.date}T${x.time}:00+03:00`));
  for (let d = 0; d < 3; d++) for (const [n, time] of p.meet || []) put(n + ' at', T(time, d) - 10 * MIN);
  for (const [n, time] of p.timers || []) put(n + ' is done', T(time));
  return out;
}
const found = (want, got) => want.filter(([w, at]) => got.some(g => g.text.startsWith(w) && Math.abs(g.at - at) <= 5 * MIN));
const isNudge = g => /Drink water|Sit tall|Stand and walk|on screen|Past bedtime|ight light/.test(g.text);

async function pcDay(sim, p) {
  const at = T(p.pc[0]) - 30 * MIN, end = T(p.pc[1], p.pc[1] < p.pc[0] ? 1 : 0);
  const a = await open(sim, { device: 'desk', at, state: setup(p, at) });
  if (p.focus) await a.page.locator('#toggle').click();
  const out = (p.away || []).map(([x, y]) => [T(x), T(y)].map(m => m < at ? m + 24 * H : m));
  for (let t = at; t < end; t += 2 * MIN) {
    const gone = out.find(([x, y]) => t >= x && t < y);
    await a.page.evaluate(s => {
      window.simIdle = s;
      if (s) return; // away from the PC: nothing gets answered
      if (document.body.classList.contains('ringing')) document.getElementById('toastOk').click(); // at the PC: answers alarms, continues focus after a break
      else [...document.querySelectorAll('#toastActs button')].find(b => b.textContent === 'Continue')?.click();
    }, gone ? (t - gone[0]) / 1000 : 0);
    await a.page.clock.runFor(2 * MIN);
  }
  const got = a.seen.filter((g, i) => !a.seen.slice(0, i).some(h => h.text === g.text && g.at - h.at < 5 * MIN)); // back from waiting counts once
  const want = wanted(p, at, end), hit = found(want, got), hours = (end - at) / H;
  const inMeet = got.filter(g => isNudge(g) && (p.meet || []).some(([, t, len]) => { const s = T(t); return g.at >= s && g.at < s + len * MIN; })).length;
  const r = { want: want.length, hit: hit.length, lost: want.filter(w => !hit.includes(w)).map(w => w[0]), perHour: got.length / hours, nudges: got.filter(isNudge).length, inMeet, errors: a.errors };
  await a.close(); return r;
}
async function phoneDays(sim, p) {
  const at = T(p.opens[0]), end = at + 72 * H, a = await open(sim, { at, state: setup(p, at) }), got = [];
  await a.run(5000);
  if (p.focus && !p.pc) await a.page.locator('#toggle').click();
  // Day 1: opens it at their usual times for a minute. Days 2 and 3: forgets the app exists.
  const stops = [...p.opens.slice(1).map(o => { const m = T(o); return m < at ? m + 24 * H : m; }), end];
  for (const s of stops) {
    const t = await a.now(); got.push(...(await a.sleep(s - t)).map(x => ({ at: x.at, text: x.body, kind: x.kind }))); await a.run(MIN);
  }
  const want = wanted(p, at, end), hit = found(want, got), first = got.filter((g, i) => !got.slice(0, i).some(h => h.text === g.text && g.at - h.at < 3 * MIN));
  // With a PC too: things they'd tick off there still buzz here, since the two don't know about each other.
  const twice = p.pc ? first.filter(g => !isNudge(g) && g.at < T('00:00', 1) && !/^Focus|^Break/.test(g.text)).length : 0;
  const r = { want: want.length, hit: hit.length, lost: [...new Set(want.filter(w => !hit.includes(w)).map(w => w[0]))], perDay: first.length / 3, loud: first.filter(g => g.kind !== 'quiet').length / 3, twice, errors: a.errors };
  await a.close(); return r;
}

const sim = await start(), t0 = Date.now();
const rows = await Promise.all(PEOPLE.map(async p => ({ name: p.name, phone: await phoneDays(sim, p), pc: p.pc && await pcDay(sim, p) })));
await sim.stop();
console.log('Alerts they set up that arrived on time (within 5 min):');
console.table(rows.map(r => ({ who: r.name, 'PC day': r.pc ? `${r.pc.hit}/${r.pc.want}` : '-', 'PC alerts/hour': r.pc ? +r.pc.perHour.toFixed(1) : '-', 'body reminders': r.pc?.nudges ?? '-', '..in meetings': r.pc?.inMeet ?? '-',
  'phone 3 days': `${r.phone.hit}/${r.phone.want}`, 'phone/day': +r.phone.perDay.toFixed(1), 'with sound/day': +r.phone.loud.toFixed(1), 'repeats PC': r.phone.twice })));
for (const r of rows) for (const d of ['pc', 'phone']) if (r[d]?.lost.length) console.log(`${r.name}, ${d}, missed: ${r[d].lost.join(', ')}`);
const errors = rows.flatMap(r => [...r.phone.errors, ...(r.pc?.errors || [])]); if (errors.length) { console.log('Page errors:', errors); process.exitCode = 1; }
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
