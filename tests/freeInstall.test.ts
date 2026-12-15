/**
 * המהדורה החינמית מול המערכת (electron/freeInstall.cjs): המייל, מה נשלח,
 * וההשבתה — פתוחה תמיד, ננעלת רק בתשובה מוצלחת שאומרת זאת במפורש.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
type Post = (body: Record<string, unknown>) => Promise<{ status: number; body: unknown }>;
type Result = { state: string; device: { id: string; blocked: boolean }; pollSeconds?: number; blockChanged?: boolean };
const free = require('../electron/freeInstall.cjs') as {
  cleanEmail: (v: unknown) => string | null;
  TERMS_VERSION: string;
  readEmail: (userData: string) => string | null;
  readInstall: (userData: string) => { email: string | null; termsAcceptedAt: number | null };
  saveEmail: (userData: string, v: unknown, termsVersion: unknown, now?: number) => string | null;
  checkinFree: (deps: { userData: string; post: Post; appVersion: string; hostname: string; platform: string }) => Promise<Result>;
};

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'free-install-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const deps = (post: Post) => ({ userData: dir, post, appVersion: '1.0.5', hostname: 'PC', platform: 'win32' });

describe('freeInstall', () => {
  it('validates and normalises the email', () => {
    expect(free.cleanEmail('  Dana@Example.co.il ')).toBe('dana@example.co.il');
    expect(free.cleanEmail('dana')).toBeNull();
    expect(free.cleanEmail('a b@c.d')).toBeNull();
    expect(free.saveEmail(dir, 'bad', free.TERMS_VERSION)).toBeNull();
    expect(free.readEmail(dir)).toBeNull();
    expect(free.saveEmail(dir, 'X@Y.com', free.TERMS_VERSION)).toBe('x@y.com');
    expect(free.readEmail(dir)).toBe('x@y.com');
  });

  it('needs the current terms accepted with the email', async () => {
    expect(free.saveEmail(dir, 'op@x.com', 'old')).toBeNull();
    expect(free.saveEmail(dir, 'op@x.com', undefined)).toBeNull();
    expect(free.readEmail(dir)).toBeNull();
    // מייל שנשמר לפני התנאים (או עם גרסה ישנה): המסך חוזר, עם המייל ממולא.
    writeFileSync(join(dir, 'free-install.json'), JSON.stringify({ email: 'op@x.com', savedAt: 1 }));
    expect(free.readEmail(dir)).toBeNull();
    expect(free.readInstall(dir)).toEqual({ email: 'op@x.com', termsAcceptedAt: null });
    let calls = 0;
    const res = await free.checkinFree(deps(async () => {
      calls += 1;
      return { status: 200, body: { ok: true } };
    }));
    expect(res.state).toBe('off');
    expect(calls).toBe(0);
    expect(free.saveEmail(dir, 'op@x.com', free.TERMS_VERSION, 1234)).toBe('op@x.com');
    expect(free.readInstall(dir)).toEqual({ email: 'op@x.com', termsAcceptedAt: 1234 });
  });

  it('sends nothing until an email is saved', async () => {
    let calls = 0;
    const res = await free.checkinFree(deps(async () => {
      calls += 1;
      return { status: 200, body: { ok: true } };
    }));
    expect(res.state).toBe('off');
    expect(calls).toBe(0);
  });

  it('sends id, secret, email and versions; locks only on an explicit blocked answer', async () => {
    free.saveEmail(dir, 'op@x.com', free.TERMS_VERSION, Date.UTC(2026, 11, 15));
    let sent: Record<string, unknown> = {};
    const ok = await free.checkinFree(deps(async (b) => {
      sent = b;
      return { status: 200, body: { ok: true, installId: b.installId, blocked: true, pollSeconds: 60 } };
    }));
    expect(sent).toMatchObject({
      email: 'op@x.com',
      appVersion: '1.0.5',
      hostname: 'PC',
      blocked: false,
      termsVersion: free.TERMS_VERSION,
      termsAcceptedAt: '2026-12-15T00:00:00.000Z',
    });
    expect(String(sent.secret)).toMatch(/^[0-9a-f]{64}$/);
    expect(ok.state).toBe('ok');
    expect(ok.device.blocked).toBe(true);
    expect(ok.blockChanged).toBe(true);

    // בלי רשת: נשאר נעול כפי שנשמר.
    const offline = await free.checkinFree(deps(async () => {
      throw new Error('no network');
    }));
    expect(offline.state).toBe('offline');
    expect(offline.device.blocked).toBe(true);

    // שרת שבור: לא פותח ולא נועל.
    const broken = await free.checkinFree(deps(async () => ({ status: 500, body: null })));
    expect(broken.state).toBe('error');
    expect(broken.device.blocked).toBe(true);

    // תשובה מוצלחת בלי השבתה: נפתח.
    const open = await free.checkinFree(deps(async (b) => ({ status: 200, body: { ok: true, installId: b.installId } })));
    expect(open.device.blocked).toBe(false);
  });

  it('ignores a blocked answer for another id', async () => {
    free.saveEmail(dir, 'op@x.com', free.TERMS_VERSION, Date.UTC(2026, 11, 15));
    const res = await free.checkinFree(deps(async () => ({ status: 200, body: { ok: true, installId: '12345678', blocked: true } })));
    expect(res.device.blocked).toBe(false);
  });

  it('draws a new id once on 409', async () => {
    free.saveEmail(dir, 'op@x.com', free.TERMS_VERSION, Date.UTC(2026, 11, 15));
    const ids: unknown[] = [];
    const res = await free.checkinFree(deps(async (b) => {
      ids.push(b.installId);
      return ids.length === 1 ? { status: 409, body: null } : { status: 200, body: { ok: true, installId: b.installId } };
    }));
    expect(res.state).toBe('ok');
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
  });
});
