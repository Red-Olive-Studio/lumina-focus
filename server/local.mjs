// Starts the sync server on this PC for tests, with its own throwaway data.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export async function serve(port) {
  port += +process.env.SYNC_PORT_SHIFT || 0; // for a PC where the usual ports are taken
  const here = path.dirname(fileURLToPath(import.meta.url)), data = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-sync-'));
  const p = spawn(process.execPath, [path.join(here, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--port', port, '--ip', '127.0.0.1', '--persist-to', data, '--inspector-port', port + (+process.env.SYNC_INSPECT_SHIFT || 1000)], { cwd: here, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, TEMP: data, TMP: data, TMPDIR: data, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
  let out = ''; for (const s of [p.stdout, p.stderr]) s.on('data', d => { out += d; });
  const url = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) { try { await fetch(url + '/x'); break; } catch { if (i > 120 || p.exitCode !== null) throw new Error('sync server did not start:\n' + out); await new Promise(r => setTimeout(r, 250)); } }
  return { url, log: () => out, stop: async () => {
    if (process.platform === 'win32') try { execFileSync('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' }); } catch {} else p.kill();
    await new Promise(r => setTimeout(r, 500)); try { fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 }); } catch {}
  } };
}
