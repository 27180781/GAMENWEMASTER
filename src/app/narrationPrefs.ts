/**
 * העדפות הקריינות של המפעיל — מסך «הגדרות משחק» ותפריט ESC. נשמרות בדפדפן, לא
 * בקובץ המשחק, ולעולם אינן משנות את המשחק עצמו.
 *
 * **ההשתקה היא לכל משחק בנפרד** (כמו פס הקבוצות). עד 2026-11 היא נשמרה למחשב כולו,
 * ולכן קריינות שהושתקה בתצוגה מקדימה, או במשחק אחד, שתקה גם באירוע הבא של משחק אחר
 * באותו מחשב. משחק שעוד לא בחרו בו כלום יורש את ההשתקה הכללית הישנה, כדי שמחשב
 * שהשתיק לפני השינוי לא יגלה באמצע אירוע שהקריין חזר לדבר. בחירה במשחק נשמרת רק לו.
 *
 * **העוצמה אחת לכל המחשב:** היא תלויה ברמקולים ובאולם, לא במשחק.
 */

/** ההשתקה הכללית הישנה (לפני 2026-11) — נקראת רק כברירת מחדל, ולעולם לא נכתבת. */
const LEGACY_MUTE_KEY = 'trivia.narration.muted';
const MUTE_KEY = (gameId: string) => `trivia.narration.muted.${gameId}`;
const VOLUME_KEY = 'trivia.narration.volume';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // דפדפן בלי אחסון — ברירת המחדל
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* דפדפן בלי אחסון — הבחירה נשארת עד סוף ההפעלה בלבד */
  }
}

/** האם הקריינות מושתקת במשחק הזה. בלי בחירה במשחק — ההשתקה הכללית הישנה, ובלעדיה פועלת. */
export function readNarrationMuted(gameId: string): boolean {
  const own = read(MUTE_KEY(gameId));
  if (own === '1') return true;
  if (own === '0') return false;
  return read(LEGACY_MUTE_KEY) === '1';
}

/** בחירה של המפעיל במשחק הזה (מסך ההגדרות או תפריט ESC). */
export function writeNarrationMuted(gameId: string, muted: boolean): void {
  write(MUTE_KEY(gameId), muted ? '1' : '0');
}

/** עוצמה בין 0 ל-1; ערך לא מספרי = מלאה. */
export function clampNarrationVolume(value: number): number {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
}

export function readNarrationVolume(): number {
  const raw = read(VOLUME_KEY);
  return raw === null ? 1 : clampNarrationVolume(Number(raw));
}

export function writeNarrationVolume(volume: number): void {
  write(VOLUME_KEY, String(clampNarrationVolume(volume)));
}
