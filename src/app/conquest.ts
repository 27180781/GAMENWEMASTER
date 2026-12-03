/**
 * «כיבוש שטחים קבוצתי» (gameType: conquest_team) — לוגיקה טהורה.
 *
 * הקבוצות מתחרות על מפה של משבצות. כל קבוצה מתחילה במשבצת בית אחת, ואחרי כל
 * שאלה מנוקדת הקבוצות שענו הכי טוב כובשות משבצות. בסוף המשחק מנצחת הקבוצה
 * שמחזיקה הכי הרבה שטח.
 *
 * הכללים (setting.gameTypeSettings.conquest):
 *   • אחוז ההצלחה של קבוצה = מי שענה נכון מתוך כל חברי הקבוצה (מי שלא ענה = טעות),
 *     כמו ב«סולמות וחבלים», כך שקבוצות בגדלים שונים מתחרות בהוגנות.
 *   • מי כובש (`attack`): 'best' — רק הקבוצה (או הקבוצות בתיקו) עם האחוז הגבוה;
 *     'above_average' — כל קבוצה שהאחוז שלה לפחות הממוצע של הקבוצות. 0% לא כובש.
 *   • כמה: משבצת אחת, ו-`bigWin` משבצות (1–3) לקבוצה שענתה 80% ומעלה.
 *   • איזו משבצת: קודם משבצת פנויה שצמודה לשטח הקבוצה; אם אין צמודה — הפנויה
 *     הקרובה ביותר; כשאין פנויות בכלל — משבצת צמודה של קבוצה יריבה, מהקבוצה
 *     שמחזיקה הכי הרבה שטח. משבצת בית לעולם לא נלקחת.
 *   • סקר ושקופית בלי תשובה נכונה אינם סבב.
 *
 * הכול דטרמיניסטי: הבחירה בין משבצות שוות נעשית לפי seed (מזהה השקופית), ולכן
 * המצב נגזר מההצבעות בלבד ושחזור מגיבוי או רענון מקבלים בדיוק אותה מפה.
 */

import type { RosterData } from './roster.ts';
import { membersByGroup } from './snakesLadders.ts';

export type ConquestAttack = 'best' | 'above_average';
export type ConquestBoardSize = 24 | 36;

/** כמה עמודות במפה. 24 = 6×4, 36 = 6×6. */
export const CONQUEST_COLS = 6;
/** מעל אחוז זה הקבוצה כובשת `bigWin` משבצות. */
export const BIG_WIN_PERCENT = 80;

export interface ConquestSettings {
  board: ConquestBoardSize;
  attack: ConquestAttack;
  bigWin: number;
}

export const DEFAULT_CONQUEST: ConquestSettings = { board: 24, attack: 'best', bigWin: 2 };

export function normalizeConquest(raw: unknown): ConquestSettings {
  const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const board: ConquestBoardSize = o.board === 36 || o.board === '36' ? 36 : 24;
  const attack: ConquestAttack = o.attack === 'above_average' ? 'above_average' : 'best';
  const n = typeof o.bigWin === 'number' && Number.isFinite(o.bigWin) ? Math.round(o.bigWin) : 2;
  return { board, attack, bigWin: Math.min(3, Math.max(1, n)) };
}

export interface ConquestRoundRow {
  groupId: string;
  name: string;
  correct: number;
  answered: number;
  members: number;
  /** 0..100 מתוך כל חברי הקבוצה. */
  percent: number;
  /** האם הקבוצה כבשה בסבב (עמדה בתנאי). */
  attacking: boolean;
  /** המשבצות שנכבשו בסבב הזה. */
  gained: number[];
  /** המשבצות שהקבוצה איבדה בסבב הזה. */
  lost: number[];
}

export interface ConquestState {
  size: ConquestBoardSize;
  /** בעלי המשבצות לפי אינדקס (שורה × עמודות + עמודה); null = פנויה. */
  owner: (string | null)[];
  /** משבצת הבית של כל קבוצה. */
  homes: Record<string, number>;
  /** סכום אחוזי ההצלחה של כל קבוצה בכל הסבבים — שובר שוויון בסוף. */
  totals: Record<string, number>;
  /** כמה סבבים נספרו. */
  rounds: number;
  lastRound: ConquestRoundRow[];
}

export function emptyConquest(size: ConquestBoardSize = 24): ConquestState {
  return { size, owner: Array.from({ length: size }, () => null), homes: {}, totals: {}, rounds: 0, lastRound: [] };
}

export function rowsFor(size: ConquestBoardSize): number {
  return size / CONQUEST_COLS;
}

function neighbours(tile: number, size: ConquestBoardSize): number[] {
  const rows = rowsFor(size);
  const r = Math.floor(tile / CONQUEST_COLS);
  const c = tile % CONQUEST_COLS;
  const out: number[] = [];
  if (r > 0) out.push(tile - CONQUEST_COLS);
  if (r < rows - 1) out.push(tile + CONQUEST_COLS);
  if (c > 0) out.push(tile - 1);
  if (c < CONQUEST_COLS - 1) out.push(tile + 1);
  return out;
}

function dist(a: number, b: number): number {
  return (
    Math.abs(Math.floor(a / CONQUEST_COLS) - Math.floor(b / CONQUEST_COLS)) +
    Math.abs((a % CONQUEST_COLS) - (b % CONQUEST_COLS))
  );
}

/** mulberry32 — בחירה משוחזרת בין משבצות שוות. */
function seeded(seed: number): number {
  let t = (seed + 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function pick(cands: number[], seed: number): number {
  const sorted = [...cands].sort((a, b) => a - b);
  return sorted[Math.floor(seeded(seed) * sorted.length)]!;
}

/**
 * משבצת בית לקבוצה חדשה: הפנויה שהכי רחוקה מכל המשבצות התפוסות (הראשונה —
 * הפינה הימנית-עליונה, אינדקס 0), בתיקו האינדקס הנמוך. כך הבתים מתפזרים למרחק.
 */
export function nextHome(owner: readonly (string | null)[]): number | null {
  const taken: number[] = [];
  owner.forEach((o, i) => o !== null && taken.push(i));
  let best: number | null = null;
  let bestD = -1;
  owner.forEach((o, i) => {
    if (o !== null) return;
    const d = taken.length === 0 ? (i === 0 ? Infinity : -Infinity) : Math.min(...taken.map((t) => dist(t, i)));
    if (d > bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

export function tilesOf(state: ConquestState): Record<string, number> {
  const out: Record<string, number> = {};
  for (const o of state.owner) if (o !== null) out[o] = (out[o] ?? 0) + 1;
  return out;
}

/** בתים לכל קבוצה עם חברים שעוד אין לה בית, לפי סדר הקבוצות. */
export function placeHomes(state: ConquestState, groupIds: readonly string[]): ConquestState {
  let owner = state.owner;
  let homes = state.homes;
  for (const g of groupIds) {
    if (homes[g] !== undefined) continue;
    const h = nextHome(owner);
    if (h === null) break;
    owner = owner.slice();
    owner[h] = g;
    homes = { ...homes, [g]: h };
  }
  return owner === state.owner ? state : { ...state, owner, homes };
}

/** המשבצת הבאה שקבוצה כובשת, או null כשאין מה לכבוש. */
function chooseTarget(owner: (string | null)[], homes: Record<string, number>, groupId: string, size: ConquestBoardSize, seed: number): number | null {
  const mine: number[] = [];
  owner.forEach((o, i) => o === groupId && mine.push(i));
  if (mine.length === 0) return null;
  const free: number[] = [];
  owner.forEach((o, i) => o === null && free.push(i));
  if (free.length > 0) {
    const adj = new Set<number>();
    for (const t of mine) for (const n of neighbours(t, size)) if (owner[n] === null) adj.add(n);
    if (adj.size > 0) return pick([...adj], seed);
    const dOf = (i: number) => Math.min(...mine.map((t) => dist(t, i)));
    const min = Math.min(...free.map(dOf));
    return pick(free.filter((i) => dOf(i) === min), seed);
  }
  // אין פנויות: משבצת צמודה של יריבה (לא בית), מהיריבה עם הכי הרבה שטח.
  const isHome = new Set(Object.values(homes));
  const counts: Record<string, number> = {};
  for (const o of owner) if (o !== null) counts[o] = (counts[o] ?? 0) + 1;
  const enemy = new Set<number>();
  for (const t of mine) for (const n of neighbours(t, size)) {
    const o = owner[n];
    if (o !== null && o !== undefined && o !== groupId && !isHome.has(n)) enemy.add(n);
  }
  if (enemy.size === 0) return null;
  const maxCount = Math.max(...[...enemy].map((i) => counts[owner[i]!] ?? 0));
  return pick([...enemy].filter((i) => (counts[owner[i]!] ?? 0) === maxCount), seed);
}

export interface ConquestRoundInput {
  roster: RosterData;
  categoryId: string;
  votes: Record<string, number>;
  correctAnswerIds: number[];
  settings: ConquestSettings;
  seed: number;
  state: ConquestState;
}

/** האם השקופית נספרת כסבב: רק כשיש לה תשובה נכונה. */
export function countsForConquest(correctAnswerIds: readonly number[]): boolean {
  return correctAnswerIds.length > 0;
}

export function playConquestRound(input: ConquestRoundInput): ConquestState {
  const { roster, categoryId, votes, correctAnswerIds, settings, seed } = input;
  const category = roster.categories.find((c) => c.id === categoryId);
  if (!category || !countsForConquest(correctAnswerIds)) return input.state;
  let state = input.state.size === settings.board ? input.state : emptyConquest(settings.board);
  const byGroup = membersByGroup(roster, categoryId);
  const active = category.groups.filter((g) => (byGroup[g.id] ?? []).length > 0);
  state = placeHomes(state, active.map((g) => g.id));
  const correctSet = new Set(correctAnswerIds);

  const base = active.map((g) => {
    const members = byGroup[g.id] ?? [];
    let correct = 0;
    let answered = 0;
    for (const m of members) {
      const v = votes[m];
      if (v === undefined) continue;
      answered += 1;
      if (correctSet.has(v)) correct += 1;
    }
    return { groupId: g.id, name: g.name, correct, answered, members: members.length, percent: Math.round((correct / members.length) * 100) };
  });

  const max = Math.max(0, ...base.map((g) => g.percent));
  const avg = base.length > 0 ? base.reduce((s, g) => s + g.percent, 0) / base.length : 0;
  const attacks = (p: number) => p > 0 && (settings.attack === 'best' ? p === max : p >= avg);

  const owner = state.owner.slice();
  const gained: Record<string, number[]> = {};
  const lost: Record<string, number[]> = {};
  const order = base
    .map((g, i) => ({ ...g, i }))
    .filter((g) => attacks(g.percent))
    .sort((a, b) => b.percent - a.percent || a.i - b.i);
  // סבב-רובין: כל כובשת לוקחת משבצת אחת בתורה, כדי שהראשונה לא תבלע הכול.
  const want = new Map(order.map((g) => [g.groupId, g.percent >= BIG_WIN_PERCENT ? settings.bigWin : 1]));
  for (let k = 0; k < 3; k++) {
    for (const g of order) {
      if ((want.get(g.groupId) ?? 0) <= k) continue;
      const t = chooseTarget(owner, state.homes, g.groupId, state.size, seed * 97 + g.i * 13 + k);
      if (t === null) continue;
      const prev = owner[t];
      if (prev !== null && prev !== undefined) (lost[prev] ??= []).push(t);
      owner[t] = g.groupId;
      (gained[g.groupId] ??= []).push(t);
    }
  }

  const totals = { ...state.totals };
  for (const g of base) totals[g.groupId] = (totals[g.groupId] ?? 0) + g.percent;
  const lastRound: ConquestRoundRow[] = base.map((g) => ({
    ...g,
    attacking: attacks(g.percent),
    gained: gained[g.groupId] ?? [],
    lost: lost[g.groupId] ?? [],
  }));
  return { ...state, owner, totals, rounds: state.rounds + 1, lastRound };
}

export interface ConquestStanding {
  groupId: string;
  name: string;
  tiles: number;
  total: number;
  place: number;
}

/** דירוג: הכי הרבה משבצות, בתיקו סכום האחוזים; תיקו מלא חולק מקום. */
export function conquestStandings(roster: RosterData, categoryId: string, state: ConquestState): ConquestStanding[] {
  const category = roster.categories.find((c) => c.id === categoryId);
  if (!category) return [];
  const tiles = tilesOf(state);
  const rows = category.groups
    .filter((g) => state.homes[g.id] !== undefined)
    .map((g) => ({ groupId: g.id, name: g.name, tiles: tiles[g.id] ?? 0, total: state.totals[g.id] ?? 0 }))
    .sort((a, b) => b.tiles - a.tiles || b.total - a.total || a.name.localeCompare(b.name, 'he'));
  const out: ConquestStanding[] = [];
  rows.forEach((g, i) => {
    const prev = out[i - 1];
    const tie = prev !== undefined && prev.tiles === g.tiles && prev.total === g.total;
    out.push({ ...g, place: tie ? prev.place : i + 1 });
  });
  return out;
}

/** שחזור המפה מההצבעות השמורות (כמו rebuildBoard ב«סולמות וחבלים»). */
export function rebuildConquest(
  slides: { id: number; type: string; question: { answers: { id: number; correct: boolean }[] } }[],
  votesBySlide: Record<number, Record<string, number>>,
  completedIds: Set<number>,
  opts: { roster: RosterData; categoryId: string; settings: ConquestSettings },
): ConquestState {
  const VOTABLE = new Set(['trivia', 'ans_images']);
  let state = emptyConquest(opts.settings.board);
  for (const slide of slides) {
    if (!completedIds.has(slide.id) || !VOTABLE.has(slide.type)) continue;
    state = playConquestRound({
      roster: opts.roster,
      categoryId: opts.categoryId,
      votes: votesBySlide[slide.id] ?? {},
      correctAnswerIds: slide.question.answers.filter((a) => a.correct).map((a) => a.id),
      settings: opts.settings,
      seed: slide.id,
      state,
    });
  }
  return state;
}
