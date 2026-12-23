// Lumina sync. One Durable Object per account. It keeps an encrypted copy of the account's data and tells the other
// devices when it changed. It can't read any of it: the key is made from the password on the device and never sent.
import { DurableObject } from 'cloudflare:workers';

const MAX = 1_500_000, SESSION = 180 * 864e5, enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
const rand = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const same = (a, b) => a.length === b.length && crypto.subtle.timingSafeEqual(enc.encode(a), enc.encode(b));
const B64 = /^[A-Za-z0-9+/=]+$/, isKey = s => typeof s === 'string' && s.length >= 32 && s.length <= 200 && B64.test(s);

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT', 'access-control-max-age': '86400' };
const json = (x, status = 200) => Response.json(x, { status, headers: { ...CORS, 'cache-control': 'no-store' } });
const fail = (status, error) => json({ error }, status);

export default {
  async fetch(req, env) {
    try { return await route(req, env); }
    catch (e) { console.error(e); return fail(500, 'server'); }
  },
};

async function route(req, env) {
  const path = new URL(req.url).pathname;
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  // The account's address: a hash of the email made on the device, so the email itself never arrives here.
  const at = id => typeof id === 'string' && /^[0-9a-f]{64}$/.test(id) ? env.ACCOUNT.getByName(id) : null;
  const read = async () => {
    if (+req.headers.get('content-length') > MAX + 1000) return null;
    const t = await req.text();
    if (t.length > MAX + 1000) return null;
    try { const v = JSON.parse(t); return v && typeof v === 'object' ? v : null; } catch { return null; }
  };

  if (req.method === 'POST' && (path === '/signup' || path === '/login')) {
    const { success } = await env.LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'local' });
    if (!success) return fail(429, 'slow');
    const b = await read(), acc = at(b?.id);
    if (!acc || !isKey(b.auth) || (path === '/signup' && !isKey(b.wrapped))) return fail(400, 'bad');
    const r = path === '/signup' ? await acc.signup(b.auth, b.wrapped) : await acc.login(b.auth);
    return r.error ? fail(r.status, r.error) : json(r);
  }
  if (path === '/live') { // the token comes as the first message, not in the address, so it's never in a log
    const acc = at(new URL(req.url).searchParams.get('id'));
    return acc && req.headers.get('upgrade') === 'websocket' ? acc.fetch(req) : fail(400, 'bad');
  }

  // Everything else needs a session: "Bearer <account>.<token>"
  const [, id, token] = (req.headers.get('authorization') || '').match(/^Bearer ([0-9a-f]{64})\.([0-9a-f]{64})$/) || [], acc = at(id);
  if (!acc) return fail(401, 'signin');
  let r;
  if (req.method === 'GET' && path === '/data') r = await acc.get(token, +new URL(req.url).searchParams.get('v') || 0);
  else if (req.method === 'POST' && path === '/logout') r = await acc.logout(token);
  else {
    const b = await read();
    if (!b) return fail(413, 'big');
    if (req.method === 'PUT' && path === '/data') r = Number.isInteger(b.v) && typeof b.blob === 'string' && b.blob.length <= MAX && B64.test(b.blob) ? await acc.put(token, b.v, b.blob) : { status: 400, error: 'bad' };
    else if (req.method === 'POST' && path === '/password') r = isKey(b.auth) && isKey(b.wrapped) ? await acc.password(token, b.auth, b.wrapped) : { status: 400, error: 'bad' };
    else if (req.method === 'POST' && path === '/delete') r = isKey(b.auth) ? await acc.remove(token, b.auth) : { status: 400, error: 'bad' };
    else return fail(404, 'nothing here');
  }
  return r.error ? json(r, r.status) : json(r);
}

export class Account extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.sql = ctx.storage.sql; }
  // Tables only exist once someone signs up, so guessing at addresses leaves nothing behind.
  exists() { return this.sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'account'").toArray().length > 0; }
  row() { return this.exists() ? this.sql.exec('SELECT * FROM account').toArray()[0] : undefined; }

  async signup(auth, wrapped) {
    const salt = rand(16), hash = await sha(salt + auth), token = rand(32), th = await sha(token);
    if (this.row()) return { status: 409, error: 'exists' }; // checked after the awaits: two sign-ups at once can't both win
    this.sql.exec('CREATE TABLE IF NOT EXISTS account (salt TEXT, hash TEXT, wrapped TEXT, v INTEGER, blob TEXT, fails INTEGER, until INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS session (token TEXT PRIMARY KEY, seen INTEGER)');
    this.sql.exec("INSERT INTO account VALUES (?, ?, ?, 0, '', 0, 0)", salt, hash, wrapped);
    this.sql.exec('INSERT INTO session VALUES (?, ?)', th, Date.now());
    return { token, wrapped, v: 0 };
  }
  async login(auth) {
    const a = this.row();
    if (!a) return { status: 403, error: 'wrong' }; // the same answer as a wrong password
    if (a.until > Date.now()) return { status: 429, error: 'slow' };
    const hash = await sha(a.salt + auth), token = rand(32), th = await sha(token);
    if (!same(hash, a.hash)) {
      // From the 5th wrong password on, wait: 1 minute, 2, 4 ... up to an hour. Signed-in devices keep working.
      this.sql.exec('UPDATE account SET fails = fails + 1, until = CASE WHEN fails >= 4 THEN ? + MIN(3600000, 60000 << MIN(fails - 4, 6)) ELSE 0 END', Date.now());
      return { status: 403, error: 'wrong' };
    }
    this.sql.exec('UPDATE account SET fails = 0, until = 0');
    this.sql.exec('DELETE FROM session WHERE seen < ?', Date.now() - SESSION);
    this.sql.exec('INSERT INTO session VALUES (?, ?)', th, Date.now());
    return { token, wrapped: a.wrapped, v: a.v };
  }
  async session(token) {
    const th = await sha(token);
    if (!this.exists()) return null;
    const s = this.sql.exec('SELECT * FROM session WHERE token = ? AND seen > ?', th, Date.now() - SESSION).toArray()[0];
    if (s && Date.now() - s.seen > 864e5) this.sql.exec('UPDATE session SET seen = ? WHERE token = ?', Date.now(), th);
    return s ? th : null;
  }
  async get(token, v) {
    if (!await this.session(token)) return { status: 401, error: 'signin' };
    const a = this.row();
    return a.v === v ? { v } : { v: a.v, blob: a.blob };
  }
  // v = the version this change was made on. If another device was first, it gets that version back to merge and try again.
  async put(token, v, blob) {
    const me = await this.session(token);
    if (!me) return { status: 401, error: 'signin' };
    const a = this.row();
    if (a.v !== v) return { status: 409, error: 'newer', v: a.v, blob: a.blob };
    this.sql.exec('UPDATE account SET v = ?, blob = ?', v + 1, blob);
    for (const ws of this.ctx.getWebSockets()) { const s = ws.deserializeAttachment(); if (s && s !== me) try { ws.send(String(v + 1)); } catch {} }
    return { v: v + 1 };
  }
  async logout(token) {
    const me = await this.session(token);
    if (me) { this.sql.exec('DELETE FROM session WHERE token = ?', me); this.hangUp(s => s === me); }
    return { ok: true };
  }
  // A signed-in device can set a new password without the old one: that's the way back after forgetting it. Others are signed out.
  async password(token, auth, wrapped) {
    const salt = rand(16), hash = await sha(salt + auth), me = await this.session(token);
    if (!me) return { status: 401, error: 'signin' };
    this.sql.exec('UPDATE account SET salt = ?, hash = ?, wrapped = ?, fails = 0, until = 0', salt, hash, wrapped);
    this.sql.exec('DELETE FROM session WHERE token <> ?', me);
    this.hangUp(s => s !== me);
    return { ok: true };
  }
  async remove(token, auth) {
    const me = await this.session(token), a = this.row();
    if (!me) return { status: 401, error: 'signin' };
    if (!same(await sha(a.salt + auth), a.hash)) return { status: 403, error: 'wrong' };
    this.hangUp(() => true);
    await this.ctx.storage.deleteAll();
    return { ok: true };
  }

  // ---- live: only says "there's a version n"; sleeps between messages, so an open Lumina costs next to nothing ----
  hangUp(which) { for (const ws of this.ctx.getWebSockets()) if (which(ws.deserializeAttachment())) try { ws.close(4001, 'signed out'); } catch {} }
  async fetch() {
    if (!this.row()) return new Response(null, { status: 404 });
    if (this.ctx.getWebSockets().length > 40) return new Response(null, { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  async webSocketMessage(ws, m) {
    if (ws.deserializeAttachment()) return;
    const me = typeof m === 'string' && /^[0-9a-f]{64}$/.test(m) ? await this.session(m) : null;
    if (!me) return ws.close(4001, 'signed out');
    ws.serializeAttachment(me);
    ws.send(String(this.row().v));
  }
  async webSocketClose(ws) { try { ws.close(); } catch {} }
}
