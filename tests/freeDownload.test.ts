/**
 * עמוד ההורדה הסודי של המהדורה החינמית (server/free-download.mjs) וההסכמה בינו
 * לבין nginx.conf, ה-Dockerfile ותנאי השימוש שהתוכנה מציגה.
 *
 * מה שחשוב כאן: אין עמוד הורדה ציבורי, המתקין יוצא רק אחרי אישור התנאים או
 * לעדכון של התוכנה, וקוד הקישור עצמו לא נמצא בריפו.
 */

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  COOKIE,
  DEFAULT_PORT,
  GUIDE_NAME,
  INSTALLER_PATH,
  hashToken,
  loadLinks,
  newToken,
  parseTerms,
  renderPage,
  startFreeDownload,
  // @ts-expect-error — שרת ב-JS, בלי הצהרות טיפוסים
} from '../server/free-download.mjs';

// CRLF on a Windows checkout (autocrlf) would break the multi-line expectations below.
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const TERMS = parseTerms(JSON.parse(read('electron/freeTerms.json')));

let close: (() => Promise<void>) | null = null;
afterEach(async () => {
  await close?.();
  close = null;
});

async function start(links: string[], guide: string | null = null) {
  const handle = startFreeDownload({ port: 0, links, terms: TERMS, version: () => '1.0.3', quiet: true, guide });
  close = handle.close;
  const address = (await handle.ready) as { port: number };
  return `http://127.0.0.1:${address.port}`;
}

describe('free download page', () => {
  it('serves the page only for a known link', async () => {
    const token = newToken();
    const base = await start([hashToken(token)]);
    const ok = await fetch(`${base}/free/${token}`);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('x-robots-tag')).toContain('noindex');
    const html = await ok.text();
    for (const item of TERMS.items) expect(html).toContain(item.replace(/"/g, '&quot;'));
    expect(html).toContain('גרסה 1.0.3');
    expect(html).toContain(`action="/free/${token}/accept"`);
    expect((await fetch(`${base}/free/${newToken()}`)).status).toBe(404);
    expect((await fetch(`${base}/free/short`)).status).toBe(404);
    expect((await fetch(`${base}/free/`)).status).toBe(404);
  });

  it('opens the installer only after the terms are accepted', async () => {
    const token = newToken();
    const base = await start([hashToken(token)]);
    const check = (headers: Record<string, string> = {}) =>
      fetch(`${base}/check`, { headers }).then((r) => r.status);
    expect(await check()).toBe(403);
    expect(await check({ 'user-agent': 'Mozilla/5.0 Chrome/120' })).toBe(403);

    const post = (body: string) =>
      fetch(`${base}/free/${token}/accept`, {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        redirect: 'manual',
      });
    const refused = await post(`terms=${TERMS.version}`);
    expect(refused.status).toBe(303);
    expect(refused.headers.get('location')).toBe(`/free/${token}?need=1`);
    expect(refused.headers.get('set-cookie')).toBeNull();
    expect((await post(`agree=yes&terms=old`)).headers.get('set-cookie')).toBeNull();

    const accepted = await post(`agree=yes&terms=${encodeURIComponent(TERMS.version)}`);
    expect(accepted.status).toBe(303);
    expect(accepted.headers.get('location')).toBe(INSTALLER_PATH);
    const cookie = accepted.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${COOKIE}=`);
    expect(cookie).toContain('HttpOnly');
    expect(await check({ cookie: cookie.split(';')[0] ?? '' })).toBe(204);
    expect(await check({ cookie: `${COOKIE}=v1.9999999999999.forged` })).toBe(403);
  });

  it('lets the installed program update itself', async () => {
    const base = await start([]);
    const status = (ua: string) => fetch(`${base}/check`, { headers: { 'user-agent': ua } }).then((r) => r.status);
    expect(await status('electron-builder')).toBe(204);
    expect(await status('Mozilla/5.0 Electron/33.2.0')).toBe(204);
  });

  it('serves the operator guide only with a known link', async () => {
    const token = newToken();
    const guide = fileURLToPath(new URL('../server/free-guide.pdf', import.meta.url));
    const base = await start([hashToken(token)], guide);
    expect(await fetch(`${base}/free/${token}`).then((r) => r.text())).toContain(`href="/free/${token}/guide.pdf"`);
    const pdf = await fetch(`${base}/free/${token}/guide.pdf`);
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toContain(`filename*=UTF-8''${encodeURIComponent(GUIDE_NAME)}`);
    const bytes = new Uint8Array(await pdf.arrayBuffer());
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-');
    expect(bytes.length).toBe(readFileSync(guide).length);
    expect((await fetch(`${base}/free/${newToken()}/guide.pdf`)).status).toBe(404);
  });

  it('hides the guide link when the file is missing', async () => {
    const token = newToken();
    const base = await start([hashToken(token)], '/nonexistent/guide.pdf');
    expect(await fetch(`${base}/free/${token}`).then((r) => r.text())).not.toContain('guide.pdf');
    expect((await fetch(`${base}/free/${token}/guide.pdf`)).status).toBe(404);
  });

  it('escapes the terms', () => {
    const html = renderPage({ token: 'x', terms: { version: '1', title: '<b>', items: ['a<script>'] }, version: null, need: true });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('free download wiring', () => {
  it('keeps the link codes out of the repo', () => {
    const raw = JSON.parse(read('server/free-download.json'));
    expect(loadLinks(new URL('../server/free-download.json', import.meta.url))).toHaveLength(raw.links.length);
    expect(raw.links.length).toBeGreaterThan(0);
    for (const link of raw.links) expect(Object.keys(link).sort()).toEqual(['createdAt', 'hash', 'label']);
  });

  it('has no public download page', () => {
    expect(existsSync(new URL('../public/download/free.html', import.meta.url))).toBe(false);
    expect(existsSync(new URL('../public/download/free-locked.html', import.meta.url))).toBe(true);
  });

  it('nginx gates every free installer and proxies the page', () => {
    const conf = read('nginx.conf');
    expect(conf).toContain('location ~ ^/desktop-free/[^/]+\\.exe$ {');
    expect(conf).toContain('auth_request /_free_gate;');
    expect(conf).toContain(`proxy_pass http://127.0.0.1:${DEFAULT_PORT}/check;`);
    expect(conf).toContain(`location /free/ {\n    proxy_pass http://127.0.0.1:${DEFAULT_PORT};`);
    const docker = read('Dockerfile');
    expect(docker).toContain('COPY server/free-download.mjs server/free-download.json server/free-guide.pdf /app/server/');
    // המדריך לא נכנס ל-public/: משם הוא היה פתוח לכולם ונארז גם לתוך התוכנה.
    expect(existsSync(new URL('../public/free-guide.pdf', import.meta.url))).toBe(false);
    expect(docker).toContain('COPY electron/freeTerms.json /app/electron/');
    expect(read('docker-entrypoint.sh')).toContain('node /app/server/free-download.mjs');
  });

  it('terms have a version and items', () => {
    expect(TERMS.version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(TERMS.items.length).toBeGreaterThan(3);
  });
});
