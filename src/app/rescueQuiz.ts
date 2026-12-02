/**
 * «חידון חילוץ» (slide.setting.rescueQuiz): שאלת טריוויה שרק מי שהוסר מהמשחק
 * (שקופית «הסרת שחקנים», removedRef ב-GameHost) עונה עליה. בזמן ההצבעה הקשות של
 * מי שעדיין במשחק נזרקות, ובחשיפת התשובה הנכונה מי שצדק מבין המוסרים חוזר למשחק
 * (engine.restoreVoters), עם הניקוד שהיה לו או מאפס. הניקוד של השאלה עצמה
 * הוא מה שבקובץ (הבונה שולח 0), והחילוץ קורה פעם אחת לכל שקופית: חזרה אחורה
 * מסתירה את ההודעה ולא מוציאה שוב את מי שחזר.
 */

import type { Slide } from '../engine/index.ts';

export interface RescueQuizConfig {
  who: 'correct' | 'fastest';
  fastestCount: number;
  score: 'kept' | 'zero';
}

/** ההגדרה של השקופית, או null כשאין בה חילוץ (או שאין לה תשובה נכונה). */
export function rescueQuizOf(slide: Slide | undefined): RescueQuizConfig | null {
  const cfg = slide?.setting.rescueQuiz;
  if (slide === undefined || cfg === undefined || !cfg.active) return null;
  if (slide.type !== 'trivia' && slide.type !== 'ans_images') return null;
  if (slide.setting.majorityDecides) return null;
  if (!slide.question.answers.some((a) => a.correct)) return null;
  return { who: cfg.who, fastestCount: cfg.fastestCount, score: cfg.score };
}

/** האם ההקשה הזו נספרת בשקופית: בחילוץ רק של מי שהוסר, אחרת רק של מי שלא הוסר. */
export function rescueVoteCounts(rescue: boolean, removed: ReadonlySet<string>, voterId: string): boolean {
  return rescue ? removed.has(voterId) : !removed.has(voterId);
}

/**
 * מי חוזר: המוסרים שצדקו, לפי סדר ההגעה (הראשון שענה ראשון), וב-`fastest` רק
 * `fastestCount` הראשונים.
 */
export function rescueSelect(
  cfg: RescueQuizConfig,
  arrival: readonly string[],
  votes: Readonly<Record<string, number>>,
  correctIds: ReadonlySet<number>,
  removed: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const take = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const answer = votes[id];
    if (answer === undefined || !correctIds.has(answer) || !removed.has(id)) return;
    out.push(id);
  };
  for (const id of arrival) take(id);
  for (const id of Object.keys(votes)) take(id);
  return cfg.who === 'fastest' ? out.slice(0, cfg.fastestCount) : out;
}
