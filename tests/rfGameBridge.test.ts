/**
 * «הרכיב החדש במשחק» (electron/rfGameBridge.cjs): מיפוי הכפתורים לפרוטוקול של
 * הרכיב הישן, קריאת ההגדרה השמורה, בחירת ריסיבר לכל חריץ, והגשר מול מארח מזויף.
 */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Cfg = {
  enabled: boolean;
  slots: { type: number; min: number; max: number; path: string | null; sn: string | null; skip305?: boolean }[];
};
const g = require('../electron/rfGameBridge.cjs') as {
  letterToButton: (d: unknown) => number | null;
  normalizeConfig: (raw: unknown) => Cfg;
  planOpen: (
    closed: { id: string; path: string | null; sn: string | null }[],
    free: { path: string; sn: string | null }[],
  ) => { id: string; path: string; via: string }[];
  createRfGameBridge: (opts: Record<string, unknown>) => {
    start: (cfg: Cfg) => Promise<void>;
    stop: () => void;
    handleEvent: (ev: Record<string, unknown>) => void;
    isActive: () => boolean;
  };
};

describe('letterToButton', () => {
  it('A..H → 1..8; F «אצבע» מגיע כ-G = 7 כמו ברכיב הישן', () => {
    expect(g.letterToButton('A')).toBe(1);
    expect(g.letterToButton('F')).toBe(6);
    expect(g.letterToButton('G')).toBe(7);
    expect(g.letterToButton('H')).toBe(8);
  });
  it('מחוץ לפרוטוקול → null', () => {
    for (const d of ['I', 'J', '', 'AB', 'rush', 5, null]) expect(g.letterToButton(d)).toBeNull();
  });
});

describe('normalizeConfig', () => {
  it('דולק בלי חריצים = חיבור אוטומטי; כל דבר אחר כבוי', () => {
    expect(g.normalizeConfig({ enabled: true, slots: [] })).toEqual({ enabled: true, slots: [] });
    expect(g.normalizeConfig({ enabled: 'yes', slots: [] }).enabled).toBe(false);
    expect(g.normalizeConfig(null)).toEqual({ enabled: false, slots: [] });
    const c = g.normalizeConfig({ enabled: true, slots: [{ type: 3, min: 1, max: 40, path: 'p', sn: '12345678' }] });
    expect(c).toEqual({ enabled: true, slots: [{ type: 3, min: 1, max: 40, path: 'p', sn: '12345678' }] });
  });
  it('317 בלבד נשמר רק כשהוא דולק ובסוג 3', () => {
    const c = g.normalizeConfig({
      enabled: true,
      slots: [
        { type: 3, min: 1, max: 10, skip305: true },
        { type: 3, min: 11, max: 20, skip305: 'yes' },
        { type: 5, min: 21, max: 30, skip305: true },
      ],
    });
    expect(c.slots.map((x) => x.skip305)).toEqual([true, undefined, undefined]);
  });
  it('זורק חריצים לא תקינים', () => {
    const c = g.normalizeConfig({
      enabled: true,
      slots: [
        { type: 3, min: 50, max: 10 },
        { type: 3, min: 0, max: 10 },
        { type: 3, min: 1, max: 10000 },
        { type: 'x', min: 1, max: 10 },
        { type: 3, min: 1, max: 10, path: '', sn: 7 },
      ],
    });
    expect(c.slots).toEqual([{ type: 3, min: 1, max: 10, path: null, sn: null }]);
  });
});

describe('planOpen', () => {
  it('אותה כניסה קודמת ל-SN', () => {
    expect(g.planOpen([{ id: 'g1', path: 'a', sn: 'S' }], [{ path: 'b', sn: 'S' }, { path: 'a', sn: null }])).toEqual([
      { id: 'g1', path: 'a', via: 'port' },
    ]);
  });
  it('אותו SN בכניסה אחרת', () => {
    expect(g.planOpen([{ id: 'g1', path: 'a', sn: 'S' }], [{ path: 'b', sn: 'S' }, { path: 'c', sn: 'T' }])).toEqual([
      { id: 'g1', path: 'b', via: 'sn' },
    ]);
  });
  it('ניחוש: חריץ אחד, ריסיבר אחד, לא כשה-SN ידוע ושונה', () => {
    expect(g.planOpen([{ id: 'g1', path: 'a', sn: null }], [{ path: 'b', sn: null }])).toEqual([
      { id: 'g1', path: 'b', via: 'guess' },
    ]);
    expect(g.planOpen([{ id: 'g1', path: 'a', sn: 'S' }], [{ path: 'b', sn: 'T' }])).toEqual([]);
    expect(g.planOpen([{ id: 'g1', path: 'a', sn: null }], [{ path: 'b', sn: null }, { path: 'c', sn: null }])).toEqual(
      [],
    );
  });
});

function fakeHost(devices: Record<string, unknown>[]) {
  const sent: Record<string, unknown>[] = [];
  let running = false;
  return {
    sent,
    host: {
      start: async () => ((running = true), true),
      stop: () => {
        running = false;
      },
      isRunning: () => running,
      send: async (cmd: Record<string, unknown>) => {
        sent.push(cmd);
        if (cmd.cmd === 'list') return { ok: true, devices };
        if (cmd.cmd === 'readSn') return { ok: false };
        return { ok: true };
      },
    },
  };
}

function makeBridge(devices: Record<string, unknown>[]) {
  const f = fakeHost(devices);
  const keys: unknown[] = [];
  const statuses: string[] = [];
  const clients: boolean[] = [];
  const bridge = g.createRfGameBridge({
    host: f.host,
    onKey: (ev: unknown) => keys.push(ev),
    onStatus: (ev: { status: string }) => statuses.push(ev.status),
    onClient: (c: boolean) => clients.push(c),
    setInterval: () => 1,
    clearInterval: () => undefined,
    setTimeout: () => 1,
  });
  return { bridge, keys, statuses, clients, sent: f.sent };
}

const CFG: Cfg = { enabled: true, slots: [{ type: 3, min: 1, max: 600, path: 'p1', sn: null }] };

describe('createRfGameBridge', () => {
  it('פותח את הריסיבר השמור, במצב Single עם כל הכפתורים, ומדווח מחובר', async () => {
    const b = makeBridge([{ path: 'p1', receiver: true }]);
    await b.bridge.start(CFG);
    const open = b.sent.find((c) => c.cmd === 'open');
    expect(open).toMatchObject({ rid: 'g1', path: 'p1', type: 3, min: 1, max: 600 });
    expect(b.sent.find((c) => c.cmd === 'start')).toMatchObject({ rid: 'g1', quiz: 2, p1: 10 });
    expect(b.clients).toEqual([true]);
    expect(b.statuses).toEqual(['connecting', 'connected']);
  });

  it('לחיצה → אירוע key של הרכיב הישן; מזהה בלתי-אפשרי, מחוץ לטווח או כפתור לא מוכר — לא', async () => {
    const b = makeBridge([{ path: 'p1', receiver: true }]);
    await b.bridge.start({ enabled: true, slots: [{ type: 3, min: 1, max: 300, path: 'p1', sn: null }] });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 2, keypad: 112, data: 'D' });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 2, keypad: 112, data: 'G' });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 2, keypad: 0, data: 'A' });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 2, keypad: 430, data: 'A' });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 2, keypad: 112, data: 'J' });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g9', mtype: 2, keypad: 112, data: 'A' });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 3, keypad: 112, data: 'Success' });
    expect(b.keys).toEqual([
      { type: 'key', button: 4, remoteId: 112 },
      { type: 'key', button: 7, remoteId: 112 },
    ]);
  });

  it('317 בלבד נשלח לפתיחה; בלעדיו הפתיחה כמו קודם', async () => {
    const b = makeBridge([{ path: 'p1', receiver: true }]);
    await b.bridge.start({ enabled: true, slots: [{ type: 3, min: 1, max: 650, path: 'p1', sn: null, skip305: true }] });
    expect(b.sent.find((c) => c.cmd === 'open')).toMatchObject({ skip305: 1 });
    const c = makeBridge([{ path: 'p1', receiver: true }]);
    await c.bridge.start(CFG);
    expect(c.sent.find((x) => x.cmd === 'open')).toMatchObject({ skip305: 0 });
  });

  it('SN שלא נקרא לא נקרא שוב בכל חזרה אחרי ניתוק', async () => {
    const devices: Record<string, unknown>[] = [{ path: 'p1', receiver: true }];
    const b = makeBridge(devices);
    await b.bridge.start(CFG);
    b.bridge.handleEvent({ ev: 'gone', rid: 'g1' });
    await new Promise((r) => setTimeout(r, 0));
    expect(b.sent.filter((c) => c.cmd === 'open')).toHaveLength(2);
    expect(b.sent.filter((c) => c.cmd === 'readSn' && c.rid === 'g1')).toHaveLength(1);
  });

  it('חיבור אוטומטי: כל ריסיבר שמחובר נפתח ב-1–650, בלי קריאת SN', async () => {
    const b = makeBridge([
      { path: 'p1', receiver: true },
      { path: 'p2', receiver: true },
      { path: 'x', receiver: false },
    ]);
    await b.bridge.start({ enabled: true, slots: [] });
    const opens = b.sent.filter((c) => c.cmd === 'open');
    expect(opens).toHaveLength(2);
    expect(opens[0]).toMatchObject({ rid: 'g1', path: 'p1', type: 3, min: 1, max: 650 });
    expect(opens[1]).toMatchObject({ rid: 'g2', path: 'p2', type: 3, min: 1, max: 650 });
    expect(b.sent.some((c) => c.cmd === 'readSn')).toBe(false);
    expect(b.statuses.at(-1)).toBe('connected');
  });

  it('חיבור אוטומטי: בלי ריסיבר — מנותק, וכשמחברים אחד הוא נפתח לבד', async () => {
    const devices: Record<string, unknown>[] = [];
    const b = makeBridge(devices);
    await b.bridge.start({ enabled: true, slots: [] });
    expect(b.statuses).toEqual(['connecting', 'disconnected']);
    devices.push({ path: 'p9', receiver: true });
    b.bridge.handleEvent({ ev: 'gone', rid: 'none' }); // מפעיל סריקה
    await new Promise((r) => setTimeout(r, 0));
    expect(b.sent.find((c) => c.cmd === 'open')).toMatchObject({ rid: 'g1', path: 'p9' });
    expect(b.statuses.at(-1)).toBe('connected');
  });

  it('חיבור אוטומטי: ריסיבר שנותק וחובר בכניסה אחרת חוזר לאותו חריץ', async () => {
    const devices: Record<string, unknown>[] = [{ path: 'p1', receiver: true }];
    const b = makeBridge(devices);
    await b.bridge.start({ enabled: true, slots: [] });
    devices.length = 0;
    devices.push({ path: 'p2', receiver: true });
    b.bridge.handleEvent({ ev: 'gone', rid: 'g1' });
    await new Promise((r) => setTimeout(r, 0));
    expect(b.sent.filter((c) => c.cmd === 'open').map((c) => [c.rid, c.path])).toEqual([
      ['g1', 'p1'],
      ['g1', 'p2'],
    ]);
  });

  it('ריסיבר שנותק → מנותק, ובסריקה הבאה חוזר', async () => {
    const devices: Record<string, unknown>[] = [{ path: 'p1', receiver: true }];
    const b = makeBridge(devices);
    await b.bridge.start(CFG);
    devices.length = 0;
    b.bridge.handleEvent({ ev: 'gone', rid: 'g1' });
    await new Promise((r) => setTimeout(r, 0));
    expect(b.statuses.at(-1)).toBe('disconnected');
    devices.push({ path: 'p1', receiver: true });
    b.bridge.handleEvent({ ev: 'gone', rid: 'g1' }); // מפעיל סריקה
    await new Promise((r) => setTimeout(r, 0));
    expect(b.sent.filter((c) => c.cmd === 'open')).toHaveLength(2);
    expect(b.statuses.at(-1)).toBe('connected');
  });

  it('עצירה: הרכיב נסגר, החיבור מדווח מנותק, ואירועים אחריה מתעלמים', async () => {
    const b = makeBridge([{ path: 'p1', receiver: true }]);
    await b.bridge.start(CFG);
    b.bridge.stop();
    expect(b.bridge.isActive()).toBe(false);
    expect(b.clients).toEqual([true, false]);
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 2, keypad: 5, data: 'A' });
    expect(b.keys).toEqual([]);
  });
});
