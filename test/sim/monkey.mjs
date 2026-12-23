// Taps, types and waits at random, looking for crashes and broken data. npm run monkey   (SEED=5 to repeat one)
import { start, open, MIN } from './harness.mjs';
const sim = await start(), at = Date.parse('2027-01-11T08:50:00+03:00'); let bad = 0;
const one = async seed => {
  let x = seed * 7919; const rnd = n => (x = (x * 48271) % 2147483647) % n, device = seed % 2 ? 'phone' : 'desk';
  const p = await open(sim, { device, at: at + rnd(1440) * MIN, lang: seed % 3 ? 'en' : 'tr', state: { settings: { taskLead: 5 } } }), did = [];
  const words = ['Call mom', '20m tea', 'Gym every monday 18:00', 'tomorrow 9am Dentist', '<b>x</b>', '14:30 Rapor', 'Vitamin her gün', '25:99 x', '😀 every weekday', "O'Brien \"q\"", 'yarın 05:30 Uçuş'], whens = ['', '14:30', '20m', '9am', '99:99', '05:30', '0', '23:59', '1m'];
  try { for (let i = 0; i < 220; i++) {
    const r = rnd(10);
    if (r < 6) { const name = await p.page.evaluate(n => { const v = [...document.querySelectorAll('button, input[type=checkbox], summary')].filter(b => b.offsetParent && !b.disabled && !b.dataset.link && b.id !== 'calImport' && !b.closest('label')?.querySelector('#lang')), b = v[n % v.length]; b?.click(); return b && (b.getAttribute('aria-label') || b.id || b.textContent).slice(0, 40); }, rnd(100000)); did.push(name); }
    else if (r < 8) { const [w, h] = [words[rnd(words.length)], whens[rnd(whens.length)]]; await p.page.evaluate(([w, h]) => { if (document.getElementById('adder').hidden) return; for (const [id, v] of [['aTitle', w], ['aWhen', h]]) { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); } document.getElementById('adder').requestSubmit(); }, [w, h]); did.push(`type ${w} / ${h}`); }
    else if (r < 9 || device === 'desk') await p.page.clock.runFor([1000, MIN, 7 * MIN, 25 * MIN][rnd(4)]);
    else { await p.sleep([30, 200, 900][rnd(3)] * MIN); did.push('sleep'); }
    if (await p.page.evaluate(half => { const d = document.querySelector('dialog[open]'); if (d && half) d.close(); return 0; }, rnd(2))) break;
    const wrong = await p.page.evaluate(() => { const s = JSON.parse(localStorage.lumina || '{}'), t = document.body.innerText; return [/NaN|undefined|Invalid Date|\[object/.exec(t)?.[0], s.tasks?.some(x => !x.title || (!x.daily && !/^\d{4}-\d\d-\d\d$/.test(x.date))) && 'bad task', new Set(s.tasks?.map(x => x.id)).size !== s.tasks?.length && 'same id twice', !(s.pomo?.left >= 0) && s.pomo && 'bad timer', document.documentElement.scrollWidth > innerWidth + 1 && 'slides sideways'].filter(Boolean); });
    if (wrong.length || p.errors.length) { bad++; console.log(`seed ${seed} ${device} step ${i}:`, wrong, p.errors.slice(0, 2), 'after', did.slice(-5)); break; }
    if (p.scheduled().length > 60) { bad++; console.log(`seed ${seed}: ${p.scheduled().length} notifications`); break; }
  } } catch (e) { bad++; console.log(`seed ${seed} broke:`, String(e).slice(0, 300), did.slice(-3)); }
  await p.close();
};
const seeds = process.env.SEED ? [+process.env.SEED] : Array.from({ length: 24 }, (_, i) => i + 1);
await Promise.all([0, 1, 2, 3].map(async () => { for (let s; (s = seeds.shift());) await one(s); }));
await sim.stop(); console.log(bad ? `${bad} runs found a problem` : 'no problems'); process.exitCode = bad ? 1 : 0;
