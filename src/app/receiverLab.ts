/**
 * מסך «בדיקת ריסיברים»: הגשר לרכיב הקליטה החדש (electron/rfReceiver.cjs) והכללים
 * הטהורים של המסך — תיאור הודעה, זיהוי לחיצה כפולה בין ריסיברים, ובחירת הריסיבר
 * שחוזר אחרי ניתוק. הכללים כאן כדי שאפשר לבדוק אותם בלי חומרה.
 */

/** מכשיר USB של היצרן כפי שהרכיב מדווח (`list`). */
export interface LabDevice {
  /** נתיב ה-USB (משתנה כשמעבירים כניסה). */
  path: string;
  /** המספר הסידורי של שבב ה-USB. זה *לא* ה-SN של הריסיבר שהשלטים מקושרים אליו. */
  serial: string;
  product: string;
  manufacturer: string;
  /** "10C4:1819". */
  usb: string;
  /** נראה כמו ריסיבר (PID 1819 או שם המוצר של שבבי CP2110 החדשים). */
  receiver: boolean;
  /** פתוח כרגע בתור החריץ הזה. */
  rid?: string;
}

export interface LabReply {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

/** אירוע מהרכיב. */
export interface LabMessage {
  ev: 'msg';
  rid: string;
  /** מילישניות מאז שהרכיב עלה. */
  t: number;
  mtype: number;
  keypad: number;
  data: string;
  quizType: number;
  quizNumber: number;
  stamp: number;
  raw: string;
  /** מזהה שלט בלתי-אפשרי (rfReceiver.cjs, אותו כלל של PR #159). */
  bad?: boolean;
}
export interface LabGone {
  ev: 'gone';
  rid: string;
  /** כמה התקני 10C4 נראו בסריקה האחרונה (רכיב מ-0.1.242). */
  seen?: number;
}
/** בתים שהריסיבר שלח והרכיב לא הפך להודעה (219/317, רכיב מ-0.1.246). */
export interface LabRx {
  ev: 'rx';
  rid: string;
  t: number;
  /** unknown = חבילה תקינה שהרכיב לא מכיר; skipped = בתים שנזרקו; overflow = המאגר התמלא. */
  why: string;
  raw: string;
}
export type LabEvent = LabMessage | LabGone | LabRx;

/** פקודות קריאה ישירות, וסוג ההודעה (mtype) שבה מגיעה התשובה. */
export const READ_REPLY_MTYPE: Record<number, number> = {
  8: 5,
  9: 6,
  7: 7,
  2: 8,
  4: 9,
};

const RX_TEXT: Record<string, string> = {
  unknown: 'הריסיבר שלח חבילה שהרכיב לא מזהה',
  skipped: 'בתים שנזרקו (לא חבילה תקינה)',
  overflow: 'המאגר של הרכיב התמלא ונוקה',
};

export function describeRx(why: string): string {
  return RX_TEXT[why] ?? `בתים מהריסיבר (${why})`;
}

export interface LabState {
  running: boolean;
  version?: string | null;
  error?: string | null;
}

interface RfLabBridge {
  start(): Promise<{ ok: boolean; version: string | null; paused: boolean; error?: string }>;
  stop(): Promise<void>;
  send(cmd: Record<string, unknown>): Promise<LabReply>;
  onEvent(cb: (ev: LabEvent) => void): () => void;
  onState(cb: (state: LabState) => void): () => void;
  getGameMode?(): Promise<RfGameConfig>;
  setGameMode?(cfg: RfGameConfig): Promise<{ ok: boolean; error?: string; config?: RfGameConfig }>;
}

/** ריסיבר שנשמר ל«הרכיב החדש במשחק» (electron/rfGameBridge.cjs). */
export interface RfGameSlot {
  type: number;
  min: number;
  max: number;
  path: string | null;
  sn: string | null;
  /** 317 בלבד: הפתיחה מדלגת על הבדיקה של 303S/305V (מהירה יותר). חסר = כמו קודם. */
  skip305?: boolean;
}
/** הבחירה של המחשב הזה: המשחק קולט דרך הרכיב החדש במקום RF317SocketForm. */
export interface RfGameConfig {
  enabled: boolean;
  /** «התחבר לרסיברים מרובים»: false = רסיבר אחד בלבד. חסר = דולק. */
  multi?: boolean;
  slots: RfGameSlot[];
}

function bridge(): RfLabBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const d = (window as unknown as { triviaDesktop?: { rfLab?: RfLabBridge; platform?: string } })
    .triviaDesktop;
  return d?.platform === 'win32' ? d.rfLab : undefined;
}

/** המסך זמין רק ב-EXE ב-Windows (הרכיב הוא exe של Windows). */
export function canUseReceiverLab(): boolean {
  return bridge() !== undefined;
}

export const receiverLab = {
  start: () =>
    bridge()?.start() ??
    Promise.resolve({ ok: false, version: null, paused: false, error: 'no bridge' }),
  stop: () => bridge()?.stop() ?? Promise.resolve(),
  send: (cmd: Record<string, unknown>): Promise<LabReply> =>
    bridge()?.send(cmd) ?? Promise.resolve({ ok: false, error: 'no bridge' }),
  onEvent: (cb: (ev: LabEvent) => void) => bridge()?.onEvent(cb) ?? (() => undefined),
  onState: (cb: (state: LabState) => void) => bridge()?.onState(cb) ?? (() => undefined),
  getGameMode: (): Promise<RfGameConfig | null> => bridge()?.getGameMode?.() ?? Promise.resolve(null),
  setGameMode: (cfg: RfGameConfig) =>
    bridge()?.setGameMode?.(cfg) ?? Promise.resolve({ ok: false, error: 'no bridge' }),
};

// ---------------------------------------------------------------------------
// ספריית היצרן: סוגי ריסיבר, סוגי שאלה, פקודות ישירות.
// ---------------------------------------------------------------------------

/** סוגי הריסיבר של librf21x. 317 עובד בתור 219. */
export const DEVICE_TYPES: { value: number; label: string }[] = [
  { value: 3, label: '219 / 317 (וגם 303S / 305V)' },
  { value: 1, label: '217' },
  { value: 2, label: '218' },
  { value: 4, label: '215' },
  { value: 5, label: '228' },
];

export const QUIZ_TYPES: { value: number; label: string }[] = [
  { value: 2, label: 'שאלה רגילה (Single)' },
  { value: 1, label: 'הראשון שלוחץ (Rush)' },
  { value: 13, label: 'מצב 209 (מדווח גם סוללה)' },
];

/** QT_Control של startQuizDirectly בריסיבר 219/317 (rf219.cpp). */
export const CONTROL = {
  setChannel: 1,
  readChannel: 2,
  setPower: 3,
  readPower: 4,
  powerOffKeypads: 5,
  writeName: 6,
  readName: 7,
  readSn: 8,
  readVersion: 9,
  ping: 14,
  keypadsChannel: 15,
} as const;
export const QT_CONTROL = 10;

/** קוד ל-"כתיבת שם ריסיבר": 20 תווי ASCII אחרי קוד הפקודה. */
export function nameCode(name: string): number[] {
  const code: number[] = [CONTROL.writeName];
  for (let i = 0; i < 20; i++) {
    const c = name.charCodeAt(i);
    code.push(i < name.length && c >= 32 && c < 127 ? c : 32);
  }
  return code;
}

/** SN חוקי לכתיבה: בדיוק 8 ספרות. */
export function isValidSn(sn: string): boolean {
  return /^\d{8}$/.test(sn);
}

// ---------------------------------------------------------------------------
// תיאור הודעה בעברית.
// ---------------------------------------------------------------------------

const POWER_TEXT: Record<string, string> = {
  '1': 'נמוך',
  '2': 'בינוני',
  '3': 'גבוה',
  '0': 'לא ידוע',
};

export interface DescribedMessage {
  kind: 'press' | 'teacher' | 'setId' | 'battery' | 'info';
  text: string;
}

export function describeMessage(m: LabMessage): DescribedMessage {
  switch (m.mtype) {
    case 1:
      return { kind: 'teacher', text: `שלט מנחה ${m.keypad}: ${m.data}` };
    case 2:
      // במצב 209 שאלה 104/106 היא דיווח סוללה (rf219.cpp).
      if (m.quizType === 13 && (m.quizNumber === 104 || m.quizNumber === 106)) {
        return { kind: 'battery', text: `סוללה בשלט ${m.keypad}: רמה ${m.data}` };
      }
      return {
        kind: 'press',
        // מקש «אצבע» מגיע מה-SDK כ-G, כמו 7 ברכיב הישן (F הוא מקש 6).
        text: `שלט ${m.keypad} · ${m.data === 'G' ? 'G (אצבע)' : m.data || '?'}${m.quizType === 13 && m.quizNumber ? ` · שאלה ${m.quizNumber}` : ''}`,
      };
    case 3:
      return {
        kind: 'setId',
        text: m.data === 'Success' ? `השלט קיבל מספר (${m.keypad || 'אושר'})` : 'מתן המספר נכשל',
      };
    case 5:
      return { kind: 'info', text: `SN של הריסיבר: ${m.data}` };
    case 6:
      return { kind: 'info', text: `גרסת הריסיבר: ${m.data}` };
    case 7:
      return { kind: 'info', text: `שם הריסיבר: ${m.data.trim()}` };
    case 8:
      return { kind: 'info', text: `ערוץ הריסיבר: ${m.data === '0' ? 'אוטומטי' : m.data}` };
    case 9:
      return { kind: 'info', text: `עוצמת שידור: ${POWER_TEXT[m.data] ?? m.data}` };
    default:
      return { kind: 'info', text: `הודעה מסוג ${m.mtype}: ${m.data}` };
  }
}

// ---------------------------------------------------------------------------
// לחיצה כפולה: אותו שלט ואותה תשובה בתוך חלון זמן קצר. כשהיא מגיעה מריסיבר
// אחר, שני ריסיברים שומעים את אותו שלט (אותו SN, טווחים חופפים).
// ---------------------------------------------------------------------------

export const DUPLICATE_WINDOW_MS = 400;

export interface DuplicateResult {
  /** הלחיצה הקודמת שהזו כפולה שלה, או null. */
  of: { rid: string; t: number } | null;
  /** הכפולה הגיעה מריסיבר אחר. */
  crossReceiver: boolean;
}

export function createDuplicateTracker(windowMs = DUPLICATE_WINDOW_MS) {
  const last = new Map<string, { rid: string; t: number }>();
  return {
    check(m: { rid: string; keypad: number; data: string; t: number }): DuplicateResult {
      const key = `${m.keypad}|${m.data}`;
      const prev = last.get(key);
      last.set(key, { rid: m.rid, t: m.t });
      if (prev !== undefined && m.t - prev.t >= 0 && m.t - prev.t <= windowMs) {
        return { of: prev, crossReceiver: prev.rid !== m.rid };
      }
      return { of: null, crossReceiver: false };
    },
    reset() {
      last.clear();
    },
  };
}

/** הלחיצה מחוץ לטווח שהריסיבר נפתח איתו (הריסיבר אמור לסנן — אם לא, רואים כאן). */
export function outOfRange(keypad: number, min: number, max: number): boolean {
  return keypad < min || keypad > max;
}

// ---------------------------------------------------------------------------
// חזרה אחרי ניתוק. כל חריץ (טווח + סוג) זוכר את נתיב ה-USB ואת ה-SN של הריסיבר
// שהיה פתוח בו. כשמופיע ריסיבר שאינו פתוח:
//   1. אותה כניסה (אותו נתיב USB) — כל מצב חוץ מ-"sn".
//   2. אותו SN — מצב "auto" ו-"sn". כמה ריסיברים עם אותו SN מתחלפים זה בזה:
//      השלטים מקושרים ל-SN ולא לריסיבר, והטווח נשאר של החריץ.
//   3. בדיוק חריץ אחד אבד ובדיוק ריסיבר אחד הופיע — רק "auto", ומסומן "ניחוש".
//      לא כשה-SN של שניהם ידוע ושונה: זה ריסיבר אחר, והשלטים לא ייקלטו בו.
// ---------------------------------------------------------------------------

export type ReconnectMode = 'auto' | 'sn' | 'port';

export interface LostSlot {
  id: string;
  path: string;
  sn: string | null;
  mode: ReconnectMode;
}
export interface Candidate {
  path: string;
  sn: string | null;
}
export interface ReconnectMatch {
  slotId: string;
  path: string;
  via: 'port' | 'sn' | 'guess';
}

export function matchReconnect(lost: LostSlot[], candidates: Candidate[]): ReconnectMatch[] {
  const out: ReconnectMatch[] = [];
  const freeSlots = new Set(lost.map((s) => s.id));
  const freePaths = new Set(candidates.map((c) => c.path));

  for (const s of lost) {
    if (s.mode === 'sn' || !freePaths.has(s.path)) continue;
    out.push({ slotId: s.id, path: s.path, via: 'port' });
    freeSlots.delete(s.id);
    freePaths.delete(s.path);
  }
  for (const s of lost) {
    if (!freeSlots.has(s.id) || s.mode === 'port' || s.sn === null) continue;
    const c = candidates.find((x) => freePaths.has(x.path) && x.sn === s.sn);
    if (c === undefined) continue;
    out.push({ slotId: s.id, path: c.path, via: 'sn' });
    freeSlots.delete(s.id);
    freePaths.delete(c.path);
  }
  const autoLeft = lost.filter((s) => freeSlots.has(s.id) && s.mode === 'auto');
  const othersLeft = lost.filter((s) => freeSlots.has(s.id) && s.mode !== 'auto');
  if (autoLeft.length === 1 && othersLeft.length === 0 && freePaths.size === 1) {
    const [path] = [...freePaths];
    const slot = autoLeft[0]!;
    const cand = candidates.find((c) => c.path === path);
    // SN ידוע ושונה = ריסיבר אחר, שהשלטים של החריץ לא מקושרים אליו: לא מנחשים.
    const differs = slot.sn !== null && cand?.sn != null && cand.sn !== slot.sn;
    if (!differs) out.push({ slotId: slot.id, path: path!, via: 'guess' });
  }
  return out;
}

/** SN שמשותף ליותר מחריץ אחד — אז כניסת ה-USB היא שמבדילה ביניהם. */
export function sharedSerials(slots: { sn: string | null }[]): Set<string> {
  const count = new Map<string, number>();
  for (const s of slots) if (s.sn !== null) count.set(s.sn, (count.get(s.sn) ?? 0) + 1);
  return new Set([...count].filter(([, n]) => n > 1).map(([sn]) => sn));
}

/** טווחים חופפים בין חריצים פתוחים עם אותו SN — אז שני ריסיברים יקלטו אותה לחיצה. */
export function overlappingRanges(
  slots: { id: string; sn: string | null; min: number; max: number }[],
): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      const a = slots[i]!;
      const b = slots[j]!;
      if (a.sn === null || a.sn !== b.sn) continue;
      if (a.min <= b.max && b.min <= a.max) out.push([a.id, b.id]);
    }
  }
  return out;
}
