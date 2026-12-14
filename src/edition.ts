/**
 * איזו מהדורה של התוכנה זו: «מלאה» (המנוי, מתעדכנת עם כל התכונות) או
 * «חינמית» (קפואה, שלטים בלבד, בלי פונקציות מיוחדות; בקשת נסים 2026-12-14).
 *
 * המקור היחיד הוא השדה `edition` ב-package.json: הבנייה של המהדורה החינמית
 * (.github/workflows/build-desktop-free.yml, בענף `free`) כותבת בו "free" לפני
 * הבנייה, ו-vite.config.ts מעביר אותו לכאן. בלי השדה = מלאה, כך שכל בנייה
 * רגילה (האתר, ה-EXE המלא, הבדיקות) לא משתנה. התהליך הראשי קורא את אותו שדה
 * ב-electron/edition.cjs.
 */

export type Edition = 'full' | 'free';

export const EDITION: Edition = import.meta.env.VITE_EDITION === 'free' ? 'free' : 'full';

export const IS_FREE_EDITION: boolean = EDITION === 'free';
