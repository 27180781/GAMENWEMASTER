/**
 * מאיפה תוכנת האופליין מורידה עדכונים ואת ה-EXE הבסיסי.
 *
 * הכתובת מצביעה על **שרת המשחק** ולא על GitHub, כדי שכל התעבורה אצל הלקוח —
 * גם ההורדה הראשונה וגם כל עדכון — תגיע מהשרת שלנו בלבד. הקבצים עצמם נמשכים
 * מהמהדורה ב-GitHub בזמן בניית תמונת ה-Docker של האתר (ראו Dockerfile
 * ו-tools/fetch-desktop-assets.mjs), כלומר שרת-לשרת ומחוץ לעין הלקוח.
 *
 * חייב להיות זהה ל-‎publish.url‎ שב-electron-builder.yml — יש בדיקה שמוודאת
 * את זה (tests/desktopHost.test.ts), כי חוסר התאמה שקט פירושו שהתוכנה
 * המותקנת מחפשת עדכונים במקום שאיש לא מפרסם אליו.
 */

const DESKTOP_BASE_URL = 'https://gamemwemaster.caprover.clicker.co.il/desktop';

/**
 * המהדורה החינמית (src/edition.ts) מתעדכנת מערוץ משלה — חייב להיות זהה
 * ל-‎publish.url‎ שב-electron-builder-free.yml. ההורדה ההפרשית של העדכון
 * (updateDownload.cjs) בונה את כתובת המתקין מכאן, ולכן המהדורה החינמית שפנתה
 * ל-/desktop קיבלה 404 על כל עדכון ונפלה להורדה מלאה בלי המשך אחרי ניתוק.
 */
const FREE_DESKTOP_BASE_URL = 'https://gamemwemaster.caprover.clicker.co.il/desktop-free';

/** @param {boolean} isFree */
function updateBaseUrl(isFree) {
  return isFree ? FREE_DESKTOP_BASE_URL : DESKTOP_BASE_URL;
}

/** מאיפה התוכנה הזו מורידה את קובצי העדכון שלה (לפי המהדורה). */
const UPDATE_BASE_URL = updateBaseUrl(require('./edition.cjs').IS_FREE);

module.exports = { DESKTOP_BASE_URL, FREE_DESKTOP_BASE_URL, UPDATE_BASE_URL, updateBaseUrl };
