/**
 * שקופית «דו־קרב» (function.action "duel", בקשת נסים 2026-12-02, רעיון 2 מסקירת
 * «המוח הכובש»): השקופית מגרילה שני מתמודדים, וה-rounds השאלות המנוקדות שאחריה
 * הן קרב ביניהם. בכל שאלה הראשון מהשניים שעונה נכון לוקח את הסיבוב; מי שהגיע
 * לרוב (2 מ-3, 3 מ-5) ניצח, ושאר שאלות הקרב רצות כשאלות רגילות לכולם.
 *
 * הגדרות (function.duel, הכול סלחני):
 *   • pick — מי מתמודד: "all" (הגרלה מכולם), "active" (ממי שהצביע, ברירת המחדל),
 *     "top" (מה-topCount המובילים), "top2" (שני המובילים), "groups" (נציג מכל אחת
 *     משתי הקבוצות ב-groups).
 *   • rounds — 1, 3 או 5 («הטוב מ-»; ברירת מחדל 3).
 *   • audience — "watch" (רק השניים עונים; ברירת המחדל) או "play" (כולם עונים
 *     ומנקדים לעצמם, ורק השניים נספרים לקרב).
 *   • bonusPoints (0–1000, ברירת מחדל 200) ו-prize (עד 60 תווים) — לזוכה.
 *   • onLose — "none" או "remove" (המפסיד מוסר מהמשחק, כמו בשקופית «הסרת שחקנים»,
 *     וכך «חידון חילוץ» יכול להחזיר אותו).
 *   • excludePrevious — מי שכבר התמודד (או זכה בהגרלה) לא יוגרל שוב (ברירת מחדל דולק).
 *   • style — "names" או "wheel", כמו בהגרלה.
 *
 * שקופית הפתיחה היא שקופית ההגרלה עצמה (drawSlide.ts מתרגם את ההגדרות להגרלה של
 * שני זוכים, בלי בונוס), ולכן הרווח, הצעד אחורה, האנימציה והגיבוי משותפים. תוצאות
 * הסיבובים נשמרות באותו מבנה (DrawResults, meta.drawWinners בגיבוי) תחת המזהה של
 * כל שאלת קרב, ברשומות מסומנות (group שמתחיל ב-⚔), כדי שרענון לא יכריע מחדש.
 *
 * תיקו בסוף (אפשרי רק כשבסיבוב אף אחד לא צדק): מי שענה נכון על יותר שאלות קרב;
 * גם זה שווה — תיקו, בלי זוכה ובלי פרס.
 *
 * הפונקציות טהורות, ו-GameHost מחבר אותן.
 */

import { scoredLikeTrivia, type GameFile, type Slide } from '../engine/index.ts';
import type { DrawConfig, DrawResults, DrawStyle, DrawWinner } from './drawSlide.ts';

export type DuelPick = 'all' | 'active' | 'top' | 'top2' | 'groups';
export type DuelAudience = 'watch' | 'play';
export type DuelOnLose = 'none' | 'remove';

export interface DuelConfig {
  pick: DuelPick;
  topCount: number;
  groups: string[];
  rounds: 1 | 3 | 5;
  audience: DuelAudience;
  bonusPoints: number;
  prize: string;
  onLose: DuelOnLose;
  excludePrevious: boolean;
  style: DrawStyle;
}

export const DUEL_MAX_BONUS = 1000;
export const DUEL_PRIZE_MAX = 60;
/** כמה זמן מסתובבת ההגרלה של כל מתמודד. */
export const DUEL_SPIN_SECONDS = 4;

const PICKS: readonly DuelPick[] = ['all', 'active', 'top', 'top2', 'groups'];

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

/** האם השקופית היא שקופית דו־קרב. */
export function isDuelSlide(slide: Slide | null | undefined): boolean {
  return slide?.type === 'function' && slide.function?.action === 'duel';
}

/** ההגדרות של שקופית דו־קרב, מנורמלות; null כשאינה כזו. */
export function duelConfigOf(slide: Slide | null | undefined): DuelConfig | null {
  if (!isDuelSlide(slide)) return null;
  const raw = ((slide!.function as { duel?: unknown } | undefined)?.duel ?? {}) as Record<string, unknown>;
  const roundsN = Number(raw.rounds);
  const groups = Array.isArray(raw.groups)
    ? raw.groups.filter((g): g is string => typeof g === 'string' && g.trim() !== '').map((g) => g.trim())
    : [];
  return {
    pick: PICKS.includes(raw.pick as DuelPick) ? (raw.pick as DuelPick) : 'active',
    topCount: clampInt(raw.topCount, 2, 50, 10),
    groups: [...new Set(groups)].slice(0, 2),
    rounds: roundsN === 1 || roundsN === 5 ? roundsN : 3,
    audience: raw.audience === 'play' ? 'play' : 'watch',
    bonusPoints: clampInt(raw.bonusPoints, 0, DUEL_MAX_BONUS, 200),
    prize: typeof raw.prize === 'string' ? raw.prize.trim().slice(0, DUEL_PRIZE_MAX) : '',
    onLose: raw.onLose === 'remove' ? 'remove' : 'none',
    excludePrevious: raw.excludePrevious !== false,
    style: raw.style === 'wheel' ? 'wheel' : 'names',
  };
}

/**
 * ההגרלה של שקופית הפתיחה: שני זוכים (או אחד מכל אחת משתי הקבוצות), בלי בונוס —
 * הפרס ניתן רק בסוף הקרב. "groups" בלי שתי קבוצות נופל להגרלה ממי שהצביע.
 */
export function duelDrawConfig(cfg: DuelConfig): DrawConfig {
  const twoGroups = cfg.pick === 'groups' && cfg.groups.length === 2;
  const pool: DrawConfig['pool'] =
    cfg.pick === 'all' ? 'all' : cfg.pick === 'top' || cfg.pick === 'top2' ? 'top' : twoGroups ? 'groups' : 'active';
  return {
    pool,
    topCount: cfg.pick === 'top2' ? 2 : cfg.topCount,
    topMode: 'count',
    topPercent: 10,
    groups: twoGroups ? cfg.groups : [],
    winners: twoGroups ? 1 : 2,
    perGroup: twoGroups,
    excludePrevious: cfg.excludePrevious,
    weighted: false,
    style: cfg.style,
    spinSeconds: DUEL_SPIN_SECONDS,
    playSound: true,
    musicSrc: '',
    prize: cfg.prize,
    bonusPoints: 0,
    text: '',
    challenge: 'none',
    rule: 'each',
    task: '',
    mystery: false,
    prizeImage: '',
    duel: { rounds: cfg.rounds, bonusPoints: cfg.bonusPoints },
  };
}

/** כמה סיבובים צריך כדי לנצח. */
export function duelMajority(rounds: number): number {
  return Math.floor(rounds / 2) + 1;
}

export interface DuelLink {
  duelSlide: Slide;
  config: DuelConfig;
  /** איזה סיבוב השאלה הזו (0 = הראשון). */
  round: number;
  /** המזהים של שאלות הקרב שלפני השאלה הזו, לפי הסדר. */
  before: number[];
}

/**
 * שקופית הדו־קרב שהשאלה במיקום הנתון היא אחת מ-rounds שאלות הקרב שלה: הולכים
 * אחורה וסופרים שאלות מנוקדות עד שקופית דו־קרב. שקופית הגרלה אחרת עוצרת.
 */
export function duelLinkFor(game: GameFile, slideIndex: number): DuelLink | null {
  const slide = game.questions[slideIndex];
  if (slide === undefined || !scoredLikeTrivia(slide)) return null;
  const before: number[] = [];
  for (let i = slideIndex - 1; i >= 0; i -= 1) {
    const s = game.questions[i];
    if (s === undefined) return null;
    if (isDuelSlide(s)) {
      const config = duelConfigOf(s)!;
      if (before.length >= config.rounds) return null;
      return { duelSlide: s, config, round: before.length, before: before.reverse() };
    }
    if (s.type === 'function' && s.function?.action === 'draw') return null;
    if (scoredLikeTrivia(s)) before.push(s.id);
  }
  return null;
}

// ---------------------------------------------------------------------------
// תוצאות הסיבובים — רשומות מסומנות בתוך DrawResults
// ---------------------------------------------------------------------------

/** מי לקח את הסיבוב (bonus = הפרס בנקודות, רק בשאלה שהכריעה את הקרב). */
export const DUEL_ROUND = '⚔';
/** מתמודד שענה נכון בסיבוב (לשובר השוויון). */
export const DUEL_CORRECT = '⚔✓';
/** המפסיד שהוסר מהמשחק (onLose "remove"). */
export const DUEL_REMOVED = '⚔-';
/** בסיבוב: אף אחד לא לקח. בהכרעה: תיקו. מזהה שאינו של אף משתתף. */
export const DUEL_NOBODY = '⚔none';
/** הכרעה: מי ניצח בקרב (id = הזוכה, או DUEL_NOBODY בתיקו). */
export const DUEL_FINAL = '⚔🏆';

/** האם רשומה היא של דו־קרב (ולכן אינה «זכייה» לעניין excludePrevious). */
export function isDuelMark(w: Pick<DrawWinner, 'group'>): boolean {
  return typeof w.group === 'string' && w.group.startsWith(DUEL_ROUND);
}

export interface DuelRoundRecord {
  /** מי לקח את הסיבוב; null = אף אחד. */
  winner: string | null;
  correct: string[];
  /** בשאלה שהכריעה: הזוכה בקרב (null = תיקו); undefined = לא הכריעה. */
  final?: string | null;
  removed?: string;
  bonus: number;
}

export function readDuelRound(list: readonly DrawWinner[] | undefined): DuelRoundRecord | null {
  if (list === undefined) return null;
  const round = list.find((w) => w.group === DUEL_ROUND);
  if (round === undefined) return null;
  const final = list.find((w) => w.group === DUEL_FINAL);
  const removed = list.find((w) => w.group === DUEL_REMOVED);
  return {
    winner: round.id === DUEL_NOBODY ? null : round.id,
    correct: list.filter((w) => w.group === DUEL_CORRECT).map((w) => w.id),
    ...(final !== undefined ? { final: final.id === DUEL_NOBODY ? null : final.id } : {}),
    ...(removed !== undefined ? { removed: removed.id } : {}),
    bonus: final?.bonus ?? 0,
  };
}

export function writeDuelRound(r: DuelRoundRecord): DrawWinner[] {
  const out: DrawWinner[] = [{ id: r.winner ?? DUEL_NOBODY, bonus: 0, group: DUEL_ROUND }];
  for (const id of r.correct) out.push({ id, bonus: 0, group: DUEL_CORRECT });
  if (r.final !== undefined) out.push({ id: r.final ?? DUEL_NOBODY, bonus: r.bonus, group: DUEL_FINAL });
  if (r.removed !== undefined) out.push({ id: r.removed, bonus: 0, group: DUEL_REMOVED });
  return out;
}

/** המתמודדים: שני הראשונים שהוגרלו בשקופית הפתיחה. */
export function duelContenders(results: DrawResults, duelSlideId: number): string[] {
  return (results[duelSlideId] ?? []).filter((w) => !isDuelMark(w)).slice(0, 2).map((w) => w.id);
}

export interface DuelTally {
  /** סיבובים לכל מתמודד, באותו סדר כמו contenders. */
  wins: [number, number];
  correct: [number, number];
  /** הקרב הוכרע בשאלה קודמת (מזהה השאלה), או null. */
  decidedAt: number | null;
}

/** הספירה עד עכשיו, מתוך שאלות הקרב שכבר הוכרעו (לפי הסדר). */
export function duelTally(contenders: readonly string[], rounds: readonly (DuelRoundRecord | null)[], ids: readonly number[]): DuelTally {
  const wins: [number, number] = [0, 0];
  const correct: [number, number] = [0, 0];
  let decidedAt: number | null = null;
  rounds.forEach((r, i) => {
    if (r === null || decidedAt !== null) return;
    contenders.forEach((c, k) => {
      if (r.winner === c) wins[k as 0 | 1] += 1;
      if (r.correct.includes(c)) correct[k as 0 | 1] += 1;
    });
    if (r.final !== undefined) decidedAt = ids[i] ?? null;
  });
  return { wins, correct, decidedAt };
}

/**
 * הכרעת סיבוב: מי לקח (הראשון מבין השניים שענה נכון), והאם הקרב הוכרע עכשיו —
 * מישהו הגיע לרוב, או שזו השאלה האחרונה. `prev` — הספירה לפני הסיבוב.
 */
export function resolveDuelRound(input: {
  contenders: readonly string[];
  rounds: number;
  round: number;
  prev: DuelTally;
  votes: Readonly<Record<string, number>>;
  correctIds: ReadonlySet<number>;
  arrival: readonly string[];
}): { winner: string | null; correct: string[]; final?: string | null } {
  const { contenders } = input;
  const isCorrect = (id: string) => {
    const a = input.votes[id];
    return a !== undefined && input.correctIds.has(a);
  };
  const correct = contenders.filter(isCorrect);
  let winner: string | null = null;
  for (const id of input.arrival) {
    if (contenders.includes(id) && isCorrect(id)) {
      winner = id;
      break;
    }
  }
  if (winner === null && correct.length > 0) winner = correct[0]!; // נרשם אצל המנוע אבל לא בסדר ההגעה
  const wins: [number, number] = [...input.prev.wins];
  const corr: [number, number] = [...input.prev.correct];
  contenders.forEach((c, k) => {
    if (winner === c) wins[k as 0 | 1] += 1;
    if (correct.includes(c)) corr[k as 0 | 1] += 1;
  });
  const need = duelMajority(input.rounds);
  const last = input.round >= input.rounds - 1;
  if (contenders.length < 2) return { winner, correct };
  if (wins[0] >= need) return { winner, correct, final: contenders[0]! };
  if (wins[1] >= need) return { winner, correct, final: contenders[1]! };
  if (!last) return { winner, correct };
  if (wins[0] !== wins[1]) return { winner, correct, final: contenders[wins[0] > wins[1] ? 0 : 1]! };
  if (corr[0] !== corr[1]) return { winner, correct, final: contenders[corr[0] > corr[1] ? 0 : 1]! };
  return { winner, correct, final: null };
}

// ---------------------------------------------------------------------------
// מה המסך מציג מעל שאלת קרב (גם במסך הצפייה — רק נתונים פשוטים)
// ---------------------------------------------------------------------------

export interface DuelQuestionView {
  /** 1-based. */
  round: number;
  rounds: number;
  names: [string, string];
  /** הניקוד בסיבובים, כולל השאלה הזו רק אחרי החשיפה. */
  wins: [number, number];
  /** אחרי החשיפה: מי לקח את הסיבוב ('' = אף אחד); null = עוד לא נחשף. */
  roundWinner: string | null;
  /** אחרי החשיפה של השאלה המכריעה: שם הזוכה ('' = תיקו); null = עוד לא. */
  champion: string | null;
  prize: string;
  bonusPoints: number;
  /** המפסיד הוסר מהמשחק (onLose "remove"). */
  loserRemoved: string | null;
}

/** שורת הפרס של הקרב. */
export function duelPrizeLine(prize: string, bonusPoints: number): string {
  if (prize !== '') return bonusPoints > 0 ? `${prize} + ${bonusPoints} נקודות` : prize;
  return bonusPoints > 0 ? `+${bonusPoints} נקודות` : '';
}
