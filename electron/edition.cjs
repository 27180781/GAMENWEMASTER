// @ts-check
/**
 * המהדורה של התוכנה, בצד התהליך הראשי — אותו מקור כמו src/edition.ts: השדה
 * `edition` ב-package.json (שנכנס ל-EXE). "free" = המהדורה החינמית, וכל ערך
 * אחר או חסר = המלאה.
 *
 * במהדורה החינמית אין בדיקת מחשב (offline-device), אין שליחת תוצאות, ובנייה
 * ועריכה של משחקים פתוחות תמיד (ראו main.cjs). הפנייה היחידה למערכת היא
 * free-offline-checkin (freeInstall.cjs): המייל של מי שמפעיל, וההשבתה מרחוק.
 * הורדת משחק לפי קוד רישיון נשארת, ורק כשהמשתמש מקליד קוד.
 */

/** @param {unknown} value */
function editionOf(value) {
  return value === 'free' ? 'free' : 'full';
}

/** @type {'free' | 'full'} */
let EDITION = 'full';
try {
  EDITION = editionOf(require('../package.json').edition);
} catch {
  EDITION = 'full';
}

module.exports = { EDITION, IS_FREE: EDITION === 'free', editionOf };
