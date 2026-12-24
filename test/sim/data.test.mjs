// Nothing typed gets lost, and the first day starts clean.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start, open } from './harness.mjs';
let sim; before(async () => { sim = await start(); }); after(() => sim.stop());
const at = +new Date('2026-12-24T10:00:00+03:00');
const add = async (page, title, when) => { await page.click('#fab'); await page.fill('#aTitle', title); await page.fill('#aWhen', when); await page.click('#aAdd'); };
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('lumina')));
const toast = page => page.evaluate(() => document.getElementById('toast').hidden ? '' : document.getElementById('toastText').textContent);

test('two tabs: neither writes over what the other added or removed', async () => {
  const s = await open(sim, { device: 'browser', at });
  const b = await s.ctx.newPage();
  await b.clock.install({ time: at + 5000 }); await b.goto(sim.url); await b.clock.runFor(2000);
  await add(s.page, 'From tab A', '18:00'); await s.run(2000); await b.clock.runFor(2000);
  await add(b, 'From tab B', '19:00'); await b.clock.runFor(2000); await s.run(2000);
  const titles = async () => (await saved(s.page)).tasks.map(x => x.title);
  assert.ok((await titles()).includes('From tab A') && (await titles()).includes('From tab B'), String(await titles()));
  assert.match(await s.page.innerText('#home'), /From tab B/); // and the other tab shows it
  await s.page.click('button[aria-label="Remove From tab A"]'); await s.run(2000); await b.clock.runFor(40000);
  assert.ok(!(await titles()).includes('From tab A'), 'a removed task stays removed');
  await s.close();
});

test('storage full: the day is still saved without the calendar cache, and if even that fails it says so', async () => {
  const s = await open(sim, { device: 'browser', at, state: { cals: [{ id: 'c', name: 'Work', url: 'https://calendar.example/a.ics' }], cal: { at, events: [{ start: at + 36e5, end: at + 72e5, title: 'X'.repeat(3000), allDay: false, cal: 'Work' }] } } });
  const limit = n => s.page.evaluate(n => { window.real ||= Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'lumina' && v.length > n) throw new DOMException('full', 'QuotaExceededError'); return window.real.call(this, k, v); }; }, n);
  const size = await s.page.evaluate(() => localStorage.getItem('lumina').length);
  assert.ok(size > 3000, 'the cache is in there');
  await limit(size - 500);
  await add(s.page, 'Still saved', '15:00'); await s.run(1000);
  assert.ok((await saved(s.page)).tasks.some(x => x.title === 'Still saved'));
  assert.doesNotMatch(await toast(s.page), /Not saved/);
  await limit(10);
  await add(s.page, 'Cannot be saved', '16:00'); await s.run(1000);
  assert.match(await toast(s.page), /Not saved/);
  await s.close();
});

test('a brand new Lumina: nothing over the intro, and nothing from before it was installed is "missed"', async () => {
  const ctx = await sim.browser.newContext({ serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'Europe/Istanbul', viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.clock.install({ time: at }); await page.goto(sim.url); await page.clock.runFor(3000);
  assert.equal(await toast(page), '');
  await page.click('#introGo'); await page.clock.runFor(2000);
  assert.doesNotMatch(await page.innerText('#plan'), /missed|Vitamins/);
  await page.clock.setSystemTime(at + 864e5); await page.clock.runFor(2000); // the next day is as usual
  assert.match(await page.innerText('#plan'), /Vitamins/);
  await ctx.close();
});

test('Turkish: reminder buttons are read in Turkish; a calendar link needs no name', async () => {
  const s = await open(sim, { at, lang: 'tr' });
  assert.equal(await s.page.locator('button[aria-label="Yapıldı, yeniden saymaya başla: 🪑 Dik otur"]').count(), 1);
  await s.page.click('#openSettings'); await s.page.click('details.sect:has(#addCal) > summary');
  await s.page.fill('#addCal [name=url]', 'https://calendar.example/a.ics'); await s.page.click('#addCal button'); await s.run(1000);
  assert.deepEqual((await saved(s.page)).cals.map(c => c.name), ['Takvim']);
  await s.close();
});

test('a copy of your day can be saved and put back; a wrong file changes nothing', async () => {
  const s = await open(sim, { device: 'browser', at, state: { tasks: [{ id: 'a', title: 'In the copy', time: '15:00', date: '2026-12-24' }] } });
  await s.page.clock.resume();
  await s.page.evaluate(() => localStorage.setItem('lumina:sync', JSON.stringify({ email: 'a@example.test', token: 'SECRET-TOKEN', key: 'SECRET-KEY' })));
  await s.page.click('#openSettings'); await s.page.click('details.sect:has(#copySave) > summary');
  const [dl] = await Promise.all([s.page.waitForEvent('download'), s.page.click('#copySave')]);
  const copy = (await import('node:fs')).readFileSync(await dl.path(), 'utf8');
  assert.match(dl.suggestedFilename(), /^lumina-2026-12-24\.json$/);
  assert.doesNotMatch(copy, /SECRET/);
  const give = text => s.page.setInputFiles('#copyFile', { name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(text) });
  for (const bad of ['not json', '{"lumina":1,"state":{"settings":{},"tasks":"x"}}', '{"lumina":1,"state":{"settings":{},"tasks":[],"meals":[null]}}']) {
    await give(bad); await s.page.waitForSelector('#copySay:has-text("not a Lumina copy")');
    assert.ok((await saved(s.page)).tasks.some(x => x.id === 'a'));
  }
  await s.page.evaluate(() => localStorage.removeItem('lumina:sync'));
  await s.page.click('#closeSettings'); await s.page.click('button[aria-label="Remove In the copy"]');
  await s.page.click('#openSettings'); await give(copy);
  await Promise.all([s.page.waitForEvent('load'), s.page.click('#askOk')]);
  await s.page.waitForSelector('#plan :text("In the copy")');
  assert.ok((await saved(s.page)).tasks.some(x => x.id === 'a'));
  assert.deepEqual(s.errors, []);
  await s.close();
});

test('a damaged save still opens, and a copy of it is kept', async () => {
  for (const bad of ['{"v":5,"settings":{},"tasks":"x"}', '{"v":5,"settings":{},"log":null}', '{"v":5,"settings":{},"tasks":[null,{"id":"a","title":"Kept","time":"15:00","date":"2026-12-24"}]}']) {
    const s = await open(sim, { device: 'browser', at, state: {} });
    await s.page.evaluate(() => { window.onpagehide = null; });
    const page = await s.ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await s.page.close();
    await page.addInitScript(bad => { if (!sessionStorage.x) { localStorage.setItem('lumina', bad); sessionStorage.x = 1; } }, bad);
    await page.clock.install({ time: at }); await page.goto(sim.url); await page.clock.runFor(2000);
    assert.deepEqual(errors, [], bad);
    assert.equal(await page.textContent('#clock'), '10:00');
    assert.equal(await page.evaluate(() => localStorage.getItem('lumina:broken')), bad);
    if (bad.includes('Kept')) assert.match(await page.innerText('#plan'), /Kept/);
    await s.close();
  }
});

test('the back button leaves Settings, not Lumina', async () => {
  const s = await open(sim, { device: 'browser', at });
  await s.page.clock.resume();
  for (let i = 0; i < 2; i++) {
    await s.page.click('#openSettings'); await s.page.goBack(); await s.page.waitForSelector('#home', { state: 'visible' });
    assert.ok(s.page.url().startsWith(sim.url));
    await s.page.click('#openSettings'); await s.page.click('#closeSettings'); await s.page.waitForSelector('#home', { state: 'visible' });
  }
  assert.deepEqual(s.errors, []);
  await s.close();
});

test('larger text: off by default, on this device only, and still fits a narrow phone', async () => {
  const s = await open(sim, { at, lang: 'tr', state: { tasks: [{ id: 'a', title: 'Müşteri sunumunun son halini gözden geçirip gönder', time: '11:00', date: '2026-12-24' }] } });
  const height = () => s.page.locator('#closeSettings').evaluate(e => e.getBoundingClientRect().height);
  await s.page.click('#openSettings'); await s.page.click('details.sect:has([data-s=big]) > summary');
  const before = await height();
  await s.page.check('[data-s=big]'); await s.run(1500);
  assert.ok(await height() > before * 1.1);
  await s.page.click('#closeSettings'); await s.page.setViewportSize({ width: 320, height: 568 }); await s.run(1500);
  const outside = () => s.page.evaluate(() => [...document.querySelectorAll('button, input, select')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.ariaLabel));
  assert.deepEqual(await outside(), []);
  await s.page.click('#fab'); await s.run(500);
  assert.deepEqual(await outside(), []);
  await s.close();
});

test('two tabs: a task alarm and a timer show in both, so the one you are looking at never stays silent', async () => {
  for (const [name, state] of [['Call the bank', { tasks: [{ id: 'a', title: 'Call the bank', time: '10:01', date: '2026-12-24', alarm: true }] }],
    ['Tea', { timers: [{ id: 't', endsAt: at + 60000, label: 'Tea' }] }]]) {
    const s = await open(sim, { device: 'browser', at, state: { settings: { coach: false }, guards: { screen: false }, seen: at, lastBreak: at, ...state } });
    const b = await s.ctx.newPage();
    await b.clock.install({ time: at + 5000 }); await b.goto(sim.url); await b.clock.runFor(2000);
    const watch = p => p.evaluate(() => { window.shown = []; const box = document.getElementById('toast'); new MutationObserver(() => { if (!box.hidden) window.shown.push(document.getElementById('toastText').textContent); }).observe(box, { attributes: true, subtree: true, childList: true }); });
    await watch(s.page); await watch(b);
    await s.run(90000); // the clock is shared by both tabs
    await new Promise(r => setTimeout(r, 300));
    for (const [tab, p] of [['first tab', s.page], ['second tab', b]]) assert.match((await p.evaluate(() => window.shown)).join('|'), new RegExp(name), `${name}: ${tab}`);
    await s.run(5000);
    assert.equal((await saved(s.page)).timers.length, 0); // and it doesn't come back
    await s.close();
  }
});

test('typing a time the Turkish way sets it, and one we cannot read is said out loud', async () => {
  const s = await open(sim, { at: +new Date('2026-12-24T10:00:00+03:00'), lang: 'tr', state: { settings: { coach: false } } }), p = s.page;
  const preview = async t => { await p.fill('#aTitle', t); await s.run(300); return p.textContent('#aPreview'); };
  await p.click('#fab');
  assert.match(await preview('saat 15:00 toplantı'), /^Bugün 15:00: toplantı/);
  assert.match(await preview('20 dk sonra fırın'), /^fırın: 20 dk zamanlayıcı/);
  assert.match(await preview('öğlen yemek'), /Saat ayarlanmadı/);
  for (const t of ['süt al', 'Sürüm 2.10', 'Fatura 12.00 TL öde']) assert.doesNotMatch(await preview(t), /Saat ayarlanmadı/, t);
  assert.deepEqual(s.errors, []); await s.close();
});

test('phone: with notifications off, Lumina says so and offers the settings; turned on again, the note goes', async () => {
  const s = await open(sim, { at: +new Date('2026-12-24T10:00:00+03:00'), state: { settings: { coach: false } } }), p = s.page;
  const note = p.locator('#permNote');
  assert.equal(await note.isVisible(), false); // an older phone app never says anything: no note
  await p.evaluate(() => window.onNative({ type: 'perm', ok: false }));
  assert.equal(await note.isVisible(), true);
  await p.evaluate(() => { window.sent = []; const post = window.ReactNativeWebView.postMessage; window.ReactNativeWebView.postMessage = m => { window.sent.push(JSON.parse(m).type); post(m); }; });
  await p.click('#permFix');
  assert.deepEqual(await p.evaluate(() => window.sent), ['settings']);
  await p.evaluate(() => window.onNative({ type: 'perm', ok: true }));
  assert.equal(await note.isVisible(), false);
  assert.deepEqual(s.errors, []); await s.close();
});

test('two tabs: the end of a focus or a break is said in both, and counted once', async () => {
  for (const [phase, autoNext, said] of [['focus', true, 'Focus done'], ['focus', false, 'Focus done'], ['short', true, 'Break over']]) {
    const s = await open(sim, { device: 'browser', at, state: { settings: { coach: false, autoNext }, guards: { screen: false }, lastBreak: at, pomo: { phase, round: 1, left: 0, endsAt: at + 60000, running: true, from: at - 4 * 60000, away: false } } });
    const b = await s.ctx.newPage(); await b.goto(sim.url); await b.clock.runFor(1000);
    const watch = p => p.evaluate(() => { window.shown = []; const box = document.getElementById('toast'); new MutationObserver(() => { if (!box.hidden) window.shown.push(document.getElementById('toastText').textContent); }).observe(box, { attributes: true, subtree: true, childList: true }); });
    await watch(s.page); await watch(b); await s.run(3 * 60000);
    await new Promise(r => setTimeout(r, 300));
    for (const [tab, p] of [["first tab", s.page], ["second tab", b]]) assert.match((await p.evaluate(() => window.shown)).join("|"), new RegExp(said), `${phase} autoNext=${autoNext}: ${tab}`);
    const d = await saved(s.page);
    assert.equal(d.log.filter(x => x.kind).length, 1, 'one stretch in the history');
    await s.close();
  }
});

// The Android shell takes a history entry for a page load (and would hold back notification taps for good), so the
// phone app gets none; it is told when there is something to go back from instead.
test('phone app: no history entries; it hears when the back button has somewhere to go, and back goes there', async () => {
  const s = await open(sim, { at, state: { settings: { coach: false } } }), p = s.page;
  await p.evaluate(() => { window.sent = []; const post = window.ReactNativeWebView.postMessage; window.ReactNativeWebView.postMessage = m => { const x = JSON.parse(m); if (x.type === 'view') window.sent.push(x.deep); post(m); }; });
  const length = await p.evaluate(() => history.length);
  const back = () => p.evaluate(() => window.onNative({ type: 'back' }));
  await p.click('#openSettings');
  await back(); assert.equal(await p.isVisible('#settings'), false); assert.equal(await p.isVisible('#home'), true);
  await p.click('#fab'); await back(); assert.equal(await p.isVisible('#adder'), false);
  assert.deepEqual(await p.evaluate(() => window.sent), [true, false, true, false]);
  await p.evaluate(() => document.getElementById('noteDlg').showModal()); await back(); // meeting notes: back closes them
  assert.equal(await p.isVisible('#noteDlg'), false);
  assert.equal(await p.evaluate(() => history.length), length);
  assert.deepEqual(s.errors, []); await s.close();
});

test('a repeat typed in the name ticks Repeat, and taking it out unticks it', async () => {
  const s = await open(sim, { at: +new Date('2026-12-24T10:00:00+03:00'), state: { settings: { coach: false } } }), p = s.page;
  const box = p.locator('#adder input[type=checkbox]').first(), type = async t => { await p.fill('#aTitle', t); await s.run(300); return box.isChecked(); };
  await p.click('#fab');
  assert.equal(await type('every monday 10:00 standup'), true);
  assert.equal(await type('standup 10:00'), false);
  await box.check(); assert.equal(await type('standup 11:00'), true, 'your own tick stays');
  assert.deepEqual(s.errors, []); await s.close();
});

// Right after an update a cache can hand out the old page with the new scripts.
test('a page from before the newest buttons still starts with the new scripts', async () => {
  const s = await open(sim, { at, state: { settings: { coach: false } } }), p = s.page;
  let stripped = false;
  await p.route(u => u.pathname === '/', async route => {
    const res = await route.fetch(), body = (await res.text()).replace(/<p id="permNote"[\s\S]*?<\/p>/, '').replace(/<div id="copyRow">[\s\S]*?<\/div>/, '');
    stripped = !body.includes('permFix') && !body.includes('copyOpen');
    await route.fulfill({ response: res, body });
  });
  await p.reload(); await s.run(2000);
  assert.equal(stripped, true);
  await p.click('#fab'); await p.fill('#aTitle', 'still works'); await p.click('#aAdd');
  assert.ok((await saved(p)).tasks.some(t => t.title === 'still works'));
  assert.deepEqual(s.errors, []); await s.close();
});
