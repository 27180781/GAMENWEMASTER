/**
 * השמות מ«שמות וקבוצות» עוברים עם «ייצוא המשחק לקובץ» (src/app/rosterTransfer.ts):
 * הייצוא כותב את הרשימה ואת מה שממנו היא נבנתה, ופתיחת הקובץ במחשב אחר מחזירה
 * אותן. במחשב שכבר יש בו רשימה אחרת למשחק הזה לא דורסים בלי לשאול, ורשימה של
 * משחק אחר לעולם לא נכנסת.
 */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  loadRoster,
  loadRosterSource,
  saveRoster,
  saveRosterSource,
  type RosterData,
} from '../src/app/roster.ts';
import {
  ROSTER_FILE_NAME,
  applyRosterTransfer,
  parseRosterTransfer,
  rosterConflictText,
  rosterExportLine,
  rosterExportText,
  rosterHasContent,
  rosterImportPlan,
  rosterNameCount,
  sameRoster,
} from '../src/app/rosterTransfer.ts';
import { loadGameFromZip } from '../src/app/zipLoader.ts';
import { fourAnswers, rawGame, rawSlide } from './helpers.ts';

const require = createRequire(import.meta.url);
const { ROSTER_ENTRY } = require('../electron/gameZip.cjs') as { ROSTER_ENTRY: string };
const { copyZipWithFile } = require('../electron/zipAppend.cjs') as {
  copyZipWithFile: (src: string, dest: string, name: string, data: Buffer | string) => Promise<boolean>;
};

const FAMILY: RosterData = {
  players: [
    { id: '101', name: 'אבא' },
    { id: '102', name: 'אמא' },
    { id: '103', name: '' },
  ],
  categories: [{ id: 'c1', name: 'קבוצות', groups: [{ id: 'g1', name: 'הכחולים' }] }],
  memberships: { '101': { c1: 'g1' } },
  pendingNames: [{ name: 'סבתא', group: 'הכחולים', category: 'קבוצות' }],
};

let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('rosterExportText / parseRosterTransfer', () => {
  it('הרשימה וממה שהיא נבנתה עוברות כמו שהן', () => {
    saveRoster('game-1', FAMILY);
    saveRosterSource('game-1', { fingerprint: 'abc', remoteIds: ['101'], groupNames: ['הכחולים'] });
    const text = rosterExportText('game-1');
    expect(text).not.toBeNull();

    const parsed = parseRosterTransfer(text!, 'game-1');
    expect(parsed).not.toBeNull();
    expect(sameRoster(parsed!.roster, FAMILY)).toBe(true);
    expect(parsed!.source).toEqual({ fingerprint: 'abc', remoteIds: ['101'], groupNames: ['הכחולים'] });
  });

  it('אין מה לצרף: רשימה ריקה, או משחק בלי מזהה', () => {
    expect(rosterExportText('game-1')).toBeNull();
    saveRoster('', FAMILY); // משחקים בלי מזהה חולקים רשימה אחת
    expect(rosterExportText('')).toBeNull();
    expect(rosterExportText('   ')).toBeNull();
  });

  it('לא נקרא: משחק אחר, גרסה אחרת, קובץ פגום או רשימה ריקה', () => {
    saveRoster('game-1', FAMILY);
    const text = rosterExportText('game-1')!;
    expect(parseRosterTransfer(text, 'game-2')).toBeNull();
    expect(parseRosterTransfer(text, '')).toBeNull();
    expect(parseRosterTransfer('{לא json', 'game-1')).toBeNull();
    const obj = JSON.parse(text) as Record<string, unknown>;
    expect(parseRosterTransfer(JSON.stringify({ ...obj, version: 2 }), 'game-1')).toBeNull();
    expect(parseRosterTransfer(JSON.stringify({ ...obj, kind: 'other' }), 'game-1')).toBeNull();
    expect(
      parseRosterTransfer(JSON.stringify({ ...obj, roster: { players: [], pendingNames: [] } }), 'game-1'),
    ).toBeNull();
  });

  it('בלי מקור (או מקור פגום) הרשימה בכל זאת נקראת', () => {
    saveRoster('game-1', FAMILY);
    const obj = JSON.parse(rosterExportText('game-1')!) as Record<string, unknown>;
    expect(obj.source).toBeNull();
    expect(parseRosterTransfer(JSON.stringify(obj), 'game-1')?.source).toBeNull();
    expect(parseRosterTransfer(JSON.stringify({ ...obj, source: 'x' }), 'game-1')?.source).toBeNull();
  });
});

describe('rosterImportPlan', () => {
  const EMPTY: RosterData = { players: [], categories: [], memberships: {}, pendingNames: [] };

  it('במחשב בלי רשימה למשחק: נכנסת כמו שהיא', () => {
    expect(rosterImportPlan(EMPTY, FAMILY)).toBe('apply');
  });

  it('אותה רשימה (גם בסדר מפתחות אחר): כלום', () => {
    const reordered = JSON.parse(
      JSON.stringify({ pendingNames: FAMILY.pendingNames, memberships: FAMILY.memberships, categories: FAMILY.categories, players: FAMILY.players }),
    ) as RosterData;
    expect(rosterImportPlan(FAMILY, reordered)).toBe('none');
  });

  it('רשימה אחרת במחשב: שואלים', () => {
    const local: RosterData = { ...EMPTY, players: [{ id: '7', name: 'דוד' }] };
    expect(rosterImportPlan(local, FAMILY)).toBe('ask');
  });

  it('קבוצות בלי שמות הן גם רשימה', () => {
    const groupsOnly: RosterData = { ...EMPTY, categories: FAMILY.categories };
    expect(rosterHasContent(groupsOnly)).toBe(true);
    expect(rosterHasContent({ ...EMPTY, categories: [{ id: 'c', name: 'קבוצות', groups: [] }] })).toBe(false);
  });
});

describe('applyRosterTransfer', () => {
  it('מחליף את הרשימה ואת המקור, ומקור ישן לא נשאר', () => {
    saveRoster('game-1', { players: [{ id: '9', name: 'ישן' }], categories: [], memberships: {}, pendingNames: [] });
    saveRosterSource('game-1', { fingerprint: 'old', remoteIds: ['9'], groupNames: ['ישנה'] });

    applyRosterTransfer('game-1', { roster: FAMILY, source: null });
    expect(sameRoster(loadRoster('game-1'), FAMILY)).toBe(true);
    expect(loadRosterSource('game-1')).toBeNull();

    applyRosterTransfer('game-1', { roster: FAMILY, source: { fingerprint: 'new', remoteIds: ['101'] } });
    expect(loadRosterSource('game-1')).toEqual({ fingerprint: 'new', remoteIds: ['101'] });
  });
});

describe('הנוסחים', () => {
  it('ספירת השמות: משתתפים עם שם ושמות בתור', () => {
    expect(rosterNameCount(FAMILY)).toBe(3);
  });

  it('שם אחד, כמה שמות, ובלי שמות', () => {
    const one: RosterData = { players: [{ id: '1', name: 'דוד' }], categories: [], memberships: {}, pendingNames: [] };
    const none: RosterData = { ...one, players: [{ id: '1', name: '' }] };
    expect(rosterExportLine(FAMILY)).toBe('גם 3 השמות מ«שמות וקבוצות» נשמרו בקובץ.');
    expect(rosterExportLine(one)).toBe('גם השם מ«שמות וקבוצות» נשמר בקובץ.');
    expect(rosterExportLine(none)).toBe('גם הקבוצות מ«שמות וקבוצות» נשמרו בקובץ.');
    expect(rosterConflictText(one, FAMILY)).toContain('(3 שמות)');
    expect(rosterConflictText(one, FAMILY)).toContain('(שם אחד)');
    expect(rosterConflictText(none, FAMILY)).toContain('(בלי שמות)');
  });
});

describe('בתוך החבילה', () => {
  it('אותו שם קובץ בייצוא (main) ובפתיחה (renderer)', () => {
    expect(ROSTER_FILE_NAME).toBe(ROSTER_ENTRY);
  });

  it('loadGameFromZip מחזירה את קובץ השמות, ולא מבלבלת אותו עם קובץ המשחק', async () => {
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock');
    globalThis.URL.revokeObjectURL = vi.fn();
    const game = rawGame([rawSlide({ id: 1, type: 'trivia', answers: fourAnswers(1), scoreForQue: 3 })]);
    const zip = new JSZip();
    zip.file('data.json', JSON.stringify(game));
    zip.file(ROSTER_FILE_NAME, '{"kind":"trivia-roster"}');
    const res = await loadGameFromZip(await zip.generateAsync({ type: 'uint8array' }));
    expect(res.rosterJson).toBe('{"kind":"trivia-roster"}');
    expect(res.game.questions.length).toBe(1);

    const plain = new JSZip();
    plain.file('data.json', JSON.stringify(game));
    expect((await loadGameFromZip(await plain.generateAsync({ type: 'uint8array' }))).rosterJson).toBeUndefined();
  });
});

describe('מחשב אחד לשני', () => {
  it('שמות שהוקלדו בתוכנה עוברים בקובץ ונכנסים במחשב השני', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'roster-move-'));
    try {
      globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock');
      globalThis.URL.revokeObjectURL = vi.fn();
      const game = { ...rawGame([rawSlide({ id: 1, type: 'trivia', answers: fourAnswers(1), scoreForQue: 3 })]), id: 'free-77' };
      const zip = new JSZip();
      zip.file('data.json', JSON.stringify(game));
      const src = join(dir, 'library.zip');
      writeFileSync(src, await zip.generateAsync({ type: 'nodebuffer' }));

      // מחשב א׳: השמות הוקלדו ב«שמות וקבוצות», והמשחק מיוצא.
      saveRoster('free-77', FAMILY);
      const text = rosterExportText('free-77');
      const exported = join(dir, 'export.zip');
      expect(await copyZipWithFile(src, exported, ROSTER_ENTRY, text!)).toBe(true);

      // מחשב ב׳: אין בו כלום, והקובץ נפתח.
      store.clear();
      const res = await loadGameFromZip(new Uint8Array(readFileSync(exported)));
      expect(res.game.id).toBe('free-77');
      const incoming = parseRosterTransfer(res.rosterJson!, res.game.id);
      expect(incoming).not.toBeNull();
      expect(rosterImportPlan(loadRoster('free-77'), incoming!.roster)).toBe('apply');
      applyRosterTransfer('free-77', incoming!);
      expect(sameRoster(loadRoster('free-77'), FAMILY)).toBe(true);
      expect(rosterNameCount(loadRoster('free-77'))).toBe(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
