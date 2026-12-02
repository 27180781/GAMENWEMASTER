/**
 * «הדחה» (gameType: elimination) — לוגיקה טהורה.
 *
 * הרעיון (בקשת נסים 2026-12-02): כולם עונים על אותן שאלות כמו במשחק רגיל, אבל
 * מי שצובר יותר מדי טעויות יוצא מהמשחק, והאחרון שנשאר מנצח.
 *
 * הכללים:
 *   • נספרות רק שאלות עם תשובה נכונה (טריוויה, בחירה מרובה, תשובה בתמונה עם
 *     נכונה מסומנת, «הרוב קובע» אחרי ההכרעה). סקר, הימור, טקסט ווידאו לא.
 *   • תשובה שגויה = טעות. **מי שלא ענה = טעות** (אחרת מי שלא לוחץ «שורד»).
 *   • משתתף נכנס למשחק בתשובה הראשונה שלו. מי שמצטרף באיחור מקבל טעות על כל
 *     שאלה שנספרה לפניו — בדיוק כאילו היה שם ולא ענה. כך אין יתרון לאיחור.
 *   • מי שהגיע ל-`strikes` טעויות מודח. ההצבעות שלו מסוננות מכאן והלאה
 *     (canVote), כמו של מי שהוסר בשקופית «הסרת שחקנים».
 *   • «כולם טעו»: אם בשאלה מסוימת כל מי שעוד במשחק היה מודח בבת אחת, אף אחד
 *     לא מודח והטעויות של השאלה הזו מתבטלות. כך המשחק לא נגמר בלי מנצח.
 *   • כשנשאר משתתף אחד (ולפחות שניים השתתפו) — הוא המנצח, והמשחק הוכרע.
 *   • הדירוג בסוף: מי שנשאר קודם, אחריו מי שהודח מאוחר יותר; בתוך אותה דרגה
 *     הניקוד הרגיל קובע (rankBoost → GameEngine.getWinners).
 *
 * הכול **נגזר** מההצבעות השמורות (votesBySlide) ומסדר השקופיות, בלי מצב משלו:
 * אותו קלט נותן תמיד אותה תוצאה. לכן שחזור מגיבוי, רענון וחזרה אחורה מקבלים
 * בדיוק את אותו מצב בלי שום שמירה נוספת — כמו לוח «סולמות וחבלים».
 */

import type { Slide } from '../engine/index.ts';
import { scoredLikeTrivia } from '../engine/scoring.ts';

/** ברירת המחדל: שתי טעויות ואתם בחוץ. */
export const DEFAULT_STRIKES = 2;
export const MIN_STRIKES = 1;
export const MAX_STRIKES = 5;

export function normalizeStrikes(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(n)) return DEFAULT_STRIKES;
  return Math.min(MAX_STRIKES, Math.max(MIN_STRIKES, Math.round(n)));
}

/** האם השאלה נספרת בהדחה: יש בה תשובה נכונה (אחרי הכרעת הרוב). */
export function countsForElimination(slide: Slide): boolean {
  return scoredLikeTrivia(slide) && slide.question.answers.some((a) => a.correct);
}

export interface EliminationRound {
  slideId: number;
  /** מספר השאלה שנספרה, מ-1. */
  round: number;
  /** מי הודח בשאלה הזו. */
  eliminated: string[];
  /** מי שקיבל טעות בשאלה הזו ונשאר (איבד «חיים»). */
  struck: string[];
  /** מי שנכנס למשחק בשאלה הזו (התשובה הראשונה שלו). */
  joined: string[];
  /** «כולם טעו»: הטעויות של השאלה בוטלו ואף אחד לא הודח. */
  rescued: boolean;
  /** כמה נשארו אחרי השאלה. */
  aliveAfter: number;
}

export interface EliminationState {
  /** כמה טעויות מדיחות (setting.gameTypeSettings.elimination.strikes). */
  limit: number;
  /** voterId → כמה טעויות נספרו לו (עד limit). */
  strikes: Record<string, number>;
  /** voterId → מספר השאלה (round) שבה הודח. */
  outAt: Record<string, number>;
  /** מי שעוד במשחק, לפי סדר הכניסה. */
  alive: string[];
  /** כל מי שנכנס למשחק, לפי סדר הכניסה. */
  participants: string[];
  /** כמה שאלות נספרו עד עכשיו. */
  rounds: number;
  /** כמה מהן בוטלו ב«כולם טעו» (לא נספרות כטעות למי שמצטרף אחריהן). */
  rescuedRounds: number;
  /** השאלה האחרונה שנספרה, או null. */
  last: EliminationRound | null;
  /** המנצח, כשנשאר משתתף אחד. */
  winner: string | null;
  /** מזהה השקופית שבה הוכרע המשחק, או null. */
  decidedAt: number | null;
}

export function emptyElimination(limit = DEFAULT_STRIKES): EliminationState {
  return {
    limit: normalizeStrikes(limit),
    strikes: {},
    outAt: {},
    alive: [],
    participants: [],
    rounds: 0,
    rescuedRounds: 0,
    last: null,
    winner: null,
    decidedAt: null,
  };
}

export interface EliminationInput {
  /** שקופיות המשחק לפי הסדר. */
  slides: readonly Slide[];
  /** ההצבעות השמורות: slideId → voterId → answerId. */
  votesBySlide: Readonly<Record<number, Readonly<Record<string, number>>>>;
  /** אילו שקופיות כבר הוכרעו (הושלמו, או שהתשובה שלהן נחשפה עכשיו). */
  decided: (slideId: number) => boolean;
  /** כמה טעויות מדיחות. */
  limit: number;
  /** רק שקופיות לפני האינדקס הזה (לא כולל). חסר = כל השקופיות. */
  beforeIndex?: number;
  /** מזהים שלא משתתפים בהדחה (שלט המנחה, מי שהוסר בשקופית «הסרת שחקנים»). */
  ignore?: ReadonlySet<string>;
}

/**
 * מחשב את מצב ההדחה מהשאלות שהוכרעו, לפי סדר השקופיות במשחק. טהור.
 */
export function computeElimination(input: EliminationInput): EliminationState {
  const limit = normalizeStrikes(input.limit);
  const ignore = input.ignore ?? new Set<string>();
  const end = Math.min(input.slides.length, input.beforeIndex ?? input.slides.length);
  const state = emptyElimination(limit);
  const strikes: Record<string, number> = {};
  const outAt: Record<string, number> = {};
  const participants: string[] = [];
  const known = new Set<string>();
  let rounds = 0;
  let rescuedRounds = 0;
  let last: EliminationRound | null = null;
  let winner: string | null = null;
  let decidedAt: number | null = null;

  for (let i = 0; i < end; i++) {
    const slide = input.slides[i]!;
    if (!input.decided(slide.id) || !countsForElimination(slide)) continue;
    rounds += 1;
    const votes = input.votesBySlide[slide.id] ?? {};
    const correct = new Set(slide.question.answers.filter((a) => a.correct).map((a) => a.id));

    // מי נכנס עכשיו: תשובה ראשונה. הטעויות על השאלות שהוחמצו לפניו (בלי אלה
    // שבוטלו ב«כולם טעו») נספרות לו מיד. סדר יציב: לפי סדר המזהים.
    const joined: string[] = [];
    for (const id of Object.keys(votes).sort()) {
      if (ignore.has(id) || known.has(id)) continue;
      known.add(id);
      participants.push(id);
      joined.push(id);
      strikes[id] = Math.min(limit, rounds - 1 - rescuedRounds);
    }

    const aliveBefore = participants.filter((id) => outAt[id] === undefined);
    // מי שנכנס עם מכסה מלאה (הצטרף מאוחר מדי) יוצא מיד, בלי קשר לתשובה.
    const lateOut = aliveBefore.filter((id) => (strikes[id] ?? 0) >= limit);
    const contenders = aliveBefore.filter((id) => (strikes[id] ?? 0) < limit);
    const wrong = contenders.filter((id) => {
      const v = votes[id];
      return v === undefined || !correct.has(v);
    });
    const wouldGo = wrong.filter((id) => (strikes[id] ?? 0) + 1 >= limit);
    const rescued = contenders.length > 0 && wouldGo.length === contenders.length;

    const eliminated: string[] = [...lateOut];
    const struck: string[] = [];
    if (rescued) {
      rescuedRounds += 1;
    } else {
      for (const id of wrong) {
        strikes[id] = (strikes[id] ?? 0) + 1;
        if (strikes[id]! >= limit) eliminated.push(id);
        else struck.push(id);
      }
    }
    for (const id of eliminated) outAt[id] = rounds;

    const aliveAfter = participants.filter((id) => outAt[id] === undefined);
    last = { slideId: slide.id, round: rounds, eliminated, struck, joined, rescued, aliveAfter: aliveAfter.length };
    if (winner === null && participants.length >= 2 && aliveAfter.length === 1) {
      winner = aliveAfter[0]!;
      decidedAt = slide.id;
    }
  }

  return {
    ...state,
    strikes,
    outAt,
    alive: participants.filter((id) => outAt[id] === undefined),
    participants,
    rounds,
    rescuedRounds,
    last,
    winner,
    decidedAt,
  };
}

/**
 * האם המצביע רשאי להצביע עכשיו (לפני השאלה הנוכחית): מי שהודח — לא; מי שעוד
 * לא נכנס — רק אם הטעויות על השאלות שהחמיץ עדיין לא מגיעות למכסה.
 */
export function canVote(state: EliminationState, voterId: string): boolean {
  if (state.outAt[voterId] !== undefined) return false;
  if (state.strikes[voterId] !== undefined) return true;
  return state.rounds - state.rescuedRounds < state.limit;
}

/** כמה «חיים» נשארו למשתתף (limit פחות הטעויות), או null למי שלא במשחק. */
export function livesLeft(state: EliminationState, voterId: string): number | null {
  if (state.strikes[voterId] === undefined) return null;
  if (state.outAt[voterId] !== undefined) return 0;
  return Math.max(0, state.limit - (state.strikes[voterId] ?? 0));
}

/**
 * הדירוג לסוף המשחק: מספר גבוה = מקום טוב יותר. מי שנשאר מקבל rounds + 1,
 * מי שהודח — את מספר השאלה שבה הודח. מי שלא נכנס להדחה לא מופיע (0).
 */
export function eliminationRank(state: EliminationState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of state.participants) out[id] = state.outAt[id] ?? state.rounds + 1;
  return out;
}

/** מה שמסך «ההדחה» מציג אחרי שאלה (EliminationOverlay ובמסך הצפייה). */
export interface EliminationView {
  round: number;
  /** השמות שהודחו בשאלה הזו (כבר מוכנים לתצוגה). */
  eliminated: string[];
  /** כמה איבדו «חיים» ונשארו. */
  struckCount: number;
  rescued: boolean;
  alive: number;
  total: number;
  /** שם המנצח כשהמשחק הוכרע בשאלה הזו, אחרת null. */
  winner: string | null;
  limit: number;
}

/**
 * האם אחרי השאלה הזו יש מה להראות: מישהו הודח, «כולם טעו», או שהמשחק הוכרע.
 * שאלה שבה כולם צדקו (או רק איבדו «חיים») לא עוצרת את המשחק במסך נוסף.
 */
export function roundWorthShowing(state: EliminationState, slideId: number): boolean {
  const r = state.last;
  if (r === null || r.slideId !== slideId) return false;
  return r.eliminated.length > 0 || r.rescued || state.decidedAt === slideId;
}

export function eliminationView(
  state: EliminationState,
  nameOf: (id: string) => string,
): EliminationView | null {
  const r = state.last;
  if (r === null) return null;
  return {
    round: r.round,
    eliminated: r.eliminated.map(nameOf),
    struckCount: r.struck.length,
    rescued: r.rescued,
    alive: r.aliveAfter,
    total: state.participants.length,
    winner: state.decidedAt === r.slideId && state.winner !== null ? nameOf(state.winner) : null,
    limit: state.limit,
  };
}
