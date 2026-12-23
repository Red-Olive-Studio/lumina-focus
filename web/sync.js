// Account and sync: the part that talks to the server. Everything is encrypted here first; the password never leaves this device.
import { stamp, merge, apply, equal, prune } from './merge.js';
const enc = new TextEncoder(), dec = new TextDecoder(), KEY = 'lumina:sync';
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64 = b => { b = new Uint8Array(b); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const pipe = async (b, s) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(s)).arrayBuffer());
const aes = (raw, use) => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, [use]);
async function seal(raw, bytes, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, await aes(raw, 'encrypt'), bytes);
  const out = new Uint8Array(12 + c.byteLength); out.set(iv); out.set(new Uint8Array(c), 12);
  return b64(out);
}
async function unseal(raw, text, id) {
  const b = un64(text);
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: enc.encode(id) }, await aes(raw, 'decrypt'), b.subarray(12)));
}
// From email + password: the account's address, the proof for the server, and the key that unlocks the data key. Slow on purpose.
export async function keys(email, password) {
  email = email.trim().toLowerCase();
  const id = hex(await crypto.subtle.digest('SHA-256', enc.encode('lumina/' + email)));
  const pw = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const root = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('lumina/v1/' + email), iterations: 600000 }, pw, 256), 'HKDF', false, ['deriveBits']);
  const part = info => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: enc.encode(info) }, root, 256);
  return { id, email, auth: b64(await part('auth')), wrap: new Uint8Array(await part('wrap')) };
}

// state(): the app's S. changed(): something came in from another device. status(): show how it's going.
export function createSync({ url, state, now, changed, status }) {
  let me = null, busy = null, again = false, timer, ws, wsWait = 2000, dirty = true;
  try { me = JSON.parse(localStorage.getItem(KEY)); } catch {}
  const on = () => !!me?.token;
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(me)); } catch {} };
  async function call(method, path, body, who = me) {
    const r = await fetch(url + path, { method, signal: AbortSignal.timeout(20000), headers: { ...(who?.token && { authorization: `Bearer ${who.id}.${who.token}` }), ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok && r.status !== 409) throw Object.assign(new Error(j.error || 'server'), { code: j.error || 'server' });
    return Object.assign(j, { http: r.status });
  }
  const open = async (blob, who = me) => blob ? JSON.parse(dec.decode(await pipe(await unseal(un64(who.key), blob, who.id), new DecompressionStream('gzip')))) : {};
  const close = async rec => seal(un64(me.key), await pipe(enc.encode(JSON.stringify(rec)), new CompressionStream('gzip')), me.id);
  const note = () => { const [rec, n] = stamp(me.rec, state(), now()); me.rec = rec; if (n) dirty = true; };
  // No waiting between noting local changes and putting the result back, so nothing typed meanwhile gets lost.
  function take(remote) {
    note();
    const all = merge(me.rec, remote, now()), news = !equal(all, me.rec);
    dirty = !equal(all, prune(remote, now())); // old history is dropped by each device itself, no need to tell
    me.rec = all;
    if (news) { apply(all, state(), now()); changed(); }
  }
  async function round(pull) {
    const who = me;
    note(); keep(); // kept with the time they were made, even if this fails or Lumina closes now
    if (pull) { const r = await call('GET', '/data?v=' + me.v); if (r.blob !== undefined) { const rec = await open(r.blob); if (me !== who) return; take(rec); me.v = r.v; } }
    for (let i = 0; dirty && i < 6; i++) {
      const sent = me.rec, r = await call('PUT', '/data', { v: me.v, blob: await close(sent) });
      if (me !== who) return;
      if (r.http === 409) { const rec = await open(r.blob); if (me !== who) return; take(rec); me.v = r.v; }
      else { me.v = r.v; dirty = false; note(); }
    }
    keep();
  }
  let pullNext = false;
  function run(pull = false) {
    if (!on()) return Promise.resolve();
    pullNext ||= pull;
    if (busy) { again = true; return busy; }
    clearTimeout(timer);
    const p = pullNext; pullNext = false;
    return busy = round(p).then(() => status('ok'), e => {
      if (p) pullNext = true;
      if (e.code === 'signin') return drop('signin');
      status(e.code === 'big' ? 'big' : 'offline');
    }).finally(() => { busy = null; if (again) { again = false; run(); } });
  }
  // Signed out: the records stay, so signing in again on this device picks up where it was.
  function drop(why) { if (me) { delete me.token; delete me.key; keep(); } hang(); status(why); }
  function hang() { const w = ws; ws = null; w?.close(); }
  function live() {
    if (!on() || ws) return;
    const w = ws = new WebSocket(url.replace(/^http/, 'ws') + '/live?id=' + me.id);
    w.onopen = () => w.send(me?.token || '');
    w.onmessage = e => { wsWait = 2000; if (on() && +e.data !== me.v) run(true); };
    w.onclose = e => { if (ws !== w) return; ws = null; if (e.code === 4001) return run(true); setTimeout(live, wsWait = Math.min(wsWait * 2, 300000)); };
  }
  async function enter(path, email, password, replace) {
    const k = await keys(email, password), other = me?.id && me.id !== k.id && path === '/login';
    if (other && !replace) throw Object.assign(new Error('other'), { code: 'other' }); // this device has someone else's day: ask first
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const r = await call('POST', path, { id: k.id, auth: k.auth, ...(path === '/signup' && { wrapped: await seal(k.wrap, raw, k.id) }) }, null);
    if (r.http === 409) throw Object.assign(new Error('exists'), { code: 'exists' });
    const key = b64(await unseal(k.wrap, r.wrapped, k.id));
    const back = me?.id === k.id && me.rec; // this device knew the account already: a normal merge
    const next = { id: k.id, email: k.email, token: r.token, key, v: 0, rec: back || {} };
    if (back) me = next;
    else { // first time here: what the account has wins, what only this device has is added
      // Signed in only once its data is here; until then nothing of this device may be sent.
      const remote = await call('GET', '/data?v=0', null, next), theirs = await open(remote.blob, next), full = Object.keys(theirs).length > 0;
      const mine = other && full ? {} : stamp({}, state(), now(), 1)[0], urls = Object.keys(theirs).filter(x => x.startsWith('cal/')).map(x => theirs[x].v?.url);
      for (const x in mine) if (x.startsWith('cal/') && urls.includes(mine[x].v.url)) delete mine[x]; // the same calendar, added on both
      for (const x in mine) if (x.startsWith('stat/') && theirs[x]) theirs[x] = merge({ [x]: mine[x] }, { [x]: theirs[x] }, now())[x] || theirs[x]; // focus counted on both: the higher one
      next.rec = { ...mine, ...theirs }; next.v = remote.v; me = next;
      if (full) { state().pomo.ts = 0; apply(me.rec, state(), now()); changed(); }
    }
    dirty = true;
    keep();
    await run(true);
    live();
  }
  const wake = () => { if (on() && !document.hidden) { run(true); live(); } };
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
  setInterval(() => run(true), 5 * 60000); // in case the live line is down
  if (on()) { me.v ??= 0; run(true); live(); }
  return {
    on, email: () => me?.email || '',
    saved: () => { if (on()) { clearTimeout(timer); timer = setTimeout(run, 1000); } }, // many saves in a row: one round
    flush: () => { if (on()) { note(); keep(); } },
    // A change Lumina makes by itself: only just newer than what it changes, so anything you did on another device wins.
    auto: fn => { if (!on()) return fn(); note(); fn(); me.rec = stamp(me.rec, state(), now(), 1)[0]; dirty = true; },
    now: () => { hang(); live(); return run(true); },
    signUp: (e, p) => enter('/signup', e, p), signIn: (e, p, replace) => enter('/login', e, p, replace),
    signOut: async () => { await run(); await call('POST', '/logout').catch(() => {}); drop('out'); },
    password: async p => { const k = await keys(me.email, p); await call('POST', '/password', { auth: k.auth, wrapped: await seal(k.wrap, un64(me.key), me.id) }); },
    remove: async p => { const k = await keys(me.email, p); await call('POST', '/delete', { auth: k.auth }); hang(); me = null; localStorage.removeItem(KEY); status('out'); },
  };
}
