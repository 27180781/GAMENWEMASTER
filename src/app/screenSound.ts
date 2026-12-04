/**
 * המנגינה של שקופית «מסך» (function.action "screen"): טבלת מובילים או מסך מנצחים באמצע
 * המשחק. בקשת לקוחה 2026-12-04:
 *   • עד אז שקופית «טבלת מובילים» לא ניגנה כלום (רק שכבת המובילים, הפקודה 1 או
 *     showWinnersListAfter, ניגנה את winnersListMediaSound), ולכן במשחק עם 8 טבלאות כאלה
 *     נשמעה מנגינה רק כשמשהו אחר במקרה עוד התנגן. עכשיו היא מנגנת את winnersListMediaSound,
 *     כמו שכבת המובילים.
 *   • מנגינה שנבחרה בעורך לשקופית (function.screen.music.src) גוברת, בשני סוגי המסכים.
 *     «מסך מנצחים» בלי מנגינה שנבחרה נשאר כמו קודם: רק אפקטי החשיפה של הסגנון.
 * טהור; GameHost מנגן בערוץ 'winnersList'.
 */

import type { Slide } from '../engine/index.ts';

function clean(src: unknown): string {
  return typeof src === 'string' ? src.trim() : '';
}

/** הקובץ לנגן בשקופית הזו; '' = כלום (גם כשהשקופית אינה מסך). */
export function screenSlideSoundSrc(slide: Slide | null | undefined, winnersListSound: string | null | undefined): string {
  if (!slide || slide.type !== 'function' || slide.function?.action !== 'screen') return '';
  const own = clean(slide.function.screen?.music?.src);
  if (own !== '') return own;
  return slide.function.screen?.type === 'leaderboard' ? clean(winnersListSound) : '';
}
