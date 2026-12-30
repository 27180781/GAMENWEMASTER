/**
 * הורדה של קובצי ההתקנה ישר לדיסק (downloadToFile ב-tools/fetch-desktop-assets.mjs).
 *
 * עד 2026-12-30 כל EXE (~110MB) נקרא כולו לזיכרון, ובנייה של CapRover יחד עם
 * שני הרענונים שבמכולה מילאו את הזיכרון של השרת. כאן נועלים שהקובץ נכתב לדיסק
 * עם אותו sha512, שקובץ חלקי לא נשאר אחרי כישלון, ושחסר אופציונלי הוא null.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error — כלי בנייה ב-JS, בלי הצהרות טיפוסים
import { downloadOptionalToFile, downloadToFile } from '../tools/fetch-desktop-assets.mjs';

const dir = () => mkdtempSync(join(tmpdir(), 'dl-'));
const body = Buffer.alloc(3 * 1024 * 1024 + 17, 7);
const sha = createHash('sha512').update(body).digest('base64');

/** תשובה שנשברת באמצע הזרם — כמו חיבור שנפל. */
function brokenResponse() {
  let sent = false;
  const stream = new ReadableStream({
    pull(controller) {
      if (!sent) {
        sent = true;
        controller.enqueue(new Uint8Array(1024));
      } else {
        controller.error(new Error('reset'));
      }
    },
  });
  return new Response(stream, { status: 200 });
}

describe('downloadToFile', () => {
  it('★ כותב לדיסק ומחזיר גודל ו-sha512 כמו של הקובץ', async () => {
    const path = join(dir(), 'a.exe');
    const source = { label: 'test', request: async () => new Response(body, { status: 200 }) };
    const got = await downloadToFile(source, 'a.exe', path, 1, 0);
    expect(got).toEqual({ size: body.length, sha512: sha });
    expect(readFileSync(path).equals(body)).toBe(true);
  });

  it('זרם שנשבר: מנסה שוב, והקובץ הסופי שלם', async () => {
    const path = join(dir(), 'b.exe');
    let n = 0;
    const source = {
      label: 'test',
      request: async () => (n++ === 0 ? brokenResponse() : new Response(body, { status: 200 })),
    };
    const got = await downloadToFile(source, 'b.exe', path, 3, 0);
    expect(n).toBe(2);
    expect(got.sha512).toBe(sha);
  });

  it('כישלון סופי: זורק ולא משאיר קובץ חלקי', async () => {
    const path = join(dir(), 'c.exe');
    const source = { label: 'test', request: async () => brokenResponse() };
    await expect(downloadToFile(source, 'c.exe', path, 2, 0)).rejects.toThrow('הורדה נכשלה');
    expect(existsSync(path)).toBe(false);
  });

  it('HTTP שגוי נכשל בלי ליצור קובץ', async () => {
    const path = join(dir(), 'd.exe');
    const source = { label: 'test', request: async () => new Response('x', { status: 504 }) };
    await expect(downloadToFile(source, 'd.exe', path, 1, 0)).rejects.toThrow('HTTP 504');
    expect(existsSync(path)).toBe(false);
  });
});

describe('downloadOptionalToFile', () => {
  it('404 = null בלי קובץ', async () => {
    const path = join(dir(), 'e.exe');
    const source = { label: 'test', request: async () => new Response(null, { status: 404 }) };
    expect(await downloadOptionalToFile(source, 'e.exe', path, 0)).toBeNull();
    expect(existsSync(path)).toBe(false);
  });

  it('קיים = נכתב לדיסק', async () => {
    const path = join(dir(), 'f.exe');
    const source = { label: 'test', request: async () => new Response(body, { status: 200 }) };
    expect((await downloadOptionalToFile(source, 'f.exe', path, 0))?.size).toBe(body.length);
    expect(readFileSync(path).length).toBe(body.length);
  });
});
