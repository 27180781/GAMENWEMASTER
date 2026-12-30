/**
 * משחק שנפתח מקובץ ZIP בדיסק נכנס ל«המשחקים במחשב» (בקשת נסים 2026-12-30).
 *
 * הבאג: הקובץ נשמר רק כ-last-game.zip. הוא לא הופיע ברשימה, עריכה נשמרה רק
 * שם, ופתיחת משחק אחר מחקה אותו יחד עם השינויים.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const require = createRequire(import.meta.url);
interface LibEntry {
  code: string;
  name: string;
  size: number;
  local: boolean;
  gameId: string | null;
  fromFile: boolean;
  editedAt: number;
}
const lib = require('../electron/gameLibrary.cjs') as {
  libraryZipPath: (dir: string, code: string) => string;
  lastGameZipPath: (dir: string) => string;
  currentGameZipPath: (dir: string) => string;
  currentCode: (dir: string) => string | null;
  libraryList: (dir: string) => LibEntry[];
  libraryStoreFile: (dir: string, bytes: Uint8Array, fileName: string) => string | null;
  libraryMarkEdited: (dir: string) => boolean;
  forgetCurrent: (dir: string) => void;
};
const { writeStoreZip } = require('../electron/zipStore.cjs') as {
  writeStoreZip: (out: string, entries: { path: string; data?: Buffer | string }[]) => Promise<number>;
};

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'gamelib-file-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

async function zipBytes(data: object): Promise<Buffer> {
  const out = join(dir, `src-${Math.random()}.zip`);
  await writeStoreZip(out, [{ path: 'data.json', data: JSON.stringify(data) }]);
  return readFileSync(out);
}

describe('משחק מקובץ ZIP בספרייה', () => {
  it('★ נכנס לרשימה, נבחר כנוכחי, ושורד פתיחת משחק אחר', async () => {
    const bytes = await zipBytes({ id: '11111111-1111-4111-8111-111111111111', name: 'חידון חנוכה' });
    const code = lib.libraryStoreFile(dir, bytes, 'game.zip');
    expect(code).toMatch(/^file-/);
    const entry = lib.libraryList(dir).find((g) => g.code === code);
    expect(entry).toMatchObject({ name: 'חידון חנוכה', fromFile: true, local: false, gameId: null });
    expect(lib.currentCode(dir)).toBe(code);
    expect(lib.currentGameZipPath(dir)).toBe(lib.libraryZipPath(dir, code as string));
    expect(existsSync(lib.lastGameZipPath(dir))).toBe(false);
    lib.forgetCurrent(dir); // «טען משחק אחר»
    expect(existsSync(lib.libraryZipPath(dir, code as string))).toBe(true);
    expect(lib.libraryList(dir).map((g) => g.code)).toEqual([code]);
  });

  it('אותו קובץ פעמיים = רשומה אחת; אחרי עריכה הקובץ המקורי נפתח כרשומה חדשה', async () => {
    const bytes = await zipBytes({ name: 'א' });
    const first = lib.libraryStoreFile(dir, bytes, 'a.zip');
    expect(lib.libraryStoreFile(dir, bytes, 'a.zip')).toBe(first);
    expect(lib.libraryList(dir)).toHaveLength(1);
    lib.libraryMarkEdited(dir);
    const second = lib.libraryStoreFile(dir, bytes, 'a.zip');
    expect(second).not.toBe(first);
    expect(lib.libraryList(dir)).toHaveLength(2);
  });

  it('בלי שם במשחק — שם הקובץ', async () => {
    const code = lib.libraryStoreFile(dir, await zipBytes({}), 'בר מצווה.zip');
    expect(lib.libraryList(dir).find((g) => g.code === code)?.name).toBe('בר מצווה');
  });

  it('קובץ ריק לא נשמר', () => {
    expect(lib.libraryStoreFile(dir, new Uint8Array(), 'x.zip')).toBeNull();
    expect(lib.libraryList(dir)).toHaveLength(0);
  });
});
