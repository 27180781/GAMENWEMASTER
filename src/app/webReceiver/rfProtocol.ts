/**
 * פרוטוקול הריסיברים (משפחת RF219: ה-317, וה-219/317 שתוכנת ההפעלה פותחת), בשביל
 * קליטת שלטים בדפדפן דרך WebHID. הועתק מה-CRM (src/lib/inventory/receiver/rfProtocol.ts
 * ב-click-connect-crm), שם הוא קולט שלטים בהוצאת ציוד, ושם הוא הועתק מספריית
 * היצרן librf21x v399 (native/rf-receiver/vendor: rf21x/rf219.cpp, gsp/gsp-hid.cpp).
 * פונקציות טהורות בלבד, כדי שייבדקו בלי מכשיר; החיבור עצמו ב-rfHid.ts.
 *
 * הריסיבר הוא גשר CP2110 של Silicon Labs שנראה כ-HID. הגדרות ה-UART נשלחות
 * כ-feature reports ‏(0x50 הגדרה, 0x43 ניקוי, 0x41 הפעלה), והנתונים כ-reports שמספרם
 * הוא מספר הבתים שאחריו (1..63). על זרם הבתים:
 *   פקודה : 0x35 0x96 <אורך> <בתים…> <xor של הבתים>
 *   נכנס  : 0x27 0xA5 <אורך> <בתים…> <xor של הבתים>
 * לחיצה (data[0] = 0x32 במצב 219) נושאת את מספר השלט: (data[1] & 0x7F) + 8 * data[2],
 * ובמצב «שאלה רגילה» (Single) את הכפתור ב-data[3]: 1 = A … 7 = G (אצבע/F), כמו
 * ש-rf219.cpp כותב אותו ('A' + data[3] - 1) ו-rfGameBridge.cjs ממיר בחזרה למספר.
 */

/** Silicon Labs — הגשר שכל הריסיברים במשפחה משתמשים בו. */
export const RF_VENDOR_ID = 0x10c4;
/** מזהה המוצר של הריסיברים הוותיקים; שבבי CP2110 חדשים מגיעים עם אחר ועם השם הזה. */
export const RF_PRODUCT_ID = 0x1819;
export const RF_PRODUCT_NAME = 'HID Audience Response System';

/** מהירות ה-UART שבה rf219.cpp פותח 219/317. */
export const RF219_BAUD = 256000;

/** הטווח שתוכנת ההפעלה פותחת בחיבור אוטומטי (AUTO_SLOT ב-rfGameBridge.cjs). */
export const RF_DEFAULT_RANGE = Object.freeze({ min: 1, max: 650 });
/** המזהה הגבוה ביותר שפקודת הטווח יכולה לשאת (max / 8 בבית אחד). */
export const RF_MAX_KEYPAD = 2047;

export interface KeypadRange {
  min: number;
  max: number;
}

const byteAt = (buf: ArrayLike<number>, i: number): number => buf[i] ?? 0;

/** Feature report 0x50: הגדרת UART (baud big-endian, בלי זוגיות, בלי בקרת זרימה, 8 ביט). */
export function uartConfigReport(baud = RF219_BAUD): Uint8Array {
  return new Uint8Array([
    (baud >>> 24) & 0xff,
    (baud >>> 16) & 0xff,
    (baud >>> 8) & 0xff,
    baud & 0xff,
    0x00,
    0x00,
    0x03,
    0x00,
  ]);
}

/** חבילת פקודה: כותרת, אורך, הבתים וה-xor שלהם. */
export function commandPackage(cmd: readonly number[]): Uint8Array {
  const out = new Uint8Array(cmd.length + 4);
  out[0] = 0x35;
  out[1] = 0x96;
  out[2] = cmd.length;
  let x = 0;
  cmd.forEach((b, i) => {
    out[3 + i] = b & 0xff;
    x ^= b & 0xff;
  });
  out[cmd.length + 3] = x;
  return out;
}

/** רצף הפתיחה של rf219.cpp: חיבור, טווח שלטים, פתיחה, ואז «שאלה רגילה» (כל הכפתורים). */
export const CMD_CONNECT: readonly number[] = [0x10, 0x00];
export const CMD_OPEN: readonly number[] = [0x12, 0x00];
export function cmdSetRange(minId: number, maxId: number): number[] {
  return [0x14, minId % 8, Math.floor(minId / 8), maxId % 8, Math.floor(maxId / 8)];
}
/** QT_Single: typeCode 0 עם דגל «שאלה חדשה» 0x20, עשר אפשרויות. */
export const CMD_START_SINGLE: readonly number[] = [0x15, 0x20, 10];

/** מפצל בתים ל-reports של הגשר: מספר ה-report = כמה בתים אחריו (עד 63). */
export function outputReports(bytes: Uint8Array): { reportId: number; data: Uint8Array }[] {
  const out: { reportId: number; data: Uint8Array }[] = [];
  for (let i = 0; i < bytes.length; i += 63) {
    const chunk = bytes.slice(i, i + 63);
    out.push({ reportId: chunk.length, data: chunk });
  }
  return out;
}

/** הבתים של report נכנס: reportId הבתים הראשונים (הגשר מרפד את השאר). */
export function inputReportBytes(reportId: number, data: Uint8Array): Uint8Array {
  if (reportId < 1 || reportId > 63) return new Uint8Array(0);
  return data.slice(0, Math.min(reportId, data.length));
}

export interface RfPackage {
  /** המטען: data[0] הוא הסוג (0x10 חיבור, 0x14 טווח, 0x12 פתיחה, 0x15 התחלה, 0x32 לחיצה…). */
  data: number[];
}

export interface RfPress {
  keypadId: number;
  /** הכפתור כמו בתוכנת ההפעלה: 1 = A … 7 = G («אצבע» / F), 8 = H. */
  button: number;
}

function checkPackage(buf: readonly number[], at: number, len: number): boolean {
  if (len < 4 || byteAt(buf, at) !== 0x27 || byteAt(buf, at + 1) !== 0xa5 || byteAt(buf, at + 2) !== len - 4) {
    return false;
  }
  let x = 0;
  for (let k = at + 3; k < at + len - 1; k++) x ^= byteAt(buf, k);
  return byteAt(buf, at + len - 1) === x;
}

/**
 * חוצץ שחותך חבילות שלמות מהזרם, כמו RF219::dataRecvEvent: בתים שאינם חבילה
 * מדולגים אחד-אחד, וחבילה שסופה עוד לא הגיע ממתינה לדחיפה הבאה.
 */
export class RfStream {
  private buf: number[] = [];

  push(bytes: ArrayLike<number>): RfPackage[] {
    for (let i = 0; i < bytes.length; i++) this.buf.push(byteAt(bytes, i) & 0xff);
    if (this.buf.length > 4096) this.buf = this.buf.slice(-1024);
    const out: RfPackage[] = [];
    let i = 0;
    let index = 0;
    while (i < this.buf.length) {
      if (i + 2 >= this.buf.length) break;
      const len = byteAt(this.buf, i + 2) + 4;
      if (i + len <= this.buf.length && checkPackage(this.buf, i, len)) {
        out.push({ data: this.buf.slice(i + 3, i + len - 1) });
        i += len;
        index = i;
      } else if (i + len > this.buf.length && byteAt(this.buf, i) === 0x27 && byteAt(this.buf, i + 1) === 0xa5) {
        break; // תחילת חבילה שסופה עוד לא הגיע
      } else {
        i++;
        index = i;
      }
    }
    this.buf = this.buf.slice(index);
    return out;
  }
}

/** כפתור תקין כמו letterToButton ב-rfGameBridge.cjs: 1..8, אחרת null. */
function validButton(b: number): number | null {
  return Number.isInteger(b) && b >= 1 && b <= 8 ? b : null;
}

/**
 * לחיצה במצב 219, או null לכל דבר אחר (תשובות לפקודות, מקשי מורה, זבל). מזהה
 * בלתי-אפשרי או מחוץ לטווח שהריסיבר נפתח איתו נזרק (ההגנה של #159).
 */
export function pressOf(pkg: RfPackage, range: KeypadRange = RF_DEFAULT_RANGE): RfPress | null {
  const d = pkg.data;
  if (byteAt(d, 0) !== 0x32 || d.length < 4) return null;
  const keypadId = (byteAt(d, 1) & 0x7f) + 8 * byteAt(d, 2);
  if (keypadId < 1 || keypadId < range.min || keypadId > range.max) return null;
  const button = validButton(byteAt(d, 3));
  return button === null ? null : { keypadId, button };
}

/** האם החבילה ענתה על הפקודה (אותו סוג, ובפתיחה/התחלה גם דגל ההצלחה). */
export function answers(pkg: RfPackage, cmd: readonly number[]): boolean {
  if (byteAt(pkg.data, 0) !== byteAt(cmd, 0)) return false;
  if (cmd[0] === 0x12 || cmd[0] === 0x15) return pkg.data[1] === 1;
  return true;
}

/** בונה חבילה נכנסת (בדיקות). */
export function incomingPackage(data: readonly number[]): Uint8Array {
  const out = new Uint8Array(data.length + 4);
  out[0] = 0x27;
  out[1] = 0xa5;
  out[2] = data.length;
  let x = 0;
  data.forEach((b, i) => {
    out[3 + i] = b;
    x ^= b;
  });
  out[data.length + 3] = x;
  return out;
}

/** חבילת הלחיצה ששלט שולח (בדיקות). */
export function pressPackage(keypadId: number, button = 1): Uint8Array {
  return incomingPackage([0x32, keypadId % 8, Math.floor(keypadId / 8), button, 0, 0, 0]);
}

// ───────────── משפחת RF217 (ריסיברים ישנים; rf21x/rf217.cpp) ─────────────
// ריסיבר שלא עונה ללחיצת היד של 219 נבדק כ-217: פקודה = הבתים וה-xor שלהם בלי
// כותרת, ב-115200 (ואז 28800), וכל מה שהוא שולח הוא חבילה של 3 בתים
// [b0 (ביט עליון כבוי), b1, b0 ^ b1]. לחיצה: ביטים 5–6 של b0 = 1; מזהה =
// (b0 & 0x1F) * 16 + (b1 & 0x0F); כפתור = ((b1 & 0x70) >> 4) + 1. תשובת החיבור מתחילה ב-0x78.

export const RF217_BAUDS: readonly number[] = [115200, 28800];

export function command217(cmd: readonly number[]): Uint8Array {
  const out = new Uint8Array(cmd.length + 1);
  let x = 0;
  cmd.forEach((b, i) => {
    out[i] = b & 0xff;
    x ^= b & 0xff;
  });
  out[cmd.length] = x;
  return out;
}

export function cmdConnect217(maxId: number): number[] {
  return [0x70 | (maxId % 0x10), 0x80 | Math.floor(maxId / 0x10)];
}
export const CMD_START_217: readonly number[] = [0x5a, 0x80];

/** חותך חבילות של 3 בתים מזרם 217 (זבל מדולג בית-בית, כמו RF217::dataRecvEvent). */
export class Rf217Stream {
  private buf: number[] = [];

  push(bytes: ArrayLike<number>): [number, number][] {
    for (let i = 0; i < bytes.length; i++) this.buf.push(byteAt(bytes, i) & 0xff);
    const out: [number, number][] = [];
    let i = 0;
    while (i + 2 < this.buf.length) {
      const a = byteAt(this.buf, i);
      const b = byteAt(this.buf, i + 1);
      const c = byteAt(this.buf, i + 2);
      if ((a & 0x80) === 0 && c === (a ^ b)) {
        out.push([a, b]);
        i += 3;
      } else {
        i++;
      }
    }
    this.buf = this.buf.slice(i);
    return out;
  }
}

export function press217(pkg: readonly [number, number], range: KeypadRange = RF_DEFAULT_RANGE): RfPress | null {
  const [a, b] = pkg;
  if ((a & 0x60) >> 5 !== 1) return null;
  const keypadId = (a & 0x1f) * 0x10 + (b & 0x0f);
  if (keypadId < 1 || keypadId < range.min || keypadId > range.max) return null;
  const button = validButton(((b & 0x70) >> 4) + 1);
  return button === null ? null : { keypadId, button };
}

/** לחיצה כפי שריסיבר 217 שולח אותה (בדיקות). */
export function press217Package(keypadId: number, button = 1): Uint8Array {
  const a = 0x20 | Math.floor(keypadId / 0x10);
  const b = (((button - 1) & 0x07) << 4) | (keypadId % 0x10);
  return new Uint8Array([a, b, a ^ b]);
}
