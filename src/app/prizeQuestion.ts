/**
 * «שאלת פרס» (בקשת נסים 2026-12-02): שקופית «הגרלה» עם challenge "question" או "first"
 * (drawSlide.ts) הופכת את השאלה המנוקדת הבאה לשאלת פרס.
 *
 *   • "question" — רק מי שהוגרל בשקופית ההגרלה יכול להצביע בשאלה (ההקשות של כל
 *     השאר נזרקות לפני המנוע, כמו בשאלה לקבוצה). rule "each": כל מוגרל שצדק זוכה;
 *     "fastest" (ראש בראש): רק המהיר מבין המוגרלים שצדקו.
 *   • "first" — כולם עונים, והראשון שענה נכון זוכה.
 *
 * הזכייה נקבעת כשההצבעה נסגרת: הזוכים מקבלים את bonusPoints של ההגרלה, והם נשמרים
 * בגיבוי יחד עם זוכי ההגרלות (meta.drawWinners), תחת המזהה של שקופית השאלה — מזהה
 * שאינו של אף שקופית הגרלה, ולכן אין התנגשות. בלי מוגרלים (המנחה דילג על ההגרלה)
 * השאלה רגילה לגמרי.
 *
 * הפונקציות טהורות, ו-GameHost מחבר אותן.
 */

import { scoredLikeTrivia, type GameFile, type Slide } from '../engine/index.ts';
import { drawConfigOf, isDrawSlide, type DrawConfig, type DrawResults } from './drawSlide.ts';

export interface PrizeLink {
  /** שקופית ההגרלה שהכריזה על שאלת הפרס. */
  drawSlide: Slide;
  config: DrawConfig;
}

/**
 * שקופית ההגרלה שהשאלה במיקום הנתון היא שאלת הפרס שלה: הולכים אחורה עד שקופית
 * הגרלה עם challenge "question" / "first". שאלה מנוקדת אחרת, או שקופית הגרלה אחרת,
 * עוצרות את החיפוש — שאלת הפרס היא תמיד הראשונה אחרי ההכרזה.
 */
export function prizeLinkFor(game: GameFile, slideIndex: number): PrizeLink | null {
  const slide = game.questions[slideIndex];
  if (slide === undefined || !scoredLikeTrivia(slide)) return null;
  for (let i = slideIndex - 1; i >= 0; i -= 1) {
    const s = game.questions[i];
    if (s === undefined) return null;
    if (scoredLikeTrivia(s)) return null;
    if (isDrawSlide(s)) {
      const config = drawConfigOf(s);
      if (config === null) return null;
      return config.challenge === 'question' || config.challenge === 'first' ? { drawSlide: s, config } : null;
    }
  }
  return null;
}

/** מי עונה על שאלת הפרס: המוגרלים ("question"), או null = כולם ("first"). */
export function prizeCandidates(link: PrizeLink, results: DrawResults): string[] | null {
  if (link.config.challenge === 'first') return null;
  return (results[link.drawSlide.id] ?? []).map((w) => w.id);
}

/** האם שאלת הפרס פעילה: "first" תמיד; "question" רק כשמישהו הוגרל. */
export function prizeActive(link: PrizeLink, results: DrawResults): boolean {
  const candidates = prizeCandidates(link, results);
  return candidates === null || candidates.length > 0;
}

/**
 * מי זכה בשאלת הפרס. `arrival` — סדר ההגעה של המצביעים (המהיר ראשון); `votes` —
 * ההצבעות שהמנוע רשם; מי שהמנוע רשם ואינו ב-arrival נספר אחרי כולם (כמו ב«כל מי
 * שענה נכון»). משתתף שהוסר מהמשחק אינו זוכה.
 */
export function resolvePrizeWinners(input: {
  config: Pick<DrawConfig, 'challenge' | 'rule'>;
  candidates: readonly string[] | null;
  votes: Readonly<Record<string, number>>;
  correctIds: ReadonlySet<number>;
  arrival: readonly string[];
  removed?: ReadonlySet<string>;
}): string[] {
  const allowed = input.candidates === null ? null : new Set(input.candidates);
  const removed = input.removed ?? new Set<string>();
  const ordered: string[] = [];
  const seen = new Set<string>();
  const take = (id: string) => {
    if (seen.has(id)) return;
    seen.add(id);
    const answer = input.votes[id];
    if (answer === undefined || !input.correctIds.has(answer)) return;
    if (removed.has(id)) return;
    if (allowed !== null && !allowed.has(id)) return;
    ordered.push(id);
  };
  for (const id of input.arrival) take(id);
  for (const id of Object.keys(input.votes)) take(id);
  if (input.config.challenge === 'first' || input.config.rule === 'fastest') return ordered.slice(0, 1);
  return ordered;
}

/** מה המסך מציג מעל שאלת הפרס (גם במסך הצפייה — לכן רק נתונים פשוטים). */
export interface PrizeQuestionView {
  /** "question" — רק המוגרלים עונים; "first" — הראשון שעונה נכון. */
  challenge: 'question' | 'first';
  /** ראש בראש: רק המהיר שצדק זוכה. */
  fastest: boolean;
  /** הפרס כפי שהוא בשורת ההגרלה ('' = בלי טקסט). */
  prize: string;
  bonusPoints: number;
  /** קופסת הפתעה: הפרס מוסתר עד שמישהו זוכה. */
  mystery: boolean;
  /** תמונת הפרס (חסר = בלי). */
  prizeImage?: string;
  /** השמות של מי שעונה (רק ב-"question"). */
  players: string[];
  /** null — ההצבעה עוד לא הוכרעה; [] — אף אחד לא זכה; אחרת שמות הזוכים. */
  winners: string[] | null;
}

/** שורת הפרס: הפרס, או «N נקודות במשחק», או '' כשאין אף אחד מהם. */
export function prizeLine(prize: string, bonusPoints: number): string {
  if (prize !== '') return bonusPoints > 0 ? `${prize} + ${bonusPoints} נקודות` : prize;
  return bonusPoints > 0 ? `${bonusPoints} נקודות במשחק` : '';
}

/** הכותרת שמעל שאלת הפרס: מי עונה ואיך זוכים. */
export function prizeRuleLine(view: Pick<PrizeQuestionView, 'challenge' | 'fastest' | 'players'>): string {
  if (view.challenge === 'first') return 'הראשון שעונה נכון זוכה';
  const names = view.players.join(' · ');
  if (view.players.length <= 1) return `עונה לבד: ${names}`;
  return view.fastest ? `ראש בראש: ${names}` : `עונים: ${names}`;
}
