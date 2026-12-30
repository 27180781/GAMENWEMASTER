/**
 * «ייצוא המשחק לקובץ» מצרף לחבילה את השמות מ«שמות וקבוצות» (electron/zipAppend.cjs):
 * החבילה מועתקת בזרימה, הקובץ החדש נכתב אחרי הנתונים, והספרייה המרכזית נכתבת
 * מחדש. כאן נבדק שכל קובץ שהיה בחבילה נשאר כמו שהוא (גם וידאו גדול, גם DEFLATE
 * וגם חבילה עם data descriptor), שייצוא חוזר מחליף את הקובץ ולא מוסיף עוד אחד,
 * ושחבילה במבנה שלא נתמך נשארת בלי שינוי.
 */

import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { copyZipWithFile, exportZipWithFile } = require('../electron/zipAppend.cjs') as {
  copyZipWithFile: (src: string, dest: string, name: string, data: Buffer | string) => Promise<boolean>;
  exportZipWithFile: (src: string, dest: string, name: string, data: Buffer | string) => Promise<boolean>;
};
const { readZipDirectory, readZipEntry } = require('../electron/zipRead.cjs') as {
  readZipDirectory: (file: string) => { name: string }[] | null;
  readZipEntry: (file: string, entry: { name: string }) => Buffer | null;
};
const { writeStoreZip } = require('../electron/zipStore.cjs') as {
  writeStoreZip: (out: string, entries: { path: string; file?: string; data?: Buffer | string }[]) => Promise<number>;
};
const { hasZipEndRecord } = require('../electron/zipIntegrity.cjs') as {
  hasZipEndRecord: (tail: Buffer, size: number) => boolean;
};
const { ROSTER_ENTRY, findGameEntryName } = require('../electron/gameZip.cjs') as {
  ROSTER_ENTRY: string;
  findGameEntryName: (names: string[]) => string | null;
};

const VIDEO = Buffer.alloc(300_000);
for (let i = 0; i < VIDEO.length; i += 1) VIDEO[i] = (i * 31 + 7) & 0xff;
const GAME = JSON.stringify({ name: 'משחק המשפחה', questions: [] });
const ROSTER = JSON.stringify({ kind: 'trivia-roster', version: 1, gameId: 'g1', roster: { players: [] } });

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'zipappend-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** חבילה כמו שהעורך שומר (JSZip, DEFLATE לטקסט ו-STORE לווידאו), עם הערה. */
async function jszipPackage(withComment = false): Promise<string> {
  const zip = new JSZip();
  zip.file('data.json', GAME, { compression: 'DEFLATE' });
  zip.file('Assets/intro.mp4', VIDEO, { compression: 'STORE' });
  zip.file('Assets/נושא.png', Buffer.from([1, 2, 3, 4]), { compression: 'DEFLATE' });
  const out = join(dir, 'game.zip');
  writeFileSync(
    out,
    await zip.generateAsync({ type: 'nodebuffer', ...(withComment ? { comment: 'הערה של החבילה' } : {}) }),
  );
  return out;
}

async function entriesOf(file: string): Promise<Map<string, Buffer>> {
  const zip = await JSZip.loadAsync(readFileSync(file));
  const out = new Map<string, Buffer>();
  for (const f of Object.values(zip.files)) if (!f.dir) out.set(f.name, await f.async('nodebuffer'));
  return out;
}

function endRecordOk(file: string): boolean {
  const bytes = readFileSync(file);
  return hasZipEndRecord(bytes.subarray(Math.max(0, bytes.length - 65_557)), bytes.length);
}

describe('copyZipWithFile', () => {
  it('מוסיף את הקובץ, וכל מה שהיה בחבילה נשאר כמו שהוא', async () => {
    const src = await jszipPackage();
    const dest = join(dir, 'out.zip');
    expect(await copyZipWithFile(src, dest, ROSTER_ENTRY, ROSTER)).toBe(true);

    const files = await entriesOf(dest);
    expect([...files.keys()].sort()).toEqual(['Assets/intro.mp4', 'Assets/נושא.png', 'data.json', ROSTER_ENTRY].sort());
    expect(files.get('data.json')?.toString('utf8')).toBe(GAME);
    expect(files.get('Assets/intro.mp4')?.equals(VIDEO)).toBe(true);
    expect(files.get(ROSTER_ENTRY)?.toString('utf8')).toBe(ROSTER);
    // המקור לא השתנה.
    expect((await entriesOf(src)).has(ROSTER_ENTRY)).toBe(false);
    // גם הקורא בזרימה של התוכנה ובדיקת השלמות מכירים את החבילה החדשה.
    const listed = readZipDirectory(dest);
    expect(listed?.map((e) => e.name)).toContain(ROSTER_ENTRY);
    const entry = listed?.find((e) => e.name === ROSTER_ENTRY);
    expect(entry !== undefined && readZipEntry(dest, entry)?.toString('utf8')).toBe(ROSTER);
    expect(endRecordOk(dest)).toBe(true);
    // ובחירת קובץ המשחק לא מתבלבלת בו.
    expect(findGameEntryName([...files.keys()])).toBe('data.json');
  });

  it('ייצוא חוזר מחליף את הקובץ (גם בשם עם אותיות גדולות) ולא מוסיף עוד אחד', async () => {
    const zip = new JSZip();
    zip.file('data.json', GAME);
    zip.file('Trivia-Roster.JSON', '{"old":true}');
    const src = join(dir, 'game.zip');
    writeFileSync(src, await zip.generateAsync({ type: 'nodebuffer' }));

    const once = join(dir, 'once.zip');
    const twice = join(dir, 'twice.zip');
    expect(await copyZipWithFile(src, once, ROSTER_ENTRY, '{"n":1}')).toBe(true);
    expect(await copyZipWithFile(once, twice, ROSTER_ENTRY, '{"n":2}')).toBe(true);

    const files = await entriesOf(twice);
    expect([...files.keys()].sort()).toEqual(['data.json', ROSTER_ENTRY].sort());
    expect(files.get(ROSTER_ENTRY)?.toString('utf8')).toBe('{"n":2}');
    expect(endRecordOk(twice)).toBe(true);
  });

  it('חבילה עם data descriptor (כמו שהמחשב אורז) ועם הערה', async () => {
    const store = join(dir, 'store.zip');
    const video = join(dir, 'v.mp4');
    writeFileSync(video, VIDEO);
    await writeStoreZip(store, [
      { path: 'data.json', data: GAME },
      { path: 'Assets/v.mp4', file: video },
    ]);
    const dest = join(dir, 'out.zip');
    expect(await copyZipWithFile(store, dest, ROSTER_ENTRY, ROSTER)).toBe(true);
    const files = await entriesOf(dest);
    expect(files.get('Assets/v.mp4')?.equals(VIDEO)).toBe(true);
    expect(files.get(ROSTER_ENTRY)?.toString('utf8')).toBe(ROSTER);

    const commented = await jszipPackage(true);
    const dest2 = join(dir, 'out2.zip');
    expect(await copyZipWithFile(commented, dest2, ROSTER_ENTRY, ROSTER)).toBe(true);
    expect((await entriesOf(dest2)).get(ROSTER_ENTRY)?.toString('utf8')).toBe(ROSTER);
    expect(endRecordOk(dest2)).toBe(true);
  });

  it('קובץ שאינו ZIP, או חבילה שנקטעה: false, ושום דבר לא נכתב', async () => {
    const notZip = join(dir, 'x.zip');
    writeFileSync(notZip, 'זה לא zip');
    const dest = join(dir, 'out.zip');
    expect(await copyZipWithFile(notZip, dest, ROSTER_ENTRY, ROSTER)).toBe(false);
    expect(existsSync(dest)).toBe(false);

    const cut = join(dir, 'cut.zip');
    const full = readFileSync(await jszipPackage());
    writeFileSync(cut, full.subarray(0, full.length - 10));
    expect(await copyZipWithFile(cut, dest, ROSTER_ENTRY, ROSTER)).toBe(false);
    expect(existsSync(dest)).toBe(false);
    expect(await copyZipWithFile(join(dir, 'missing.zip'), dest, ROSTER_ENTRY, ROSTER)).toBe(false);
  });
});

describe('exportZipWithFile', () => {
  it('מחליף קובץ קיים בשם שבחרו, ולא משאיר קובץ זמני', async () => {
    const src = await jszipPackage();
    const dest = join(dir, 'משחק לייצוא.zip');
    writeFileSync(dest, 'ייצוא קודם');
    expect(await exportZipWithFile(src, dest, ROSTER_ENTRY, ROSTER)).toBe(true);
    const files = await entriesOf(dest);
    expect(files.get(ROSTER_ENTRY)?.toString('utf8')).toBe(ROSTER);
    expect(files.get('Assets/intro.mp4')?.equals(VIDEO)).toBe(true);
    expect(existsSync(`${dest}.part`)).toBe(false);
    expect(readdirSync(dir).sort()).toEqual(['game.zip', 'משחק לייצוא.zip'].sort());
  });

  it('קובץ קיים לקריאה בלבד מוחלף גם הוא', async () => {
    const src = await jszipPackage();
    const dest = join(dir, 'out.zip');
    writeFileSync(dest, 'ייצוא קודם');
    chmodSync(dest, 0o444);
    expect(await exportZipWithFile(src, dest, ROSTER_ENTRY, ROSTER)).toBe(true);
    expect((await entriesOf(dest)).get(ROSTER_ENTRY)?.toString('utf8')).toBe(ROSTER);
    expect(existsSync(`${dest}.part`)).toBe(false);
  });

  it('מבנה שלא נתמך: false, והקובץ הקיים נשאר כמו שהוא', async () => {
    const notZip = join(dir, 'x.zip');
    writeFileSync(notZip, 'זה לא zip');
    const dest = join(dir, 'out.zip');
    writeFileSync(dest, 'ייצוא קודם');
    expect(await exportZipWithFile(notZip, dest, ROSTER_ENTRY, ROSTER)).toBe(false);
    expect(readFileSync(dest, 'utf8')).toBe('ייצוא קודם');
    expect(existsSync(`${dest}.part`)).toBe(false);
  });
});

describe('findGameEntryName', () => {
  it('קובץ השמות אינו קובץ המשחק, גם כשאין data.json', () => {
    expect(findGameEntryName([ROSTER_ENTRY, 'game-file.json'])).toBe('game-file.json');
    expect(findGameEntryName([ROSTER_ENTRY])).toBeNull();
  });
});
