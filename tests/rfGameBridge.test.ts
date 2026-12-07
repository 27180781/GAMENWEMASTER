/**
 * «הרכיב החדש במשחק» (electron/rfGameBridge.cjs): מיפוי הכפתורים לפרוטוקול של
 * הרכיב הישן, קריאת ההגדרה השמורה, בחירת ריסיבר לכל חריץ, והגשר מול מארח מזויף.
 */
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
type Cfg = {
  enabled: boolean;
  multi?: boolean;
  slots: { type: number; min: number; max: number; path: string | null; sn: string | null; skip305?: boolean }[];
};
const g = require('../electron/rfGameBridge.cjs') as {
  DEFAULT_CONFIG: Cfg;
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
    helperExited: (cfg: Cfg) => void;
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
    expect(g.normalizeConfig({ enabled: true, slots: [] })).toEqual({ enabled: true, multi: true, slots: [] });
    // ברירת המחדל (2026-11-29): הרכיב החדש. רק false מפורש מכבה.
    expect(g.normalizeConfig({ enabled: false, slots: [] }).enabled).toBe(false);
    expect(g.normalizeConfig({ slots: [] }).enabled).toBe(true);
    expect(g.normalizeConfig(null)).toEqual({ enabled: true, multi: true, slots: [] });
    expect(g.DEFAULT_CONFIG).toEqual({ enabled: true, multi: true, slots: [] });
    const c = g.normalizeConfig({ enabled: true, slots: [{ type: 3, min: 1, max: 40, path: 'p', sn: '12345678' }] });
    expect(c).toEqual({ enabled: true, multi: true, slots: [{ type: 3, min: 1, max: 40, path: 'p', sn: '12345678' }] });
  });
  it('«התחבר לרסיברים מרובים»: דולק כברירת מחדל, רק false מפורש מכבה', () => {
    expect(g.normalizeConfig({ enabled: true, multi: false, slots: [] }).multi).toBe(false);
    for (const v of [true, undefined, 'no', 0, null]) expect(g.normalizeConfig({ multi: v }).multi).toBe(true);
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
  const counts: number[] = [];
  const clients: boolean[] = [];
  const bridge = g.createRfGameBridge({
    host: f.host,
    onKey: (ev: unknown) => keys.push(ev),
    onStatus: (ev: { status: string; receivers: number }) => {
      statuses.push(ev.status);
      counts.push(ev.receivers);
    },
    onClient: (c: boolean) => clients.push(c),
    setInterval: () => 1,
    clearInterval: () => undefined,
    setTimeout: () => 1,
  });
  return { bridge, keys, statuses, counts, clients, sent: f.sent };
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

  it('רסיברים מרובים: שני ריסיברים (SN שונים) נפתחים יחד, כל אחד מוסר את השלטים שלו, והסטטוס אומר כמה', async () => {
    const b = makeBridge([
      { path: 'p317', receiver: true },
      { path: 'p237', receiver: true },
    ]);
    await b.bridge.start({ enabled: true, multi: true, slots: [] });
    expect(b.sent.filter((c) => c.cmd === 'open').map((c) => c.path)).toEqual(['p317', 'p237']);
    expect(b.sent.filter((c) => c.cmd === 'start').map((c) => c.rid)).toEqual(['g1', 'g2']);
    expect(b.counts.at(-1)).toBe(2);
    b.bridge.handleEvent({ ev: 'msg', rid: 'g1', mtype: 2, keypad: 12, data: 'A' });
    b.bridge.handleEvent({ ev: 'msg', rid: 'g2', mtype: 2, keypad: 340, data: 'C' });
    expect(b.keys).toEqual([
      { type: 'key', button: 1, remoteId: 12 },
      { type: 'key', button: 3, remoteId: 340 },
    ]);
    b.bridge.handleEvent({ ev: 'gone', rid: 'g2' });
    expect(b.counts.at(-1)).toBe(1);
    expect(b.statuses.at(-1)).toBe('connected');
  });

  it('רסיברים מרובים כבוי: רק ריסיבר אחד נפתח, וכשהוא נותק נפתח הבא', async () => {
    const devices: Record<string, unknown>[] = [
      { path: 'p1', receiver: true },
      { path: 'p2', receiver: true },
    ];
    const b = makeBridge(devices);
    await b.bridge.start({ enabled: true, multi: false, slots: [] });
    expect(b.sent.filter((c) => c.cmd === 'open').map((c) => c.path)).toEqual(['p1']);
    expect(b.counts.at(-1)).toBe(1);
    devices.shift();
    b.bridge.handleEvent({ ev: 'gone', rid: 'g1' });
    await new Promise((r) => setTimeout(r, 0));
    expect(b.sent.filter((c) => c.cmd === 'open').map((c) => c.path)).toEqual(['p1', 'p2']);
    expect(b.statuses.at(-1)).toBe('connected');
  });

  it('רסיברים מרובים כבוי בהגדרה מתקדמת: רק החריץ הראשון שנמצא נפתח', async () => {
    const b = makeBridge([
      { path: 'p1', receiver: true },
      { path: 'p2', receiver: true },
    ]);
    await b.bridge.start({
      enabled: true,
      multi: false,
      slots: [
        { type: 3, min: 1, max: 300, path: 'p1', sn: null },
        { type: 3, min: 301, max: 600, path: 'p2', sn: null },
      ],
    });
    expect(b.sent.filter((c) => c.cmd === 'open').map((c) => c.path)).toEqual(['p1']);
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

describe('רשת ביטחון: חזרה לרכיב הישן', () => {
  function rig(opts: { startOk?: boolean; openOk?: boolean; devices?: Record<string, unknown>[] }) {
    const timers: (() => void)[] = [];
    const fallbacks: string[] = [];
    let t = 0;
    const sent: Record<string, unknown>[] = [];
    let stopped = 0;
    const bridge = g.createRfGameBridge({
      host: {
        start: async () => opts.startOk ?? true,
        stop: () => void (stopped += 1),
        isRunning: () => true,
        send: async (cmd: Record<string, unknown>) => {
          sent.push(cmd);
          if (cmd.cmd === 'list') return { ok: true, devices: opts.devices ?? [{ path: 'p1', receiver: true }] };
          if (cmd.cmd === 'open') return opts.openOk === false ? { ok: false, error: 'busy' } : { ok: true };
          return { ok: true };
        },
      },
      onKey: () => undefined,
      onStatus: () => undefined,
      onClient: () => undefined,
      onFallback: (r: string) => fallbacks.push(r),
      now: () => t,
      setInterval: () => 1,
      clearInterval: () => undefined,
      setTimeout: (fn: () => void) => (timers.push(fn), 1),
    });
    const flush = async () => {
      while (timers.length > 0) {
        timers.shift()?.();
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    return { bridge, timers, fallbacks, flush, sent, stopped: () => stopped, advance: (ms: number) => (t += ms) };
  }

  it('הרכיב לא עולה פעמיים ברצף → חוזר לרכיב הישן, פעם אחת, ונעצר', async () => {
    const r = rig({ startOk: false });
    await r.bridge.start({ enabled: true, slots: [] });
    expect(r.fallbacks).toEqual([]);
    await r.flush();
    expect(r.fallbacks).toHaveLength(1);
    expect(r.bridge.isActive()).toBe(false);
    expect(r.stopped()).toBe(1);
  });

  it('ריסיבר מחובר שלא נפתח 3 פעמים → חוזר; בלי ריסיבר מחובר — לא', async () => {
    const r = rig({ openOk: false });
    const cfg = { enabled: true, slots: [] };
    await r.bridge.start(cfg);
    r.bridge.handleEvent({ ev: 'gone', rid: 'x' });
    await new Promise((x) => setTimeout(x, 0));
    expect(r.fallbacks).toEqual([]);
    r.bridge.handleEvent({ ev: 'gone', rid: 'x' });
    await new Promise((x) => setTimeout(x, 0));
    expect(r.fallbacks).toHaveLength(1);

    const n = rig({ openOk: false, devices: [] });
    await n.bridge.start(cfg);
    for (let i = 0; i < 5; i++) {
      n.bridge.handleEvent({ ev: 'gone', rid: 'x' });
      await new Promise((x) => setTimeout(x, 0));
    }
    expect(n.fallbacks).toEqual([]);
    expect(n.bridge.isActive()).toBe(true);
  });

  it('3 קריסות בתוך 5 דקות → חוזר; קריסות מפוזרות — מתאושש בכל פעם', async () => {
    const cfg = { enabled: true, slots: [] };
    const r = rig({});
    await r.bridge.start(cfg);
    for (let i = 0; i < 3; i++) {
      r.bridge.helperExited(cfg);
      await r.flush();
      r.advance(60_000);
    }
    expect(r.fallbacks).toHaveLength(1);

    const s = rig({});
    await s.bridge.start(cfg);
    for (let i = 0; i < 6; i++) {
      s.bridge.helperExited(cfg);
      await s.flush();
      s.advance(3 * 60_000);
    }
    expect(s.fallbacks).toEqual([]);
    expect(s.bridge.isActive()).toBe(true);
  });
});

describe('עומס: לחיצות רבות בשנייה', () => {
  it('100,000 לחיצות משני ריסיברים — כולן עוברות, בסדר, ומהר', async () => {
    const b = makeBridge([
      { path: 'p1', receiver: true },
      { path: 'p2', receiver: true },
    ]);
    await b.bridge.start({ enabled: true, slots: [] });
    const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
    const t0 = performance.now();
    for (let i = 0; i < 100_000; i++) {
      b.bridge.handleEvent({ ev: 'msg', rid: i % 2 ? 'g2' : 'g1', mtype: 2, keypad: (i % 650) + 1, data: letters[i % 8] });
    }
    const ms = performance.now() - t0;
    expect(b.keys).toHaveLength(100_000);
    expect(b.keys[99_999]).toEqual({ type: 'key', button: 8, remoteId: (99_999 % 650) + 1 });
    // הרבה מעבר לכל קהל אמיתי (650 שלטים × כמה לחיצות בשנייה).
    expect(ms).toBeLessThan(2000);
  });
});
