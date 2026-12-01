/**
 * שלט מצגות (presenter / clicker של פאוורפוינט) בתוכנת ההרצה.
 *
 * שלט כזה הוא מקלדת USB קטנה: הכפתורים שלו שולחים מקשים רגילים. כמעט כל
 * השלטים (Logitech, Kensington ושלטים כלליים) שולחים PageDown לכפתור «קדימה»
 * ו-PageUp לכפתור «אחורה»; חלק שולחים מקשי מדיה (רצועה הבאה / הקודמת).
 * כפתור «התחלת מצגת» שולח לרוב F5 (ובלחיצה שנייה Esc), וכפתור «מסך שחור»
 * שולח '.' או B — את אלה לא ממפים לפעולה.
 *
 * קדימה = כמו רווח (השלב הבא), אחורה = כמו 2 (שלב אחד אחורה).
 * F5 נבלע בזמן משחק: בדפדפן הוא מרענן את העמוד באמצע אירוע, וכפתור «התחלת
 * מצגת» בשלט שולח אותו. רענון יזום נשאר ב-Ctrl+R / Shift+R.
 *
 * החיצים לא כאן בכוונה: הם כבר ממופים במנוע לפי כיוון הקריאה בעברית
 * (← קדימה, → אחורה), ושינוי שלהם ישבור את מה שמנחים רגילים אליו.
 */
export type PresenterAction = 'next' | 'back' | 'swallow';

const NEXT_KEYS = new Set(['PageDown', 'MediaTrackNext']);
const BACK_KEYS = new Set(['PageUp', 'MediaTrackPrevious']);

export function presenterAction(event: { key: string; code?: string }): PresenterAction | null {
  const { key, code } = event;
  if (NEXT_KEYS.has(key) || code === 'PageDown') return 'next';
  if (BACK_KEYS.has(key) || code === 'PageUp') return 'back';
  if (key === 'F5' || code === 'F5') return 'swallow';
  return null;
}
