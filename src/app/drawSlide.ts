/**
 * שקופית «הגרלה» (function.action "draw", בקשת נסים 2026-12-01): הגרלה בין
 * המשתתפים באמצע המשחק, עם הגדרות מהבונה (function.draw):
 *
 *   • pool — מי משתתף: כולם (all), רק מי שהצביע במשחק (active), מי שענה נכון על
 *     השאלה המנוקדת האחרונה (correct_last), המובילים בניקוד (top: topMode "count" =
 *     topCount הראשונים, "percent" = topPercent% הראשונים מבין המדורגים, לפחות אחד),
 *     המדורגים האחרונים (bottom, בקשת נסים 2026-12-02: «הגרלה על נקודות בין האלו שנמצאים
 *     למטה»; אותם topMode / topCount / topPercent, מסוף הדירוג, ורק מי שהצביע במשחק לפחות
 *     פעם אחת, כדי ששם מהרשימה שלא הגיע לא יוגרל), או חברי קבוצות נבחרות (groups, לפי שם
 *     הקבוצה).
 *   • winners — כמה זוכים (1–20). כל רווח מגריל את הבא; אחרי האחרון הרווח ממשיך.
 *   • perGroup — «זוכים מכל קבוצה»: winners זוכים לכל קבוצה (הקבוצות שנבחרו ב-groups,
 *     ובכל pool אחר כל הקבוצות שיש להן משתתפים). כל רווח מגריל לקבוצה שיש לה הכי מעט
 *     זוכים (בתיקו — לפי הסדר), מתוך חבריה שעומדים בתנאי ה-pool; קבוצה בלי מי להגריל
 *     מדולגת. בלי קבוצות במשחק זו הגרלה רגילה.
 *   • excludePrevious — מי שזכה בשקופית הגרלה אחרת במשחק לא משתתף (ברירת מחדל דולק).
 *     באותה שקופית אף אחד לא זוכה פעמיים, תמיד.
 *   • weighted — סיכוי לפי הניקוד: כל משתתף מקבל כרטיסים כמספר הנקודות שלו
 *     (לפחות אחד, כדי שגם מי שעוד לא צבר נקודות יהיה בהגרלה).
 *   • style — "names" (שמות מתחלפים ונעצרים) או "wheel" (גלגל מזל).
 *   • spinSeconds — משך הסיבוב (2–20). playSound — צלילים: תיפוף מתגבר לאורך כל הסיבוב
 *     ותרועה בחשיפה (מסונתזים). music.src — מנגינה משלך (בקשת נסים 2026-12-01): מתנגנת
 *     בלולאה במקום התיפוף לאורך הסיבוב ונעצרת בחשיפה; התרועה נשארת. בלי playSound — שקט.
 *   • prize — על מה מגרילים (טקסט על המסך). bonusPoints — נקודות לכל זוכה (0–1000); הן נוספות
 *     לניקוד במשחק, ובלי prize המסך כותב «N נקודות במשחק» במקום הפרס.
 *   • text — טקסט על המסך לפני ההגרלה (בקשת נסים 2026-12-01, למשל «ועכשיו נראה מה תוצאות
 *     ההגרלה»): מוצג בגדול במסך ההמתנה, עד ה-160 תווים הראשונים. חסר = המסך כמו קודם.
 *
 * «פרסים באמצע המשחק» (בקשת נסים 2026-12-02): איך זוכים בפרס (challenge):
 *   • "none" (ברירת המחדל) — מי שהוגרל זוכה מיד, כמו קודם.
 *   • "question" — «שאלת פרס»: מי שהוגרל עונה על השאלה המנוקדת הבאה וזוכה רק אם צדק.
 *     rule "each" — כל מוגרל שצדק זוכה (מוגרל אחד = «עונה לבד»); "fastest" — ראש בראש:
 *     רק המהיר מבין המוגרלים שצדקו זוכה. בשאלה עצמה רק המוגרלים יכולים להצביע, והבונוס
 *     ניתן רק למי שזכה (prizeQuestion.ts).
 *   • "first" — אין הגרלה: השקופית מכריזה, וכל המשתתפים עונים על השאלה הבאה; הראשון
 *     שעונה נכון זוכה.
 *   • "task" — מי שהוגרל מקבל משימה (task, למשל «לשיר שיר חנוכה») שמוצגת מתחת לשמו.
 *   • mystery — «קופסת הפתעה»: הפרס מוסתר בקופסה ונחשף רק ברגע הזכייה.
 *   • prizeImage — { src }: תמונת הפרס. עם mystery היא בתוך הקופסה ונחשפת כשהיא נפתחת
 *     (MysteryBox.tsx); בלעדיו היא מוצגת ליד הפרס ובכרטיס הזוכה.
 * חסר או לא מוכר = "none" ובלי קופסה, כך שקובץ ישן מתנהג בדיוק כמו קודם.
 *
 * הזוכה נבחר *לפני* האנימציה, בהגרלה אחת הוגנת; האנימציה היא תצוגה בלבד (כמו
 * ההגרלה במקש R, RaffleOverlay). הזוכים נשמרים בגיבוי (meta.drawWinners), ולכן
 * רענון או שחזור אינם מגרילים מחדש, ו«לא זוכה פעמיים» עובד גם אחרי קריסה.
 * צעד אחורה (2) מבטל את הזוכה האחרון (והבונוס שלו), וכך אפשר להגריל אותו מחדש.
 *
 * הכללים כאן טהורים (בלי React ובלי טיימרים), ו-GameHost מחבר אותם.
 */

import { scoredLikeTrivia, type GameFile, type Slide } from '../engine/index.ts';
import { duelConfigOf, duelDrawConfig, isDuelMark } from './duel.ts';

export type DrawPool = 'all' | 'active' | 'correct_last' | 'top' | 'bottom' | 'groups';
export type DrawStyle = 'names' | 'wheel';
export type DrawTopMode = 'count' | 'percent';
export type DrawChallenge = 'none' | 'question' | 'first' | 'task';
export type DrawRule = 'each' | 'fastest';

export interface DrawConfig {
  pool: DrawPool;
  topCount: number;
  topMode: DrawTopMode;
  topPercent: number;
  groups: string[];
  winners: number;
  perGroup: boolean;
  excludePrevious: boolean;
  weighted: boolean;
  style: DrawStyle;
  spinSeconds: number;
  playSound: boolean;
  /** מנגינה משלך לסיבוב (function.draw.music.src); '' = התיפוף המסונתז. */
  musicSrc: string;
  prize: string;
  bonusPoints: number;
  text: string;
  /** איך זוכים בפרס (ראו בראש הקובץ). */
  challenge: DrawChallenge;
  /** בשאלת פרס: "each" — כל מוגרל שצדק; "fastest" — ראש בראש, רק המהיר שצדק. */
  rule: DrawRule;
  /** במשימה: מה הזוכה צריך לעשות ('' = בלי). */
  task: string;
  /** קופסת הפתעה: הפרס מוסתר עד הזכייה. */
  mystery: boolean;
  /** תמונת הפרס ('' = בלי). */
  prizeImage: string;
  /** שקופית «דו־קרב» (duel.ts): ההגרלה בוחרת את שני המתמודדים, והפרס בסוף הקרב. */
  duel?: { rounds: number; bonusPoints: number };
}

export const DRAW_MAX_WINNERS = 20;
export const DRAW_MIN_SECONDS = 2;
export const DRAW_MAX_SECONDS = 20;
export const DRAW_MAX_BONUS = 1000;
export const DRAW_TEXT_MAX = 160;
export const DRAW_TASK_MAX = 160;
const CHALLENGES: readonly DrawChallenge[] = ['none', 'question', 'first', 'task'];
/** כמה פלחים בגלגל לכל היותר — מעבר לזה השמות לא נקראים על המסך. */
export const WHEEL_MAX_SEGMENTS = 12;

const POOLS: readonly DrawPool[] = ['all', 'active', 'correct_last', 'top', 'bottom', 'groups'];

const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
};

/** הכתובת של המנגינה ({ src }), או '' כשאין. */
function musicSrcOf(v: unknown): string {
  if (v === null || typeof v !== 'object') return '';
  const src = (v as { src?: unknown }).src;
  return typeof src === 'string' ? src.trim() : '';
}

/** האם השקופית היא שקופית הגרלה (או «דו־קרב», שפותח בהגרלה של שני המתמודדים). */
export function isDrawSlide(slide: Slide | null | undefined): boolean {
  return slide?.type === 'function' && (slide.function?.action === 'draw' || slide.function?.action === 'duel');
}

/** ההגדרות של שקופית הגרלה, מנורמלות (ערך חסר או פגום = ברירת המחדל); null כשאינה כזו. */
export function drawConfigOf(slide: Slide | null | undefined): DrawConfig | null {
  if (!isDrawSlide(slide)) return null;
  const duel = duelConfigOf(slide);
  if (duel !== null) return duelDrawConfig(duel);
  const raw = (slide!.function?.draw ?? {}) as Record<string, unknown>;
  const pool = POOLS.includes(raw.pool as DrawPool) ? (raw.pool as DrawPool) : 'all';
  return {
    pool,
    topCount: clampInt(raw.topCount, 1, 9999, 10),
    topMode: raw.topMode === 'percent' ? 'percent' : 'count',
    topPercent: clampInt(raw.topPercent, 1, 100, 10),
    groups: Array.isArray(raw.groups)
      ? raw.groups.filter((g): g is string => typeof g === 'string' && g.trim() !== '').map((g) => g.trim())
      : [],
    winners: clampInt(raw.winners, 1, DRAW_MAX_WINNERS, 1),
    perGroup: raw.perGroup === true,
    excludePrevious: raw.excludePrevious !== false,
    weighted: raw.weighted === true,
    style: raw.style === 'wheel' ? 'wheel' : 'names',
    spinSeconds: clampInt(raw.spinSeconds, DRAW_MIN_SECONDS, DRAW_MAX_SECONDS, 5),
    playSound: raw.playSound !== false,
    musicSrc: musicSrcOf(raw.music),
    prize: typeof raw.prize === 'string' ? raw.prize.trim().slice(0, 120) : '',
    bonusPoints: clampInt(raw.bonusPoints, 0, DRAW_MAX_BONUS, 0),
    text: typeof raw.text === 'string' ? raw.text.trim().slice(0, DRAW_TEXT_MAX) : '',
    challenge: CHALLENGES.includes(raw.challenge as DrawChallenge) ? (raw.challenge as DrawChallenge) : 'none',
    rule: raw.rule === 'fastest' ? 'fastest' : 'each',
    task: typeof raw.task === 'string' ? raw.task.trim().slice(0, DRAW_TASK_MAX) : '',
    mystery: raw.mystery === true,
    prizeImage: musicSrcOf(raw.prizeImage),
  };
}

/** האם זוכי ההגרלה מקבלים את הפרס מיד (ולא רק אחרי שאלת הפרס). */
export function drawAwardsNow(config: Pick<DrawConfig, 'challenge' | 'duel'>): boolean {
  if (config.duel !== undefined) return false; // בדו־קרב המוגרלים רק מתמודדים
  return config.challenge === 'none' || config.challenge === 'task';
}

/** זוכה שהוגרל: המזהה (שלט / טלפון), הבונוס שניתן לו בפועל, וב-perGroup — הקבוצה שעליה זכה. */
export interface DrawWinner {
  id: string;
  bonus: number;
  group?: string;
}

/** הזוכים של כל שקופית הגרלה: slideId → הזוכים לפי הסדר. */
export type DrawResults = Readonly<Record<number, readonly DrawWinner[]>>;

/** כל מי שזכה בשקופיות הגרלה *אחרות* (ל-excludePrevious). */
export function winnersElsewhere(results: DrawResults, slideId: number): Set<string> {
  const out = new Set<string>();
  for (const [key, list] of Object.entries(results)) {
    if (Number(key) === slideId) continue;
    for (const w of list) if (!isDuelMark(w)) out.add(w.id); // תוצאות סיבובי דו־קרב אינן זכייה
  }
  return out;
}

/**
 * השאלה המנוקדת האחרונה לפני השקופית, שהייתה בה הצבעה (ל-"correct_last").
 * null כשאין כזו — ואז אף אחד אינו בהגרלה.
 */
export function lastScoredSlide(
  game: GameFile,
  slideIndex: number,
  votesBySlide: Readonly<Record<number, Readonly<Record<string, number>>>>,
): Slide | null {
  for (let i = Math.min(slideIndex, game.questions.length) - 1; i >= 0; i--) {
    const s = game.questions[i]!;
    if (!scoredLikeTrivia(s)) continue;
    const votes = votesBySlide[s.id];
    if (votes !== undefined && Object.keys(votes).length > 0) return s;
  }
  return null;
}

/** מי שהצביע נכון בשקופית (לפי סימון התשובות, כולל הכרעת «הרוב קובע» שהמנוע כתב). */
export function correctVotersOf(slide: Slide, votes: Readonly<Record<string, number>> | undefined): string[] {
  if (votes === undefined) return [];
  const correct = new Set(slide.question.answers.filter((a) => a.correct).map((a) => a.id));
  return Object.entries(votes)
    .filter(([, answerId]) => correct.has(answerId))
    .map(([id]) => id);
}

export interface DrawPoolInput {
  config: DrawConfig;
  /**
   * כל המשתתפים שהמערכת מכירה (המרשם, מי שהתחבר, מי שהצביע או צבר ניקוד), כבר
   * בלי שלט המנחה ובלי מי שהוסר בשקופית players — כמו ההגרלה במקש R.
   */
  known: readonly string[];
  scores: Readonly<Record<string, number>>;
  votesBySlide: Readonly<Record<number, Readonly<Record<string, number>>>>;
  game: GameFile;
  slideIndex: number;
  /** הדירוג של המנוע (ניקוד, ואז מהירות, ואז מזהה) — ל-"top" ול-"bottom". */
  ranking: readonly string[];
  groupNamesOf: (id: string) => string[];
  /** מי שכבר זכה בשקופית הזאת. */
  takenHere: readonly string[];
  /** ב-perGroup: הקבוצה של כל זוכה ב-takenHere, באותו סדר ('' = בלי). */
  takenHereGroups?: readonly string[];
  /** מי שזכה בשקופיות הגרלה אחרות (נספר רק עם excludePrevious). */
  takenElsewhere: ReadonlySet<string>;
}

/**
 * כמה מובילים (ב-"bottom": כמה מהאחרונים) בהגרלה מתוך n מדורגים: מספר קבוע, או אחוז
 * (מעוגל למעלה, לפחות אחד).
 */
export function topSize(config: Pick<DrawConfig, 'topMode' | 'topCount' | 'topPercent'>, ranked: number): number {
  if (config.topMode === 'percent') {
    if (ranked <= 0) return 0;
    return Math.max(1, Math.ceil((ranked * config.topPercent) / 100));
  }
  return config.topCount;
}

/** מי הצביע בשקופית כלשהי במשחק. */
function votersOf(votesBySlide: DrawPoolInput['votesBySlide']): Set<string> {
  const voted = new Set<string>();
  for (const votes of Object.values(votesBySlide)) for (const id of Object.keys(votes)) voted.add(id);
  return voted;
}

/** מי עומד בתנאי ה-pool, לפני «כבר זכה» (בלי סדר מיוחד, בלי כפילויות). */
function eligibleBase(input: DrawPoolInput): string[] {
  const { config } = input;
  const known = new Set(input.known.filter((id) => id !== ''));
  let base: string[];
  switch (config.pool) {
    case 'active': {
      const voted = votersOf(input.votesBySlide);
      base = [...known].filter((id) => voted.has(id));
      break;
    }
    case 'correct_last': {
      const last = lastScoredSlide(input.game, input.slideIndex, input.votesBySlide);
      base = last === null ? [] : correctVotersOf(last, input.votesBySlide[last.id]).filter((id) => known.has(id));
      break;
    }
    case 'top': {
      const ranked = input.ranking.filter((id) => known.has(id));
      base = ranked.slice(0, topSize(config, ranked.length));
      break;
    }
    case 'bottom': {
      // סוף הדירוג, רק מי שהצביע במשחק: שם מהרשימה שלא הגיע (0 נקודות, בלי הצבעה) לא יוגרל.
      const voted = votersOf(input.votesBySlide);
      const ranked = input.ranking.filter((id) => known.has(id) && voted.has(id));
      const size = topSize(config, ranked.length);
      // מי שכבר זכה בשקופית הזאת קיבל בונוס ואולי עלה בטבלה. הוא נשאר בתוך ה-N, אחרת המאגר
      // היה נפתח בכל זוכה למי שלא היה בו בתחילת ההגרלה (הסדר בין השאר לא זז: רק הזוכים קיבלו נקודות).
      const here = new Set(input.takenHere);
      const rest = ranked.filter((id) => !here.has(id));
      const keep = Math.max(0, size - (ranked.length - rest.length));
      base = keep === 0 ? [] : rest.slice(-keep);
      break;
    }
    case 'groups': {
      const wanted = new Set(config.groups);
      base = [...known].filter((id) => input.groupNamesOf(id).some((g) => wanted.has(g.trim())));
      break;
    }
    default:
      base = [...known];
  }
  return [...new Set(base)];
}

/**
 * הקבוצות של «זוכים מכל קבוצה»: בבחירת קבוצות — אלה שנבחרו, לפי הסדר; אחרת כל
 * הקבוצות של המשתתפים המוכרים, לפי האלף-בית. [] כש-perGroup כבוי או שאין קבוצות.
 */
export function drawGroups(input: Pick<DrawPoolInput, 'config' | 'known' | 'groupNamesOf'>): string[] {
  const { config } = input;
  if (!config.perGroup) return [];
  if (config.pool === 'groups' && config.groups.length > 0) return [...new Set(config.groups)];
  const names = new Set<string>();
  for (const id of input.known) for (const g of input.groupNamesOf(id)) if (g.trim() !== '') names.add(g.trim());
  return [...names].sort((a, b) => a.localeCompare(b));
}

/** כמה זוכים בשקופית בסך הכול: winners, או winners לכל קבוצה ב-perGroup. */
export function drawTotal(config: DrawConfig, groups: readonly string[]): number {
  if (config.challenge === 'first') return 0;
  return groups.length > 0 ? config.winners * groups.length : config.winners;
}

export interface DrawRound {
  /** מי בהגרלה הבאה, בסדר יציב (לפי המזהה). */
  pool: string[];
  /** ב-perGroup: הקבוצה שעליה מגרילים עכשיו; אחרת null. */
  group: string | null;
  /** הקבוצות של perGroup ([] בלעדיו). */
  groups: string[];
  /** כמה זוכים בסך הכול. */
  total: number;
}

/** ההגרלה הבאה בשקופית: על איזו קבוצה (ב-perGroup) ומי בהגרלה. */
export function drawRound(input: DrawPoolInput): DrawRound {
  const { config } = input;
  const here = new Set(input.takenHere);
  const eligible = eligibleBase(input)
    .filter((id) => !here.has(id) && !(config.excludePrevious && input.takenElsewhere.has(id)))
    .sort((a, b) => a.localeCompare(b));
  const groups = drawGroups(input);
  const total = drawTotal(config, groups);
  // «הראשון שעונה נכון»: אין את מי להגריל — השקופית רק מכריזה על שאלת הפרס.
  if (config.challenge === 'first') return { pool: [], group: null, groups, total };
  if (groups.length === 0) return { pool: eligible, group: null, groups, total };
  const wins = new Map<string, number>(groups.map((g) => [g, 0]));
  (input.takenHereGroups ?? []).forEach((g) => {
    if (wins.has(g)) wins.set(g, wins.get(g)! + 1);
  });
  const candidates = groups
    .map((g, order) => ({
      g,
      order,
      count: wins.get(g)!,
      members: eligible.filter((id) => input.groupNamesOf(id).some((n) => n.trim() === g)),
    }))
    .filter((c) => c.count < config.winners && c.members.length > 0)
    .sort((a, b) => a.count - b.count || a.order - b.order);
  const target = candidates[0];
  if (target === undefined) return { pool: [], group: null, groups, total };
  return { pool: target.members, group: target.g, groups, total };
}

/** מי בהגרלה הבאה (ראו drawRound). */
export function drawPool(input: DrawPoolInput): string[] {
  return drawRound(input).pool;
}

/** כמה כרטיסים יש למשתתף: בלי סיכוי לפי ניקוד — אחד; עם — כמספר הנקודות, לפחות אחד. */
export function drawTickets(weighted: boolean, score: number | undefined): number {
  if (!weighted) return 1;
  const s = Math.floor(Number(score) || 0);
  return Math.max(1, s);
}

/** הגרלה אחת מהמאגר (rng מוזרק לבדיקות). null כשהמאגר ריק. */
export function pickDrawWinner(
  pool: readonly string[],
  ticketsOf: (id: string) => number,
  rng: () => number = Math.random,
): string | null {
  if (pool.length === 0) return null;
  const weights = pool.map((id) => Math.max(0, ticketsOf(id)));
  const total = weights.reduce((a, b) => a + b, 0);
  if (total <= 0) return pool[Math.floor(rng() * pool.length)] ?? null;
  let r = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]!;
    if (r < 0) return pool[i]!;
  }
  return pool[pool.length - 1]!;
}

/** מה הרווח עושה בשקופית: מגריל את הבא, ממתין לסוף הסיבוב, או ממשיך לשקופית הבאה. */
export type DrawForward = 'draw' | 'wait' | 'next';

export function drawForward(drawn: number, total: number, poolLeft: number, spinning: boolean): DrawForward {
  if (spinning) return 'wait';
  if (drawn < total && poolLeft > 0) return 'draw';
  return 'next';
}

/** מה הצעד אחורה עושה: מבטל את הזוכה האחרון, או חוזר לשקופית הקודמת. */
export function drawBack(drawn: number): 'undo' | 'previous' {
  return drawn > 0 ? 'undo' : 'previous';
}

/** האם יש עוד מה להגריל — המעבר האוטומטי לשקופית הבאה ממתין עד שאין. */
export function drawPending(drawn: number, total: number, poolLeft: number, spinning: boolean): boolean {
  return spinning || (drawn < total && poolLeft > 0);
}

/** במעבר אוטומטי: ההמתנה מהכניסה לשקופית עד ההגרלה הראשונה. */
export const DRAW_AUTO_FIRST_MS = 1500;
/** במעבר אוטומטי: מסוף סיבוב עד הסיבוב הבא (זמן לקרוא את שם הזוכה). */
export const DRAW_AUTO_GAP_MS = 2500;
/** אחרי שהסיבוב נעצר: כמה זמן הזוכה נשאר בתוך הגלגל / תיבת השמות לפני התצוגה הקבועה. */
export const DRAW_SETTLE_MS = 1200;
/** הקריין: כמה לפני שהסיבוב נעצר נאמר «והמזל נופל על…». */
export const DRAW_LATE_LEAD_MS = 2400;
/** סיבוב קצר מזה נשאר בלי «והמזל נופל על…» (אין לו זמן). */
export const DRAW_LATE_MIN_MS = 3500;
/** כמה שמות לכל היותר מתחלפים בסגנון "names". */
export const NAMES_MAX_ENTRIES = 40;
/** אחרי הזוכה האחרון: ההשהיה של המעבר האוטומטי נספרת מכאן. */
export const DRAW_HOLD_MS = 1500;

/** במעבר אוטומטי: כמה זמן עד ההגרלה הבאה, או null כשאין מה להגריל או שסיבוב רץ. */
export function drawAutoDelayMs(drawn: number, total: number, poolLeft: number, spinning: boolean): number | null {
  if (spinning || drawn >= total || poolLeft <= 0) return null;
  return drawn === 0 ? DRAW_AUTO_FIRST_MS : DRAW_AUTO_GAP_MS;
}

/** משך הסיבוב במילישניות. */
export function drawSpinMs(config: DrawConfig): number {
  return config.spinSeconds * 1000;
}

/**
 * הפלחים בגלגל: עד WHEEL_MAX_SEGMENTS שמות מהמאגר, תמיד כולל הזוכה, בסדר
 * מעורבב (rng מוזרק). מחזיר את המזהים ואת מיקום הזוכה ביניהם.
 */
export function wheelSegments(
  pool: readonly string[],
  winner: string,
  rng: () => number = Math.random,
  max = WHEEL_MAX_SEGMENTS,
): { ids: string[]; winnerIndex: number } {
  const others = pool.filter((id) => id !== winner);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [others[i], others[j]] = [others[j]!, others[i]!];
  }
  const ids = others.slice(0, Math.max(0, max - 1));
  const at = Math.floor(rng() * (ids.length + 1));
  ids.splice(at, 0, winner);
  return { ids, winnerIndex: at };
}

/**
 * כמה מעלות לסובב את הגלגל (עם כיוון השעון) כדי שמרכז הפלח של הזוכה ייעצר מתחת
 * למחוג שבראש. פלח i מתחיל ב-i×(360/n) מעלות מראש הגלגל, עם כיוון השעון.
 */
export function wheelStopAngle(winnerIndex: number, count: number, turns = 6): number {
  const n = Math.max(1, count);
  const seg = 360 / n;
  const center = winnerIndex * seg + seg / 2;
  return turns * 360 + ((360 - center) % 360);
}

/** הזוכים לגיבוי: slideId → [{id, bonus}]. ריק כשאין. */
export function drawBackupMeta(results: DrawResults): Record<string, DrawWinner[]> {
  const out: Record<string, DrawWinner[]> = {};
  for (const [key, list] of Object.entries(results)) {
    if (list.length > 0) out[key] = list.map((w) => ({ id: w.id, bonus: w.bonus, ...(w.group ? { group: w.group } : {}) }));
  }
  return out;
}

/** קריאת הזוכים מהגיבוי — סלחנית: ערך פגום פשוט נזרק. */
export function readDrawBackup(raw: unknown): Record<number, DrawWinner[]> {
  const out: Record<number, DrawWinner[]> = {};
  if (raw === null || typeof raw !== 'object') return out;
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    const slideId = Number(key);
    if (!Number.isFinite(slideId) || !Array.isArray(list)) continue;
    const winners = list
      .filter((w): w is { id: unknown; bonus?: unknown; group?: unknown } => w !== null && typeof w === 'object')
      .filter((w) => typeof w.id === 'string' && w.id !== '')
      .map((w) => ({
        id: w.id as string,
        bonus: clampInt(w.bonus, 0, DRAW_MAX_BONUS, 0),
        ...(typeof w.group === 'string' && w.group !== '' ? { group: w.group } : {}),
      }));
    if (winners.length > 0) out[slideId] = winners;
  }
  return out;
}

// ---------------------------------------------------------------------------
// מה המסך מציג (גם במסך הצפייה — לכן רק נתונים פשוטים)
// ---------------------------------------------------------------------------

export interface DrawPerson {
  name: string;
  /** מה להציג מתחת לשם (מספר שלט / טלפון מוסווה); '' = כלום. */
  idLabel: string;
  /** ב-«זוכים מכל קבוצה»: הקבוצה שעליה זכה; '' = כלום. */
  group?: string;
}

export interface DrawSpinView {
  /** מזהה הסיבוב — סיבוב חדש מתחיל את האנימציה מחדש. */
  run: number;
  /** לסגנון "names": שמות להחלפה; לגלגל: הפלחים לפי הסדר. */
  entries: DrawPerson[];
  winner: DrawPerson;
  /** בגלגל: מיקום הזוכה ב-entries. */
  winnerIndex: number;
  durationMs: number;
}

export interface DrawView {
  /** טקסט לפני ההגרלה ('' / חסר = בלי). */
  text?: string;
  style: DrawStyle;
  playSound: boolean;
  /** יש מנגינה משלך: היא מחליפה את התיפוף והתקתוקים (GameHost מנגן אותה). */
  music?: boolean;
  prize: string;
  /** כמה זוכים מוגדרים. */
  total: number;
  /** כמה עוד בהגרלה (לפני ההגרלה הבאה). */
  poolSize: number;
  /** ב-«זוכים מכל קבוצה»: הקבוצה שעליה תהיה ההגרלה הבאה (או שרצה עכשיו); '' = כלום. */
  group?: string;
  bonusPoints: number;
  /** איך זוכים (חסר = "none", מיד בהגרלה). */
  challenge?: Exclude<DrawChallenge, 'none'>;
  /** בשאלת פרס: "fastest" = ראש בראש (חסר = כל מי שצדק). */
  rule?: 'fastest';
  /** במשימה: המשימה של הזוכה. */
  task?: string;
  /** קופסת הפתעה: הפרס מוסתר עד הזכייה. */
  mystery?: boolean;
  /** תמונת הפרס (חסר = בלי). */
  prizeImage?: string;
  /** שקופית «דו־קרב»: כמה סיבובים ומה הבונוס לזוכה (המוגרלים הם המתמודדים). */
  duel?: { rounds: number; bonusPoints: number };
  /** הזוכים שכבר נחשפו (בלי זה שהסיבוב שלו רץ). */
  winners: DrawPerson[];
  spin: DrawSpinView | null;
}
