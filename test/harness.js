/** Test harness: runs `wrangler dev --local` on a free port with a throwaway D1/DO state. */
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';

function portFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

async function freePort(start = 8799) {
  for (let p = start; p < start + 200; p++) {
    // wrangler may bind either stack, so require both to be free.
    if ((await portFree(p)) && (await new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.listen(p, '::1', () => s.close(() => r(true))); }).catch(() => true))) return p;
  }
  throw new Error('no free port');
}

export async function startServer() {
  const port = await freePort(8799 + Math.floor(Math.random() * 50));
  // Remove state left behind by earlier, interrupted runs.
  for (const name of fs.readdirSync(ROOT)) {
    if (name.startsWith('.wrangler-test')) {
      try { fs.rmSync(path.join(ROOT, name), { recursive: true, force: true }); } catch { /* still in use */ }
    }
  }
  const dir = path.join(ROOT, `.wrangler-test-${crypto.randomBytes(4).toString('hex')}`);
  fs.mkdirSync(dir, { recursive: true });

  const mig = spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', dir], {
    cwd: ROOT, shell: WIN, encoding: 'utf8', timeout: 120000,
  });
  if (mig.status !== 0) throw new Error(`migrations failed:\n${mig.stdout}\n${mig.stderr}`);

  const args = [
    'wrangler', 'dev', '--local', '--port', String(port), '--persist-to', dir,
    '--var', 'MAIL_ENABLED:false', '--var', 'DEV_MODE:true', '--var', 'NOTIFY_DELAY_MS:300', '--var', 'FEED_WAIT_MS:600', '--var', 'OWNER_EMAIL:owner@example.org',
  ];
  const child = spawn('npx', args, { cwd: ROOT, shell: WIN, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  let exited = false;
  child.on('exit', () => { exited = true; });

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 120000;
  for (;;) {
    if (exited) throw new Error(`wrangler exited early:\n${log}`);
    if (Date.now() > deadline) throw new Error(`wrangler did not start:\n${log}`);
    try {
      const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) break;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }

  async function stop() {
    if (!exited) {
      if (WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      else { try { process.kill(-child.pid); } catch { child.kill('SIGKILL'); } }
      await new Promise((r) => setTimeout(r, 1000));
    }
    for (let i = 0; i < 10; i++) {
      try { fs.rmSync(dir, { recursive: true, force: true }); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
    }
  }
  return { base, port, dir, stop, log: () => log };
}

let ipCounter = 1;
export const nextIp = () => `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;

/** A browser-like client: keeps cookies, sends the CSRF header, a stable client IP. */
export class Client {
  constructor(base, ip = nextIp()) {
    this.base = base;
    this.ip = ip;
    this.cookies = new Map();
  }

  async raw(method, url, body, { headers = {}, csrf = true, redirect = 'follow', signal } = {}) {
    const h = { 'CF-Connecting-IP': this.ip, ...headers };
    if (csrf) h['X-Requested-With'] = 'XMLHttpRequest';
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(this.base + url, {
      method, headers: h, redirect, signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [pair] = sc.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i).trim();
      const val = pair.slice(i + 1).trim();
      if (/max-age=0/i.test(sc) || val === '') this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
    return res;
  }

  /** @returns {Promise<{status:number, body:any, res:Response}>} */
  async call(method, url, body, opts) {
    const res = await this.raw(method, url, body, opts);
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = text; }
    return { status: res.status, body: parsed, res };
  }

  get = (url, opts) => this.call('GET', url, undefined, opts);
  post = (url, body = {}, opts) => this.call('POST', url, body, opts);
  patch = (url, body = {}, opts) => this.call('PATCH', url, body, opts);
  put = (url, body = {}, opts) => this.call('PUT', url, body, opts);
  del = (url, body, opts) => this.call('DELETE', url, body, opts);
}

/** 1x1 transparent PNG. */
export const PNG_1x1 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
