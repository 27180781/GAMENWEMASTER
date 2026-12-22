/**
 * «עוזר השלטים» (tools/clicker-helper): המסגור של WebSocket, הרשאות המקור,
 * הפקודות, ההתקנה וההתנהגות מול הדפים — בלי Windows ובלי ריסיבר.
 */
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
// @ts-expect-error — כלי בנייה ב-JS, בלי הצהרות טיפוסים
import { setGuiSubsystem as setGuiSubsystemJs, subsystemOffset as subsystemOffsetJs } from '../tools/clicker-helper/peSubsystem.mjs';
import { HELPER_APP, HELPER_PORT, HELPER_URL } from '../src/app/webClickers.ts';

const setGuiSubsystem = setGuiSubsystemJs as (b: Buffer) => Buffer;
const subsystemOffset = subsystemOffsetJs as (b: Buffer) => number;
const require = createRequire(import.meta.url);
const ws = require('../tools/clicker-helper/wsServer.cjs') as {
  encodeFrame: (t: string, op?: number) => Buffer;
  decodeFrames: (b: Buffer) => { frames: { fin: boolean; opcode: number; payload: Buffer }[]; rest: Buffer; error: string | null };
  acceptKey: (k: string) => string;
  startWsServer: (o: unknown) => Promise<import('node:http').Server>;
};
const protocol = require('../tools/clicker-helper/protocol.cjs') as {
  PORT: number;
  PATH: string;
  APP: string;
  allowOrigin: (o: string) => boolean;
  allowHost: (h: string) => boolean;
  parseCommand: (t: string) => 'start' | 'stop' | null;
};
const install = require('../tools/clicker-helper/install.cjs') as {
  installDir: (env: Record<string, string | undefined>) => string;
  isInstalledCopy: (exe: string, dir: string) => boolean;
  regAddArgs: (dir: string) => string[];
  messageBoxArgs: (title: string, text: string) => string[];
};
const { createClickerHelper, RELEASE_DELAY_MS, RESTART_AFTER_FALLBACK_MS } = require('../tools/clicker-helper/helper.cjs') as {
  createClickerHelper: (o: unknown) => {
    onConnection: (c: FakeClient) => { onMessage: (t: string) => void; onClose: () => void };
    shutdown: () => void;
    isRunning: () => boolean;
  };
  RELEASE_DELAY_MS: number;
  RESTART_AFTER_FALLBACK_MS: number;
};

/** מסגרת של לקוח (עם מסכה), כמו שהדפדפן שולח. */
function clientFrame(text: string, opcode = 0x1, fin = true): Buffer {
  const payload = Buffer.from(text, 'utf8');
  const mask = Buffer.from([1, 2, 3, 4]);
  const len = payload.length;
  const head = len < 126 ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | len]) : Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | 126, len >> 8, len & 0xff]);
  const body = Buffer.alloc(len);
  for (let i = 0; i < len; i++) body[i] = (payload[i] ?? 0) ^ (mask[i % 4] ?? 0);
  return Buffer.concat([head, mask, body]);
}

describe('חוזה העוזר', () => {
  it('הדף והעוזר מסכימים על הכתובת והשם', () => {
    expect(HELPER_PORT).toBe(protocol.PORT);
    expect(HELPER_APP).toBe(protocol.APP);
    expect(HELPER_URL).toBe(`ws://127.0.0.1:${protocol.PORT}${protocol.PATH}`);
  });

  it('רק אתר המנוע ופיתוח מקומי מתחברים', () => {
    expect(protocol.allowOrigin('https://gamemwemaster.caprover.clicker.co.il')).toBe(true);
    expect(protocol.allowOrigin('http://localhost:5173')).toBe(true);
    expect(protocol.allowOrigin('https://evil.example')).toBe(false);
    expect(protocol.allowOrigin('https://gamemwemaster.caprover.clicker.co.il.evil.example')).toBe(false);
    expect(protocol.allowOrigin('')).toBe(false);
    expect(protocol.allowOrigin('null')).toBe(false);
  });

  it('Host חייב להיות מקומי (DNS rebinding)', () => {
    expect(protocol.allowHost('127.0.0.1:27181')).toBe(true);
    expect(protocol.allowHost('localhost:27181')).toBe(true);
    expect(protocol.allowHost('evil.example:27181')).toBe(false);
    expect(protocol.allowHost('127.0.0.1:80')).toBe(false);
  });

  it('פקודות', () => {
    expect(protocol.parseCommand('{"cmd":"start"}')).toBe('start');
    expect(protocol.parseCommand('{"cmd":"stop"}')).toBe('stop');
    expect(protocol.parseCommand('{"cmd":"rm"}')).toBeNull();
    expect(protocol.parseCommand('nope')).toBeNull();
    expect(protocol.parseCommand('null')).toBeNull();
  });
});

describe('מסגור WebSocket', () => {
  it('מפתח הקבלה לפי RFC 6455', () => {
    expect(ws.acceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe('s3pPLMBiTxaQ9kYGzzhZRbK+xOo=');
  });

  it('מסגרות של השרת: קצרה ובינונית', () => {
    expect([...ws.encodeFrame('hi')]).toEqual([0x81, 2, 0x68, 0x69]);
    const mid = ws.encodeFrame('x'.repeat(300));
    expect(mid[1]).toBe(126);
    expect(mid.readUInt16BE(2)).toBe(300);
  });

  it('מפענח מסגרות עם מסכה, גם כשהן מגיעות בחלקים', () => {
    const a = clientFrame('{"cmd":"start"}');
    const b = clientFrame('שלום'.repeat(50));
    const all = Buffer.concat([a, b]);
    const first = ws.decodeFrames(all.subarray(0, a.length + 3));
    expect(first.frames.map((f) => f.payload.toString())).toEqual(['{"cmd":"start"}']);
    expect(first.rest.length).toBe(3);
    const second = ws.decodeFrames(Buffer.concat([first.rest, all.subarray(a.length + 3)]));
    expect(second.frames[0]?.payload.toString()).toBe('שלום'.repeat(50));
    expect(second.error).toBeNull();
  });

  it('מסגרת בלי מסכה או ענקית נדחית', () => {
    expect(ws.decodeFrames(Buffer.from([0x81, 2, 0x68, 0x69])).error).toBe('unmasked');
    const huge = Buffer.from([0x81, 0x80 | 127, 0, 0, 0, 0, 0, 1, 0, 0]);
    expect(ws.decodeFrames(huge).error).toBe('too big');
  });

  it('שרת אמיתי: לחיצת יד, הודעה ודחיית מקור זר', async () => {
    const messages: string[] = [];
    const server = await ws.startWsServer({
      port: 0,
      path: '/clickers',
      allowOrigin: (o: string) => o === 'http://localhost:5173',
      allowHost: () => true,
      onConnection: (client: { send: (t: string) => void }) => {
        client.send('{"t":"hello"}');
        return { onMessage: (t: string) => messages.push(t), onClose: () => {} };
      },
    });
    const port = (server.address() as { port: number }).port;
    const url = `ws://127.0.0.1:${port}/clickers`;
    const WS = (globalThis as unknown as { WebSocket: new (u: string, o?: unknown) => WebSocket }).WebSocket;

    const sock = new WS(url, { headers: { Origin: 'http://localhost:5173' } });
    const hello = await new Promise<string>((resolve, reject) => {
      sock.onmessage = (ev) => resolve(String(ev.data));
      sock.onerror = () => reject(new Error('error'));
    });
    expect(hello).toBe('{"t":"hello"}');
    sock.send('{"cmd":"start"}');
    await vi.waitFor(() => expect(messages).toEqual(['{"cmd":"start"}']));
    sock.close();

    const bad = new WS(url, { headers: { Origin: 'https://evil.example' } });
    const refused = await new Promise<boolean>((resolve) => {
      bad.onopen = () => resolve(false);
      bad.onerror = () => resolve(true);
    });
    expect(refused).toBe(true);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
});

describe('התקנה', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' };
  it('תיקייה ורשומת הפעלה', () => {
    const dir = install.installDir(env);
    expect(dir).toBe('C:\\Users\\a\\AppData\\Local\\HavayaClickerHelper');
    expect(install.isInstalledCopy('c:\\users\\A\\appdata\\local\\havayaclickerhelper\\ClickerHelper.exe', dir)).toBe(true);
    expect(install.isInstalledCopy('C:\\Users\\a\\Downloads\\ClickerHelper.exe', dir)).toBe(false);
    expect(install.regAddArgs(dir)).toContain('"C:\\Users\\a\\AppData\\Local\\HavayaClickerHelper\\ClickerHelper.exe" --background');
    expect(install.regAddArgs(dir)[1]).toMatch(/^HKCU\\/);
  });

  it('הודעת ההתקנה עוברת מקודדת (עברית בלי שבירה)', () => {
    const a = install.messageBoxArgs("כותרת", "שלום, it's");
    const script = Buffer.from(a[a.length - 1] ?? '', 'base64').toString('utf16le');
    expect(script).toContain("'שלום, it''s'");
    expect(script).toContain('RtlReading');
  });
});

describe('כותרת PE', () => {
  function fakePe(subsystem: number): Buffer {
    const b = Buffer.alloc(0x200);
    b.write('MZ', 0, 'latin1');
    b.writeUInt32LE(0x80, 0x3c);
    b.write('PE\0\0', 0x80, 'latin1');
    b.writeUInt16LE(0x20b, 0x80 + 24);
    b.writeUInt16LE(subsystem, 0x80 + 24 + 68);
    return b;
  }
  it('קונסולה הופכת לחלונות', () => {
    const out = setGuiSubsystem(fakePe(3));
    expect(out.readUInt16LE(subsystemOffset(out))).toBe(2);
  });
  it('קובץ לא מוכר נדחה', () => {
    expect(() => setGuiSubsystem(Buffer.from('hello world, not a pe file at all!'.repeat(3)))).toThrow();
    expect(() => setGuiSubsystem(fakePe(9))).toThrow();
  });
});

interface FakeClient {
  origin: string;
  sent: string[];
  send: (t: string) => void;
  close: () => void;
}

function fakeClient(): FakeClient {
  const c: FakeClient = { origin: 'http://localhost', sent: [], send: (t) => c.sent.push(t), close: () => {} };
  return c;
}

describe('העוזר מול הדפים', () => {
  function setup() {
    vi.useFakeTimers();
    let events: {
      onKey: (e: { type: 'key'; button: number; remoteId: number }) => void;
      onStatus: (e: { type: 'status'; code: number; status: string; receivers?: number }) => void;
      onClient: (c: boolean) => void;
      onFallback: (r: string) => void;
    } | null = null;
    const bridge = { start: vi.fn(async () => {}), stop: vi.fn(), isActive: vi.fn(() => true) };
    const helper = createClickerHelper({
      version: '1.0.0',
      config: {},
      createBridge: (e: NonNullable<typeof events>) => {
        events = e;
        return bridge;
      },
    });
    return { helper, bridge, ev: () => events! };
  }

  it('hello מיד, והריסיבר נפתח רק אחרי start', () => {
    const { helper, bridge } = setup();
    const c = fakeClient();
    const h = helper.onConnection(c);
    expect(JSON.parse(c.sent[0] ?? '')).toMatchObject({ t: 'hello', app: 'havaya-clicker-helper', proto: 1 });
    expect(bridge.start).not.toHaveBeenCalled();
    h.onMessage('{"cmd":"start"}');
    expect(bridge.start).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('לחיצות ומצב מגיעים רק לדפים שביקשו, ודף חדש מקבל את המצב האחרון', () => {
    const { helper, ev } = setup();
    const a = fakeClient();
    const b = fakeClient();
    helper.onConnection(a).onMessage('{"cmd":"start"}');
    helper.onConnection(b);
    ev().onClient(true);
    ev().onStatus({ type: 'status', code: 9, status: 'connected', receivers: 2 });
    ev().onKey({ type: 'key', button: 3, remoteId: 17 });
    expect(a.sent.slice(1).map((t) => JSON.parse(t))).toEqual([
      { t: 'client', connected: true },
      { t: 'status', code: 9, status: 'connected', receivers: 2 },
      { t: 'key', button: 3, remoteId: 17 },
    ]);
    expect(b.sent).toHaveLength(1);
    const c = fakeClient();
    helper.onConnection(c).onMessage('{"cmd":"start"}');
    expect(c.sent.slice(1).map((t) => JSON.parse(t).t)).toEqual(['client', 'status']);
    vi.useRealTimers();
  });

  it('הריסיבר משתחרר כמה שניות אחרי שהדף האחרון עזב, ורענון לא מנתק', () => {
    const { helper, bridge } = setup();
    const h1 = helper.onConnection(fakeClient());
    h1.onMessage('{"cmd":"start"}');
    h1.onClose();
    vi.advanceTimersByTime(RELEASE_DELAY_MS - 100);
    helper.onConnection(fakeClient()).onMessage('{"cmd":"start"}');
    vi.advanceTimersByTime(RELEASE_DELAY_MS * 2);
    expect(bridge.stop).not.toHaveBeenCalled();
    expect(bridge.start).toHaveBeenCalledTimes(1);
    helper.shutdown();
    expect(bridge.stop).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('stop מהדף האחרון משחרר', () => {
    const { helper, bridge } = setup();
    const h = helper.onConnection(fakeClient());
    h.onMessage('{"cmd":"start"}');
    h.onMessage('{"cmd":"stop"}');
    vi.advanceTimersByTime(RELEASE_DELAY_MS);
    expect(bridge.stop).toHaveBeenCalledTimes(1);
    expect(helper.isRunning()).toBe(false);
    vi.useRealTimers();
  });

  it('אחרי שרשת הביטחון עצרה — מדווח ומנסה שוב', () => {
    const { helper, bridge, ev } = setup();
    const c = fakeClient();
    helper.onConnection(c).onMessage('{"cmd":"start"}');
    ev().onFallback('3 failed opens');
    expect(c.sent.slice(-2).map((t) => JSON.parse(t))).toEqual([
      { t: 'status', code: 12, status: 'not_connected', receivers: 0 },
      { t: 'client', connected: false },
    ]);
    vi.advanceTimersByTime(RESTART_AFTER_FALLBACK_MS);
    expect(bridge.start).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
