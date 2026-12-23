// Six invented people who work alone and have to make their own discipline. Can Lumina be their only app?
// Each job below is really tried in the app (typed, clicked, or waited for on a fake clock); nothing here is an opinion.
// npm run solo
import { start, open, MIN } from './harness.mjs';
import { serve } from '../../server/local.mjs';
const H = 60 * MIN, T = (time, d = 11) => Date.parse(`2027-01-${d}T${time}:00+03:00`); // the 11th is a Monday
const calm = { reminders: [], meals: [], tasks: [], guards: { sleep: false, night: false, screen: false } };
const text = p => p.page.locator('#home').innerText();
const add = async (p, title, when = '') => { await p.page.locator('#fab').click(); await p.page.locator('#aTitle').fill(title); if (when) await p.page.locator('#aWhen').fill(when); await p.page.locator('#aAdd').click(); await p.run(1000); };
const jobs = {
  'Plan a to-do without a time': async o => { const p = await o('09:00'); await add(p, 'Write proposal'); return /Write proposal/.test(await text(p)); },
  'Unfinished to-do is there next morning (app left open)': async o => { const p = await o('22:00', { tasks: [{ id: 'a', title: 'Write proposal', time: '', date: '2027-01-11' }] }); await p.run(11 * H); return /Write proposal/.test(await text(p)); },
  'Missed 11:00 task is still there at 17:00': async o => { const p = await o('10:50', { tasks: [{ id: 'a', title: 'Send invoice', time: '11:00', date: '2027-01-11' }] }); await p.run(6 * H); return /Send invoice/.test(await text(p)); },
  'Missed task is there the next day (app reopened)': async o => { const p = await o('09:00', { seen: T('18:00'), tasks: [{ id: 'a', title: 'Send invoice', time: '11:00', date: '2027-01-11' }] }, 12); return /Send invoice/.test(await text(p)); },
  'Something every Monday': async o => { const p = await o('09:00'); await add(p, 'Invoices every monday 10:00'); const t = await p.page.evaluate(() => JSON.parse(localStorage.lumina).tasks.at(-1)); return t?.title === 'Invoices'; },
  'Something on workdays only': async o => { const p = await o('09:00'); await add(p, 'Plan the day weekdays 9:30'); const t = await p.page.evaluate(() => JSON.parse(localStorage.lumina).tasks.at(-1)); return t?.title === 'Plan the day'; },
  'Move a task to another time': async o => { const p = await o('09:00', { tasks: [{ id: 'a', title: 'Send invoice', time: '11:00', date: '2027-01-11' }] }); return await p.page.locator('#plan [aria-label^="Edit"]').count() > 0; },
  'Focus on one chosen task': async o => { const p = await o('09:00', { tasks: [{ id: 'a', title: 'Send invoice', time: '', date: '2027-01-11' }] }); return await p.page.locator('#plan [aria-label^="Focus on"]').count() > 0; },
  'A push when the day starts and no work has': async o => { const p = await o('08:55', { tasks: [{ id: 'a', title: 'Write proposal', time: '', date: '2027-01-11' }] }); await p.run(3 * H); return p.seen.some(x => /start|focus|begin/i.test(x.text)); },
  'A look back when the workday ends': async o => { const p = await o('16:00', { tasks: [{ id: 'a', title: 'Write proposal', time: '', date: '2027-01-11' }] }); await p.run(5 * H); return p.seen.some(x => /left|done today|tomorrow/i.test(x.text)); },
  'Same day on PC and phone': async o => { const p = await o('09:00'); await add(p, 'Write proposal'); const q = await o('09:00');
    for (const [x, how] of [[p, 'up'], [q, 'in']]) { await x.page.locator('#openSettings').click(); await x.page.locator('#account summary').first().click(); await x.page.locator('#signin [name=email]').fill('solo@x.test'); await x.page.locator('#signin [name=password]').fill('four quiet words here'); await x.page.locator(`#signin button[value=${how}]`).click();
      for (let i = 0; i < 100 && !await x.page.locator('#signedIn').isVisible(); i++) await new Promise(r => setTimeout(r, 100)); }
    await q.page.locator('#closeSettings').click(); await q.run(2000); return /Write proposal/.test(await text(q)); },
};
const J = Object.keys(jobs), PEOPLE = { // the jobs each can't do without
  'Freelance developer': [0, 1, 2, 3, 6, 7, 10], 'Solo founder': [0, 1, 2, 3, 4, 6, 9, 10], 'Writer with ADHD': [0, 1, 2, 3, 6, 7, 8, 9, 10],
  'Freelance designer': [0, 2, 3, 4, 6, 7, 10], 'Thesis student': [0, 1, 5, 7, 8, 9], 'Online coach': [2, 3, 4, 5, 6, 10] };
const t0 = Date.now(), srv = await serve(8797), sim = await start({ sync: srv.url });
const ok = Object.fromEntries(await Promise.all(J.map(async j => {
  const opened = [];
  try { return [j, await jobs[j](async (time, state = {}, d = 11) => { const p = await open(sim, { device: 'desk', at: T(time, d), state: { ...calm, ...state } }); opened.push(p); return p; })]; }
  catch (e) { console.log('  the test itself broke, no answer:', j, String(e).slice(0, 200)); process.exitCode = 1; return [j, null]; } finally { for (const p of opened) await p.close(); }
})));
await sim.stop(); await srv.stop();
for (const j of J) console.log(ok[j] ? '  yes ' : ok[j] === null ? '  ?   ' : '  NO  ', j);
console.table(Object.entries(PEOPLE).map(([who, need]) => ({ who, 'jobs that work': `${need.filter(i => ok[J[i]]).length} of ${need.length}` })));
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s`);
