// Sync's rules, pure. The saved state is taken apart into small records { v: value, t: when it last changed }; two devices'
// records merge one by one (the later change wins, a removed one has v: null) and go back into the state.
const DAY = 864e5, LOG = 8 * DAY;
// These belong to the device, not to you.
const OWN_S = ['login', 'pipAt', 'volume', 'sound', 'alert', 'phoneGap', 'theme', 'big'], OWN_G = ['shutdown', 'shutdownAt', 'nightMode', 'warm', 'dim'];
const POWER = ['sleep', 'shutdown', 'lock'];
const LISTS = { task: 'tasks', meal: 'meals', rem: 'reminders', cal: 'cals', timer: 'timers' };
const KNOWN = ['set', 'guard', ...Object.keys(LISTS), 'snooze', 'spent', 'pc', 'done', 'stat', 'hid', 'note', 'log', 'pomo', 'quiet'];
const kind = k => k.slice(0, k.indexOf('/')), rest = k => k.slice(k.indexOf('/') + 1);
const pack = v => JSON.stringify(v, (_, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(k => [k, x[k]])) : x); // same content, same text

export function flatten(S, t) {
  const m = {}, put = (k, v) => { m[k] = v; };
  for (const [k, v] of Object.entries(S.settings)) if (!OWN_S.includes(k)) put('set/' + k, v);
  for (const [k, v] of Object.entries(S.guards)) if (!OWN_G.includes(k)) put('guard/' + k, v);
  for (const [kd, name] of Object.entries(LISTS)) for (const x of S[name]) {
    if (kd === 'timer' && (POWER.includes(x.power) || x.id === 'sleep')) continue; // a sleep timer is for this PC only
    if (x.file || x.url === 'sample') continue; // an imported file lives on the device it was imported on
    const { id, err, n, warned, spent, ...v } = x; // err, n: this device's last sync of that calendar
    put(`${kd}/${id}`, v);
    if (spent) put('spent/' + id, spent); // on its own: counting time must not look like editing the task
  }
  for (const z of S.snooze) put(`snooze/${z.id || ''}@${Math.round(z.at)}`, z);
  for (const d in S.done) for (const id of S.done[d]) put(`done/${d}/${id}`, true);
  for (const d in S.stats) if (S.stats[d].focus || S.stats[d].breaks || S.stats[d].sessions) put('stat/' + d, { ...S.stats[d] });
  for (const k in S.hidden) if (S.hidden[k] > t) put('hid/' + k, S.hidden[k]);
  for (const k in S.notes) put('note/' + k, S.notes[k]);
  for (const x of S.log) if (x.at > t - LOG) put(`log/${Math.round(x.at)}/${x.text}`, x);
  const { phase, round, left, endsAt, running, from, task } = S.pomo;
  put('pomo/', { phase, round, running, ...(running ? { endsAt, from } : { left }), ...(task && { task }) });
  put('quiet/', S.quietUntil || 0);
  if (S.pcDay) put('pc/', S.pcDay); // the last day a PC was in use
  return m;
}

// Notes what changed here since last time. The focus timer brings its own time: a phase that ended by itself is older news than a tap.
// at: the time to put on changes; 1 = older than anything (a device's first sign-in).
export function stamp(rec, S, t, stampAt = t) {
  const now = flatten(S, t), out = prune(rec, t);
  let n = 0;
  for (const k of new Set([...Object.keys(out), ...Object.keys(now)])) {
    if (!(k in now) && !KNOWN.includes(kind(k))) continue; // from a newer Lumina: keep, don't touch
    const v = now[k] ?? null, old = out[k];
    if (old ? pack(old.v) === pack(v) : v === null) continue;
    if (old?.v === null && (kind(k) === 'timer' ? v.endsAt : kind(k) === 'snooze' ? v.at : Infinity) <= t + 3000) continue; // rang elsewhere, about to ring here: not a new one
    const at = k === 'pomo/' ? Math.min(S.pomo.ts || 1, stampAt === t ? Infinity : stampAt) : stampAt;
    if (k === 'pomo/' && old && at <= old.t) continue;
    out[k] = { v, t: k === 'pomo/' ? at : old ? Math.max(at, old.t + 1) : at };
    n++;
  }
  return [out, n];
}
// Old history leaves on every device by the same rule, so it isn't taken for a removal.
export function prune(rec, t) {
  const out = {}, day = new Date(t - 400 * DAY).toISOString().slice(0, 10);
  for (const k in rec) {
    const kd = kind(k), r = rec[k];
    if (kd === 'log' && +rest(k).split('/')[0] <= t - LOG) continue;
    if ((kd === 'done' || kd === 'stat') && rest(k).slice(0, 10) < day) continue;
    if (kd === 'hid' && r.v !== null && r.v <= t) continue;
    if (r.v === null && ['timer', 'snooze', 'hid', 'log', 'done'].includes(kd) && r.t < t - 60 * DAY) continue;
    out[k] = r;
  }
  return out;
}

export function merge(a, b, t) {
  const out = { ...a };
  for (const k in b) {
    const x = a[k], y = b[k];
    if (!x) out[k] = y;
    else if (kind(k) === 'stat' && x.v && y.v) out[k] = { v: { focus: Math.max(x.v.focus, y.v.focus), sessions: Math.max(x.v.sessions, y.v.sessions), breaks: Math.max(x.v.breaks, y.v.breaks) }, t: Math.max(x.t, y.t) }; // both counted the same shared timer
    else if (kind(k) === 'spent' && x.v && y.v) out[k] = { v: Math.max(x.v, y.v), t: Math.max(x.t, y.t) };
    else if (y.t > x.t || (y.t === x.t && x.v !== null && (y.v === null || pack(y.v) > pack(x.v)))) out[k] = y; // same moment: a removal wins
  }
  return prune(out, t);
}
export const equal = (a, b) => pack(a) === pack(b);

// Puts the records back. What belongs to this device stays; lists keep their order, new things go last.
export function apply(rec, S, t) {
  const by = Object.fromEntries(KNOWN.map(k => [k, {}]));
  for (const k in rec) if (by[kind(k)]) by[kind(k)][rest(k)] = rec[k].v;
  const live = o => Object.entries(o).filter(([, v]) => v !== null);
  for (const [k, v] of live(by.set)) if (!OWN_S.includes(k)) S.settings[k] = v;
  for (const [k, v] of live(by.guard)) if (!OWN_G.includes(k)) S.guards[k] = v;
  for (const [kd, name] of Object.entries(LISTS)) {
    const old = new Map(S[name].map(x => [x.id, x])), keep = [];
    for (const x of S[name]) {
      const v = by[kd][x.id];
      if (kd === 'timer' && (POWER.includes(x.power) || x.id === 'sleep' || (v === null && x.endsAt <= t + 3000)) || x.file) keep.push(x); // it just rang elsewhere: let it ring here too
      else if (v) { // the same object, new content: an open form or an alert may be holding on to it
        for (const p in x) if (!['id', 'err', 'n', 'spent'].includes(p) && !(p in v)) delete x[p];
        keep.push(Object.assign(x, v));
      }
    }
    for (const [id, v] of live(by[kd])) if (!old.has(id)) keep.push({ id, ...v });
    S[name] = keep;
    if (kd === 'task') for (const x of keep) if (by.spent[x.id]) x.spent = by.spent[x.id];
  }
  S.snooze = [...S.snooze.filter(z => z.at <= t + 3000 && by.snooze[`${z.id || ''}@${Math.round(z.at)}`] === null), ...live(by.snooze).map(([, v]) => v)];
  S.done = {};
  for (const [k] of live(by.done)) (S.done[k.slice(0, 10)] ||= []).push(k.slice(11));
  for (const [k, v] of live(by.stat)) S.stats[k] = { ...v };
  S.hidden = Object.fromEntries(live(by.hid));
  S.notes = Object.fromEntries(live(by.note));
  S.log = live(by.log).map(([, v]) => v).sort((a, b) => a.at - b.at);
  const p = rec['pomo/'];
  if (p?.v && p.t > (S.pomo.ts || 0)) S.pomo = { left: 0, endsAt: 0, from: 0, away: false, ...p.v, ts: p.t, mine: false };
  if (by.pc['']) S.pcDay = by.pc[''];
  if (by.quiet[''] !== undefined) S.quietUntil = by.quiet[''] || 0;
}
