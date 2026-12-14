// @ts-check
/**
 * המהדורה החינמית מול המערכת (בקשת נסים 2026-12-14: «צריך להכניס מייל של מי
 * שמתפעל את התוכנה על כל התקנה וכשהמחשב מתחבר לאינטרנט זה ישלח לנו את המייל
 * ויהיה לנו כפתור של השבתה»).
 *
 * - בפתיחה הראשונה התוכנה מבקשת את המייל של מי שמפעיל אותה, ונשמר כאן
 *   (free-install.json בתיקיית הנתונים). בלי מייל המסך הראשי אינו נפתח.
 * - הזהות היא אותו מספר בן 8 ספרות וסוד של deviceIdentity.cjs (בתיקיית
 *   הנתונים של המהדורה החינמית, נפרדת מהמלאה).
 * - כשיש אינטרנט, בדיקה ל-free-offline-checkin: המספר, הסוד, המייל, הגרסה
 *   והמחשב. התשובה אומרת רק אם ההתקנה הושבתה. המהדורה החינמית לעולם אינה
 *   מקבלת משחקים או אישורים מהמערכת.
 * - ההשבתה כמו במהדורה המלאה: התוכנה פתוחה תמיד, וננעלת רק אחרי תשובה
 *   מוצלחת שאמרה במפורש `blocked: true` על המספר שלה (נשמר ב-device.json,
 *   ולכן נשאר גם בלי רשת), עד תשובה מוצלחת שאינה אומרת זאת. בלי אינטרנט,
 *   שרת שלא עונה או תקלה — כמו שהיה.
 *
 * הרשת מוזרקת (post) — ראו tests/freeInstall.test.ts.
 */
const fs = require('node:fs');
const path = require('node:path');
const identity = require('./deviceIdentity.cjs');
const { publicDevice } = require('./deviceSync.cjs');

const EMAIL_MAX = 254;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_POLL_SECONDS = 600;

/** @param {string} userData */
function installPath(userData) {
  return path.join(userData, 'free-install.json');
}

/**
 * מייל תקין, מנורמל (רווחים ואותיות קטנות), או null.
 * @param {unknown} v
 * @returns {string | null}
 */
function cleanEmail(v) {
  if (typeof v !== 'string') return null;
  const e = v.trim().toLowerCase();
  return e.length > 0 && e.length <= EMAIL_MAX && EMAIL_RE.test(e) ? e : null;
}

/**
 * המייל ששמור במחשב, או null.
 * @param {string} userData
 * @returns {string | null}
 */
function readEmail(userData) {
  try {
    return cleanEmail(JSON.parse(fs.readFileSync(installPath(userData), 'utf8'))?.email);
  } catch {
    return null;
  }
}

/**
 * שמירת המייל. מחזיר את המייל המנורמל, או null כשאינו תקין (ואז לא נשמר כלום).
 * @param {string} userData
 * @param {unknown} email
 * @returns {string | null}
 */
function saveEmail(userData, email) {
  const clean = cleanEmail(email);
  if (clean === null) return null;
  const file = installPath(userData);
  const tmp = `${file}.saving`;
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ email: clean, savedAt: Date.now() }, null, 2));
  fs.renameSync(tmp, file);
  return clean;
}

/** @param {unknown} v */
function pollSeconds(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 30 && n <= 86400 ? Math.round(n) : DEFAULT_POLL_SECONDS;
}

/**
 * בדיקה אחת. בלי מייל — אין מה לשלוח (state 'off').
 * @param {{
 *   userData: string,
 *   post: (body: Record<string, unknown>) => Promise<{ status: number, body: unknown }>,
 *   appVersion: string,
 *   hostname: string,
 *   platform: string,
 *   rand?: import('./deviceIdentity.cjs').Random,
 * }} deps
 */
async function checkinFree(deps) {
  const { userData, post, appVersion, hostname, platform, rand } = deps;
  let conflicts = 0;
  for (;;) {
    const device = identity.loadDevice(userData, rand);
    const email = readEmail(userData);
    if (email === null) return { state: /** @type {const} */ ('off'), device: publicDevice(device) };
    /** @type {{ status: number, body: unknown }} */
    let res;
    try {
      res = await post({
        installId: device.id,
        secret: device.secret,
        email,
        appVersion,
        hostname,
        platform,
        // מה שהמחשב מחזיק עכשיו — כך המנהל רואה אם ההשבתה (או הביטול שלה) הגיעה.
        blocked: device.blocked,
      });
    } catch (err) {
      return { state: /** @type {const} */ ('offline'), device: publicDevice(device), error: /** @type {Error} */ (err).message };
    }
    const body = /** @type {Record<string, unknown> | null} */ (res.body !== null && typeof res.body === 'object' ? res.body : null);
    if (res.status === 200 && body?.ok === true) {
      const blocked = body.blocked === true && body.installId === device.id;
      const updated = { ...device, registered: true, blocked };
      identity.saveDevice(userData, updated);
      return {
        state: /** @type {const} */ ('ok'),
        device: publicDevice(updated),
        pollSeconds: pollSeconds(body.pollSeconds),
        blockChanged: blocked !== device.blocked,
      };
    }
    if (res.status === 409 && conflicts === 0) {
      // המספר תפוס בהתקנה אחרת (תיקיית נתונים שהועתקה) — מספר חדש, פעם אחת.
      conflicts += 1;
      identity.regenerateDevice(userData, device, rand);
      continue;
    }
    if (res.status === 429) return { state: /** @type {const} */ ('busy'), device: publicDevice(device) };
    if (res.status === 404) return { state: /** @type {const} */ ('unavailable'), device: publicDevice(device) };
    const message = typeof body?.error === 'string' ? body.error : '';
    return {
      state: /** @type {const} */ ('error'),
      device: publicDevice(device),
      error: `HTTP ${res.status}${message ? `: ${message}` : ''}`,
    };
  }
}

module.exports = { cleanEmail, readEmail, saveEmail, checkinFree, installPath, DEFAULT_POLL_SECONDS };
