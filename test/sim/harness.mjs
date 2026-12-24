// Runs the real web app in a real browser with a fake clock and a fake phone around it:
// the phone keeps the last list of notifications the page asked for and delivers them while Lumina is closed.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const web = process.env.SIM_WEB || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web'); // SIM_WEB: another version's web folder, to compare
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
export const MIN = 60000;

export async function start({ sync = '' } = {}) {
  const server = http.createServer((q, r) => {
    const f = path.join(web, path.normalize(new URL(q.url, 'http://x').pathname).replace(/[\\/]$/, '/index.html'));
    fs.readFile(f, (e, b) => { if (f.endsWith('config.js')) b = `export const SYNC = '${sync}';`; // a test server or none, never the live one
      if (sync && f.endsWith('index.html')) b = String(b).replace("default-src 'self';", `default-src 'self'; connect-src 'self' ${sync} ${sync.replace('http', 'ws')};`);
      r.writeHead(e ? 404 : 200, { 'content-type': TYPE[path.extname(f)] || 'text/plain' }); r.end(e ? '' : b); });
  });
  await new Promise(ok => server.listen(+process.env.SIM_PORT || 0, '127.0.0.1', ok));
  const browser = await chromium.launch({ channel: process.env.SIM_BROWSER || 'chrome' });
  return { url: `http://127.0.0.1:${server.address().port}/`, browser, stop: async () => { await browser.close(); server.close(); } };
}

// device: 'phone' (the Expo app), 'browser' or 'desk' (Electron). state: what Lumina has saved.
export async function open(sim, { device = 'phone', at, state = {}, lang = 'en' }) {
  const phone = device !== 'desk';
  const ctx = await sim.browser.newContext({ serviceWorkers: 'block', locale: 'en-GB', timezoneId: 'Europe/Istanbul',
    viewport: phone ? { width: 390, height: 844 } : { width: 400, height: 740 }, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1 });
  const seen = [], errors = [];
  let scheduled = [], posts = 0;
  await ctx.exposeFunction('simPost', m => { m = JSON.parse(m); if (m.type === 'schedule') { scheduled = m.items; posts++; } });
  await ctx.exposeFunction('simAlert', a => { seen.push(a); });
  await ctx.addInitScript(({ device, state, lang }) => {
    if (!localStorage.getItem('lumina')) { localStorage.setItem('lumina', JSON.stringify({ v: 4, introSeen: true, seen: Date.now(), ...state })); localStorage.setItem('lumina:lang', lang); }
    if (device === 'phone') window.ReactNativeWebView = { postMessage: m => window.simPost(m) };
    if (device === 'desk') { window.simIdle = 0; window.desk = new Proxy({ idle: async () => window.simIdle, version: async () => ({ now: '1', latest: '1' }), restore: () => '', windows: async () => [{ name: 'chrome', title: 'Inbox - Gmail - Google Chrome' }] }, { get: (o, k) => o[k] ?? (() => {}) }); }
    addEventListener('DOMContentLoaded', () => { // every text the alert box shows, with the time it appeared
      const box = document.getElementById('toast'), txt = document.getElementById('toastText');
      let last = '';
      new MutationObserver(() => {
        const now = box.hidden ? '' : txt.textContent;
        if (now && now !== last) window.simAlert({ at: Date.now(), text: now, ring: document.body.classList.contains('ringing') });
        last = now;
      }).observe(box, { attributes: true, childList: true, subtree: true, characterData: true });
    });
  }, { device, state, lang });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  await page.clock.install({ time: at });
  await page.goto(sim.url);
  for (const s of [1, 3, 10, 30]) try { await page.clock.pauseAt(at + s * 1000); break; } catch (e) { if (s === 30) throw e; } // a busy PC opens the page slower
  const run = async ms => { for (let left = ms; left > 0; left -= 10 * MIN) await page.clock.runFor(Math.min(left, 10 * MIN)); };
  return { page, ctx, seen, errors, run, scheduled: () => scheduled, posts: () => posts, now: () => page.evaluate(() => Date.now()),
    // The phone was in a pocket: the page is frozen, then wakes up `ms` later. (The phone delivers what was scheduled.)
    sleep: async ms => { const t = await page.evaluate(() => Date.now()); const got = scheduled.filter(i => i.at > t && i.at <= t + ms); await page.clock.setSystemTime(t + ms); await page.clock.runFor(2000); return got; },
    close: () => ctx.close() };
}
export const hhmm = ms => new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/Istanbul', weekday: 'short', hour: '2-digit', minute: '2-digit' });
