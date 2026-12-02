/**
 * «שאלה של…» — שאלות שאורחים שלחו דרך קישור בבונה (שאלות מהאורחים), ובעל
 * המשחק אישר עם קרדיט. הבונה שולח את שם האורח ב-`question.askedBy`, והמסך
 * מציג אותו כתווית בכותרת: «✍️ שאלה של {שם}».
 *
 * רק בשקופיות שיש בהן שאלה (טריוויה, סקר, תשובה בתמונה). שם האורח הוא טקסט
 * של זר: React מציג אותו כטקסט, וכאן הוא רק מנוקה ומקוצר.
 */
import type { Slide } from '../engine/index.ts';

/** האורך המרבי של שם, כמו בבונה (GUEST_NAME_MAX). */
export const ASKED_BY_MAX = 40;

const QUESTION_TYPES = new Set(['trivia', 'survey', 'ans_images']);

/** שם השולח לתצוגה, או null כשאין. */
export function slideAskedBy(slide: Pick<Slide, 'type' | 'question'>): string | null {
  if (!QUESTION_TYPES.has(slide.type)) return null;
  const raw = (slide.question as { askedBy?: unknown }).askedBy;
  if (typeof raw !== 'string') return null;
  // תווי בקרה (כולל ירידת שורה) ורווחים כפולים הופכים לרווח אחד.
  const name = Array.from(raw, (ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  if (name === '') return null;
  return Array.from(name).slice(0, ASKED_BY_MAX).join('');
}

/** הטקסט שעל התווית. */
export function askedByLabel(name: string): string {
  return `✍️ שאלה של ${name}`;
}
