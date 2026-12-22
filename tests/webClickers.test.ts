/**
 * שלטים בדפדפן: פרוטוקול הריסיבר (WebHID, מה-CRM), הרכזת שבוחרת בין «עוזר
 * השלטים» לבין WebHID ולעולם לא שניהם, וההודעות למפעיל. בלי מכשיר ובלי רשת.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  answers,
  cmdConnect217,
  cmdSetRange,
  command217,
  commandPackage,
  incomingPackage,
  inputReportBytes,
  outputReports,
  press217,
  press217Package,
  pressOf,
  pressPackage,
  Rf217Stream,
  RfStream,
  uartConfigReport,
} from '../src/app/webReceiver/rfProtocol.ts';
import {
  clickersParam,
  HELPER_APP,
  HELPER_URL,
  WebClickerHub,
  type HubDeps,
  type SessionLike,
} from '../src/app/webClickers.ts';
import type { HidDevice, ReceiverSessionEvents } from '../src/app/webReceiver/rfHid.ts';
import type { ClickerEvent, ReceiverClient } from '../src/app/clickerBridge.ts';
import { webClickerMessage } from '../src/render/WebClickerConnect.tsx';

describe('rfProtocol (219/317)', () => {
  it('builds a command package with header, length and xor, like RF219::_sendCommand', () => {
    expect([...commandPackage([0x10, 0x00])]).toEqual([0x35, 0x96, 2, 0x10, 0x00, 0x10]);
    expect([...commandPackage([0x15, 0x20, 10])]).toEqual([0x35, 0x96, 3, 0x15, 0x20, 10, 0x15 ^ 0x20 ^ 10]);
  });

  it('sets the range in eighths and the UART at 256000 8N1', () => {
    expect(cmdSetRange(1, 650)).toEqual([0x14, 1, 0, 650 % 8, Math.floor(650 / 8)]);
    expect([...uartConfigReport()]).toEqual([0x00, 0x03, 0xe8, 0x00, 0, 0, 3, 0]);
  });

  it('splits writes into reports whose id is their length', () => {
    expect(outputReports(new Uint8Array(70)).map((x) => x.reportId)).toEqual([63, 7]);
    expect([...inputReportBytes(3, new Uint8Array([1, 2, 3, 4, 5]))]).toEqual([1, 2, 3]);
    expect(inputReportBytes(0, new Uint8Array([1])).length).toBe(0);
  });

  it('cuts presses out of a stream with garbage and split reports', () => {
    const s = new RfStream();
    const p = pressPackage(292, 3);
    expect(s.push([0x01, 0x02, ...p.slice(0, 4)])).toEqual([]);
    const rest = s.push([...p.slice(4), ...pressPackage(430, 7)]);
    expect(rest.map((x) => pressOf(x))).toEqual([
      { keypadId: 292, button: 3 },
      // «אצבע» (F / G) = כפתור 7, כמו ב-rfGameBridge.cjs, ו-ClickerVoteAdapter הופך אותו לפקודת «הבא».
      { keypadId: 430, button: 7 },
    ]);
  });

  it('drops a bad xor, an id outside the range, an impossible button and answers to commands', () => {
    const s = new RfStream();
    const bad = pressPackage(5);
    bad[bad.length - 1] = (bad[bad.length - 1] ?? 0) ^ 0xff;
    expect(s.push([...bad, ...pressPackage(6)]).map((x) => pressOf(x)?.keypadId)).toEqual([6]);
    const [far] = new RfStream().push(pressPackage(700));
    expect(far && pressOf(far)).toBeNull();
    const [zero] = new RfStream().push(pressPackage(10, 0));
    expect(zero && pressOf(zero)).toBeNull();
    const [open] = new RfStream().push(incomingPackage([0x12, 1]));
    expect(open && pressOf(open)).toBeNull();
    expect(open && answers(open, [0x12, 0])).toBe(true);
    const [refused] = new RfStream().push(incomingPackage([0x12, 0]));
    expect(refused && answers(refused, [0x12, 0])).toBe(false);
  });

  it('reads the older 217 receivers', () => {
    expect([...command217([0x5a, 0x80])]).toEqual([0x5a, 0x80, 0xda]);
    expect(cmdConnect217(100)).toEqual([0x70 | 4, 0x80 | 6]);
    const s = new Rf217Stream();
    const got = s.push([0xff, ...press217Package(37, 2), ...press217Package(500).slice(0, 2)]);
    expect(got.map((p) => press217(p))).toEqual([{ keypadId: 37, button: 2 }]);
    expect(s.push(press217Package(500).slice(2)).map((p) => press217(p)?.keypadId)).toEqual([500]);
  });
});

describe('clickersParam', () => {
  it('is on only with ?clickers=1 (or a truthy value)', () => {
    expect(clickersParam('?game=x&clickers=1')).toBe(true);
    expect(clickersParam('?clickers')).toBe(true);
    expect(clickersParam('?clickers=0')).toBe(false);
    expect(clickersParam('?game=x')).toBe(false);
  });
});

// ───────── הרכזת ─────────

class FakeSocket {
  sent: string[] = [];
  closed = false;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {}
  send(text: string) {
    this.sent.push(text);
  }
  close() {
    this.closed = true;
  }
  receive(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) } as MessageEvent);
  }
  drop() {
    this.onclose?.();
  }
}

class FakeSession implements SessionLike {
  opened = false;
  closed = false;
  constructor(
    readonly device: HidDevice,
    readonly events: ReceiverSessionEvents,
    private readonly result: boolean,
  ) {}
  open() {
    this.opened = true;
    this.events.onStatus(this.result ? 'ready' : 'failed');
    return Promise.resolve(this.result);
  }
  close() {
    this.closed = true;
    return Promise.resolve();
  }
  lost() {
    this.events.onStatus('lost');
  }
}

const device = (name: string) => ({ productName: name, vendorId: 0x10c4, productId: 0x1819 }) as unknown as HidDevice;

function setup(opts: { hid?: boolean; known?: HidDevice[]; openOk?: boolean } = {}) {
  const sockets: FakeSocket[] = [];
  const sessions: FakeSession[] = [];
  const known = opts.known ?? [];
  const hidTarget = new EventTarget();
  const deps: HubDeps = {
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s as unknown as WebSocket;
    },
    hidAvailable: () => opts.hid ?? true,
    knownReceivers: () => Promise.resolve([...known]),
    pickReceivers: () => Promise.resolve([]),
    createSession: (d, events) => {
      const s = new FakeSession(d, events, opts.openOk ?? true);
      sessions.push(s);
      return s;
    },
    hidEvents: () => hidTarget,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  const hub = new WebClickerHub(deps);
  const events: ClickerEvent[] = [];
  const clients: ReceiverClient[] = [];
  hub.onEvent((e) => events.push(e));
  hub.onClient((c) => clients.push(c));
  return { hub, sockets, sessions, events, clients, known, hidTarget };
}

const keys = (events: ClickerEvent[]) => events.filter((e) => e.type === 'key');

describe('WebClickerHub', () => {
  it('uses the helper when it answers, and passes its presses and status as they are', () => {
    vi.useFakeTimers();
    const t = setup({ known: [device('a')] });
    t.hub.start();
    const ws = t.sockets[0];
    expect(ws?.url).toBe(HELPER_URL);
    ws?.receive({ t: 'hello', app: HELPER_APP, version: '1.0.0' });
    expect(ws?.sent.map((x) => JSON.parse(x))).toEqual([{ cmd: 'start' }]);
    ws?.receive({ t: 'client', connected: true });
    ws?.receive({ t: 'status', code: 9, status: 'connected', receivers: 2 });
    ws?.receive({ t: 'key', button: 2, remoteId: 305 });
    ws?.receive({ t: 'key', button: 9, remoteId: 305 }); // כפתור לא אפשרי
    ws?.receive({ t: 'key', button: 1, remoteId: 0 }); // מזהה לא אפשרי
    vi.advanceTimersByTime(5000);
    // WebHID לא נפתח בכלל כשהעוזר ענה — אחרת כל לחיצה הייתה נספרת פעמיים.
    expect(t.sessions).toHaveLength(0);
    expect(keys(t.events)).toEqual([{ type: 'key', button: 2, remoteId: 305 }]);
    expect(t.hub.state()).toMatchObject({ source: 'helper', receivers: 2, status: 'connected' });
    expect(t.clients.at(-1)).toEqual({ connected: true, who: 'rf-receiver' });
    vi.useRealTimers();
  });

  it('ignores another service on the port (no hello from the helper)', async () => {
    vi.useFakeTimers();
    const t = setup({ known: [device('a')] });
    t.hub.start();
    t.sockets[0]?.receive({ t: 'hello', app: 'something-else' });
    t.sockets[0]?.receive({ t: 'key', button: 1, remoteId: 5 });
    await vi.advanceTimersByTimeAsync(1600);
    expect(t.hub.state().source).toBe('webhid');
    expect(keys(t.events)).toEqual([]);
    vi.useRealTimers();
  });

  it('falls back to WebHID when the helper is absent, and moves to the helper once it shows up', async () => {
    vi.useFakeTimers();
    const a = device('a');
    const t = setup({ known: [a] });
    t.hub.start();
    t.sockets[0]?.drop(); // אין עוזר
    await vi.advanceTimersByTimeAsync(1600);
    expect(t.hub.state()).toMatchObject({ source: 'webhid', receivers: 1, status: 'connected' });
    t.sessions[0]?.events.onPress({ keypadId: 12, button: 4 });
    expect(keys(t.events)).toEqual([{ type: 'key', button: 4, remoteId: 12 }]);
    // העוזר עלה: הדפדפן משחרר את הריסיבר, והלחיצות מגיעות רק מהעוזר.
    await vi.advanceTimersByTimeAsync(3100);
    const ws = t.sockets.at(-1);
    ws?.receive({ t: 'hello', app: HELPER_APP });
    expect(t.sessions[0]?.closed).toBe(true);
    t.sessions[0]?.events.onPress({ keypadId: 13, button: 1 });
    ws?.receive({ t: 'key', button: 3, remoteId: 14 });
    expect(keys(t.events).map((e) => e.remoteId)).toEqual([12, 14]);
    // העוזר נסגר באמצע — חוזרים לדפדפן בלי לחכות.
    ws?.drop();
    await vi.advanceTimersByTimeAsync(10);
    expect(t.hub.state().source).toBe('webhid');
    expect(t.sessions).toHaveLength(2);
    vi.useRealTimers();
  });

  it('asks to pick a receiver when the browser has none, and says when one is busy', async () => {
    vi.useFakeTimers();
    const t = setup({ known: [] });
    t.hub.start();
    t.sockets[0]?.drop();
    await vi.advanceTimersByTimeAsync(1600);
    expect(t.hub.state().needsPick).toBe(true);
    expect(webClickerMessage(t.hub.state())).toContain('חיבור ריסיבר');
    vi.useRealTimers();

    vi.useFakeTimers();
    const busy = setup({ known: [device('b')], openOk: false });
    busy.hub.start();
    busy.sockets[0]?.drop();
    await vi.advanceTimersByTimeAsync(1600);
    expect(busy.hub.state()).toMatchObject({ busy: true, receivers: 0 });
    expect(webClickerMessage(busy.hub.state())).toContain('תפוס');
    // מנסה שוב לבד.
    await vi.advanceTimersByTimeAsync(4100);
    expect(busy.sessions.length).toBeGreaterThan(1);
    vi.useRealTimers();
  });

  it('without WebHID (Firefox, Safari) waits for the helper and says so', async () => {
    vi.useFakeTimers();
    const t = setup({ hid: false });
    t.hub.start();
    t.sockets[0]?.drop();
    await vi.advanceTimersByTimeAsync(1600);
    expect(t.hub.state().source).toBeNull();
    expect(webClickerMessage(t.hub.state())).toContain('עוזר השלטים');
    vi.useRealTimers();
  });

  it('stop releases everything and tells the helper', async () => {
    vi.useFakeTimers();
    const t = setup({ known: [device('a')] });
    t.hub.start();
    const ws = t.sockets[0];
    ws?.receive({ t: 'hello', app: HELPER_APP });
    t.hub.stop();
    expect(ws?.sent.map((x) => JSON.parse(x))).toEqual([{ cmd: 'start' }, { cmd: 'stop' }]);
    expect(ws?.closed).toBe(true);
    expect(t.hub.state()).toMatchObject({ running: false, source: null });
    await vi.advanceTimersByTimeAsync(10000);
    expect(t.sockets).toHaveLength(1); // אין ניסיונות חוזרים אחרי עצירה
    expect(webClickerMessage(t.hub.state())).toBeNull();
    vi.useRealTimers();
  });

  it('a new subscriber gets the last status at once, like the EXE bridge', () => {
    const t = setup();
    t.hub.start();
    const late: ClickerEvent[] = [];
    t.hub.onEvent((e) => late.push(e));
    expect(late).toEqual([{ type: 'status', code: 11, status: 'connecting' }]);
    t.hub.stop();
  });
});
