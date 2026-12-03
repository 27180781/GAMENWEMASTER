/**
 * הגשר בין קובץ המשחק לבמאי הקריינות: איסוף הקטעים של שקופית, מספרי השאלות,
 * ורשימת התשובות בצורה שהבמאי מכיר. נפרד מ-narrationDirector כדי שהבמאי יישאר
 * טהור ובלי תלות בסכמת המשחק.
 */

import { isVotableSlide, type GameFile, type Slide } from '../../engine/index.ts';
import { isNarratedQuestionType, type NarrationAnswerView } from './narrationDirector.ts';
import { isDoubleSlide } from '../villaDouble.ts';
import { readHostSetting, type HostSetting } from './hostRemarks.ts';

/** כל כתובות הקריינות של שקופית (שאלה, תשובות, תשובה נכונה), בלי ריקים. */
export function slideNarrationClips(slide: Slide): string[] {
  const nar = slide.narration;
  if (!nar) return [];
  const urls: string[] = [];
  if (nar.question !== null && nar.question !== '') urls.push(nar.question);
  for (const answer of nar.answers) if (answer !== null && answer !== '') urls.push(answer);
  if (nar.correct !== null && nar.correct !== '') urls.push(nar.correct);
  return urls;
}

/** כל כתובות הבנק של המשחק (הביטויים הקבועים של הקול). */
export function bankClips(game: GameFile): string[] {
  const bank = game.setting.narration?.bank;
  if (!bank) return [];
  return Object.values(bank).filter((url) => url !== '');
}

/** כל כתובות קטעי שמות הקבוצות של המשחק (`setting.narration.groups`). */
export function groupNameClips(game: GameFile): string[] {
  const groups = game.setting.narration?.groups;
  if (!groups) return [];
  return Object.values(groups).filter((url) => url !== '');
}

/** כל קטעי המנחה האינטראקטיבי (שמות המשתתפים וההערות), לטעינה מוקדמת. */
export function hostClips(game: GameFile): string[] {
  const host = readHostSetting(game.setting.narration?.host);
  if (host === null) return [];
  return [
    ...Object.values(host.names),
    ...host.remarks.map((r) => r.url),
    ...(host.groupRemarks ?? []).map((r) => r.url),
  ].filter((url) => url !== '');
}

/**
 * המנחה האינטראקטיבי מהקובץ, בלי שמות והערות שהטעינה שלהם נכשלה (כמו
 * playableGroupClips): שם בלי קטע = לא אומרים עליו משפט, הערה שנכשלה = לא קיימת.
 */
export function playableHost(game: GameFile, failed: (url: string) => boolean): HostSetting | null {
  const host = readHostSetting(game.setting.narration?.host);
  if (host === null) return null;
  return {
    frequency: host.frequency,
    names: Object.fromEntries(Object.entries(host.names).filter(([, url]) => !failed(url))),
    remarks: host.remarks.filter((r) => !failed(r.url)),
    ...(host.groupRemarks ? { groupRemarks: host.groupRemarks.filter((r) => !failed(r.url)) } : {}),
  };
}

/**
 * קטעי שמות הקבוצות שעוד אפשר לנגן. קטע שהטעינה שלו כבר נכשלה (נתיב שלא
 * נמצא בחבילה האופליינית, 404, פענוח) יוצא מהמילון, והבמאי אומר את הניסוח
 * בלי השם — במקום "הקבוצה המובילה כרגע…" ושקט. הקטעים נטענים מראש יחד עם
 * הבנק, ולכן עד שמסך הקבוצות עולה הכישלון כבר ידוע.
 */
export function playableGroupClips(
  game: GameFile,
  failed: (url: string) => boolean,
): Record<string, string> {
  const groups = game.setting.narration?.groups ?? {};
  return Object.fromEntries(Object.entries(groups).filter(([, url]) => url !== '' && !failed(url)));
}

/**
 * האם השקופית נספרת כשאלה של המשחק: טריוויה/סקר/תמונות. הימור, טקסט, מדיה
 * ופונקציה אינם שאלות. גם שאלת דאבל של הגרלת הווילה (villaDouble.ts) אינה
 * נספרת: השרת מוסיף אותה למשחק, ואחרת כל שאלה אחריה הייתה מוכרזת במספר גבוה
 * ממספרה במשחק, ו«חצי הדרך» היה זז. כך גם טבלת המובילים (leaderboardSchedule.ts).
 */
function countsAsQuestion(slide: Slide): boolean {
  return isNarratedQuestionType(slide.type) && !isDoubleSlide(slide);
}

/**
 * מספר השאלה להכרזה: המקום של השקופית בין השאלות של המשחק (countsAsQuestion).
 * 0 = לא שאלה, ובה לא מוכרז מספר (גם בשאלת דאבל, שיש לה מסך הכרזה משלה).
 */
export function questionOrdinal(game: GameFile, slideId: number): number {
  let ordinal = 0;
  for (const slide of game.questions) {
    const counted = countsAsQuestion(slide);
    if (counted) ordinal += 1;
    if (slide.id === slideId) return counted ? ordinal : 0;
  }
  return 0;
}

/** כמה שאלות יש במשחק — ל"עברנו את חצי הדרך" ול"השאלה האחרונה". */
export function questionTotal(game: GameFile): number {
  return game.questions.filter(countsAsQuestion).length;
}

/**
 * פעולת שקופית הפונקציה, מנורמלת לארבע המוכרות (ערך לא מוכר נופל ל-'api',
 * בדיוק כמו ה-host עצמו). null בכל שקופית שאינה פונקציה.
 */
export function narrationFunctionAction(
  slide: Slide,
): 'api' | 'screen' | 'score' | 'players' | 'draw' | null {
  if (slide.type !== 'function') return null;
  const action = slide.function?.action ?? 'api';
  if (action === 'duel') return 'draw'; // הדו־קרב נפתח בהגרלת המתמודדים
  return action === 'screen' || action === 'score' || action === 'players' || action === 'draw' ? action : 'api';
}

/**
 * האם שלבי החשיפה (`reveal`) שייכים לשקופית שמוצגת עכשיו.
 *
 * ב-GameHost איפוס שלבי החשיפה קורה ב-effect, ולכן יש קומיט אחד שבו
 * `state.currentSlideId` כבר התחלף אבל `reveal` עדיין מתאר את השקופית
 * הקודמת. להאכיל את הבמאי בצמד הזה פירושו לסמן את השאלה ואת כל התשובות
 * כ"כבר נאמרו" בשקופית החדשה, ולבטל קומיט אחר כך את המשפט שהתחיל — כלומר
 * שקט מוחלט מהשקופית השנייה והלאה. ה-host מדלג על הקומיט הזה.
 */
export function narrationRevealMatches(revealSlide: number | null, slideId: number): boolean {
  return revealSlide === slideId;
}

/** התשובות של השקופית בצורה שהבמאי מכיר (דגל נכונה + קטע הקריינות שלה). */
export function narrationAnswers(slide: Slide): NarrationAnswerView[] {
  if (!isVotableSlide(slide)) return [];
  const clips = slide.narration?.answers ?? [];
  return slide.question.answers.map((answer, index) => ({
    correct: answer.correct,
    clip: clips[index] ?? null,
  }));
}
