// @ts-check
/**
 * החוזה בין «עוזר השלטים» לבין המשחק בדפדפן (src/app/webClickers.ts — לשמור זהים):
 *
 *   ws://127.0.0.1:27181/clickers
 *   עוזר → דף : {"t":"hello","app":"havaya-clicker-helper","version":"1.0.0","proto":1}
 *              {"t":"key","button":1..8,"remoteId":1..9999}       לחיצה (7 = «אצבע» / F)
 *              {"t":"status","code":9|10|11|12,"status":"connected"|…,"receivers":N}
 *              {"t":"client","connected":true|false}             רכיב הקליטה רץ / נעצר
 *   דף → עוזר : {"cmd":"start"} — המשחק במצב שלטים: לפתוח את הריסיברים
 *              {"cmd":"stop"}  — לשחרר אותם (תוכנת ההפעלה או ה-CRM יוכלו לפתוח)
 *
 * הריסיבר פתוח רק כל עוד יש לפחות דף אחד שביקש start, ונסגר כמה שניות אחרי
 * שהאחרון עזב (רענון של הדף לא מנתק את הריסיבר).
 */

const PORT = 27181;
const PATH = '/clickers';
const APP = 'havaya-clicker-helper';
const PROTO = 1;

/** אתרי המנוע. רק הם רשאים להתחבר (Origin). */
const ALLOWED_ORIGINS = new Set(['https://gamemwemaster.caprover.clicker.co.il']);

/**
 * @param {string} origin
 * @returns {boolean}
 */
function allowOrigin(origin) {
  if (ALLOWED_ORIGINS.has(origin)) return true;
  // פיתוח מקומי (vite) ובדיקות.
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

/**
 * כתובת מקומית בלבד — הגנה מדף שמפנה שם אחר ל-127.0.0.1 (DNS rebinding).
 * @param {string} host
 * @returns {boolean}
 */
function allowHost(host) {
  return host === `127.0.0.1:${PORT}` || host === `localhost:${PORT}`;
}

/**
 * פקודה מהדף, או null.
 * @param {string} text
 * @returns {'start' | 'stop' | null}
 */
function parseCommand(text) {
  if (text.length > 200) return null;
  try {
    const obj = JSON.parse(text);
    if (obj !== null && typeof obj === 'object' && (obj.cmd === 'start' || obj.cmd === 'stop')) return obj.cmd;
  } catch {
    /* לא JSON */
  }
  return null;
}

module.exports = { PORT, PATH, APP, PROTO, ALLOWED_ORIGINS, allowOrigin, allowHost, parseCommand };
