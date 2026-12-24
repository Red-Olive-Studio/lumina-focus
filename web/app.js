import { hm, nowMin, dayKey, keyDate, addDays, dayLabel, inWindow, since, nextPhase, phaseLen, fmt, dur, until, soon, normTime, parseAdd, parseWhen, streak, clockOf, calEvents, byDay, allowedWin, resizeMeals, icsUrl, pruneIcs, unzip, gcalLink, newer, onDay } from './logic.js';
import { tr, LANG, LOC, trDom } from './i18n.js';
import { timeField, segSelect, swatches } from './ui.js';
import { phoneAlerts, focusAhead } from './phone.js';
import { createSync } from './sync.js';
import { SYNC } from './config.js';

const desk = window.desk; // undefined in the browser build
const TEST = new URLSearchParams(location.search).has('test'); // Ctrl+Shift+T, or `npm run test-mode`
const $ = id => document.getElementById(id);
trDom();
const KEY = TEST ? 'lumina:test' : 'lumina'; // test mode never touches your real data
const MIN = 60000, GRACE = 120 * MIN, AWAY = 300;

// ---- clock: real time, or shifted / sped up in test mode ----
const clk = { off: 0, speed: 1, t0: Date.now() };
const now = () => { const r = Date.now(); return r + clk.off + (clk.speed - 1) * (r - clk.t0); };
function setClock(ms, speed = clk.speed) { clk.t0 = Date.now(); clk.speed = speed; clk.off = ms - clk.t0; tick(); }

const MEALS_V4 = [['breakfast', 'Breakfast', 3], ['snack1', 'Morning snack', 5], ['lunch', 'Lunch', 3], ['snack2', 'Afternoon snack', 5], ['dinner', 'Dinner', 3]]; // 0.5 data: 3 or 5 meals
// Body reminders for long days at the PC. The first three are on by default, the rest are optional.
const PRESETS = [
  ['water', '💧', 'Drink water', 45, true], ['posture', '🪑', 'Sit tall', 20, true], ['walk', '🚶', 'Stand and walk', 30, true],
  ['eyes', '🔭', 'Look far for 20 s', 20, false], ['stretch', '🧘', 'Stretch neck and wrists', 50, false],
  ['breathe', '🌬️', 'Three slow breaths', 60, false], ['air', '🌿', 'Fresh air', 120, false],
  ['commit', '💾', 'Save and commit', 60, false], ['inbox', '📨', 'Check messages', 90, false],
];
const preset = ([id, icon, text, every, on]) => ({ id, icon, text, every, on });
const CAL_COLORS = ['#6A5BD0', '#2F8C79', '#C2557A', '#3A7BD5', '#B7791F', '#5E8B3A'], COLOR_NAMES = ['Violet', 'Teal', 'Rose', 'Blue', 'Amber', 'Green'];
const DEFAULT = {
  settings: {
    focus: 25, short: 5, long: 15, longEvery: 0, autoNext: true, sound: true, volume: 70, alert: 'popup', theme: 'system', big: false,
    wake: '07:00', bed: '23:30', login: false, prep: 30, sleepMin: 90, sleepAction: 'sleep', taskLead: 0, gcal: false, pipAt: 'br',
    coach: true, workAt: '09:00', workEnd: '18:00', workDays: [1, 2, 3, 4, 5], // a push to start, a look back at the end
    phoneGap: 60, // phone, while closed: body reminders at most this often (minutes, 0 = none)
  },
  meals: resizeMeals([], 3), // [{ id, title, time }], as many as you like
  lock: { on: false, rules: [], meetings: true }, // focus lock: app names or words from tab titles allowed during focus
  reminders: PRESETS.map(preset),
  // nightMode: Lumina's warm tint, Windows' own Night light, or both
  guards: { screen: true, screenLimit: 90, sleep: true, night: true, nightAt: '21:00', nightMode: 'tint', warm: 16, dim: 0, shutdown: false, shutdownAt: '00:30' },
  tasks: [{ id: 'vitamins', time: '09:00', title: 'Vitamins and pills', daily: true }],
  done: {}, fired: {}, last: {}, snooze: [], stats: {}, timers: [], quietUntil: 0,
  cals: [], cal: { events: [], at: 0 }, power: null,
  pomo: { phase: 'focus', round: 1, left: 25 * 60, endsAt: 0, running: false, away: false, from: 0 },
  lastBreak: 0, seen: 0, log: [], hidden: {}, introSeen: false,
  notes: {}, // meeting notes by event: { 'ev:start:title': { title, at, text } }
};

// The "day" runs from wake-up to the next wake-up, so 00:30 still belongs to tonight.
function dayStart(ms = now(), wake = S.settings.wake) {
  const d = new Date(ms);
  d.setHours(0, hm(wake), 0, 0);
  if (+d > ms) d.setDate(d.getDate() - 1);
  return +d;
}
const dk = (ms = now()) => dayKey(dayStart(ms));

const S = load();
function load() {
  let saved = {};
  if (desk?.restore && localStorage.getItem(KEY) === null) try { // app storage came back empty (new install, cleared cache): use the copy on disk
    for (const [k, v] of Object.entries(JSON.parse(desk.restore() || '{}'))) localStorage.setItem(k, v);
  } catch {}
  const raw = localStorage.getItem(KEY) ?? (TEST ? null : localStorage.getItem('dailydoro'));
  try { saved = JSON.parse(raw) || {}; } catch { try { localStorage.setItem(KEY + ':broken', raw); } catch {} } // unreadable: keep a copy before starting fresh
  for (const k of ['tasks', 'meals', 'reminders', 'cals', 'timers', 'log', 'snooze']) { // a damaged list must not stop Lumina from opening
    const v = saved[k];
    if (v === undefined || (k === 'meals' && v && !Array.isArray(v)) || (Array.isArray(v) && v.every(x => x && typeof x === 'object'))) continue; // old meals were an object
    try { localStorage.setItem(KEY + ':broken', raw); } catch {}
    if (Array.isArray(v)) saved[k] = v.filter(x => x && typeof x === 'object'); else delete saved[k];
  }
  const d = structuredClone(DEFAULT), fresh = !saved.settings;
  const s = {
    ...d, ...saved, settings: { ...d.settings, ...saved.settings }, guards: { ...d.guards, ...saved.guards },
    cal: { ...d.cal, ...saved.cal }, pomo: { ...d.pomo, ...saved.pomo }, lock: { ...d.lock, ...saved.lock },
  };
  if (saved.meals && !Array.isArray(saved.meals)) { // 0.5 kept { breakfast: '08:30', ... } and a 3-or-5 count
    const n = saved.settings?.mealCount ?? 3;
    s.meals = MEALS_V4.filter(m => m[2] <= n).map(([id, title]) => ({ id, title, time: saved.meals[id] || d.meals.find(x => x.id === id)?.time || '12:00' }));
    delete s.settings.mealCount;
  }
  const t = Date.now(), today = dayKey(dayStart(t, s.settings.wake));
  if (t - s.seen > 10 * MIN) { // app was closed: start fresh instead of replaying missed alerts
    s.lastBreak = t;
    s.last = {};
    if (!window.ReactNativeWebView) s.pomo = { ...d.pomo, left: phaseLen('focus', s.settings) }; // on the phone focus went on, with notifications: tick() catches up
  }
  if (!saved.v) { // one-time upgrade from dailydoro / Lumina 0.2 data
    s.tasks = s.tasks.filter(x => !['breakfast', 'lunch', 'dinner'].includes(x.id)); // meals are their own thing now
    if (saved.timer) s.timers = [{ id: 'old', ...saved.timer }];
    s.v = 3;
  }
  if (s.v < 4) { // 0.5: shorter preset names with icons, and the new optional reminders (off)
    const old = { posture: 'Sit tall, back against the seat', water: 'Drink some water', walk: 'Stand up and walk a little' };
    for (const r of s.reminders) {
      const p = PRESETS.find(x => x[0] === r.id);
      r.icon ??= p ? p[1] : '🔔';
      if (p && r.text === old[r.id]) r.text = p[2];
    }
    for (const p of PRESETS) if (!s.reminders.some(r => r.id === p[0])) s.reminders.push({ ...preset(p), on: false });
    s.v = 4;
  }
  if (s.v < 5) { // a one-off's date is now always the calendar date: "05:30 tonight" used to carry the evening's date
    for (const x of s.tasks) if (!x.daily && x.time && x.date === today && hm(x.time) < hm(s.settings.wake) && !s.done[today]?.includes(x.id)) x.date = dayKey(addDays(keyDate(today), 1));
    s.v = 5;
  }
  s.log = s.log.filter(x => x.at > t - 8 * 864e5);
  for (const k in s.hidden) if (s.hidden[k] < t) delete s.hidden[k];
  for (const k in s.notes) if (s.notes[k].at < t - 90 * 864e5) delete s.notes[k]; // meeting notes stay 90 days
  if (s.settings.calUrls !== undefined) { // 0.3 kept bare links; now each calendar has a name
    s.cals = s.settings.calUrls.split(/\s+/).filter(Boolean).map((url, i) => ({ id: crypto.randomUUID(), name: `Calendar ${i + 1}`, url }));
    delete s.settings.calUrls;
  }
  for (const tm of s.timers) if (tm.off) tm.power = 'shutdown'; // 0.3 "turn off PC" timers
  for (const id in s.fired) if (s.fired[id] < today) delete s.fired[id];
  s.power = null; // a pending sleep/shutdown never survives a restart: its Cancel button is gone
  for (const tm of s.timers) delete tm.warned; // a sleep timer still running warns again
  for (const r of s.reminders) if (r.id === 'eyes' && /^Look far away(, 20s| for 20 seconds)$/.test(r.text)) r.text = 'Look far for 20 s'; // older wordings, only if unedited
  for (const r of s.reminders) r.icon = { '🫁': '🌬️', '🪟': '🌿' }[r.icon] || r.icon; // Windows 10 can't show the first two
  const old = dayKey(t - 400 * 864e5); // keep a year of habit ticks and focus stats
  for (const k in s.done) if (k < old) delete s.done[k];
  for (const k in s.stats) if (k < old) delete s.stats[k];
  if (raw === null) s.since = t; // a brand new Lumina: what was before this moment wasn't missed
  if (TEST && fresh) seed(s, t, today);
  return s;
}
// Unfinished one-offs come along to today until they're done or removed; finished ones from earlier days leave.
let rolled = '';
function rollOver() {
  const k = dk();
  if (rolled === k) return;
  rolled = k;
  S.tasks = S.tasks.filter(x => x.daily || taskDay(x) >= k || !isDone(x));
  const carry = () => { for (const x of S.tasks) if (!x.daily && taskDay(x) < k) { x.since ??= x.date; x.date = k; x.time = ''; x.alarm = false; } }; // its time has passed: a to-do now
  sync ? sync.auto(carry) : carry();
}
let lastSave = 0;
let warnedFull = 0;
let restoring = false; // a restored copy is waiting for the reload: nothing may write over it
const save = () => {
  if (restoring) return;
  lastSave = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(S)); warnedFull = 0; } catch {
    try { localStorage.setItem(KEY, JSON.stringify({ ...S, cal: { events: [], at: 0 } })); } catch { // the calendar cache is read again; your day can't be
      if (Date.now() - warnedFull > 5 * MIN) { warnedFull = Date.now(); setTimeout(() => showAlert({ text: tr('Not saved: storage is full. Remove an imported calendar or old meeting notes.'), acts: [], ring: false, icon: '', key: 'unsaved', at: Date.now() })); }
    }
  }
  sync?.saved();
};
// The web version can be open twice (a tab and the installed app). Each saves the whole day, so take in what the other saved before writing over it.
const LISTED = ['tasks', 'meals', 'reminders', 'cals', 'timers'];
addEventListener('storage', e => {
  if (e.key !== KEY || !e.newValue) return;
  let next; try { next = JSON.parse(e.newValue); } catch { return; }
  for (const k of LISTED) { // the same objects, new content: an open form or an alert may be holding on to them
    const old = new Map(S[k].map(x => [x.id, x]));
    next[k] = (next[k] || []).map(v => { const x = old.get(v.id); if (!x) return v; for (const p in x) if (!(p in v)) delete x[p]; return Object.assign(x, v); });
  }
  // The focus or break this tab was timing ran out and the other tab moved on first (at or after that end, so not a skip).
  const P = S.pomo, rang = P.running && next.pomo?.phase !== P.phase && next.pomo?.endsAt >= P.endsAt + phaseLen(next.pomo?.phase, S.settings) * 1000 && P.phase;
  // Ringing is each tab's own business: the one you're looking at must not stay quiet because a hidden one got there first.
  next.fired = S.fired;
  next.timers.push(...S.timers.filter(x => x.endsAt <= now() + 3000 && !next.timers.some(y => y.id === x.id))); // it just rang there: let it ring here too
  if (!next.cal?.at && S.cal.at && next.cals.length) next.cal = S.cal; // saved without the cache: keep ours
  Object.assign(S, next);
  if (rang) phaseOver(rang === 'focus'); // say it here too; the other tab already counted it
  renderRems(); planKey = ''; tick();
});
let sync = null; // set at the end, when signed-in devices are possible at all
const saveAll = () => { save(); sync?.flush(); };
addEventListener('pagehide', saveAll);
document.addEventListener('visibilitychange', () => document.hidden && saveAll());
// Desktop: a copy of everything on disk (next to the app's data), so an update, a reinstall or cleared app storage
// never means adding calendars and settings again. Written shortly after each change and every 10 minutes.
const backup = () => { try { desk?.backup(JSON.stringify(Object.fromEntries(Object.keys(localStorage).filter(k => k.startsWith('lumina') && k !== 'lumina:sync').map(k => [k, localStorage.getItem(k)])))); } catch {} };
let planKey = '', backupT;
const changed = () => { save(); renderRems(); planKey = ''; tick(); clearTimeout(backupT); backupT = setTimeout(backup, 2000); };

// A sample day around "now" so every kind of item and alert can be tried in test mode.
function seed(s, t, k) {
  const at = m => clockOf(t + m * MIN), on = m => dayKey(t + m * MIN), plus = n => dayKey(addDays(keyDate(k), n));
  s.tasks.push(
    { id: 'x1', title: 'Reply to Ana', time: at(-25), date: on(-25) },
    { id: 'x2', title: 'Call the bank', time: at(4), date: on(4), alarm: true },
    { id: 'x3', title: 'Send the invoice', time: at(16), date: on(16) },
    { id: 'x4', title: 'Write the project brief', time: '', date: k },
    { id: 'x5', title: 'Read 20 pages', time: '', daily: true },
    { id: 'x6', title: 'Dentist', time: '10:00', date: plus(1) },
    { id: 'x7', title: 'Gym', time: '18:00', date: plus(3) },
  );
  s.timers = [{ id: 'tm1', endsAt: t + 2 * MIN, label: 'Tea', off: false }];
  s.reminders.forEach((r, i) => { r.every = [3, 7, 11][i] ?? r.every; });
  const day = +keyDate(k);
  s.cals = [{ id: 'c1', name: 'Work', url: 'sample', color: CAL_COLORS[0] }, { id: 'c2', name: 'Family', url: 'sample', color: CAL_COLORS[2] }];
  s.log = [
    { at: t - 26 * 60 * MIN, end: t - 25.5 * 60 * MIN, text: 'Focus', kind: 'focus' }, { at: t - 25.5 * 60 * MIN, text: 'Done: Read 20 pages' },
    { at: t - 95 * MIN, end: t - 70 * MIN, text: 'Focus', kind: 'focus' }, { at: t - 70 * MIN, end: t - 65 * MIN, text: 'Break', kind: 'break' },
    { at: t - 40 * MIN, text: 'Added: Reply to Ana' },
  ];
  s.cal = { at: t, events: [
    { start: t + 30 * MIN, end: t + 60 * MIN, title: 'Design review', allDay: false, cal: 'Work' },
    { start: day, end: day + 864e5, title: "Ana's birthday", allDay: true, cal: 'Family' },
    { start: day + 864e5 + 9.5 * 60 * MIN, end: day + 864e5 + 9.75 * 60 * MIN, title: 'Team standup', allDay: false, cal: 'Work' },
  ] };
  for (let i = 1; i <= 6; i++) {
    s.stats[plus(-i)] = { focus: 1800 + (i * 2477) % 12000, sessions: 1 + i % 5, breaks: i % 4 + 1 };
    if (i < 4) s.done[plus(-i)] = ['x5', 'vitamins', 'meal:lunch'];
  }
}

// Every element is built here, so this is where its words get translated (names typed by the user pass through unchanged).
function el(tag, props = {}, ...kids) {
  for (const k of ['textContent', 'title', 'ariaLabel', 'placeholder', ...(props.className === 'bare' ? ['value'] : [])]) if (k in props) props[k] = tr(props[k]);
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(k => k !== '' && k != null).map(tr));
  return e;
}
const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7l10 10M17 7L7 17"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
};
const iconBtn = (icon, label, onclick, on) => el('button', { className: 'icon act' + (on ? ' on' : ''), innerHTML: ICON[icon], title: label, ariaLabel: label, onclick });

// ---- sound: soft bell notes (fundamental + quiet octave so laptop speakers carry it) ----
// [notes, length, level]: levels even out the peaks (overlapping notes add up), so every sound tops out near -9 dBFS at the default volume
const SFX = { done: [[523.25, 659.25, 783.99, 1046.5], 0.9, 0.75], alarm: [[880, 880, 1174.66], 1.2, 0.75], remind: [[1318.5], 0.7, 1.1], pause: [[587.33], 0.45, 1.1] };
let ctx;
function sfx(kind) {
  if (!S.settings.sound || !SFX[kind]) return;
  try {
    ctx ??= new AudioContext();
    ctx.resume();
    const [notes, len, level] = SFX[kind], v = level * (S.settings.volume ?? 70) / 100;
    if (!v) return;
    notes.forEach((f, i) => {
      const t = ctx.currentTime + 0.02 + i * 0.16;
      for (const [mul, vol] of [[1, 0.4], [2, 0.12]]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f * mul;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol * v, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(g).connect(ctx.destination);
        o.start(t);
        o.stop(t + len);
      }
    });
  } catch {}
}

// ---- alerts: one on show, the rest wait their turn; a toast here and the corner widget when you're elsewhere ----
let alert = null, waiting = [], idleSec = 0, lastSfx = 0, told = false; // told: the phone already delivered what is due now
// acts: [[label, fn], ...]; ring = alarm that repeats until you answer it (up to 5 minutes)
// icon = a nudge: a quiet reminder with nothing to tick off, shown in a softer style.
// key = what it's about: a newer alert about the same thing takes the older one's place.
function notify(text, sound, acts = [], ring = false, icon = '', key = '') {
  text = text.raw ?? tr(text); // { raw }: the user's own words, shown as typed
  key ||= text;
  if (told) ring = false;
  const a = { text, acts, ring, icon, key, at: Date.now() }, front = !alert || alert.key === key || rankOf(a) > rankOf(alert) || (idleSec >= AWAY && rankOf(a) === rankOf(alert)); // away from the PC: the newest is on top when you look
  if (!told && (front || !ring) && (ring || Date.now() - lastSfx > 1500)) { sfx(ring ? 'alarm' : sound); lastSfx = Date.now(); } // several at once: one sound
  if (S.settings.alert === 'sound' && !ring) return;
  waiting = waiting.filter(x => x.key !== key);
  if (!front) { waiting.push(a); renderAlert(); }
  else { if (alert && alert.key !== key) waiting.unshift(alert); showAlert(a); }
  if (!icon) desk?.flash();
  if (!desk && !document.hasFocus() && window.Notification?.permission === 'granted') // phones only show notifications from the service worker
    try { navigator.serviceWorker?.controller ? navigator.serviceWorker.ready.then(r => r.showNotification('Lumina', { body: text, icon: 'icon.png' })) : new Notification('Lumina', { body: text }); } catch {}
}
const nudge = (text, icon, key) => notify(text, 'remind', [], false, icon, key);
// A ringing alarm goes first, then normal alerts, then nudges. One that rang for 5 minutes unanswered stays, but lets others by.
const rankOf = a => a.ring && Date.now() - (a.real ?? Date.now()) < 5 * MIN ? 2 : a.icon ? 0 : 1;
function showAlert(a) {
  alert = a;
  a.real ??= Date.now(); a.rang = Date.now(); a.until = 0;
  renderAlert();
  const say = $(a.ring ? 'sayNow' : 'say'); say.textContent = ''; setTimeout(() => { say.textContent = a.text; }, 50); // screen readers
}
function nextAlert() {
  alert = null;
  waiting = waiting.filter(a => a.ring || Date.now() - a.at < 30 * MIN); // too old to matter
  const a = waiting.reduce((x, y) => !x || rankOf(y) > rankOf(x) ? y : x, null);
  if (!a) return renderAlert();
  waiting = waiting.filter(x => x !== a);
  showAlert(a);
  if (rankOf(a) === 2) sfx('alarm');
}
function dropAlerts(key) { waiting = waiting.filter(a => a.key !== key); if (alert?.key === key) nextAlert(); else renderAlert(); }
function renderAlert() {
  $('toast').hidden = !alert;
  document.body.classList.toggle('ringing', !!alert?.ring);
  if (!alert) return;
  $('toast').classList.toggle('nudge', !!alert.icon);
  $('toastIcon').textContent = alert.icon;
  $('toastText').textContent = alert.text;
  $('toastMore').textContent = waiting.length ? '+' + waiting.length : '';
  $('toastActs').replaceChildren(...alert.acts.map(([l], i) => l === 'Done'
    ? el('button', { className: 'tick', innerHTML: ICON.check, title: 'Done', ariaLabel: 'Done', onclick: () => act(i) })
    : el('button', { className: 'soft small', textContent: l, onclick: () => act(i) })));
}
function clearAlert() { const p = alert?.acts.some(a => a[1] === cancelPower); nextAlert(); p ? cancelPower() : tick(); } // dismissing a shutdown warning cancels it
function act(i) { const a = alert?.acts[i]; clearAlert(); a?.[1](); }
const later = z => ['In 10 min', () => { S.snooze.push({ ...z, at: now() + 10 * MIN }); save(); }];
const nameOf = x => x.meal || x.id === 'vitamins' ? tr(x.title) : x.title; // Lumina's own names are translated, yours are shown as typed
const taskAlert = t => notify({ raw: nameOf(t) }, 'alarm', [['Done', () => setDone(t, true)], later({ id: t.id, text: t.title })], !!t.alarm, '', 'task:' + t.id);

// Sleep / shut down / lock: a warning 5 minutes before and again 1 minute before, each with Cancel; then it happens.
// Asleep at the desk, you miss the warnings and it goes ahead. Test mode only pretends.
const POWER = { sleep: 'goes to sleep', shutdown: 'shuts down', lock: 'locks' };
function powerWarn() {
  const p = S.power, n = Math.max(1, Math.round((p.at - now()) / MIN));
  notify(`${p.why}. PC ${POWER[p.action]} in ${n} min.`, 'alarm', [['Cancel', cancelPower]], true, '', 'power');
}
function powerSoon(action, why, at, timer) {
  at = Math.max(at, now() + MIN); // started late (Lumina opened after the time): still a minute to cancel
  S.power = { action, at, why, timer, last: at - now() <= 1.5 * MIN };
  powerWarn();
  save();
}
// Cancelling also stops the sleep timer that asked for it.
function cancelPower() {
  if (S.power?.timer) S.timers = S.timers.filter(x => x.id !== S.power.timer);
  S.power = null;
  dropAlerts('power');
  changed();
}
const sleepTimer = () => S.timers.find(x => x.id === 'sleep');
const SLEEPDO = { sleep: 'the PC sleeps', shutdown: 'the PC shuts down', lock: 'the PC locks', remind: 'you get a reminder' };
function toggleSleep() {
  const s = S.settings;
  if (sleepTimer()) { S.timers = S.timers.filter(x => x.id !== 'sleep'); log('Sleep timer stopped'); }
  else { S.timers.push({ id: 'sleep', label: 'Sleep timer', endsAt: now() + s.sleepMin * MIN, power: s.sleepAction }); log(`Sleep timer: ${dur(s.sleepMin * 60)}`); }
  lastAdded = 'sleep';
  changed();
}
// The moon button is easy to hit by accident, so it always asks first.
function askSleep() {
  const s = S.settings, sl = sleepTimer();
  ask(sl ? `Stop the sleep timer? ${fmt((sl.endsAt - now()) / 1000)} left.` : `Start the sleep timer? In ${dur(s.sleepMin * 60)} ${SLEEPDO[s.sleepAction]}.`,
    sl ? 'Stop timer' : 'Start', toggleSleep);
}
function ask(text, ok, fn) {
  $('askText').textContent = tr(text);
  $('askOk').textContent = tr(ok);
  $('askOk').onclick = () => { $('ask').close(); fn(); };
  $('ask').showModal();
}

// ---- history: what you did and when you focused or rested, kept for 8 days ----
const log = (text, x = {}) => { S.log.push({ at: now(), text, ...x }); };
// One entry per stretch the timer ran: focus, break or long break, from start to stop.
function endStretch(ms) {
  const P = S.pomo;
  if (P.running) ms = Math.min(ms, P.endsAt); // the PC slept or Lumina was closed past the end
  if (P.from && ms - P.from >= MIN) S.log.push({ at: P.from, end: ms, text: P.phase === 'focus' ? 'Focus' : P.phase === 'long' ? 'Long break' : 'Break', kind: P.phase === 'focus' ? 'focus' : 'break' });
  if (P.from && P.phase === 'focus' && ms - P.from >= MIN) { const x = S.tasks.find(y => y.id === P.task); if (x) { x.spent = (x.spent || 0) + Math.round((ms - P.from) / 1000); S.log.at(-1).text = 'Focus: ' + x.title; } }
  P.from = 0;
}

// ---- day items: your tasks, habits and meals ----
const dailyMs = (time, ms = now()) => dayStart(ms) + since(hm(time), hm(S.settings.wake)) * MIN;
const taskMs = t => !t.time ? null : t.daily ? dailyMs(t.time) : +keyDate(t.date) + hm(t.time) * MIN;
const taskDay = t => t.time ? dk(taskMs(t)) : t.date; // the day it shows under: 05:30 tomorrow, before wake-up, is still tonight
const meals = () => S.meals.filter(m => m.time && !S.hidden[`meal:${m.id}@${dk()}`]).map(m => ({ id: 'meal:' + m.id, title: m.title || 'Meal', time: m.time, daily: true, meal: true }));
// Removing an imported event or a meal hides it (until it's over), since the next sync would bring it back.
const evKey = e => `ev:${e.start}:${e.title}`;
const calOf = e => S.cals.find(c => c.name === e.cal);
const shown = e => !S.hidden[evKey(e)] && !calOf(e)?.off;
const leadOf = e => calOf(e)?.lead ?? 10; // minutes of heads-up before an event; -1 = none
const inMeeting = t => S.cal.events.some(e => !e.allDay && !e.free && shown(e) && e.start <= t && e.end > t);
// Meeting "Join" links open in the default browser (desktop), the phone's browser (app), or a new tab.
const openLink = u => desk ? desk.link(u) : window.open(u, '_blank', 'noopener');
const joinAct = e => e.join ? [['Join', () => openLink(e.join)]] : [];

// ---- meeting notes: one note per calendar event, typed in Lumina, kept 90 days ----
let noteEv = null;
const noteWhen = ms => `${new Date(ms).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' })} ${clockOf(ms)}`;
function openNote(e) {
  noteEv = { title: e.title, at: e.start };
  $('noteHead').textContent = e.title;
  $('noteWhen').textContent = noteWhen(e.start);
  $('noteText').value = S.notes[evKey(e)]?.text || '';
  $('noteCopy').textContent = tr('Copy');
  desk?.open(); // from the corner widget's alert: bring Lumina up to type in
  if (!$('noteDlg').open) $('noteDlg').showModal();
  $('noteText').focus();
}
$('noteText').oninput = e => {
  const k = evKey({ start: noteEv.at, title: noteEv.title }), text = e.target.value;
  if (text.trim()) S.notes[k] = { ...noteEv, text }; else delete S.notes[k];
  save();
};
$('noteDone').onclick = () => $('noteDlg').close();
$('noteDlg').onclose = () => changed();
$('noteCopy').onclick = () => navigator.clipboard?.writeText(`${noteEv.title} · ${noteWhen(noteEv.at)}\n\n${$('noteText').value}`)
  .then(() => { $('noteCopy').textContent = tr('Copied'); }, () => {});
function hide(key, until, title) { S.hidden[key] = until; log('Removed: ' + title); undoable('Removed: ' + title, () => { delete S.hidden[key]; log('Restored: ' + title); }); changed(); }
// Shown even in "sound only" mode: a mis-click needs a way back.
function undoable(text, fn) {
  if (alert?.ring) return; // never hide a ringing alarm or a shutdown's Cancel
  if (alert && alert.key !== 'undo') waiting.unshift(alert);
  showAlert({ text: tr(text), acts: [['Undo', () => { fn(); changed(); }]], ring: false, icon: '↩', key: 'undo', at: Date.now() });
}
const todays = () => [...meals(), ...S.tasks.filter(t => t.daily ? onDay(t, dk()) : taskDay(t) === dk())];
// Minutes of heads-up before a task: its own, or the default from Settings. Meals have their cook-or-order nudge instead.
const taskLead = x => x.meal ? 0 : x.lead ?? S.settings.taskLead;
const doneKey = t => t.daily ? dk() : t.since ?? t.date; // a carried-over task keeps its first date here, so a tick made on any device, any day, still counts
const isDone = t => (S.done[doneKey(t)] || []).includes(t.id);
function setDone(t, on) {
  const d = S.done[doneKey(t)] ||= [];
  if (on && !d.includes(t.id)) { d.push(t.id); sfx('remind'); log('Done: ' + t.title); if (S.pomo.task === t.id) dropFocusTask(); }
  if (!on && d.includes(t.id)) { d.splice(d.indexOf(t.id), 1); log('Not done: ' + t.title); }
  changed();
}

// ---- focus: optional long breaks; every session and break is counted per day ----
const stat = (ms = now()) => S.stats[dk(ms)] ||= { focus: 0, sessions: 0, breaks: 0 };
const pomoLeft = ms => S.pomo.running ? (S.pomo.endsAt - ms) / 1000 : S.pomo.left;
const liveFocus = ms => S.pomo.phase === 'focus' ? Math.max(0, phaseLen('focus', S.settings) - Math.max(0, pomoLeft(ms))) : 0;
// ts: when the timer last changed, for sync. A phase that ran out counts from its end; your own tap from now.
const tapped = P => { P.ts = Math.max(now(), (P.ts || 0) + 1); P.mine = true; };
function go(ms, run) {
  const P = S.pomo, day = stat(P.running ? Math.min(ms, P.endsAt) : ms); // counts for the day it happened
  endStretch(ms);
  if (P.phase === 'focus') {
    const e = liveFocus(ms);
    if (e >= 60) day.focus += e;
    if (e >= 300) day.sessions++;
  } else S.lastBreak = ms;
  [P.phase, P.round] = nextPhase(P.phase, P.round, S.settings);
  if (P.phase !== 'focus') day.breaks++;
  P.left = phaseLen(P.phase, S.settings);
  P.running = run;
  P.away = false;
  P.endsAt = ms + P.left * 1000;
  P.from = run ? ms : 0;
  save();
}
function toggle() {
  if (!desk && window.Notification?.permission === 'default') Notification.requestPermission();
  const P = S.pomo, ms = now();
  if (P.running) { P.left = Math.max(0, pomoLeft(ms)); P.running = false; endStretch(ms); sfx('pause'); }
  else { P.endsAt = ms + P.left * 1000; P.running = true; P.away = false; P.from = ms; }
  tapped(P);
  save(); tick();
}
// Focus on one task: its name shows by the timer and the time counts for it.
function focusOn(x) {
  const P = S.pomo, ms = now();
  if (P.running && P.phase === 'focus') { endStretch(ms); P.from = ms; } // what ran until now belonged to something else
  else if (P.phase !== 'focus') go(ms, true);
  P.task = x.id;
  if (!P.running) toggle(); else { tapped(P); save(); planKey = ''; tick(); }
}
function dropFocusTask() { const P = S.pomo, ms = now(); if (P.running && P.phase === 'focus') { endStretch(ms); P.from = ms; } delete P.task; tapped(P); }
// The Break / Focus button: skip to the other phase and start it.
const switchPhase = () => { go(now(), true); tapped(S.pomo); save(); tick(); };

// ---- phone app (Expo): the page runs in a WebView; the app fetches calendars and schedules notifications that fire while it's closed ----
const nat = window.ReactNativeWebView, natCalls = new Map();
window.onNative = m => { if (m.type === 'act') return phoneAct(m); if (m.type === 'back') { const d = document.querySelector('dialog[open]'); return d ? d.close() : $('adder').hidden ? show('home') : openAdder(false); } if (m.type === 'perm') return void ($('permNote') && ($('permNote').hidden = !!m.ok)); const c = natCalls.get(m.id); natCalls.delete(m.id); c?.[m.ok ? 0 : 1](m.value); };
const natCall = (type, x = {}) => new Promise((ok, no) => {
  const id = String(Math.random()).slice(2);
  natCalls.set(id, [ok, no]);
  nat.postMessage(JSON.stringify({ type, id, ...x }));
  setTimeout(() => natCalls.has(id) && (natCalls.delete(id), no(new Error('timeout'))), 30000);
});
const fetchIcs = desk ? desk.ics : nat ? url => natCall('ics', { url }) : null; // a plain browser can't read other sites (CORS)
// (An update can reach this script while the page around it is still the old one, from a cache: what's new may be missing.)
if ($('permFix')) $('permFix').onclick = () => nat?.postMessage(JSON.stringify({ type: 'settings' }));
// The next alerts (up to 60, iOS keeps 64) for the phone to deliver even if Lumina is closed.
let lastSched = '';
function schedulePhone(t) {
  if (!nat) return;
  const items = phoneAlerts(S, t, tr, 60, !(sync?.on() && S.pcDay && t - keyDate(S.pcDay) < 4 * 864e5)); // a PC in use does the start and end of work
  const key = JSON.stringify(items);
  if (key !== lastSched) { lastSched = key; nat.postMessage(JSON.stringify({ type: 'schedule', items })); }
}

// Done or "In 10 min" tapped on a phone notification.
function phoneAct({ act, id, key, text }) {
  tick(); // show what's due first, so the answer below also clears it here
  if (act === 'done') { const d = S.done[key] ||= []; if (!d.includes(id)) { d.push(id); log('Done: ' + text); } }
  if (act === 'later') S.snooze.push({ id, key, text, at: now() + 10 * MIN });
  dropAlerts('task:' + id);
  changed();
}

// ---- calendars: named iCal links, fetched by the desktop or phone app every 15 minutes ----
let syncing = false, syncAgain = false; // one sync at a time; a calendar added meanwhile gets a fresh one right after
async function syncCal() {
  if (syncing) return void (syncAgain = true);
  syncing = true;
  try { await syncOnce(); } finally { syncing = false; if (syncAgain) { syncAgain = false; syncCal(); } }
}
// Imported calendar files (an .ics or Google's export .zip) live in their own key, so the main save stays small.
const fileKey = id => `${KEY}:ics:${id}`;
const getIcs = c => c.file ? Promise.resolve(localStorage.getItem(fileKey(c.id)) || '') : fetchIcs ? fetchIcs(c.url) : Promise.reject(new Error('browser'));
async function syncOnce() {
  const cals = S.cals.filter(c => c.url !== 'sample'), from = dayStart();
  if (!cals.length) { if (!S.cals.length) S.cal = { events: [], at: 0 }; return changed(); }
  $('calStatus').textContent = tr('Syncing…');
  const read = v => { if (!/BEGIN:VCALENDAR/.test(v)) throw new Error('page'); return calEvents(v, from, from + 8 * 864e5); };
  const res = await Promise.allSettled(cals.map(c => getIcs(c).then(read)));
  const keep = new Set(S.cals.map(c => c.id)), events = S.cal.events.filter(e => S.cals.some(c => c.url === 'sample' && c.name === e.cal));
  res.forEach((r, i) => {
    const c = cals[i];
    if (!keep.has(c.id)) return; // removed while syncing
    const why = String(r.reason?.message || r.reason || '');
    c.err = r.status === 'fulfilled' ? '' : why === 'browser' ? 'Calendar links sync in the desktop and phone apps. In a browser, import a file instead.'
      : why === 'page' ? (c.file ? 'No calendar found in that file.' : 'This link opens a web page, not a calendar. Copy the iCal address instead.')
      // a pasted page link becomes Google's public address, which only works for public calendars
      : /HTTP 40[134]/.test(why) && /\/public\/basic\.ics$/.test(c.url) ? "This calendar isn't public. Use its secret iCal address, or import an export file."
      : /HTTP 40[134]/.test(why) ? 'This link no longer works. It may have been reset or made private; copy it again.'
      : /Not a web link/.test(why) ? 'This is not a web link.' : 'Could not load. Check your connection.';
    // offline or a bad answer: keep what we had for this calendar
    const got = c.err ? S.cal.events.filter(e => e.cal === c.name) : r.value.map(e => ({ ...e, cal: c.name }));
    if (!c.err) c.n = got.length;
    events.push(...got);
  });
  // shortcut: 2000 events cap keeps the save small (a week rarely has more); store events per calendar if someone needs more
  S.cal = { events: events.sort((a, b) => a.start - b.start).slice(0, 2000), at: Date.now() };
  changed();
}
// Events you removed from the timeline come back as the calendar has them.
function restoreBtn(c) {
  const gone = Object.keys(S.hidden).filter(k => k.startsWith('ev:') && S.cal.events.some(e => e.cal === c.name && evKey(e) === k));
  return gone.length ? el('button', { type: 'button', className: 'soft small', textContent: `Restore ${gone.length} removed`, title: 'Bring back the events you removed from Lumina',
    onclick: () => { gone.forEach(k => delete S.hidden[k]); log(`Restored ${gone.length} ${gone.length === 1 ? "event" : "events"} from ${c.name}`); changed(); } }) : '';
}
let openCal = ''; // the calendar whose settings are open, kept across re-renders
function renderCals() {
  const host = u => { try { return new URL(u.replace(/^webcal:/i, 'https:')).hostname; } catch { return u; } };
  const rename = (c, name) => {
    name = name.trim();
    if (!name || name === c.name || S.cals.some(x => x.name === name)) return changed();
    for (const e of S.cal.events) if (e.cal === c.name) e.cal = name;
    c.name = name; changed();
  };
  const lead = c => el('select', { ariaLabel: 'Heads-up for ' + c.name, onchange: e => { c.lead = +e.target.value; changed(); } },
    ...[[-1, 'No heads-up'], [0, 'When it starts'], [5, '5 min before'], [10, '10 min before'], [15, '15 min before'], [30, '30 min before']]
      .map(([v, l]) => el('option', { value: v, textContent: l, selected: v === (c.lead ?? 10) })));
  $('cals').replaceChildren(...S.cals.map(c => el('li', { className: c.off ? 'off' : '' },
    el('span', { className: 'cdot', style: `--c:${c.color || CAL_COLORS[0]}` }),
    el('details', { className: 'cinfo', open: openCal === c.id, ontoggle: e => { openCal = e.target.open ? c.id : openCal === c.id ? '' : openCal; } },
      el('summary', {}, el('b', { textContent: c.name }), el('small', { className: c.err ? 'lateTxt' : '',
        textContent: c.err ? (c.err === true ? 'Could not load. Check the link or your connection.' : c.err) : c.off ? 'Hidden from the timeline'
          : c.url === 'sample' ? 'Sample calendar' : (c.file ? 'Imported file' : host(c.url)) + (c.n !== undefined ? ` · ${c.n} ${c.n === 1 ? 'event' : 'events'} this week` : '') })),
      el('div', { className: 'cedit' },
        el('label', {}, 'Name ', el('input', { value: c.name, ariaLabel: 'Name of ' + c.name, onchange: e => rename(c, e.target.value) })),
        el('label', {}, 'Heads-up ', lead(c)),
        el('div', { className: 'crow' }, el('span', { textContent: 'Color' }),
          swatches(CAL_COLORS.map((x, i) => [x, COLOR_NAMES[i]]), c.color || CAL_COLORS[0], tr('Color of ' + c.name), x => { c.color = x; changed(); })),
        el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: !c.off, onchange: e => { c.off = !e.target.checked; changed(); } }), ' Show on the timeline'))),
    restoreBtn(c),
    iconBtn('x', 'Remove ' + c.name, () => {
      S.cals = S.cals.filter(x => x !== c); S.cal.events = S.cal.events.filter(e => e.cal !== c.name);
      try { localStorage.removeItem(fileKey(c.id)); } catch {}
      changed();
    }))));
  $('calStatus').textContent = tr(S.cals.length ? (S.cal.at ? `Synced ${clockOf(S.cal.at)} · ${S.cal.events.length} events this week` : 'Not synced yet') : 'No calendars yet');
  $('calSync').hidden = !S.cals.length;
}

// ---- main loop: everything is time-based, so a throttled or late tick still fires correctly ----
let tintOn = '', winNightOn = false, tintTest = 0;

// ---- focus lock: while focus runs, other apps and tabs get covered until you switch back ----
let fg = null, locked = null, lockPause = 0, watching = null; // null: tell main once at start, in case a reload left the watcher running
const lockReady = () => !!desk && S.lock.on && S.lock.rules.some(r => r.trim());
function checkLock() {
  if (!desk) return;
  if (lockReady() !== watching) desk.watch(watching = lockReady());
  const P = S.pomo, active = watching && P.running && P.phase === 'focus' && Date.now() >= lockPause && !(S.lock.meetings && inMeeting(now())); // you'll be in Zoom or Teams
  const w = fg?.self ? locked : fg; // clicking the cover or Lumina itself doesn't unlock the app behind it
  const want = active && w && !allowedWin(w, S.lock.rules) ? w : null;
  if (want?.title !== locked?.title) {
    if (want && !locked) log('Locked: ' + want.title);
    locked = want;
    desk.lock(want && { title: want.title, name: want.name });
  }
}
function lockCmd(c) {
  const app = locked?.name;
  if (c === 'allow5') { lockPause = Date.now() + 5 * MIN; log('Focus lock paused for 5 min'); }
  if (c === 'allowApp' && app && !S.lock.rules.includes(app)) { S.lock.rules.push(app); log('Always allowed: ' + app); }
  if (c === 'pause' && S.pomo.running) toggle();
  changed();
}
// What's said when a focus or a break ran out. S.pomo is already the next one.
function phaseOver(wasFocus) {
  notify(wasFocus ? (S.pomo.phase === 'long' ? 'Focus done. Long break.' : 'Focus done. Short break.') : 'Break over. Back to focus.',
    wasFocus ? 'done' : 'alarm', S.settings.autoNext ? [] : [[wasFocus ? 'Start break' : 'Start focus', toggle]], false, '', 'focus');
}
function tick() {
  const t = now(), s = S.settings, g = S.guards, P = S.pomo, k = dk(t);
  // The phone app was closed or in a pocket: its notifications already told you, so catch up without ringing again.
  told = !!nat && t - S.seen > MIN;
  if (told) {
    const past = focusAhead(P, s, S.seen).filter(x => x.at <= t);
    for (const x of past) { go(x.at, !x.stop); P.ts = x.at - (x.stop === 'pause' ? 1 : 0); } // a PC that went on beats this phone's own pause
    if (past.at(-1)?.stop) notify(past.at(-1).stop === 'pause' ? 'Focus paused.' : P.phase === 'focus' ? 'Break over. Back to focus.' : 'Focus done. Short break.', 'remind', [[P.phase === 'focus' ? 'Start focus' : 'Start break', toggle]], false, '', 'focus');
  }

  if (desk && sync?.on()) S.pcDay = k;
  rollOver();
  if (P.running && t >= P.endsAt) {
    const wasFocus = P.phase === 'focus', end = P.endsAt;
    go(t - end < 5000 ? end : t, s.autoNext); // from the exact end, so every device has the same next phase
    P.ts = end;
    phaseOver(wasFocus);
  }
  const due = S.snooze.filter(z => t >= z.at);
  S.snooze = S.snooze.filter(z => t < z.at);
  for (const z of due) {
    const x = z.id && todays().find(y => y.id === z.id);
    x ? !isDone(x) && taskAlert(x) : notify(z.text, 'remind');
  }
  // A sleep timer that sleeps or shuts down the PC warns 5 minutes before it ends.
  for (const tm of S.timers) if (POWER[tm.power] && !tm.warned && !S.power && t >= tm.endsAt - 5 * MIN) {
    tm.warned = true;
    powerSoon(tm.power, tm.label || 'Timer', tm.endsAt, tm.id);
  }
  for (const tm of S.timers.filter(x => t >= x.endsAt)) {
    S.timers = S.timers.filter(x => x !== tm);
    planKey = '';
    if (tm.id !== 'sleep') log(`Timer ended: ${tm.label || 'Timer'}`);
    if (!POWER[tm.power]) notify(`${tm.label || 'Timer'} is done`, 'alarm', [], true); // the power action itself runs from S.power
  }
  if (S.power && !S.power.last && t >= S.power.at - MIN) { S.power.last = true; save(); powerWarn(); }
  if (S.power && t >= S.power.at) {
    const a = S.power.action, late = t - S.power.at > 2 * MIN; // e.g. the PC was asleep: don't act on an old countdown
    S.power = null;
    dropAlerts('power');
    if (late) save();
    else if (TEST) notify(`Test: the PC would ${{ sleep: 'go to sleep', shutdown: 'shut down', lock: 'lock' }[a]} now.`, 'remind');
    else desk?.power(a);
  }

  const awake = inWindow(nowMin(new Date(t)), hm(s.wake), hm(s.bed)), quiet = t < S.quietUntil;
  const once = (id, ms, fn) => { if (ms !== null && t >= ms && t - ms < 30 * MIN && S.fired[id] !== dk(ms)) { S.fired[id] = dk(ms); save(); fn(); } }; // keyed by the alert's own day, so the wake-up day change can't repeat it
  for (const x of todays()) if (x.time && !isDone(x)) {
    const ms = taskMs(x);
    if ((x.meal || x.id === 'vitamins') && ms < S.since) continue;
    once('task:' + x.id, ms, () => taskAlert(x));
    if (t >= ms) continue; // due: its heads-up is no longer news
    if (taskLead(x) > 0) once('lead:' + x.id, ms - taskLead(x) * MIN, () => notify(`${x.title} at ${x.time}`, 'remind'));
    if (x.meal && +s.prep > 0) once('prep:' + x.id, ms - s.prep * MIN, () => notify(`Cook or order ${x.title.toLowerCase()}`, 'remind'));
  }
  for (const e of S.cal.events) if (!e.allDay && shown(e) && leadOf(e) >= 0)
    once(`cal:${e.start}:${e.title}`, e.start - leadOf(e) * MIN, () => notify(leadOf(e) ? `${e.title} at ${clockOf(e.start)}` : `${e.title} starts now`, 'remind', [...joinAct(e), ['Notes', () => openNote(e)]]));

  // Away from the PC counts as a break: focus pauses, reminders restart when you're back instead of piling up.
  const away = !!desk && idleSec >= AWAY;
  if (away) {
    S.lastBreak = t;
    for (const r of S.reminders) S.last[r.id] = t;
    if (P.running && P.phase === 'focus' && P.mine !== false) { // not when it was started on the phone, away from this PC
      const gone = t - idleSec * 1000;
      endStretch(gone);
      P.left = Math.min(phaseLen('focus', s), pomoLeft(t) + idleSec);
      P.running = false; P.away = gone; stat().breaks++; tapped(P);
    }
  } else if (P.away) {
    if (P.away > 1) S.log.push({ at: P.away, end: t, text: 'Away from the screen', kind: 'break' }); // older data stored `true`
    P.away = false;
    notify('Welcome back. Focus paused.', 'remind', [['Continue', toggle]], false, '', 'focus');
  }
  const busy = inMeeting(t); // body reminders wait until the meeting is over
  if (desk && idleSec < 30 && P.running) P.mine = true; // at this PC now, wherever it was started
  if (awake && !away && !quiet && !busy) {
    const on = S.reminders.filter(r => r.on), left = r => S.last[r.id] + r.every * MIN - t;
    for (const r of on) S.last[r.id] ??= t;
    if (on.some(r => left(r) <= 0)) { // one is due: those due within 10 minutes come along, so it's one interruption instead of three
      const due = on.filter(r => left(r) <= Math.min(10, r.every / 2) * MIN);
      for (const r of due) S.last[r.id] = t;
      planKey = '';
      if (due.length === 1) nudge(due[0].text, due[0].icon || '🔔');
      else nudge({ raw: due.map(r => `${r.icon || ''} ${tr(r.text)}`.trim()).join(' · ') }, '🔔');
    }
  } else if (!away) for (const r of S.reminders) S.last[r.id] = Math.floor(t / MIN) * MIN; // night or paused: start counting again, no burst afterwards (whole minutes: the plan redraws once a minute, not every second)
  // Working alone, nobody asks: a push when the workday starts without you (and once more an hour later), and a look back at its end.
  if (s.coach && S.introSeen && !away && !quiet && !busy && awake && s.workDays.includes(keyDate(k).getDay())) {
    const from = dailyMs(s.workAt, t), to = dailyMs(s.workEnd, t), first = id => S.fired[id] !== k && (S.fired[id] = k);
    const left = todays().filter(x => !x.meal && !x.daily && !isDone(x)), n = todays().filter(x => !x.meal && isDone(x)).length;
    if (t >= from + 15 * MIN && t < to && !P.running && stat().focus + liveFocus(t) < 60) {
      if (first('start') ? (S.startAt = t) : t - S.startAt >= 60 * MIN && first('start2')) {
        const x = left.find(y => !y.time || taskMs(y) <= t) || left[0];
        notify(x ? `Ready to start? First up: ${x.title}` : 'Ready to start? Pick one thing and begin.', 'remind', [['Start focus', () => x ? focusOn(x) : toggle()]], false, '', 'coach');
      }
    }
    if (t >= to && t < to + 180 * MIN && (n || left.length || stat().focus) && first('wrap')) {
      const over = left.filter(x => !x.time || taskMs(x) <= t);
      notify(`Workday over: ${dur(stat().focus)} focus, ${n} done, ${over.length} left.`, 'done', over.length ? [['Move to tomorrow', () => {
        const next = dayKey(addDays(keyDate(k), 1));
        for (const x of over) if (S.tasks.includes(x)) { x.since ??= x.date; x.date = next; }
        log(`Moved to tomorrow: ${over.length}`); changed();
      }]] : [], false, '', 'coach');
    }
  }
  const atScreen = (t - S.lastBreak) / MIN;
  if (g.screen && awake && !quiet && !busy && P.phase === 'focus' && atScreen >= g.screenLimit && t - (S.last.screen || 0) >= 30 * MIN) {
    S.last.screen = t;
    nudge(`${dur(atScreen * 60)} on screen. Look away.`, '🔭', 'screen');
  }
  if (g.sleep && !awake && !away && !quiet && t - (S.last.sleep || 0) >= 15 * MIN) {
    S.last.sleep = t;
    nudge('Past bedtime. Time to sleep.', '🌙');
  }
  const night = (g.night && inWindow(nowMin(new Date(t)), hm(g.nightAt), hm(s.wake))) || Date.now() < tintTest;
  if (desk) {
    const wantTint = night && g.nightMode !== 'windows', wantWin = night && g.nightMode !== 'tint';
    const tint = wantTint ? `${g.warm}/${g.dim}` : ''; // how warm and how dim (0-100), sent again when a slider moves
    if (tint !== tintOn) desk.tint((tintOn = tint) && { warm: +g.warm, dim: +g.dim });
    if (wantWin !== winNightOn) desk.winNight(winNightOn = wantWin); // only on changes, so a Night light you set yourself is left alone
  }
  checkLock();
  if (g.night) once('night', dailyMs(g.nightAt, t), () => nudge(desk ? 'Warm night light on' : 'Turn on Night light', '🌇'));
  if (g.shutdown && (desk || TEST) && !S.power) { const at = dailyMs(g.shutdownAt, t); once('shutdown', at - 5 * MIN, () => powerSoon('shutdown', 'Bedtime', at)); }

  if (alert && !away) {
    const r = Date.now();
    if (alert.ring && r - alert.rang >= 20000 && r - alert.real < 300000) { alert.rang = r; sfx('alarm'); }
    // A normal alert stays until you've been back at the PC for a minute; an alarm stays until you answer it.
    // With others waiting each gets 20 seconds, and an alarm that stopped ringing goes to the back of the line.
    if (rankOf(alert) < 2 && (!alert.ring || waiting.length)) {
      alert.until ||= r + (waiting.length ? 20000 : alert.key === 'coach' ? 10 * MIN : 60000);
      if (waiting.length) alert.until = Math.min(alert.until, r + 20000);
      if (r > alert.until) { const old = alert; nextAlert(); if (old.ring) { waiting.push(old); renderAlert(); } }
    }
  }
  S.seen = t;
  told = false;
  if (Date.now() - lastSave > 15000) save(); // the whole state is big; real changes save right away
  render(t);
}

// ---- the plan: one timeline from now on, today first, then the coming days ----
function plan(t) {
  const s = S.settings, g = S.guards, start = dayStart(t), end = start + 864e5, bedMs = dailyMs(s.bed, t), k = dk(t);
  const its = [], add = (ms, kind, title, x = {}) => its.push({ ms, kind, title, ...x });
  for (const x of todays()) {
    if (isDone(x)) continue;
    const ms = taskMs(x);
    if ((x.meal || x.id === 'vitamins') && ms < S.since) continue; // Lumina's own items from before it was installed
    add(ms, x.meal ? 'meal' : x.daily ? 'habit' : 'task', x.title, { task: x });
    if (x.meal && +s.prep > 0) add(ms - s.prep * MIN, 'prep', `Cook or order ${x.title.toLowerCase()}`, { meal: x });
  }
  for (const e of S.cal.events.filter(shown)) {
    if (e.allDay) { if (dayKey(e.start) <= k && dayKey(e.end - 1) >= k) add(null, 'event', e.title, { ev: e, allDay: true }); }
    else if (e.start <= t && e.end > t) add(e.start, 'event', e.title, { ev: e, ongoing: true });
    else if (e.start > t) add(e.start, 'event', e.title, { ev: e });
  }
  if (t >= S.quietUntil) for (const r of S.reminders) if (r.on) add((S.last[r.id] ?? t) + r.every * MIN, 'remind', `${r.icon || ''} ${r.text}`.trim(), { rem: r });
  if (S.pomo.running) add(S.pomo.endsAt, 'focus', S.pomo.phase === 'focus' ? 'Break' : 'Back to focus');
  for (const tm of S.timers) add(tm.endsAt, 'timer', tm.label || 'Timer', { timer: tm });
  if (g.night) add(dailyMs(g.nightAt, t), 'evening', 'Warm night light');
  if (g.sleep) add(bedMs, 'evening', 'Bedtime');
  if (g.shutdown && (desk || TEST)) add(dailyMs(g.shutdownAt, t), 'evening', 'PC shuts down');

  const nowL = [], up = [];
  for (const i of its) {
    if (i.ms === null || i.ongoing) nowL.push(i);
    else if (i.ms > t) { if (i.ms < end && (i.kind !== 'remind' || i.ms < bedMs)) up.push(i); }
    // Due: "now" for 5 minutes, then "missed" until you do or remove it. A meal is behind you after 2 hours.
    else if (i.task && (!i.task.meal || t - i.ms < GRACE)) nowL.push({ ...i, late: t - i.ms > 5 * MIN });
  }
  nowL.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity));
  up.sort((a, b) => a.ms - b.ms);
  const next = up.find(i => i.kind === 'remind'); // only the next body reminder: all of them would crowd out your own plans

  const days = [];
  for (let d = 1; d <= 7; d++) {
    const key = dayKey(addDays(new Date(start), d)), items = [];
    for (const x of S.tasks) if (!x.daily && taskDay(x) === key && !isDone(x)) items.push({ ms: taskMs(x), kind: 'task', title: x.title, task: x, day: true });
    for (const x of S.tasks) if (x.daily && x.days?.length && onDay(x, key)) items.push({ ms: x.time ? dailyMs(x.time, +keyDate(key) + 12 * 60 * MIN) : null, kind: 'habit', title: x.title, task: x, day: true, ahead: true });
    // tomorrow's events before wake-up are already in today's list
    for (const e of S.cal.events.filter(shown)) if (dayKey(e.start) === key && (e.allDay || e.start >= end)) items.push({ ms: e.start, kind: 'event', title: e.title, ev: e, allDay: e.allDay, day: true });
    items.sort((a, b) => (a.allDay ? -1 : a.ms ?? Infinity) - (b.allDay ? -1 : b.ms ?? Infinity));
    if (items.length) days.push([dayLabel(key, keyDate(k), LOC), items]);
  }
  return { nowL, up: up.filter(i => i.kind !== 'remind' || i === next), days };
}

let lastAdded = '', showDone = false, showHist = false, showNotes = false, openDays = new Set(), curPlan = { nowL: [], up: [], days: [] };
function row(i, t) {
  const x = i.task, kind = i.kind, meta = [];
  if (i.late) meta.push(el('span', { className: 'lateTxt', textContent: 'missed' }));
  else if (i.ongoing) meta.push(`happening now, until ${clockOf(i.ev.end)}`);
  else if (i.ms && i.ms - t < 3600e3 && !i.day && !i.timer) meta.push(until(i.ms, t));
  if (kind === 'event' && !i.ongoing && !i.allDay && i.ev.end > i.ev.start) meta.push(`until ${clockOf(i.ev.end)}`);
  if (kind === 'event') meta.push(i.ev.cal || 'calendar');
  if (i.ev?.loc) meta.push(i.ev.loc);
  if (kind === 'remind') meta.push(`every ${i.rem.every} min`);
  if (kind === 'prep') meta.push(`${S.settings.prep} min before ${i.meal.title.toLowerCase()}`);
  if (kind === 'focus') meta.push(S.pomo.phase === 'focus' ? 'focus ends' : 'break ends');
  if (kind === 'timer') { const l = el('span', { className: 'live' }); l.dataset.end = i.timer.endsAt; meta.push(l, { sleep: 'then the PC sleeps', shutdown: 'then the PC shuts down', lock: 'then the PC locks' }[i.timer.power] || 'timer'); }
  if (x && x.daily) { const n = streak(S.done, x.id, keyDate(dk()), k => onDay(x, k)), names = daysText(x); meta.push(names || (n >= 2 ? `${n}-day streak` : 'every day')); if (names && n >= 2) meta.push(`${n} in a row`); }
  if (x?.since && !x.daily) meta.push(`since ${keyDate(x.since).toLocaleDateString(LOC, { weekday: 'short', day: 'numeric', month: 'short' })}`);
  if (x?.spent >= MIN / 1000) meta.push(`${dur(x.spent)} focus`);
  if (x?.alarm) meta.push('alarm');

  const doable = (x && !i.ahead) || kind === 'remind';
  const done = x && !i.ahead && isDone(x);
  const label = x ? i.title : 'Done, start counting again: ' + tr(i.title); // tasks are checkboxes: the name plus checked/unchecked. A reminder's words may be ours, so translated
  const dot = doable
    ? el('button', { className: 'dot', title: x ? (done ? 'Undo' : 'Mark done') : 'Done, start counting again', ariaLabel: label, ...(x && { role: 'checkbox', ariaChecked: String(!!done) }),
      onclick: () => x ? setDone(x, !done) : (S.last[i.rem.id] = now(), sfx('remind'), changed()) })
    : el('span', { className: 'dot' });
  const acts = el('span', { className: 'acts' });
  if (x && !x.meal) acts.append(
    done || i.day ? '' : iconBtn('play', 'Focus on ' + x.title, () => focusOn(x), S.pomo.task === x.id),
    iconBtn('x', 'Remove ' + x.title, () => {
      S.tasks = S.tasks.filter(y => y !== x); log('Removed: ' + x.title);
      undoable('Removed: ' + x.title, () => { if (!S.tasks.includes(x)) S.tasks.push(x); log('Restored: ' + x.title); });
      changed();
    }));
  if (x?.meal) acts.append(iconBtn('x', 'Skip today: ' + x.title, () => hide(`${x.id}@${dk()}`, dayStart() + 864e5, x.title)));
  // Join shows from 15 minutes before until the meeting ends.
  if (i.ev?.join && !i.allDay && i.ev.start - t < 15 * MIN && i.ev.end > t) acts.append(el('button', { className: 'soft small join', textContent: 'Join', title: 'Join the call', ariaLabel: 'Join ' + i.title, onclick: () => openLink(i.ev.join) }));
  if (i.ev && !i.allDay) acts.append(iconBtn('note', 'Notes: ' + i.title, () => openNote(i.ev), !!S.notes[evKey(i.ev)]));
  if (i.ev) acts.append(iconBtn('x', 'Remove from Lumina (stays in your calendar): ' + i.title, () => hide(evKey(i.ev), (i.ev.end || i.ev.start) + 864e5, i.ev.title)));
  if (i.rem) acts.append(iconBtn('x', 'Turn off (back on in Settings): ' + tr(i.rem.text), () => { i.rem.on = false; log('Turned off: ' + i.rem.text); changed(); }));
  if (i.timer) acts.append(iconBtn('x', 'Cancel timer: ' + i.title, () => { S.timers = S.timers.filter(y => y !== i.timer); log('Timer cancelled: ' + i.title); changed(); }));
  const color = i.ev && S.cals.find(c => c.name === i.ev.cal)?.color;
  // task and event names are the user's own words: shown as typed, never translated
  return el('li', { style: color ? '--cal:' + color : '', className: `it ${kind}${i.late ? ' late' : ''}${done ? ' done' : ''}${x?.id === lastAdded || i.timer?.id === lastAdded ? ' new' : ''}` },
    el('time', { textContent: i.allDay ? 'All day' : i.ms ? clockOf(i.ms) : '', dateTime: i.ms && !i.allDay ? new Date(i.ms).toISOString() : '', ariaHidden: i.allDay || i.ms ? null : 'true' }),
    dot,
    el('div', { className: 'body' }, x && !x.meal ? el('button', { type: 'button', className: 'notelink tname', title: 'Edit', ariaLabel: 'Edit ' + i.title, onclick: () => openAdder(true, x) }, document.createTextNode(nameOf(x))) : el('b', {}, i.ev ? document.createTextNode(i.title) : i.title), meta.length ? el('small', {}, ...meta.flatMap((m, j) => j ? [' · ', m] : [m])) : ''),
    acts);
}

function renderPlan(t) {
  const P = plan(t);
  curPlan = P;
  schedulePhone(t);
  const doneL = todays().filter(isDone);
  const key = JSON.stringify([Math.floor(t / MIN), P, showDone, doneL.map(x => x.id), showHist && S.log.length, S.cals.map(c => c.color), Object.keys(S.notes), showNotes]);
  if (key !== planKey) {
    planKey = key;
    const had = document.activeElement?.closest('#plan, #later, #doneList') && document.activeElement.getAttribute('aria-label');
    $('plan').replaceChildren(
      el('li', { className: 'it nowrow', ariaCurrent: 'time' }, el('time', { textContent: clockOf(t) }), el('span', { className: 'dot' }), el('div', { className: 'body' }, el('b', { textContent: 'Now' }))),
      ...P.nowL.map(i => row(i, t)),
      ...P.up.map(i => row(i, t)),
      P.nowL.length + P.up.length ? '' : el('li', { className: 'it empty' }, el('time'), el('span', { className: 'dot' }), el('div', { className: 'body' }, el('small', { textContent: 'Nothing else today. Press + to add something.' }))));
    $('later').replaceChildren(...P.days.flatMap(([label, items]) => [el('h3', { className: 'eyebrow day', textContent: label }), el('ol', { className: 'rail' }, ...items.map(i => row(i, t)))]));
    $('doneToggle').hidden = !doneL.length;
    $('doneToggle').textContent = tr(showDone ? 'Hide done' : `${doneL.length} done today`);
    $('doneList').hidden = !showDone || !doneL.length;
    $('doneList').replaceChildren(...doneL.map(x => row({ ms: taskMs(x), kind: x.meal ? 'meal' : x.daily ? 'habit' : 'task', title: x.title, task: x }, t)));
    if (had) [...document.querySelectorAll('#plan [aria-label], #later [aria-label], #doneList [aria-label]')].find(b => b.getAttribute('aria-label') === had)?.focus();
    $('histToggle').textContent = tr(showHist ? 'Hide history' : 'History');
    $('hist').hidden = !showHist;
    if (showHist) renderHist(t);
    // Past meeting notes, newest first; a click opens the note again.
    const notes = Object.values(S.notes).sort((a, b) => b.at - a.at);
    $('notesToggle').hidden = !notes.length;
    $('notesToggle').textContent = tr(showNotes ? 'Hide notes' : 'Meeting notes');
    $('notesList').hidden = !showNotes || !notes.length;
    if (showNotes) $('notesList').replaceChildren(...notes.map(n => el('li', { className: 'it h' },
      el('time', { textContent: clockOf(n.at) }), el('span', { className: 'dot' }),
      el('div', { className: 'body' }, el('button', { type: 'button', className: 'notelink', textContent: n.title, title: 'Notes: ' + n.title, onclick: () => openNote({ start: n.at, title: n.title }) }),
        el('small', { textContent: `${noteWhen(n.at)} · ${n.text.trim().split('\n')[0].slice(0, 80)}` })))));
    lastAdded = '';
  }
  for (const l of document.querySelectorAll('.live')) l.textContent = tr(fmt((+l.dataset.end - t) / 1000) + ' left');
}

// Today's history in time order; earlier days stay folded until you open them.
function renderHist(t) {
  const P = S.pomo, k = dk(t), live = P.from ? [{ at: P.from, text: P.phase === 'focus' ? 'Focus' : 'Break', kind: P.phase === 'focus' ? 'focus' : 'break', live: true }] : [];
  const item = x => el('li', { className: 'it h ' + (x.kind ? 'h-' + x.kind : '') },
    el('time', { textContent: clockOf(x.at) }), el('span', { className: 'dot' }),
    el('div', { className: 'body' }, el('b', { textContent: x.text }),
      x.end || x.live ? el('small', { textContent: x.live ? `now · ${dur((t - x.at) / 1000)} so far` : `until ${clockOf(x.end)} · ${dur((x.end - x.at) / 1000)}` }) : ''));
  const days = byDay([...S.log, ...live], ms => dk(ms)), today = days.find(([d]) => d === k)?.[1] || [];
  $('hist').replaceChildren(
    el('ol', { className: 'rail' }, ...(today.length ? today.map(item) : [el('li', { className: 'it empty' }, el('time'), el('span', { className: 'dot' }), el('div', { className: 'body' }, el('small', { textContent: 'Nothing yet today.' })))])),
    ...days.filter(([d]) => d !== k).map(([d, xs]) => el('details', { className: 'hday', open: openDays.has(d), ontoggle: e => openDays[e.target.open ? 'add' : 'delete'](d) },
      el('summary', { className: 'eyebrow', textContent: `${d === dayKey(addDays(keyDate(k), -1)) ? 'Yesterday' : keyDate(d).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'short' })} · ${xs.length}` }),
      el('ol', { className: 'rail' }, ...xs.map(item)))));
}

// ---- rendering ----
let lastSnap = '';
function render(t) {
  const P = S.pomo, s = S.settings, left = pomoLeft(t), tt = fmt(left), d = new Date(t);
  $('clock').textContent = clockOf(t);
  $('date').textContent = d.toLocaleDateString(LOC, { weekday: 'short', day: 'numeric' });
  $('time').textContent = tt;
  document.title = tr((P.running ? `${Math.ceil(left / 60)} min · ` : '') + 'Lumina' + (TEST ? ' (test)' : '')); // minutes only: screen readers re-read title changes
  const paused = !P.running && P.left < phaseLen(P.phase, s);
  $('head').textContent = tr(P.phase === 'focus' ? (P.running || paused ? 'Focus' : 'Ready to focus') : P.phase === 'long' ? 'Long break' : 'Break')
    + (P.phase === 'focus' && S.tasks.some(x => x.id === P.task) ? ': ' + S.tasks.find(x => x.id === P.task).title : '')
    + (s.longEvery > 0 && P.phase === 'focus' ? ` · ${P.round}/${s.longEvery}` : '') + (paused ? ' · ' + tr('paused') : '');
  document.body.dataset.phase = P.phase;
  document.body.classList.toggle('running', P.running);
  $('toggle').ariaLabel = tr(P.running ? 'Pause focus' : 'Start focus');
  $('brk').textContent = tr(P.phase === 'focus' ? 'Break' : 'Focus');
  $('brk').title = tr(P.phase === 'focus' ? 'Take a break now' : 'End the break and focus');
  $('prog').style.width = 100 * (1 - Math.max(0, left) / phaseLen(P.phase, s)) + '%';
  const st = stat(), f = st.focus + liveFocus(t);
  $('stats').textContent = tr(f >= 60 || st.breaks ? `${dur(f)} focus · ${st.sessions} ${st.sessions === 1 ? 'session' : 'sessions'} · ${st.breaks} ${st.breaks === 1 ? 'break' : 'breaks'}` : 'No focus yet today');
  const sl = sleepTimer();
  $('sleepBtn').classList.toggle('on', !!sl);
  $('sleepBtn').setAttribute('aria-pressed', !!sl);
  $('sleepBtn').title = $('sleepBtn').ariaLabel = tr(sl ? `Sleep timer: ${fmt((sl.endsAt - t) / 1000)} left` : `Sleep timer: in ${dur(s.sleepMin * 60)} ${SLEEPDO[s.sleepAction]}`);
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.toggleAttribute('data-big', !!s.big);
  const q = t < S.quietUntil;
  $('quiet').classList.toggle('on', q);
  $('quiet').setAttribute('aria-pressed', q);
  $('quiet').title = $('quiet').ariaLabel = tr(q ? `Reminders paused until ${clockOf(S.quietUntil)}. Click to resume` : 'Pause reminders for 1 hour');
  renderPlan(t);
  if (!$('week').hidden) renderWeek(t);
  if (TEST) $('tClock').textContent = `${d.toLocaleDateString(LOC, { weekday: 'short' })} ${d.toLocaleTimeString(LOC)}${clk.speed > 1 ? ` · ×${clk.speed}` : ''}`;

  if (!desk) return;
  const nx = curPlan.up.find(i => i.kind !== 'remind');
  const snap = JSON.stringify({
    time: tt, phase: P.phase, running: P.running, theme: s.theme,
    next: nx ? `${tr(soon(nx.ms - t))} ${tr(nx.title)}` : tr('All clear'), // short: the widget is narrow
    nextFull: nx ? `${tr(until(nx.ms, t))} · ${tr(nx.title)}` : '',
    alert: alert && { text: alert.text + (waiting.length ? ` (+${waiting.length})` : ''), icon: alert.icon, acts: alert.acts.map(a => a[0]) },
  });
  if (snap !== lastSnap) { lastSnap = snap; desk.state(JSON.parse(snap)); }
}

function renderWeek(t) {
  const k = dk(t), st = stat(), live = liveFocus(t);
  $('wFocus').textContent = tr(dur(st.focus + live));
  $('wSessions').textContent = st.sessions;
  $('wBreaks').textContent = st.breaks;
  const keys = Array.from({ length: 7 }, (_, i) => dayKey(addDays(keyDate(k), i - 6)));
  const sec = key => (S.stats[key]?.focus || 0) + (key === k ? live : 0);
  const max = Math.max(3600, ...keys.map(sec));
  const sig = JSON.stringify([keys.map(sec).map(x => Math.floor(x / 60)), S.done, S.meals, S.tasks]);
  if ($('week').dataset.k === sig) return;
  $('week').dataset.k = sig;
  $('wBars').replaceChildren(...keys.map(key => {
    const bar = el('i');
    bar.style.height = Math.max(2, 100 * sec(key) / max) + '%';
    return el('div', { className: 'col' + (key === k ? ' today' : ''), title: `${dayLabel(key, keyDate(k), LOC)}: ${dur(sec(key))}`, role: 'img', ariaLabel: `${keyDate(key).toLocaleDateString(LOC, { weekday: 'long' })}: ${dur(sec(key))} focus` },
      el('span', { className: 'v', textContent: sec(key) >= 60 ? dur(sec(key)) : '' }), el('div', { className: 'track' }, bar),
      el('small', { textContent: keyDate(key).toLocaleDateString(LOC, { weekday: 'narrow' }) }));
  }));
  const habits = [...meals(), ...S.tasks.filter(x => x.daily)];
  $('wHabits').replaceChildren(...habits.map(x => {
    const n = streak(S.done, x.id, keyDate(k), d => onDay(x, d));
    return el('li', {}, el('span', { className: 'title' }, document.createTextNode(nameOf(x))),
      el('span', { className: 'week' }, ...keys.map(key => { const did = S.done[key]?.includes(x.id), day = dayLabel(key, keyDate(k), LOC); return el('i', { className: did ? 'on' : onDay(x, key) ? '' : 'off', title: day, role: 'img', ariaLabel: `${day}: ${tr(did ? 'done' : onDay(x, key) ? 'not done' : 'not planned')}` }); })),
      el('small', { textContent: n >= 2 ? `${n} days` : '' }));
  }), habits.length ? '' : el('li', { className: 'muted', textContent: 'Tap a task and switch on Repeat to make it a habit.' }));
}

function renderRems() {
  const box = $('settings'), all = () => [...box.querySelectorAll('input, button, select')], at = all().indexOf(document.activeElement);
  $('rems').replaceChildren(...S.reminders.map(r => el('li', {},
    el('label', { className: 'chk' },
      el('span', { className: 'remicon', textContent: r.icon || '🔔', ariaHidden: 'true' }),
      el('input', { type: 'checkbox', checked: r.on, ariaLabel: r.text, onchange: e => { r.on = e.target.checked; S.last[r.id] = now(); changed(); } }),
      el('input', { className: 'bare', value: r.text, ariaLabel: 'Reminder text', onchange: e => { r.text = e.target.value.trim() || r.text; changed(); } })),
    el('label', { className: 'every', title: 'Every N minutes' },
      el('input', { type: 'number', min: 1, value: r.every, ariaLabel: 'Every N minutes', onchange: e => { r.every = Math.max(1, e.target.valueAsNumber || r.every); changed(); } }), 'min'),
    iconBtn('x', 'Delete reminder', () => { S.reminders = S.reminders.filter(x => x !== r); changed(); }))));
  renderCals();
  renderMeals();
  renderLock();
  if (at >= 0 && !box.contains(document.activeElement)) all()[at]?.focus(); // the list was rebuilt under the cursor
}

// Meals: pick how many, then name and time each one. Each gets its own reminder (and a cook-or-order one before it).
function renderMeals() {
  $('mealCount').value = S.meals.length;
  const sorted = [...S.meals].sort((a, b) => since(hm(a.time), hm(S.settings.wake)) - since(hm(b.time), hm(S.settings.wake)));
  $('mealList').replaceChildren(...sorted.map(m => el('li', {},
    el('input', { className: 'bare', value: m.title, ariaLabel: 'Meal name', onchange: e => { m.title = e.target.value.trim() || m.title; changed(); } }),
    timeField(el('input', { type: 'time', value: m.time, ariaLabel: 'Time of ' + m.title, onchange: e => { m.time = normTime(e.target.value) || m.time; changed(); } })),
    iconBtn('x', 'Remove ' + m.title, () => { S.meals = S.meals.filter(x => x !== m); changed(); }))));
}
$('mealCount').onchange = e => {
  const n = Math.min(12, Math.max(0, Math.round(e.target.valueAsNumber)));
  if (Number.isFinite(n)) S.meals = resizeMeals(S.meals, n, S.settings.wake, S.settings.bed);
  changed();
};

// Focus lock settings: the allowed list, and a picker of what's open right now.
function renderLock() {
  $('lockOn').checked = S.lock.on;
  $('lockMeet').checked = S.lock.meetings;
  $('lockRules').replaceChildren(...S.lock.rules.map(r => el('li', {}, el('span', { textContent: r }),
    iconBtn('x', 'Remove ' + r, () => { S.lock.rules = S.lock.rules.filter(x => x !== r); changed(); }))));
  $('lockHint').hidden = !S.lock.on || S.lock.rules.length > 0;
}
const addRule = r => { r = r.trim(); if (r && !S.lock.rules.some(x => x.toLowerCase() === r.toLowerCase())) S.lock.rules.push(r); changed(); };
$('lockOn').onchange = e => { S.lock.on = e.target.checked; changed(); };
$('lockMeet').onchange = e => { S.lock.meetings = e.target.checked; changed(); };
$('addRule').onsubmit = e => { e.preventDefault(); addRule(e.target.rule.value); e.target.reset(); };
$('pickWin').onclick = async () => {
  const wins = await desk.windows().catch(() => []);
  // "Inbox - Gmail - Google Chrome" -> tab part "Inbox - Gmail"
  const tab = t => t.split(' - ').slice(0, -1).join(' - ') || t;
  $('winList').replaceChildren(...wins.map(w => el('li', {},
    el('div', { className: 'cinfo' }, el('b', { textContent: w.name }), el('small', { textContent: w.title })),
    el('button', { type: 'button', className: 'soft small', textContent: '+ app', title: 'Allow all of ' + w.name, onclick: () => addRule(w.name) }),
    w.title.includes(' - ') ? el('button', { type: 'button', className: 'soft small', textContent: '+ tab', title: 'Allow only: ' + tab(w.title), onclick: () => addRule(tab(w.title)) }) : '')),
    wins.length ? '' : el('li', { className: 'muted', textContent: 'No open windows found.' }));
};

// ---- the + button: name, time or timer length, done ----
const A = { title: $('aTitle'), when: $('aWhen'), day: $('aDay'), daily: $('aDaily'), alarm: $('aAlarm'), lead: $('aLead'), gcal: $('aGcal') };
// Weekday buttons, Monday first, named in the interface language.
const DAY_NAMES = Array.from({ length: 7 }, (_, d) => new Date(2027, 0, 3 + d)), dayName = (d, weekday) => DAY_NAMES[d].toLocaleDateString(LOC, { weekday });
const daysText = x => !x.days?.length || x.days.length === 7 ? '' : [1, 2, 3, 4, 5, 6, 0].filter(d => x.days.includes(d)).map(d => dayName(d, 'short')).join(' ');
function dayButtons(host, get, set) {
  const draw = () => host.replaceChildren(...[1, 2, 3, 4, 5, 6, 0].map(d => { const on = get().includes(d), b = document.createElement('button');
    Object.assign(b, { type: 'button', className: on ? 'on' : '', textContent: dayName(d, 'narrow'), ariaLabel: dayName(d, 'long'), ariaPressed: String(on), onclick: () => { set(on ? get().filter(y => y !== d) : [...get(), d].sort()); draw(); host.children[(d + 6) % 7].focus(); } });
    return b; }));
  draw();
  return draw;
}
const ALL = [0, 1, 2, 3, 4, 5, 6];
let editing = null, repDays = ALL, repTouched = false;
const drawRep = dayButtons($('aDays'), () => repDays, v => { repDays = v; repTouched = true; updAdder(); });
function openAdder(on, x = null) {
  editing = on ? x : null;
  if (!on && !$('adder').hidden && $('adder').contains(document.activeElement)) $('fab').focus();
  $('adder').hidden = !on;
  $('fab').setAttribute('aria-expanded', on);
  $('fab').classList.toggle('open', on);
  tellView();
  if (on) { $('adder').reset(); A.day.value = A.day.min = dk(); A.day.dataset.touched = ''; A.lead.value = S.settings.taskLead; A.gcal.checked = S.settings.gcal; repDays = ALL; repTouched = false; delete A.daily.dataset.auto;
    if (x) { // edit: the same form, filled in
      A.title.value = x.title; A.when.value = x.time; A.daily.checked = x.daily; A.alarm.checked = !!x.alarm; A.lead.value = x.lead ?? S.settings.taskLead; A.gcal.checked = false;
      if (!x.daily) { A.day.value = x.date; A.day.dataset.touched = '1'; }
      if (x.days?.length) repDays = x.days;
      repTouched = true;
    }
    drawRep(); $('aChips').hidden = !!x; $('aAdd').textContent = tr(x ? 'Save' : 'Add');
    updAdder(); A.title.focus(); }
}
function draft() {
  const t = now(), title = A.title.value.trim(), whenTxt = A.when.value.trim(), w = whenTxt ? parseWhen(whenTxt) : null;
  if (whenTxt && !w) return { err: 'Use a time like 14:30 or a length like 20m' };
  if (editing && w?.min) return { err: 'Use a time like 14:30' };
  const p = editing ? title && { title, time: '', days: 0 } : title ? parseAdd(title, new Date(t)) : null; // editing: the name is just a name
  if (w?.min || (!w && p?.timer)) {
    const min = w?.min ?? p.min, label = (w ? title : p.label) || 'Timer', end = t + min * MIN;
    const hint = /^\d{1,2}$/.test(whenTxt) ? ` (for ${whenTxt} o'clock, type ${whenTxt}:00)` : ''; // a bare "9" means minutes
    return { timer: { id: crypto.randomUUID(), endsAt: end, label }, text: `${label}: ${dur(min * 60)} timer, ends ${clockOf(end)}${hint}` };
  }
  if (!p) return { err: whenTxt ? 'Give it a name' : '' };
  const time = w?.time || p.time, daily = (A.daily.checked && !A.daily.dataset.auto) || !!p.daily, days = daily && (p.rep && !repTouched ? p.rep : repDays);
  if (daily && !days.length) return { err: 'Pick at least one day' };
  let date = A.day.dataset.touched && A.day.value ? A.day.value : dayKey(addDays(keyDate(dk()), p.days));
  if (!daily && time && date === dk() && !(editing && editing.date === date && editing.time === time)) { // today's 05:30 is the coming night; already passed: tomorrow
    const ms = dailyMs(time);
    date = dayKey(!A.day.dataset.touched && ms <= t ? addDays(new Date(ms), 1) : ms);
  }
  const task = { id: editing?.id || crypto.randomUUID(), title: p.title, time, daily, ...(daily && days.length < 7 && { days }), date, alarm: A.alarm.checked && !!time, lead: +A.lead.value };
  const when = ((daily && daysText(task)) || tr(daily ? 'Every day' : dayLabel(date, keyDate(dk()), LOC))) + (time ? (LANG === 'tr' ? ' ' : ' at ') + time : '');
  const passed = !daily && time && +keyDate(date) + hm(time) * MIN + MIN <= t ? ` (${tr('already passed')})` : '';
  const extra = [task.alarm && tr('with alarm'), time && task.lead && tr(`${task.lead} min heads-up`)].filter(Boolean).map(x => ', ' + x).join('');
  // what looks like a time but stayed in the name would never ring: say so before it's added
  const missed = !editing && !time && /\d:\d\d|(?<![\d.,$€£₺])\d\d\.[0-5]\d(?![\d%]| ?(?:tl|lira|usd|eur|km|kg|[$€£₺]))|(?<!\p{L})saat \d|(?<!\p{L})at \d{1,2}$|\d ?(am|pm)(?!\p{L})|(?<!\p{L})(noon|öğlen|akşam \d|sabah \d)/iu.test(p.title) ? `. ${tr('No time set: use the time box.')}` : '';
  return { task, text: `${when}: ${p.title}${extra}${passed}${missed}` };
}
function updAdder() {
  const d = draft(), timer = !!d.timer;
  // "every monday" typed in the name ticks Repeat, and leaving it out unticks it again
  if (d.task?.daily && !A.daily.checked) { A.daily.checked = true; A.daily.dataset.auto = '1'; }
  else if (!d.task?.daily && A.daily.dataset.auto) { A.daily.checked = false; delete A.daily.dataset.auto; }
  $('aDayRow').hidden = timer || !!d.task?.daily; $('aToggles').hidden = timer; $('aDays').hidden = timer || !d.task?.daily;
  A.lead.hidden = A.alarm.parentNode.hidden = !(d.task ? d.task.time : /\d[:.]\d/.test(A.when.value)); // only a set time can ring
  if (d.task?.daily && !repTouched && d.task.days && repDays !== d.task.days) { repDays = d.task.days; drawRep(); }
  if (d.task && !A.day.dataset.touched) A.day.value = d.task.date; // show where it will land (e.g. moved to tomorrow)
  for (const b of document.querySelectorAll('[data-d]')) b.classList.toggle('on', A.day.value === dayKey(addDays(keyDate(dk()), +b.dataset.d)));
  $('aPreview').textContent = tr(d.err || d.text || 'Name it, then add a time (14:30) or a timer length (20m).');
  $('aPreview').classList.toggle('err', !!d.err);
  $('aAdd').disabled = !d.task && !d.timer;
}
$('fab').onclick = () => openAdder($('adder').hidden);
$('aCancel').onclick = () => openAdder(false);
for (const i of [A.title, A.when, A.daily, A.alarm, A.lead]) i.oninput = updAdder;
A.daily.oninput = () => { delete A.daily.dataset.auto; updAdder(); };
A.day.onchange = () => { A.day.dataset.touched = '1'; updAdder(); };
for (const b of document.querySelectorAll('[data-d]')) b.onclick = () => {
  A.day.value = dayKey(addDays(keyDate(dk()), +b.dataset.d));
  A.day.dataset.touched = '1';
  updAdder();
};
for (const b of document.querySelectorAll('#aChips button')) b.onclick = () => { A.when.value = b.dataset.w; updAdder(); };
$('adder').onsubmit = e => {
  e.preventDefault();
  const d = draft();
  if (d.timer) { S.timers.push(d.timer); lastAdded = d.timer.id; log(`Timer: ${d.timer.label}, ${dur((d.timer.endsAt - now()) / 1000)}`); }
  else if (d.task && editing) {
    const x = editing;
    if (!S.tasks.includes(x)) S.tasks.push(x); // removed on another device while you were editing: your change keeps it
    const moved = x.time !== d.task.time || x.date !== d.task.date;
    if (!d.task.daily) delete x.days; else if (!d.task.days) delete x.days;
    Object.assign(x, d.task);
    if (moved) { delete x.since; delete S.fired['task:' + x.id]; delete S.fired['lead:' + x.id]; S.snooze = S.snooze.filter(z => z.id !== x.id); dropAlerts('task:' + x.id); } // so it rings at the new time
    lastAdded = x.id; log('Changed: ' + x.title);
    if (A.gcal.checked) openLink(gcalLink(x));
  }
  else if (d.task) {
    S.tasks.push(d.task); lastAdded = d.task.id; log('Added: ' + d.task.title);
    S.settings.gcal = A.gcal.checked; // remembered for next time
    if (A.gcal.checked) openLink(gcalLink(d.task)); // opens Google Calendar with the event filled in; Save there
  }
  else return;
  openAdder(false);
  changed();
};

// ---- wiring ----
$('toggle').onclick = toggle;
$('brk').onclick = switchPhase;
$('toastOk').onclick = clearAlert;
$('quiet').onclick = () => {
  const t = now();
  if (t < S.quietUntil) { S.quietUntil = 0; for (const r of S.reminders) S.last[r.id] = t; log('Reminders back on'); }
  else { S.quietUntil = t + 60 * MIN; log('Reminders paused for 1 hour'); }
  changed();
};
$('doneToggle').onclick = () => { showDone = !showDone; planKey = ''; tick(); };
$('histToggle').onclick = () => { showHist = !showHist; planKey = ''; tick(); };
$('notesToggle').onclick = () => { showNotes = !showNotes; planKey = ''; tick(); };
$('testAlert').onclick = () => nudge('Drink water', '💧');
document.querySelector('[data-s=volume]').addEventListener('change', () => setTimeout(sfx, 0, 'remind')); // after the setting saves: hear the new level
$('askNo').onclick = () => $('ask').close();
$('addRem').onsubmit = e => {
  e.preventDefault();
  const f = new FormData(e.target), text = f.get('text').trim();
  if (!text) return;
  S.reminders.push({ id: crypto.randomUUID(), icon: '🔔', text, every: Math.max(1, +f.get('every') || 60), on: true });
  e.target.reset();
  changed();
};
$('calSync').onclick = syncCal;
// A copy you can keep: your day without your sign-in. Not in the phone app, whose web view can't save files.
if ($('copyRow')) { // (not there on an older cached page)
$('copyRow').hidden = !!nat;
$('copySave').onclick = () => {
  const files = Object.fromEntries(S.cals.filter(c => c.file).map(c => [c.id, localStorage.getItem(fileKey(c.id)) || '']));
  const href = URL.createObjectURL(new Blob([JSON.stringify({ lumina: 1, state: S, files })], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href, download: `lumina-${dayKey(Date.now())}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(href), 60000);
};
$('copyOpen').onclick = () => $('copyFile').click();
$('copyFile').onchange = async e => {
  const f = e.target.files[0], say = x => { $('copySay').textContent = tr(x); };
  e.target.value = '';
  if (!f) return;
  say('');
  let c; try { c = JSON.parse(await f.text()); } catch {}
  const list = x => x === undefined || (Array.isArray(x) && x.every(v => v && typeof v === 'object'));
  if (c?.lumina !== 1 || !c.state?.settings || !Array.isArray(c.state.tasks) || !LISTED.every(k => list(c.state[k]))) return say('That is not a Lumina copy. Nothing was changed.');
  ask('Replace everything here with the copy? If you sync, your other devices get it too.', 'Replace', () => {
    try {
      try { localStorage.setItem(KEY + ':before-restore', JSON.stringify(S)); } catch {}
      for (const [id, text] of Object.entries(c.files || {})) localStorage.setItem(fileKey(id), String(text));
      localStorage.setItem(KEY, JSON.stringify(c.state));
    } catch { return say('Not saved: storage is full. Remove an imported calendar or old meeting notes.'); }
    restoring = true;
    location.reload();
  });
};
}
for (const b of document.querySelectorAll('[data-link]')) b.onclick = () => openLink(b.dataset.link);
// Desktop: the version at the bottom of Settings, and a notice once when a newer one is on GitHub.
async function checkUpdate() {
  const v = await desk.version().catch(() => null);
  if (!v) return;
  $('ver').hidden = false;
  $('ver').textContent = 'Lumina ' + v.now;
  const up = !!v.latest && newer(v.latest, v.now);
  $('upd').hidden = !up;
  if (!up) return;
  $('updText').textContent = tr(`Lumina ${v.latest} is out`);
  if (S.updSeen === v.latest) return;
  S.updSeen = v.latest;
  save();
  notify(`Lumina ${v.latest} is out`, 'remind', [['Download', () => openLink('https://github.com/Red-Olive-Studio/lumina-focus/releases/latest')]], false, '✨');
}
// Corner widget: a corner of the screen, or docked on the taskbar.
const renderPip = () => { for (const b of document.querySelectorAll('[data-pip]')) b.classList.toggle('on', b.dataset.pip === S.settings.pipAt); };
for (const b of document.querySelectorAll('[data-pip]')) b.onclick = () => { S.settings.pipAt = b.dataset.pip; desk?.pipAt(b.dataset.pip); renderPip(); save(); };
renderPip();

// The phone app's back button: it has to know beforehand whether there is somewhere to go back from.
let toldDeep = false;
function tellView() {
  const deep = !$('settings').hidden || !$('week').hidden || !$('adder').hidden || !!document.querySelector('dialog[open]');
  if (deep !== toldDeep) window.ReactNativeWebView?.postMessage(JSON.stringify({ type: 'view', deep: toldDeep = deep }));
}
for (const d of document.querySelectorAll('dialog')) new MutationObserver(tellView).observe(d, { attributeFilter: ['open'] });
function show(view) {
  for (const v of ['home', 'settings', 'week', 'intro']) $(v).hidden = v !== view;
  $('fab').hidden = view !== 'home';
  openAdder(false);
  if (view === 'week') { $('week').dataset.k = ''; renderWeek(now()); }
  if (view === 'settings') for (const sel of $('settings').querySelectorAll('select[hidden]')) sel.syncSeg?.();
  // the back button (browser, installed web app) comes back here instead of leaving
  // (not in the phone app: its Android shell takes a history entry for a page load)
  if (!window.ReactNativeWebView) {
    if (view === 'home') { if (history.state?.view) history.back(); }
    else if (view !== 'intro' && !history.state?.view) history.pushState({ view }, '');
  }
  tellView();
  scrollTo(0, 0);
  if (view !== 'home') { const h = $(view).querySelector('h1, h2'); h?.setAttribute('tabindex', '-1'); h?.focus(); }
}
if (history.state?.view) history.replaceState(null, ''); // reloaded while a page was open: we start at home
addEventListener('popstate', () => { if (!history.state?.view && $('home').hidden && $('intro').hidden) show('home'); });
$('openSettings').onclick = () => show($('settings').hidden ? 'settings' : 'home');
$('closeSettings').onclick = () => show('home');
$('openWeek').onclick = () => show('week');
for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => show('home');
$('sleepBtn').onclick = askSleep;
$('openIntro').onclick = () => show('intro');
$('introGo').onclick = () => { S.introSeen = true; save(); show('home'); };
$('addCal').onsubmit = e => {
  e.preventDefault();
  const v = Object.fromEntries(new FormData(e.target));
  const name = v.name.trim() || tr('Calendar'), url = icsUrl(v.url);
  if (!url) return;
  if (!/^https?:\/\//i.test(url)) { $('calStatus').textContent = tr('That is not a web link. Paste the iCal address that starts with https://'); return; }
  S.cals.push({ id: crypto.randomUUID(), name: freeName(name), url, color: CAL_COLORS[S.cals.length % CAL_COLORS.length] });
  e.target.reset();
  save(); // kept now: the first download can take long, or never answer
  syncCal();
};
const freeName = name => { let nm = name; for (let i = 2; S.cals.some(c => c.name === nm); i++) nm = `${name} ${i}`; return nm; };
// No secret iCal address (work accounts can hide it)? Import Google's export (.zip) or any .ics file instead.
// It's a snapshot: importing a newer export of the same calendar replaces it.
$('calImport').onclick = () => $('calFile').click();
$('calFile').onchange = async e => {
  const files = [...e.target.files];
  e.target.value = '';
  let n = 0, err = 'No calendar found in that file.';
  for (const f of files) try {
    const list = /\.zip$/i.test(f.name) ? await unzip(await f.arrayBuffer()) : [{ name: f.name, text: await f.text() }];
    for (const x of list) {
      if (!/BEGIN:VCALENDAR/i.test(x.text)) continue;
      const name = x.name.replace(/\.ics$/i, '').replace(/@.*$/, '').replace(/_/g, ' ').trim().slice(0, 40) || 'Calendar';
      const old = S.cals.find(c => c.file && c.name === name), id = old?.id || crypto.randomUUID();
      localStorage.setItem(fileKey(id), pruneIcs(x.text, dayStart())); // before adding, so a file too big to keep adds nothing
      if (!old) S.cals.push({ id, name: freeName(name), url: 'file', file: true, color: CAL_COLORS[S.cals.length % CAL_COLORS.length] });
      n++;
    }
  } catch (x) { if (x?.name === 'QuotaExceededError') err = 'That file is too big to keep. Export one calendar at a time.'; }
  await syncCal();
  $('calStatus').textContent = tr(n ? `Imported ${n} ${n === 1 ? 'calendar' : 'calendars'}` : err);
};
try { $('lang').value = localStorage.getItem('lumina:lang') || 'auto'; } catch {}
$('lang').onchange = e => { try { localStorage.setItem('lumina:lang', e.target.value); } catch {} backup(); location.reload(); };

const showInputs = () => { for (const i of document.querySelectorAll('[data-s],[data-g]')) if (i !== document.activeElement) { i[i.type === 'checkbox' ? 'checked' : 'value'] = (i.dataset.s ? S.settings : S.guards)[i.dataset.s || i.dataset.g]; i.syncSeg?.(); } };
for (const inp of document.querySelectorAll('[data-s],[data-g]')) {
  const obj = inp.dataset.s ? S.settings : S.guards, k = inp.dataset.s || inp.dataset.g;
  const prop = inp.type === 'checkbox' ? 'checked' : 'value';
  inp[prop] = obj[k];
  inp.onchange = () => {
    const num = inp.type === 'number' || inp.type === 'range' || (inp.tagName === 'SELECT' && /^\d+$/.test(inp.value));
    const v = inp.type === 'checkbox' ? inp.checked : num ? parseFloat(inp.value) : inp.classList.contains('tval') ? normTime(inp.value) ?? '' : inp.value;
    if ((v === '' && inp.tagName !== 'TEXTAREA') || Number.isNaN(v) || (inp.type === 'number' && v < +inp.min)) return (inp[prop] = obj[k]);
    obj[k] = v;
    if (k === 'login') desk?.login(v);
    if (k === 'warm' || k === 'dim') tintTest = Date.now() + 4000; // show the new level for a moment, even in daytime
    if (!S.pomo.running && ['focus', 'short', 'long'].includes(k)) S.pomo.left = phaseLen(S.pomo.phase, S.settings);
    changed();
  };
}

const drawWork = dayButtons($('workDays'), () => S.settings.workDays, v => { S.settings.workDays = v; changed(); });
// Friendlier controls over the plain ones, once their saved values are in.
for (const i of $('settings').querySelectorAll('input[type=time]')) timeField(i);
for (const sel of [document.querySelector('[data-s=theme]'), document.querySelector('[data-s=alert]'), $('lang')]) segSelect(sel);

const toggleTest = () => { location.search = TEST ? '' : '?test'; };
document.addEventListener('keydown', e => {
  const typing = e.target.closest('input, select, textarea');
  if (e.ctrlKey && e.shiftKey && e.code === 'KeyT') { e.preventDefault(); return toggleTest(); }
  if ($('ask').open || $('noteDlg').open) return; // dialogs handle their own keys
  if (e.key === 'Escape') { if (!$('adder').hidden) return openAdder(false); if (alert) return clearAlert(); if (!typing) show('home'); return; }
  if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.code === 'Space' && e.target === document.body) { e.preventDefault(); toggle(); }
  if (e.key.toLowerCase() === 'n' && !$('home').hidden) { e.preventDefault(); openAdder(true); }
});
addEventListener('resize', () => { planKey = ''; });

// ---- test mode: move time, jump to the next thing, fire every kind of alert ----
if (TEST) {
  document.body.classList.add('is-test');
  $('testBadge').hidden = $('testPanel').hidden = false;
  const btn = (label, fn, title = '') => el('button', { type: 'button', className: 'soft small', textContent: label, title, onclick: () => { fn(); tick(); } });
  const jumpNext = () => {
    const t = now(), nx = [...curPlan.up].find(i => i.ms > t + 1000);
    setClock(nx ? nx.ms + 1000 : dayStart(t) + 864e5 + 1000);
  };
  $('tTime').replaceChildren(
    btn('Next ›', jumpNext, 'Jump to the next thing on the timeline (its alert fires)'),
    btn('+1 min', () => setClock(now() + MIN)), btn('+10 min', () => setClock(now() + 10 * MIN)), btn('+1 h', () => setClock(now() + 60 * MIN)),
    btn('×60 speed', () => setClock(now(), clk.speed === 60 ? 1 : 60), '1 second = 1 minute; click again for normal speed'),
    btn('Real time', () => setClock(Date.now(), 1)));
  const meal = () => meals()[1] || { id: 'meal:lunch', title: 'Lunch', time: '12:30', daily: true, meal: true };
  $('tAlerts').replaceChildren(...[
    ['Task', () => taskAlert({ id: 'x3', title: 'Send the invoice', date: dk() })],
    ['Alarm', () => notify('Wake-up alarm', 'alarm', [['Stop', () => {}]], true)],
    ['Reminder', () => nudge('Sit tall', '🪑')],
    ['Meal', () => taskAlert(meal())],
    ['Cook/order', () => notify(`Cook or order ${meal().title.toLowerCase()}`, 'remind')],
    ['Calendar', () => notify(`Design review at ${clockOf(now() + 10 * MIN)}`, 'remind')],
    ['Timer', () => notify('Tea is done', 'alarm', [], true)],
    ['Focus done', () => notify('Focus done. Short break.', 'done')],
    ['Break over', () => notify('Break over. Back to focus.', 'alarm')],
    ['Screen time', () => nudge('1h 30m on screen. Look away.', '🔭')],
    ['Away / back', () => { S.pomo.away = now() - 10 * MIN; }],
    ['Bedtime', () => nudge('Past bedtime. Time to sleep.', '🌙')],
    ['Night light', () => { tintTest = Date.now() + 5000; nudge('Warm night light on (5 s in test)', '🌇'); }],
    ['Sleep timer 1 min', () => { S.timers = S.timers.filter(x => x.id !== 'sleep'); S.timers.push({ id: 'sleep', label: 'Sleep timer', endsAt: now() + MIN, power: S.settings.sleepAction }); planKey = ''; }],
    ['Bedtime shutdown', () => powerSoon('shutdown', 'Bedtime', now() + 5 * MIN)],
    ['Lock', () => powerSoon('lock', 'Sleep timer', now() + MIN)],
    ['Widget', () => desk?.mini()],
    ['Reset test data', () => { localStorage.removeItem(KEY); location.reload(); }],
  ].map(([l, f]) => btn(l, f)));
  $('tExit').onclick = toggleTest;
  const fit = () => document.body.style.setProperty('--tp', $('testPanel').offsetHeight + 'px'); // keep + above the panel
  fit();
  addEventListener('resize', fit);
}

document.body.classList.toggle('is-desk', !!desk);
document.body.classList.toggle('is-phone', !!nat);
if (desk) {
  setInterval(async () => { idleSec = await desk.idle(); }, 10000);
  desk.onCmd(c => c === 'toggle' ? toggle() : c === 'brk' ? switchPhase() : c === 'ok' ? clearAlert() : c.startsWith('act:') ? act(+c.slice(4)) : c.startsWith('lock:') ? lockCmd(c.slice(5)) : c.startsWith('pip:') && (S.settings.pipAt = c.slice(4), renderPip(), save()));
  desk.onFg(w => { fg = w; checkLock(); });
  desk.lock(null); // a reload may have left the cover up
  $('toMini').onclick = () => desk.mini();
  $('quit').onclick = () => desk.close();
  if (S.settings.login) desk.login(true); // re-register this exe: an older portable Lumina registered its own path
  backup(); // right away, so data from an older Lumina is on disk from the first run of this one
  setInterval(backup, 10 * MIN);
  checkUpdate();
  setInterval(checkUpdate, 6 * 60 * MIN);
}
// Phone / browser: installable and works offline (the desktop app loads files directly and doesn't need it).
if (!desk && location.protocol.startsWith('http')) navigator.serviceWorker?.register('sw.js').catch(() => {});
// ---- account: sign in and the same day on every device ----
if (SYNC && !TEST) {
  const F = $('signin'), W = { ok: () => `Synced ${clockOf(Date.now())}`, offline: () => 'Offline. Your changes are kept and sent later.', signin: () => 'Please sign in again.', big: () => 'Too much to sync. Remove some old meeting notes.', out: () => '' };
  const ERR = { wrong: 'Wrong email or password.', exists: 'There is already an account with this email. Sign in instead.', slow: 'Too many tries. Wait a few minutes.' };
  const say = x => { $('accSay').textContent = tr(x); };
  const showAcc = () => { F.hidden = sync.on(); $('signedIn').hidden = !sync.on(); $('accEmail').textContent = sync.email(); if (!F.email.value) F.email.value = sync.email(); };
  const calsKey = () => JSON.stringify(S.cals.map(c => [c.id, c.url, c.name]));
  let hadCals = calsKey();
  $('account').hidden = $('introSign').hidden = false;
  $('introSign').onclick = () => { S.introSeen = true; save(); show('settings'); $('account').open = true; F.email.focus(); };
  sync = createSync({ url: SYNC, state: () => S, now,
    status: x => { if (sync) showAcc(); say(W[x]()); },
    changed: () => {
      rolled = ''; // something from yesterday may have come in
      if (S.pomo.running && !nat && S.pomo.endsAt < now() - 10 * MIN) S.pomo = { ...DEFAULT.pomo, left: phaseLen('focus', S.settings), ts: S.pomo.ts }; // left running somewhere long ago
      for (const a of [alert, ...waiting]) if (a?.key.startsWith('task:')) { const x = todays().find(y => 'task:' + y.id === a.key); if (!x || isDone(x)) dropAlerts(a.key); } // ticked on another device
      showInputs(); drawWork();
      changed();
      if (calsKey() !== hadCals) { hadCals = calsKey(); syncCal(); }
    } });
  showAcc();
  const busy = async fn => { for (const b of $('account').querySelectorAll('button')) b.disabled = true; say('One moment…'); try { await fn(); } catch (e) { say(ERR[e.code] || 'Could not reach the sync server. Try again in a moment.'); } finally { for (const b of $('account').querySelectorAll('button')) b.disabled = false; showAcc(); } };
  F.onsubmit = e => {
    e.preventDefault();
    const up = e.submitter?.value === 'up', email = F.email.value, pw = F.password.value;
    if (up && pw.length < 10) return say('Use at least 10 characters. A few words are easy to remember.');
    const enter = replace => busy(async () => {
      try { await (up ? sync.signUp(email, pw) : sync.signIn(email, pw, replace)); }
      catch (x) { if (x.code !== 'other') throw x; say(''); return ask(`This device has the day of ${sync.email()}. Replace it with the day of ${email}?`, 'Replace', () => enter(true)); }
      F.reset(); S.introSeen = true;
    });
    enter(false);
  };
  $('syncNow').onclick = () => busy(sync.now);
  $('signOut').onclick = () => ask('Sign out? Your day stays on this device, but stops syncing.', 'Sign out', () => busy(sync.signOut));
  $('newPw').onsubmit = e => { e.preventDefault(); const pw = e.target.password.value; if (pw.length < 10) return say('Use at least 10 characters. A few words are easy to remember.'); busy(async () => { await sync.password(pw); e.target.reset(); say('Password changed. Your other devices need to sign in again.'); }); };
  $('delAcc').onsubmit = e => { e.preventDefault(); const pw = e.target.password.value; busy(async () => { await sync.remove(pw); e.target.reset(); say('Account deleted. Your day is still on this device.'); }); };
}
renderRems();
tick();
if (!S.introSeen) show('intro');
setInterval(tick, 1000);
syncCal();
setInterval(syncCal, 15 * MIN);
nat?.postMessage(JSON.stringify({ type: 'ready' })); // now it can pass on a tapped notification button
