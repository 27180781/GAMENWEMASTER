/**
 * סדר הפרקים במדריך. פרק חדש = קובץ ב-chapters/ ושורה כאן; מסך הסרטונים
 * בתוכנה בונה את הרשימה מקובץ האינדקס שההקלטה כותבת, ולא צריך שינוי.
 *
 * למהדורה החינמית רשימה משלה (GUIDE_EDITION=free): היא מצולמת מהבנייה שלה,
 * בלי טלפונים, קוד גישה, אישורי מחשב ורישיון, ונכתבת ל-index-free.json.
 * הבנייה של כל מהדורה משאירה בתוכה רק את הסרטונים של הרשימה שלה
 * (guideForEdition ב-vite.config.ts).
 */

export const CHAPTERS = [
  '01-intro.mjs',
  '02-source.mjs',
  '03-receiver.mjs',
  '04-names.mjs',
  '05-play.mjs',
  '06-computer.mjs',
  '07-editor.mjs',
  '08-new-game.mjs',
];

export const FREE_CHAPTERS = [
  'free-1-open.mjs',
  'free-2-new-game.mjs',
  'free-3-check.mjs',
  'free-4-clickers.mjs',
  'free-5-play.mjs',
];

/** "פרק 3 מתוך 8" לכרטיס הפתיחה — נגזר מהרשימה, כדי שלא יתיישן כשמוסיפים פרק. */
export function ofTotal(meta) {
  const total = meta.edition === 'free' ? FREE_CHAPTERS.length : CHAPTERS.length;
  return `${meta.index} מתוך ${total}`;
}
