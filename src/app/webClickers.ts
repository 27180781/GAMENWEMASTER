/**
 * שלטים במשחק שרץ בדפדפן (אונליין, מקישור רגיל) — בקשת נסים 2026-12-22.
 *
 * ב-EXE הלחיצות מגיעות מ-Electron (clickerBridge.ts ← rfGameBridge.cjs). בדפדפן
 * אין Electron, ולכן כאן «רכזת» שמוציאה בדיוק אותם אירועים (ClickerEvent,
 * ReceiverClient), כך ש-ClickerVoteAdapter, החיווי ושאר המשחק לא יודעים מאיפה
 * הלחיצה הגיעה. שני מקורות:
 *
 *   1. «עוזר השלטים» (tools/clicker-helper): תוכנה קטנה שמותקנת פעם אחת במחשב,
 *      עולה עם Windows, מחזיקה את הריסיבר דרך אותו רכיב קליטה של ה-EXE
 *      (rf-receiver.exe + rfGameBridge.cjs), ומעבירה את הלחיצות ב-WebSocket
 *      מקומי בלבד (ws://127.0.0.1:27181). זה המקור המועדף: הוא היציב ביותר, לא
 *      תלוי בדפדפן, ופותח כמה ריסיברים יחד.
 *   2. WebHID (Chrome / Edge): הדפדפן עצמו פותח את הריסיבר, בלי שום התקנה.
 *      בפעם הראשונה המפעיל בוחר את הריסיבר בחלון של הדפדפן («חיבור ריסיבר»),
 *      ומאז הוא נפתח לבד.
 *
 * לעולם לא שניהם יחד: ב-Windows כל מי שפותח את הריסיבר מקבל עותק של כל
 * לחיצה, ושני מקורות היו סופרים כל הצבעה פעמיים. כשהעוזר עונה — WebHID נסגר;
 * כשהעוזר נעלם באמצע — WebHID נפתח במקומו, ולהפך.
 *
 * כל עוד אין רישיון שמתיר את זה (שלב 4 בתוכנית), הקליטה בדפדפן נדלקת רק
 * בקישור עם ‎?clickers=1‎, כך שמשחקי אונליין חיים לא משתנים בכלל.
 */

import type { ClickerEvent, ReceiverClient } from './clickerBridge.ts';
import {
  isReceiver,
  knownReceivers,
  hid,
  pickReceivers,
  ReceiverSession,
  webHidSupported,
  type HidConnectionEvent,
  type HidDevice,
} from './webReceiver/rfHid.ts';

/** הורדת «עוזר השלטים» מאתר המנוע (מהדורת desktop-latest, build-desktop.yml). */
export const HELPER_DOWNLOAD_URL = '/desktop/ClickerHelper.exe';
/** הפורט הקבוע של «עוזר השלטים» (tools/clicker-helper/protocol.cjs — לשמור זהים). */
export const HELPER_PORT = 27181;
export const HELPER_URL = `ws://127.0.0.1:${HELPER_PORT}/clickers`;
/** השם שהעוזר מציג ב-hello — שירות אחר שתפס את הפורט לא ייחשב לעוזר. */
export const HELPER_APP = 'havaya-clicker-helper';

/** כמה מחכים לעוזר לפני שפותחים את הריסיבר בדפדפן עצמו. */
const HELPER_FIRST_WAIT_MS = 1500;
/** ניסיון חוזר להתחבר לעוזר (גם כשהוא לא מותקן — זול, מקומי). */
const HELPER_RETRY_MS = 3000;
/** ניסיון חוזר לפתוח ריסיבר מוכר שלא נפתח (תוכנה אחרת החזיקה אותו). */
const HID_RETRY_MS = 4000;

const STATUS = {
  connected: 9,
  disconnected: 10,
  connecting: 11,
  not_connected: 12,
} as const;
type StatusName = keyof typeof STATUS;

const TRUTHY = new Set(['', '1', 'true', 'yes', 'on']);

/** ‎?clickers=1‎ בכתובת. נקרא בכל פעם (זול), כדי שבדיקות יוכלו לשנות את הכתובת. */
export function clickersParam(search: string): boolean {
  const raw = new URLSearchParams(search).get('clickers');
  return raw !== null && TRUTHY.has(raw.trim().toLowerCase());
}

export type WebClickerSource = 'helper' | 'webhid' | null;

export interface WebClickerState {
  /** הקליטה פעילה (המשחק במצב שלטים). */
  running: boolean;
  /** מאיפה הלחיצות מגיעות עכשיו. */
  source: WebClickerSource;
  /** כמה ריסיברים פתוחים. */
  receivers: number;
  /** הדפדפן יודע לפתוח ריסיבר בעצמו (WebHID). */
  webHid: boolean;
  /** אין לדפדפן הרשאה לאף ריסיבר: צריך ללחוץ «חיבור ריסיבר» פעם אחת. */
  needsPick: boolean;
  /** ריסיבר מוכר שלא נפתח בדפדפן (תוכנה אחרת מחזיקה אותו). */
  busy: boolean;
  /** הסטטוס האחרון של הריסיבר ('connected' / 'connecting' / 'not_connected' …), null = עוד לא. */
  status: string | null;
}

/** מה שהרכזת צריכה מהסביבה — מוחלף בבדיקות. */
export interface HubDeps {
  createSocket: (url: string) => WebSocket | null;
  hidAvailable: () => boolean;
  knownReceivers: () => Promise<HidDevice[]>;
  pickReceivers: () => Promise<HidDevice[]>;
  createSession: (device: HidDevice, events: ConstructorParameters<typeof ReceiverSession>[1]) => SessionLike;
  hidEvents: () => EventTarget | null;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

export interface SessionLike {
  readonly device: HidDevice;
  open(): Promise<boolean>;
  close(): Promise<void>;
  lost(): void;
}

function defaultDeps(): HubDeps {
  return {
    createSocket: (url) => {
      try {
        return new WebSocket(url);
      } catch {
        return null;
      }
    },
    hidAvailable: webHidSupported,
    knownReceivers,
    pickReceivers,
    createSession: (device, events) => new ReceiverSession(device, events),
    hidEvents: hid,
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
}

interface HidSlot {
  session: SessionLike;
  state: 'connecting' | 'ready' | 'failed';
}

export class WebClickerHub {
  private readonly eventListeners = new Set<(ev: ClickerEvent) => void>();
  private readonly clientListeners = new Set<(info: ReceiverClient) => void>();
  private readonly stateListeners = new Set<(s: WebClickerState) => void>();
  private lastStatus: ClickerEvent | null = null;
  private lastClient: ReceiverClient | null = null;

  private running = false;
  private source: WebClickerSource = null;
  private socket: WebSocket | null = null;
  /** העוזר ענה ב-hello על החיבור הנוכחי. */
  private helperReady = false;
  private helperTimer: unknown = null;
  private firstWaitTimer: unknown = null;
  private hidTimer: unknown = null;
  private readonly slots = new Map<HidDevice, HidSlot>();
  private knownCount = 0;
  private hidListening = false;

  constructor(private readonly deps: HubDeps = defaultDeps()) {}

  // ───────── מנויים (אותה צורה כמו הגשר של ה-EXE) ─────────

  /** מנוי ללחיצות ולסטטוס. כמו ב-EXE, מנוי חדש מקבל מיד את הסטטוס האחרון. */
  onEvent(cb: (ev: ClickerEvent) => void): () => void {
    this.eventListeners.add(cb);
    if (this.lastStatus !== null) cb(this.lastStatus);
    return () => this.eventListeners.delete(cb);
  }

  onClient(cb: (info: ReceiverClient) => void): () => void {
    this.clientListeners.add(cb);
    if (this.lastClient !== null) cb(this.lastClient);
    return () => this.clientListeners.delete(cb);
  }

  onState(cb: (s: WebClickerState) => void): () => void {
    this.stateListeners.add(cb);
    cb(this.state());
    return () => this.stateListeners.delete(cb);
  }

  state(): WebClickerState {
    const webHid = this.deps.hidAvailable();
    const receivers = this.openCount();
    return {
      running: this.running,
      source: this.source,
      receivers,
      webHid,
      needsPick: this.running && this.source === 'webhid' && webHid && this.knownCount === 0,
      busy:
        this.running &&
        this.source === 'webhid' &&
        [...this.slots.values()].some((s) => s.state === 'failed') &&
        receivers === 0,
      status: this.lastStatus?.type === 'status' ? this.lastStatus.status : null,
    };
  }

  private emit(ev: ClickerEvent): void {
    if (ev.type === 'status') this.lastStatus = ev;
    for (const cb of [...this.eventListeners]) cb(ev);
  }

  private emitClient(connected: boolean): void {
    const info: ReceiverClient = { connected, who: 'rf-receiver' };
    if (this.lastClient?.connected === connected) return;
    this.lastClient = info;
    for (const cb of [...this.clientListeners]) cb(info);
  }

  private emitStatus(name: StatusName, receivers?: number): void {
    const prev = this.lastStatus;
    if (prev?.type === 'status' && prev.status === name && prev.receivers === receivers) return;
    this.emit({ type: 'status', code: STATUS[name], status: name, ...(receivers !== undefined ? { receivers } : {}) });
  }

  private pushState(): void {
    const s = this.state();
    for (const cb of [...this.stateListeners]) cb(s);
  }

  // ───────── הפעלה / עצירה ─────────

  /** המשחק עבר למצב שלטים. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.emitClient(false);
    this.emitStatus('connecting');
    this.connectHelper();
    // העוזר לא ענה תוך רגע — פותחים בדפדפן עצמו (ואם יענה אחר כך, נעבור אליו).
    this.firstWaitTimer = this.deps.setTimeout(() => {
      this.firstWaitTimer = null;
      if (this.running && this.source === null) this.useWebHid();
    }, HELPER_FIRST_WAIT_MS);
    this.pushState();
  }

  /** המשחק יצא ממצב שלטים (דמה / טלפונים / סוף). משחרר את הריסיבר. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.clearTimer('firstWaitTimer');
    this.clearTimer('helperTimer');
    if (this.socket !== null) {
      try {
        if (this.helperReady) this.socket.send(JSON.stringify({ cmd: 'stop' }));
        this.socket.close();
      } catch {
        /* כבר סגור */
      }
    }
    this.socket = null;
    this.helperReady = false;
    this.stopWebHid();
    this.source = null;
    this.emitClient(false);
    this.emitStatus('not_connected');
    this.pushState();
  }

  isRunning(): boolean {
    return this.running;
  }

  private clearTimer(key: 'firstWaitTimer' | 'helperTimer' | 'hidTimer'): void {
    if (this[key] !== null) this.deps.clearTimeout(this[key]);
    this[key] = null;
  }

  // ───────── עוזר השלטים ─────────

  private connectHelper(): void {
    if (!this.running || this.socket !== null) return;
    const ws = this.deps.createSocket(HELPER_URL);
    if (ws === null) {
      this.scheduleHelperRetry();
      return;
    }
    this.socket = ws;
    this.helperReady = false;
    ws.onmessage = (e: MessageEvent) => {
      if (this.socket !== ws) return;
      this.onHelperMessage(typeof e.data === 'string' ? e.data : '');
    };
    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      const wasReady = this.helperReady;
      this.helperReady = false;
      if (!this.running) return;
      if (wasReady && this.source === 'helper') {
        // העוזר נסגר באמצע — ממשיכים בדפדפן עצמו עד שיחזור.
        this.source = null;
        this.useWebHid();
      }
      this.scheduleHelperRetry();
    };
    ws.onerror = () => {
      /* onclose יגיע אחריו */
    };
  }

  private scheduleHelperRetry(): void {
    if (!this.running || this.helperTimer !== null) return;
    this.helperTimer = this.deps.setTimeout(() => {
      this.helperTimer = null;
      this.connectHelper();
    }, HELPER_RETRY_MS);
  }

  private onHelperMessage(text: string): void {
    let msg: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed === null || typeof parsed !== 'object') return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg.t === 'hello') {
      if (msg.app !== HELPER_APP) return;
      this.helperReady = true;
      this.clearTimer('firstWaitTimer');
      // שני מקורות יחד היו סופרים כל לחיצה פעמיים — הדפדפן משחרר את הריסיבר לעוזר.
      this.stopWebHid();
      this.source = 'helper';
      try {
        this.socket?.send(JSON.stringify({ cmd: 'start' }));
      } catch {
        /* onclose יטפל */
      }
      this.pushState();
      return;
    }
    if (!this.helperReady || this.source !== 'helper') return;
    if (msg.t === 'key') {
      const button = Number(msg.button);
      const remoteId = Number(msg.remoteId);
      if (!Number.isInteger(button) || button < 1 || button > 8) return;
      if (!Number.isInteger(remoteId) || remoteId < 1 || remoteId > 9999) return;
      this.emit({ type: 'key', button, remoteId });
      return;
    }
    if (msg.t === 'status') {
      const status = typeof msg.status === 'string' && msg.status in STATUS ? (msg.status as StatusName) : null;
      if (status === null) return;
      const receivers = typeof msg.receivers === 'number' ? msg.receivers : undefined;
      this.helperReceivers = receivers ?? (status === 'connected' ? 1 : 0);
      this.emitStatus(status, receivers);
      this.pushState();
      return;
    }
    if (msg.t === 'client') {
      this.emitClient(msg.connected === true);
    }
  }

  private helperReceivers = 0;

  private openCount(): number {
    if (this.source === 'helper') return this.helperReceivers;
    let n = 0;
    for (const s of this.slots.values()) if (s.state === 'ready') n += 1;
    return n;
  }

  // ───────── WebHID ─────────

  private useWebHid(): void {
    if (!this.running) return;
    if (!this.deps.hidAvailable()) {
      // אין WebHID (Firefox, Safari, טלפון): אפשר רק דרך העוזר.
      this.emitClient(false);
      this.emitStatus('not_connected');
      this.pushState();
      return;
    }
    this.source = 'webhid';
    this.emitClient(true);
    this.listenHid(true);
    void this.openKnown();
  }

  private stopWebHid(): void {
    this.listenHid(false);
    this.clearTimer('hidTimer');
    for (const slot of this.slots.values()) void slot.session.close();
    this.slots.clear();
    this.knownCount = 0;
  }

  private onHidConnect = (e: Event) => {
    const device = (e as HidConnectionEvent).device;
    if (this.running && this.source === 'webhid' && isReceiver(device)) void this.openKnown();
  };

  private onHidDisconnect = (e: Event) => {
    const device = (e as HidConnectionEvent).device;
    const slot = this.slots.get(device);
    if (slot === undefined) return;
    this.slots.delete(device);
    slot.session.lost();
    this.knownCount = Math.max(0, this.knownCount - 1);
    this.updateHidStatus();
  };

  private listenHid(on: boolean): void {
    const target = this.deps.hidEvents();
    if (target === null || on === this.hidListening) return;
    this.hidListening = on;
    if (on) {
      target.addEventListener('connect', this.onHidConnect);
      target.addEventListener('disconnect', this.onHidDisconnect);
    } else {
      target.removeEventListener('connect', this.onHidConnect);
      target.removeEventListener('disconnect', this.onHidDisconnect);
    }
  }

  /** פותח כל ריסיבר שהאתר כבר רשאי לפתוח ועוד לא פתוח. */
  private async openKnown(): Promise<void> {
    const devices = await this.deps.knownReceivers();
    if (!this.running || this.source !== 'webhid') return;
    this.knownCount = devices.length;
    for (const device of devices) {
      const slot = this.slots.get(device);
      if (slot !== undefined && slot.state !== 'failed') continue;
      if (slot !== undefined) await slot.session.close();
      this.openDevice(device);
    }
    this.updateHidStatus();
  }

  private openDevice(device: HidDevice): void {
    const slot: HidSlot = {
      state: 'connecting',
      session: this.deps.createSession(device, {
        onPress: (p) => {
          if (this.source === 'webhid' && this.slots.get(device) === slot) {
            this.emit({ type: 'key', button: p.button, remoteId: p.keypadId });
          }
        },
        onStatus: (status) => {
          if (this.slots.get(device) !== slot) return;
          if (status === 'ready') slot.state = 'ready';
          else if (status === 'failed') slot.state = 'failed';
          else if (status === 'connecting') slot.state = 'connecting';
          this.updateHidStatus();
        },
      }),
    };
    this.slots.set(device, slot);
    void slot.session.open();
  }

  private updateHidStatus(): void {
    if (!this.running || this.source !== 'webhid') return;
    const slots = [...this.slots.values()];
    const ready = slots.filter((s) => s.state === 'ready').length;
    if (ready > 0) this.emitStatus('connected', ready);
    else if (slots.some((s) => s.state === 'connecting')) this.emitStatus('connecting', 0);
    else this.emitStatus('not_connected', 0);
    // ריסיבר שלא נפתח (תוכנה אחרת החזיקה אותו) — מנסים שוב בעוד רגע.
    if (slots.some((s) => s.state === 'failed') && this.hidTimer === null) {
      this.hidTimer = this.deps.setTimeout(() => {
        this.hidTimer = null;
        void this.openKnown();
      }, HID_RETRY_MS);
    }
    this.pushState();
  }

  /**
   * «חיבור ריסיבר» — חלון הבחירה של הדפדפן (חייב לרוץ מתוך לחיצה). אחרי
   * שהמפעיל בחר פעם אחת, הדפדפן זוכר, והריסיבר נפתח לבד בכל משחק.
   */
  async pick(): Promise<boolean> {
    const picked = await this.deps.pickReceivers();
    if (picked.length === 0) return false;
    if (this.running && this.source === 'webhid') await this.openKnown();
    return true;
  }
}

let shared: WebClickerHub | null = null;

/** הרכזת היחידה של הדף (יש ריסיבר אחד לכל המשחק, כמו ב-EXE). */
export function webClickerHub(): WebClickerHub {
  shared ??= new WebClickerHub();
  return shared;
}

/** האם הקליטה בדפדפן מותרת בדף הזה (לא ב-EXE, ורק בקישור עם ‎?clickers=1‎). */
export function webClickersEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  if ((window as unknown as { triviaDesktop?: unknown }).triviaDesktop !== undefined) return false;
  return clickersParam(window.location.search);
}
