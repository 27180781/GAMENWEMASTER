// @ts-check
/**
 * העתקת חבילת ZIP עם קובץ קטן נוסף בשורש, בלי לטעון את החבילה לזיכרון.
 *
 * למה: «ייצוא המשחק לקובץ» מעתיק את חבילת המשחק כמו שהיא, אבל השמות שהוקלדו
 * ב«שמות וקבוצות» שמורים רק בתוכנה עצמה. כדי שיעברו עם הקובץ למחשב אחר,
 * הייצוא מוסיף לחבילה את trivia-roster.json. חבילה של משחק יכולה לשקול מאות
 * MB של וידאו, ולכן היא לא נטענת (JSZip): הבתים עד הספרייה המרכזית מועתקים
 * בזרימה כמו שהם, אחריהם נכתב הקובץ החדש, ואז ספרייה מרכזית חדשה: הרשומות
 * הישנות כמו שהן, בלי רשומה קודמת באותו שם, ועוד רשומה לקובץ החדש.
 *
 * zip64, חבילה מפוצלת לכמה דיסקים, או ספרייה מרכזית שלא נקראת: false, והקורא
 * מעתיק את החבילה בלי הקובץ הנוסף. טהור (בלי Electron), ראו tests/zipAppend.test.ts.
 */
const fs = require('node:fs');
const { pipeline } = require('node:stream/promises');
const { crc32Update, dosDateTime } = require('./zipStore.cjs');
const { MAX_EOCD_SCAN } = require('./zipIntegrity.cjs');

const MAX_ZIP32 = 0xffffffff;
const FLAG_UTF8 = 0x0800; // ביט 11: שם הקובץ ב-UTF-8

/** @param {number} n */
function u16(n) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n, 0);
  return b;
}
/** @param {number} n */
function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0, 0);
  return b;
}

/**
 * הספרייה המרכזית של החבילה כבתים, רשומה אחרי רשומה.
 * @param {string} file
 * @returns {{ cdOffset: number, records: { name: string, raw: Buffer }[] } | null}
 */
function readCentralRecords(file) {
  /** @type {number} */
  let fd;
  try {
    fd = fs.openSync(file, 'r');
  } catch {
    return null;
  }
  try {
    const size = fs.fstatSync(fd).size;
    if (size < 22) return null;
    const tailLen = Math.min(size, MAX_EOCD_SCAN);
    const tail = Buffer.alloc(tailLen);
    fs.readSync(fd, tail, 0, tailLen, size - tailLen);
    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === 0x06054b50 && i + 22 + tail.readUInt16LE(i + 20) === tailLen) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return null;
    const disk = tail.readUInt16LE(eocd + 4);
    const cdDisk = tail.readUInt16LE(eocd + 6);
    const countOnDisk = tail.readUInt16LE(eocd + 8);
    const count = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (disk !== 0 || cdDisk !== 0 || countOnDisk !== count) return null;
    if (count === 0xffff || cdSize === MAX_ZIP32 || cdOffset === MAX_ZIP32) return null;
    const eocdAt = size - tailLen + eocd;
    // הספרייה המרכזית צמודה לרשומת הסיום. משהו ביניהן (למשל zip64) = לא נתמך.
    if (cdOffset + cdSize !== eocdAt) return null;
    const cd = Buffer.alloc(cdSize);
    if (cdSize > 0 && fs.readSync(fd, cd, 0, cdSize, cdOffset) !== cdSize) return null;
    /** @type {{ name: string, raw: Buffer }[]} */
    const records = [];
    let p = 0;
    for (let n = 0; n < count; n += 1) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) return null;
      const compressedSize = cd.readUInt32LE(p + 20);
      const plainSize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      const localOffset = cd.readUInt32LE(p + 42);
      if (compressedSize === MAX_ZIP32 || plainSize === MAX_ZIP32 || localOffset === MAX_ZIP32) return null;
      const end = p + 46 + nameLen + extraLen + commentLen;
      if (end > cd.length || localOffset >= cdOffset) return null;
      records.push({ name: cd.subarray(p + 46, p + 46 + nameLen).toString('utf8'), raw: cd.subarray(p, end) });
      p = end;
    }
    if (p !== cd.length) return null;
    return { cdOffset, records };
  } catch {
    return null;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * כותב ל-`dest` עותק של `src` שבו הקובץ `name` (בשורש החבילה) מכיל את `data`.
 * קובץ קודם באותו שם (בלי הבדל אותיות) יוצא מהספרייה המרכזית, והבתים שלו
 * נשארים בחבילה בלי הפניה. false = החבילה במבנה שלא נתמך כאן, ושום דבר לא נכתב.
 * @param {string} src
 * @param {string} dest
 * @param {string} name
 * @param {Buffer | string} data
 * @returns {Promise<boolean>}
 */
async function copyZipWithFile(src, dest, name, data) {
  const dir = readCentralRecords(src);
  if (dir === null) return false;
  const bytes = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
  const nameBuf = Buffer.from(name, 'utf8');
  const key = name.toLowerCase();
  const kept = dir.records.filter((r) => r.name.toLowerCase() !== key);
  const count = kept.length + 1;
  if (count >= 0xffff) return false;

  const crc = (crc32Update(0xffffffff, bytes) ^ 0xffffffff) >>> 0;
  const { time, date } = dosDateTime(new Date());
  const localAt = dir.cdOffset;
  const local = Buffer.concat([
    u32(0x04034b50),
    u16(20),
    u16(FLAG_UTF8),
    u16(0), // STORE
    u16(time),
    u16(date),
    u32(crc),
    u32(bytes.length),
    u32(bytes.length),
    u16(nameBuf.length),
    u16(0),
    nameBuf,
  ]);
  const central = Buffer.concat([
    u32(0x02014b50),
    u16(20), // נוצר על ידי
    u16(20), // גרסה נדרשת
    u16(FLAG_UTF8),
    u16(0),
    u16(time),
    u16(date),
    u32(crc),
    u32(bytes.length),
    u32(bytes.length),
    u16(nameBuf.length),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    u32(0),
    u32(localAt),
    nameBuf,
  ]);
  const cdBody = Buffer.concat([...kept.map((r) => r.raw), central]);
  const cdStart = localAt + local.length + bytes.length;
  if (cdStart + cdBody.length + 22 > MAX_ZIP32) return false;
  const end = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(count),
    u16(count),
    u32(cdBody.length),
    u32(cdStart),
    u16(0),
  ]);

  if (localAt > 0) {
    // end כולל את הבית האחרון.
    await pipeline(fs.createReadStream(src, { start: 0, end: localAt - 1 }), fs.createWriteStream(dest));
  } else {
    fs.writeFileSync(dest, Buffer.alloc(0));
  }
  fs.appendFileSync(dest, Buffer.concat([local, bytes, cdBody, end]));
  return true;
}

/**
 * כמו copyZipWithFile, ישר לקובץ שהמשתמש בחר: החבילה נכתבת קודם ל-`${dest}.part`,
 * ורק כשהיא שלמה היא מחליפה את `dest` (גם קובץ קיים באותו שם, בפעולה אחת).
 * ייצוא שנקטע באמצע לא משאיר קובץ חתוך בשם שבחרו, וקובץ קודם בשם הזה נשאר
 * כמו שהיה עד ההחלפה. false = החבילה במבנה שלא נתמך, ושום דבר לא נכתב.
 * @param {string} src
 * @param {string} dest
 * @param {string} name
 * @param {Buffer | string} data
 * @returns {Promise<boolean>}
 */
async function exportZipWithFile(src, dest, name, data) {
  const tmp = `${dest}.part`;
  try {
    if (!(await copyZipWithFile(src, tmp, name, data))) return false;
    try {
      fs.renameSync(tmp, dest);
    } catch {
      // ההחלפה נכשלה (למשל קובץ קיים לקריאה בלבד ב-Windows): מוחקים אותו ומנסים שוב.
      fs.rmSync(dest, { force: true });
      fs.renameSync(tmp, dest);
    }
    return true;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

module.exports = { copyZipWithFile, exportZipWithFile, readCentralRecords };
