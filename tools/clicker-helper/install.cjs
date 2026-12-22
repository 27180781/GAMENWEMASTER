// @ts-check
/**
 * התקנה חד-פעמית של «עוזר השלטים» ב-Windows, בלי הרשאות מנהל:
 *   • הקובץ מועתק ל-%LOCALAPPDATA%\HavayaClickerHelper\ClickerHelper.exe
 *   • רשומת הפעלה אוטומטית ב-HKCU\…\Run — העוזר עולה לבד עם כל כניסה ל-Windows
 *   • rf-receiver.exe (רכיב הקליטה של ה-EXE) נפרס לידו מתוך הקובץ עצמו
 * הפעלה חוזרת של קובץ ההורדה (גרסה חדשה) מחליפה את המותקן ומפעילה אותו.
 * החלקים הטהורים (נתיבים, פקודות, הודעות) כאן כדי שאפשר לבדוק אותם בלי Windows.
 */

const path = require('node:path');

const APP_DIR_NAME = 'HavayaClickerHelper';
const EXE_NAME = 'ClickerHelper.exe';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_VALUE = 'HavayaClickerHelper';
const BACKGROUND_FLAG = '--background';

/**
 * @param {Record<string, string | undefined>} env
 * @returns {string}
 */
function installDir(env) {
  const base = env.LOCALAPPDATA ?? path.win32.join(env.USERPROFILE ?? 'C:\\', 'AppData', 'Local');
  return path.win32.join(base, APP_DIR_NAME);
}

/**
 * @param {string} exePath
 * @param {string} dir
 */
function isInstalledCopy(exePath, dir) {
  return path.win32.resolve(exePath).toLowerCase() === path.win32.join(dir, EXE_NAME).toLowerCase();
}

/**
 * הפקודה שרשומת ההפעלה מריצה.
 * @param {string} dir
 */
function runCommand(dir) {
  return `"${path.win32.join(dir, EXE_NAME)}" ${BACKGROUND_FLAG}`;
}

/** @param {string} dir */
function regAddArgs(dir) {
  return ['add', RUN_KEY, '/v', RUN_VALUE, '/t', 'REG_SZ', '/d', runCommand(dir), '/f'];
}

function regDeleteArgs() {
  return ['delete', RUN_KEY, '/v', RUN_VALUE, '/f'];
}

/**
 * חלון הודעה של Windows דרך PowerShell. הטקסט עובר ב-EncodedCommand (UTF-16LE),
 * כי עברית בשורת הפקודה נשברת בקידוד של המסוף.
 * @param {string} title
 * @param {string} text
 * @returns {string[]}
 */
function messageBoxArgs(title, text) {
  const q = (/** @type {string} */ s) => `'${s.replace(/'/g, "''")}'`;
  const script =
    'Add-Type -AssemblyName PresentationFramework;' +
    `[System.Windows.MessageBox]::Show(${q(text)}, ${q(title)}, 'OK', 'Information', 'OK', 'RtlReading') | Out-Null`;
  return ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')];
}

const INSTALLED_TITLE = 'עוזר השלטים — חוויה בקליק';
const INSTALLED_TEXT =
  'עוזר השלטים הותקן ופועל.\n\n' +
  'מעכשיו הוא עולה לבד עם המחשב. חברו את הריסיבר ופתחו את המשחק בדפדפן — ' +
  'הלחיצות על השלטים יגיעו אליו לבד.\n\n' +
  'בפעם הראשונה הדפדפן ישאל אם לאפשר לאתר גישה לרשת המקומית: יש לאשר.';

module.exports = {
  APP_DIR_NAME,
  EXE_NAME,
  RUN_KEY,
  RUN_VALUE,
  BACKGROUND_FLAG,
  installDir,
  isInstalledCopy,
  runCommand,
  regAddArgs,
  regDeleteArgs,
  messageBoxArgs,
  INSTALLED_TITLE,
  INSTALLED_TEXT,
};
