// @ts-check
/**
 * המהדורה החינמית מול המערכת (בקשת נסים 2026-12-14: «צריך להכניס מייל של מי
 * שמתפעל את התוכנה על כל התקנה וכשהמחשב מתחבר לאינטרנט זה ישלח לנו את המייל
 * ויהיה לנו כפתור של השבתה»).
 *
 * - בפתיחה הראשונה התוכנה מבקשת את המייל של מי שמפעיל אותה, ונשמר כאן
 *   (free-install.json בתיקיית הנתונים), יחד עם אישור תנאי השימוש
 *   (electron/freeTerms.json, בקשת נסים 2026-12-15: «חתימה על שימוש עצמאי בלבד
 *   ולא להעברה, ושאנחנו יכולים להשבית במקרה הפרה»). בלי מייל ואישור של הגרסה
 *   הנוכחית של התנאים המסך הראשי אינו נפתח, והבדיקה אינה יוצאת.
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
const TERMS = require('./freeTerms.json');

/**
 * גרסת תנאי השימוש הנוכחית (electron/freeTerms.json). מייל שנשמר עם גרסה אחרת
 * (או בלי גרסה, לפני 2026-12-15) אינו נחשב: המסך מבקש מייל ואישור מחדש.
 */
const TERMS_VERSION = String(TERMS.version);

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
 * מה ששמור במחשב: המייל (גם כשהתנאים שאושרו ישנים, למילוי מראש במסך), ומתי
 * אושרה הגרסה הנוכחית של התנאים (null = לא אושרה).
 * @param {string} userData
 * @returns {{ email: string | null, termsAcceptedAt: number | null }}
 */
function readInstall(userData) {
  try {
    const raw = JSON.parse(fs.readFileSync(installPath(userData), 'utf8'));
    const at = Number(raw?.termsAcceptedAt);
    const accepted = raw?.termsVersion === TERMS_VERSION && Number.isSafeInteger(at) && at > 0;
    return { email: cleanEmail(raw?.email), termsAcceptedAt: accepted ? at : null };
  } catch {
    return { email: null, termsAcceptedAt: null };
  }
}

/**
 * המייל ששמור במחשב, רק כשהתנאים הנוכחיים אושרו איתו; אחרת null (והמסך
 * הראשי אינו נפתח עד שמאשרים).
 * @param {string} userData
 * @returns {string | null}
 */
function readEmail(userData) {
  const saved = readInstall(userData);
  return saved.termsAcceptedAt === null ? null : saved.email;
}

/**
 * שמירת המייל ואישור התנאים. מחזיר את המייל המנורמל, או null כשהמייל אינו
 * תקין או שהאישור אינו לגרסה הנוכחית של התנאים (ואז לא נשמר כלום).
 * @param {string} userData
 * @param {unknown} email
 * @param {unknown} termsVersion
 * @param {number} [now]
 * @returns {string | null}
 */
function saveEmail(userData, email, termsVersion, now = Date.now()) {
  const clean = cleanEmail(email);
  if (clean === null || termsVersion !== TERMS_VERSION) return null;
  const file = installPath(userData);
  const tmp = `${file}.saving`;
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(
    tmp,
    JSON.stringify({ email: clean, savedAt: now, termsVersion: TERMS_VERSION, termsAcceptedAt: now }, null, 2),
  );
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
    const saved = readInstall(userData);
    const email = saved.termsAcceptedAt === null ? null : saved.email;
    if (email === null || saved.termsAcceptedAt === null) return { state: /** @type {const} */ ('off'), device: publicDevice(device) };
    /** @type {{ status: number, body: unknown }} */
    let res;
    try {
      res = await post({
        installId: device.id,
        secret: device.secret,
        email,
        // מתי מי שמפעיל את התוכנה אישר את תנאי השימוש, ואיזו גרסה שלהם.
        termsVersion: TERMS_VERSION,
        termsAcceptedAt: new Date(saved.termsAcceptedAt).toISOString(),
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

module.exports = { TERMS_VERSION, cleanEmail, readInstall, readEmail, saveEmail, checkinFree, installPath, DEFAULT_POLL_SECONDS };
