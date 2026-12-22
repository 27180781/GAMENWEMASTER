/**
 * ריסיבר שלטים בדפדפן, דרך WebHID (Chrome ו-Edge במחשב, בעמוד https). הפרוטוקול
 * ב-rfProtocol.ts; כאן רק מעבירים בתים. הדפדפן מבקש מהמפעיל לבחור את הריסיבר
 * פעם אחת (requestDevice חייב לחיצה), וזוכר את ההרשאה, כך שבפעם הבאה הוא נפתח
 * לבד. הועתק מה-CRM (rfHid.ts בהוצאת ציוד), עם המיפוי של תוכנת ההפעלה לכפתורים.
 */

import {
  answers,
  CMD_CONNECT,
  CMD_OPEN,
  CMD_START_217,
  CMD_START_SINGLE,
  cmdConnect217,
  cmdSetRange,
  command217,
  commandPackage,
  inputReportBytes,
  outputReports,
  press217,
  pressOf,
  RF217_BAUDS,
  RF219_BAUD,
  Rf217Stream,
  RF_DEFAULT_RANGE,
  RF_PRODUCT_ID,
  RF_PRODUCT_NAME,
  RF_VENDOR_ID,
  RfStream,
  uartConfigReport,
  type KeypadRange,
  type RfPackage,
  type RfPress,
} from './rfProtocol.ts';

type HidBytes = Uint8Array | ArrayBuffer;

// החלקים של WebHID שבשימוש כאן (בספריית ה-DOM של TypeScript עוד אין WebHID).
interface HidReportEvent extends Event {
  reportId: number;
  data: DataView;
}
export interface HidDevice extends EventTarget {
  opened: boolean;
  vendorId: number;
  productId: number;
  productName: string;
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: HidBytes): Promise<void>;
  sendFeatureReport(reportId: number, data: HidBytes): Promise<void>;
}
export interface HidConnectionEvent extends Event {
  device: HidDevice;
}
export interface Hid extends EventTarget {
  getDevices(): Promise<HidDevice[]>;
  requestDevice(options: { filters: { vendorId?: number; productId?: number }[] }): Promise<HidDevice[]>;
}

export function hid(): Hid | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as unknown as { hid?: Hid }).hid ?? null;
}

/** האם הדפדפן יכול לדבר עם ריסיבר בכלל (WebHID, עמוד מאובטח). */
export function webHidSupported(): boolean {
  return hid() !== null && (typeof window === 'undefined' || window.isSecureContext !== false);
}

/** האם התקן ה-HID הזה הוא אחד הריסיברים. */
export function isReceiver(d: { vendorId: number; productId: number; productName?: string }): boolean {
  return d.vendorId === RF_VENDOR_ID && (d.productId === RF_PRODUCT_ID || d.productName === RF_PRODUCT_NAME);
}

/** ריסיברים שהאתר רשאי לפתוח בלי לשאול (נבחרו בעבר). */
export async function knownReceivers(): Promise<HidDevice[]> {
  const h = hid();
  if (!h) return [];
  try {
    return (await h.getDevices()).filter(isReceiver);
  } catch {
    return [];
  }
}

/** מבקש מהמפעיל לבחור ריסיבר (רק בתוך לחיצה). מערך ריק כשסגר את החלון. */
export async function pickReceivers(): Promise<HidDevice[]> {
  const h = hid();
  if (!h) return [];
  try {
    const picked = await h.requestDevice({ filters: [{ vendorId: RF_VENDOR_ID }] });
    return picked.filter(isReceiver).length > 0 ? picked.filter(isReceiver) : picked;
  } catch {
    return [];
  }
}

export type ReceiverStatus = 'connecting' | 'ready' | 'lost' | 'failed';

export interface ReceiverSessionEvents {
  onPress: (press: RfPress) => void;
  onStatus: (status: ReceiverStatus) => void;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * ריסיבר אחד פתוח: open() מריץ את רצף הפתיחה של היצרן ומתחיל קליטה ב«שאלה
 * רגילה»; כל לחיצה אחר כך מגיעה ל-onPress. close() משחרר את ההתקן.
 */
export class ReceiverSession {
  private stream = new RfStream();
  private stream217 = new Rf217Stream();
  dialect: '219' | '217' = '219';
  private waiters: { cmd: readonly number[]; resolve: (ok: boolean) => void }[] = [];
  private waiter217: ((ok: boolean) => void) | null = null;
  private range: KeypadRange = RF_DEFAULT_RANGE;
  private closed = false;

  constructor(
    readonly device: HidDevice,
    private readonly events: ReceiverSessionEvents,
  ) {}

  private onReport = (e: Event) => {
    const ev = e as HidReportEvent;
    const raw = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
    const bytes = inputReportBytes(ev.reportId, raw);
    if (this.dialect === '217') {
      for (const pkg of this.stream217.push(bytes)) {
        if (pkg[0] === 0x78 && this.waiter217) {
          const w = this.waiter217;
          this.waiter217 = null;
          w(true);
          continue;
        }
        const press = press217(pkg, this.range);
        if (press) this.events.onPress(press);
      }
      return;
    }
    for (const pkg of this.stream.push(bytes)) this.handle(pkg);
  };

  private handle(pkg: RfPackage) {
    const w = this.waiters.findIndex((x) => answers(pkg, x.cmd));
    if (w >= 0) {
      const [waiter] = this.waiters.splice(w, 1);
      waiter?.resolve(true);
      return;
    }
    const press = pressOf(pkg, this.range);
    if (press) this.events.onPress(press);
  }

  /** ההתקן נותק מה-USB (נקרא מבחוץ, מאירוע disconnect של navigator.hid). */
  lost(): void {
    if (this.closed) return;
    this.closed = true;
    this.device.removeEventListener('inputreport', this.onReport);
    for (const w of this.waiters.splice(0)) w.resolve(false);
    this.events.onStatus('lost');
  }

  private async write(bytes: Uint8Array) {
    for (const r of outputReports(bytes)) await this.device.sendReport(r.reportId, r.data);
  }

  private command(cmd: readonly number[], waitMs: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      const waiter = { cmd, resolve };
      this.waiters.push(waiter);
      this.write(commandPackage(cmd)).catch(() => undefined);
      setTimeout(() => {
        const i = this.waiters.indexOf(waiter);
        if (i >= 0) {
          this.waiters.splice(i, 1);
          resolve(false);
        }
      }, waitMs);
    });
  }

  async open(range: KeypadRange = RF_DEFAULT_RANGE): Promise<boolean> {
    this.range = range;
    this.events.onStatus('connecting');
    try {
      if (!this.device.opened) await this.device.open();
    } catch {
      // תוכנה אחרת (תוכנת ההפעלה, עוזר השלטים, RF317SocketForm) מחזיקה את הריסיבר.
      this.events.onStatus('failed');
      return false;
    }
    this.device.addEventListener('inputreport', this.onReport);
    if ((await this.open219(range)) || (await this.try217(range))) {
      if (this.closed) return false;
      this.events.onStatus('ready');
      return true;
    }
    this.events.onStatus('failed');
    return false;
  }

  private async try217(range: KeypadRange): Promise<boolean> {
    for (const baud of RF217_BAUDS) {
      if (this.closed) return false;
      if (await this.open217(range, baud)) return true;
    }
    return false;
  }

  private async uart(baud: number): Promise<boolean> {
    try {
      await this.device.sendFeatureReport(0x50, uartConfigReport(baud));
      await this.device.sendFeatureReport(0x43, new Uint8Array([0x03]));
      await this.device.sendFeatureReport(0x41, new Uint8Array([0x01]));
      await sleep(30);
      return true;
    } catch {
      return false;
    }
  }

  private async open219(range: KeypadRange): Promise<boolean> {
    this.dialect = '219';
    if (!(await this.uart(RF219_BAUD))) return false;
    const ok =
      (await this.command(CMD_CONNECT, 500)) &&
      (await this.command(cmdSetRange(range.min, range.max), 500)) &&
      (await this.command(CMD_OPEN, 2000));
    if (!ok) return false;
    // ריסיבר שלא מאשר את ההתחלה עדיין שולח לחיצות.
    await this.command(CMD_START_SINGLE, 300);
    return true;
  }

  private async open217(range: KeypadRange, baud: number): Promise<boolean> {
    this.dialect = '217';
    if (!(await this.uart(baud))) return false;
    const answered = await new Promise<boolean>((resolve) => {
      this.waiter217 = resolve;
      this.write(command217(cmdConnect217(Math.min(range.max, 511)))).catch(() => undefined);
      setTimeout(() => {
        if (this.waiter217 === resolve) {
          this.waiter217 = null;
          resolve(false);
        }
      }, 500);
    });
    if (!answered) return false;
    await this.write(command217(CMD_START_217)).catch(() => undefined);
    return true;
  }

  async close(): Promise<void> {
    this.closed = true;
    this.device.removeEventListener('inputreport', this.onReport);
    for (const w of this.waiters.splice(0)) w.resolve(false);
    try {
      if (this.device.opened) await this.device.close();
    } catch {
      // כבר נותק.
    }
  }
}
