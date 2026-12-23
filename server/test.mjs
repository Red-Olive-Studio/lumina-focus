import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { serve } from './local.mjs';
let s; before(async () => { s = await serve(8791); }); after(() => s.stop());
const id = n => String(n).padStart(64, 'a'), key = c => c.repeat(43) + '=', T = {};
const call = async (method, path, body, auth) => { const r = await fetch(s.url + path, { method, headers: auth ? { authorization: 'Bearer ' + auth } : {}, body: body && JSON.stringify(body) }); return { s: r.status, ...(await r.json().catch(() => ({}))) }; };
test('sign up, once per email; sign in only with the right password', async () => {
  const a = await call('POST', '/signup', { id: id(1), auth: key('A'), wrapped: key('W') }); assert.equal(a.s, 200); T.a = `${id(1)}.${a.token}`;
  assert.equal((await call('POST', '/signup', { id: id(1), auth: key('B'), wrapped: key('W') })).s, 409);
  const wrong = await call('POST', '/login', { id: id(1), auth: key('B') }), nobody = await call('POST', '/login', { id: id(9), auth: key('B') });
  assert.deepEqual(wrong, nobody); assert.equal(wrong.s, 403); // doesn't tell whether an account exists
  const b = await call('POST', '/login', { id: id(1), auth: key('A') }); assert.equal(b.wrapped, key('W')); T.b = `${id(1)}.${b.token}`;
});
test('no data without a session, and none of someone else', async () => {
  const c = await call('POST', '/signup', { id: id(2), auth: key('C'), wrapped: key('W') });
  assert.equal((await call('GET', '/data')).s, 401);
  assert.equal((await call('GET', '/data', null, `${id(1)}.${c.token}`)).s, 401);
  assert.equal((await call('GET', '/data', null, `${id(1)}.${'0'.repeat(64)}`)).s, 401);
});
test('the second of two writers gets the newer version back instead of overwriting it', async () => {
  assert.equal((await call('PUT', '/data', { v: 0, blob: 'AAAA' }, T.a)).v, 1);
  const r = await call('PUT', '/data', { v: 0, blob: 'BBBB' }, T.b); assert.equal(r.s, 409); assert.equal(r.blob, 'AAAA');
  assert.deepEqual(await call('GET', '/data?v=1', null, T.a), { s: 200, v: 1 });
});
test('junk is refused', async () => {
  for (const [m, p, b] of [['PUT', '/data', { v: 1, blob: '<script>' }], ['PUT', '/data', { v: '1', blob: 'AAAA' }], ['PUT', '/data', { v: 1, blob: {} }], ['POST', '/password', { auth: 1, wrapped: 2 }]]) assert.equal((await call(m, p, b, T.a)).s, 400);
  assert.equal((await call('PUT', '/data', { v: 1, blob: 'A'.repeat(1_600_000) }, T.a)).s, 413);
  assert.equal((await call('POST', '/login', { id: '../x', auth: key('A') })).s, 400);
});
test('live line: needs a valid token, and tells the other device', async () => {
  const say = t => new Promise(ok => { const w = new WebSocket(s.url.replace('http', 'ws') + '/live?id=' + id(1)); const got = []; w.onopen = () => w.send(t); w.onmessage = e => { got.push(e.data); ok({ w, got }); }; w.onclose = e => ok({ code: e.code }); });
  assert.equal((await say('0'.repeat(64))).code, 4001);
  const { w, got } = await say(T.b.split('.')[1]); await call('PUT', '/data', { v: 1, blob: 'CCCC' }, T.a);
  await new Promise(r => setTimeout(r, 300)); assert.deepEqual(got, ['1', '2']); w.close();
});
test('a new password signs the others out; deleting needs the password and leaves nothing', async () => {
  assert.equal((await call('POST', '/password', { auth: key('N'), wrapped: key('X') }, T.a)).s, 200);
  assert.equal((await call('GET', '/data', null, T.b)).s, 401); assert.equal((await call('GET', '/data', null, T.a)).s, 200);
  assert.equal((await call('POST', '/delete', { auth: key('A') }, T.a)).s, 403);
  assert.equal((await call('POST', '/delete', { auth: key('N') }, T.a)).s, 200);
  assert.equal((await call('GET', '/data', null, T.a)).s, 401); assert.equal((await call('POST', '/login', { id: id(1), auth: key('N') })).s, 403);
});
test('guessing passwords: the account closes for a while, even for the right one', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/login', { id: id(2), auth: key('Z') })).s, 403);
  assert.equal((await call('POST', '/login', { id: id(2), auth: key('C') })).s, 429);
});
