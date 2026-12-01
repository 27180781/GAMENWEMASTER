/**
 * המרות טהורות בין מצב המשחק (מנוע + מרשם) לפורמט הגיבוי של Supabase, ובחזרה.
 * ראו backup.ts למבנה השדות ולמסמך האינטגרציה.
 */

import { isVotableSlide, type GameFile } from '../engine/index.ts';
import type { BetOutcome } from '../engine/types.ts';
import type { GamePhase, GameSnapshot, GameState } from '../engine/types.ts';
import type { RosterData } from './roster.ts';
import type { BackupData, BackupGroup, BackupMeta, BackupPayload, BackupQuestion, BackupUser } from './backup.ts';
import { villaDoublesMeta, villaPoolIds, villaSlideIds } from './villaDouble.ts';

/** קבוצת התשובות הנכונות לכל שקופית trivia. */
function correctAnswersBySlide(game: GameFile): Map<number, Set<number>> {
  const map = new Map<number, Set<number>>();
  for (const slide of game.questions) {
    if (slide.type === 'trivia') {
      map.set(slide.id, new Set(slide.question.answers.filter((a) => a.correct).map((a) => a.id)));
    }
  }
  return map;
}

/**
 * בונה את מטען הגיבוי מהמצב הנוכחי: משתמשים (ניקוד/סטטיסטיקה/שיוך), שאלות
 * (התקדמות + פילוח הצבעות), קבוצות (סך ניקוד + חברים), ומטא (איפה אוחזים).
 */
export function buildBackupPayload(
  game: GameFile,
  state: GameState,
  roster: RosterData,
  nameOf: (voterId: string) => string,
  startedAt: number,
  removedIds: readonly string[] = [],
  groupBonus: Readonly<Record<string, number>> = {},
  removedScores: Readonly<Record<string, number>> = {},
  drawWinners: Readonly<Record<string, readonly { id: string; bonus: number; group?: string }[]>> = {},
): BackupPayload {
  const correctBySlide = correctAnswersBySlide(game);
  const votesBySlide = state.votesBySlide;

  const voterIds = new Set<string>();
  for (const votes of Object.values(votesBySlide)) for (const id of Object.keys(votes)) voterIds.add(id);
  for (const id of Object.keys(state.scores)) voterIds.add(id);
  for (const id of Object.keys(roster.memberships)) voterIds.add(id);

  const users: Record<string, BackupUser> = {};
  for (const voterId of voterIds) {
    let numAnswers = 0;
    let numCorrect = 0;
    let lastQue: number | null = null;
    let lastVote: number | null = null;
    // כל ההצבעות פר-שקופית — נשמרות בגיבוי כדי שהשחזור יחזיר votesBySlide מלא
    const votes: Record<string, number> = {};
    for (const slide of game.questions) {
      const answerId = votesBySlide[slide.id]?.[voterId];
      if (answerId === undefined) continue;
      numAnswers += 1;
      if (correctBySlide.get(slide.id)?.has(answerId)) numCorrect += 1;
      lastQue = slide.id;
      lastVote = answerId;
      votes[String(slide.id)] = answerId;
    }
    const byCat = roster.memberships[voterId];
    const groupId = byCat !== undefined ? Object.values(byCat)[0] ?? null : null;
    users[voterId] = {
      name: nameOf(voterId),
      score: state.scores[voterId] ?? 0,
      groupId,
      numAnswers,
      numCorrect,
      details: numAnswers > 0 ? { lastQue, lastVote, votes } : { lastQue, lastVote },
    };
  }

  const questions: Record<string, BackupQuestion> = {};
  for (const slide of game.questions) {
    if (!isVotableSlide(slide)) continue;
    const votes = votesBySlide[slide.id];
    const correctSet = correctBySlide.get(slide.id);
    const answers: Record<string, number> = {};
    let numVotes = 0;
    let correctVotes = 0;
    if (votes !== undefined) {
      for (const answerId of Object.values(votes)) {
        answers[String(answerId)] = (answers[String(answerId)] ?? 0) + 1;
        numVotes += 1;
        if (correctSet?.has(answerId)) correctVotes += 1;
      }
    }
    questions[String(slide.id)] = {
      queId: slide.id,
      type: slide.type,
      display: state.slidesCompleted.includes(slide.id) || slide.id === state.currentSlideId,
      numVotes,
      correctVotes,
      answers,
    };
  }

  const groups: BackupGroup[] = [];
  for (const category of roster.categories) {
    for (const group of category.groups) {
      const memberIds: string[] = [];
      for (const [playerId, byCat] of Object.entries(roster.memberships)) {
        if (byCat[category.id] === group.id) memberIds.push(playerId);
      }
      const score = memberIds.reduce((sum, m) => sum + (state.scores[m] ?? 0), 0);
      groups.push({ id: group.id, name: group.name, score, memberIds });
    }
  }

  return {
    users,
    questions,
    groups,
    meta: {
      currentQueId: state.currentSlideId,
      phase: state.phase,
      startedAt,
      ...(removedIds.length > 0 ? { removedIds: [...removedIds] } : {}),
      ...(Object.keys(removedScores).length > 0 ? { removedScores: { ...removedScores } } : {}),
      ...(Object.keys(groupBonus).length > 0 ? { groupBonus: { ...groupBonus } } : {}),
      ...(Object.keys(drawWinners).length > 0 ? { drawWinners: structuredClone(drawWinners) as Record<string, { id: string; bonus: number; group?: string }[]> } : {}),
      // הימורים והכרעות "הרוב קובע" — כדי ששחזור אחרי קריסה ידע גם אותם
      ...(Object.keys(state.betStakes).length > 0 ? { betStakes: structuredClone(state.betStakes) } : {}),
      ...(Object.keys(state.betOutcomes).length > 0 ? { betOutcomes: structuredClone(state.betOutcomes) } : {}),
      ...(Object.keys(state.majorityBySlide).length > 0
        ? { majorityBySlide: structuredClone(state.majorityBySlide) }
        : {}),
      // שאלות הדאבל של הגרלת הווילה: השרת סופר מכאן את הכרטיסים (villaDouble.ts)
      ...villaBackupMeta(game, state, removedIds),
    },
  };
}

/** `villaSlides`, `villaPool` ו-`villaDoubles` למטא של הגיבוי — רק בהפעלה שמשחקת שאלות דאבל. */
function villaBackupMeta(
  game: GameFile,
  state: GameState,
  removedIds: readonly string[],
): Pick<BackupMeta, 'villaDoubles' | 'villaSlides' | 'villaPool'> {
  const villaSlides = villaSlideIds(game);
  if (villaSlides.length === 0) return {};
  const villaPool = villaPoolIds(game);
  const villaDoubles = villaDoublesMeta(game, state, new Set(removedIds));
  return {
    villaSlides,
    ...(villaPool.length > 0 ? { villaPool } : {}),
    ...(villaDoubles.length > 0 ? { villaDoubles } : {}),
  };
}

/**
 * הגיבוי של הפעלה ששיחקה שאלות דאבל, כאילו לא היו בה (להמשך מקובץ שכבר אינו
 * נושא אותן, villaDouble.ts › villaResume): שקופיות הדאבל (`meta.villaSlides`)
 * וההצבעות עליהן יוצאות, ושאר המזהים ממוספרים מחדש כמו ש-stripVillaSlides
 * ממספר את הקובץ (המזהה הוא המקום). הפעלה שנעצרה על הכרזה או על שאלת דאבל
 * ממשיכה מהשקופית שאחריה, מההתחלה. הניקוד נשאר כמו שהוא, כולל מה שהושג בדאבל.
 */
export function backupWithoutVillas(backup: BackupData): BackupData {
  const villa = [...new Set(Array.isArray(backup.meta.villaSlides) ? backup.meta.villaSlides : [])]
    .filter((id) => typeof id === 'number' && Number.isFinite(id))
    .sort((a, b) => a - b);
  if (villa.length === 0) return backup;
  const villaSet = new Set(villa);
  const before = (id: number, inclusive: boolean): number =>
    villa.filter((v) => (inclusive ? v <= id : v < id)).length;
  /** המזהה בקובץ בלי הדאבל, או null לשקופית דאבל. */
  const mapId = (id: number): number | null => (villaSet.has(id) ? null : id - before(id, false));
  const mapKeys = <T>(raw: Readonly<Record<string, T>> | undefined): Record<string, T> | undefined => {
    if (raw === undefined || raw === null || typeof raw !== 'object') return raw;
    const out: Record<string, T> = {};
    for (const [key, value] of Object.entries(raw)) {
      const id = Number(key);
      if (!Number.isFinite(id)) continue;
      const mapped = mapId(id);
      if (mapped !== null) out[String(mapped)] = value;
    }
    return out;
  };

  const users: BackupData['users'] = {};
  for (const [voterId, user] of Object.entries(backup.users)) {
    const details = user.details ?? { lastQue: null, lastVote: null };
    const votes = mapKeys(details.votes);
    const lastQue = details.lastQue === null ? null : mapId(details.lastQue);
    users[voterId] = {
      ...user,
      details: {
        ...details,
        lastQue,
        ...(lastQue === null ? { lastVote: null } : {}),
        ...(votes !== undefined ? { votes } : {}),
      },
    };
  }
  const questions: BackupData['questions'] = {};
  for (const q of Object.values(backup.questions)) {
    const mapped = mapId(q.queId);
    if (mapped !== null) questions[String(mapped)] = { ...q, queId: mapped };
  }

  const meta: BackupMeta = { ...backup.meta };
  delete meta.villaSlides;
  delete meta.villaPool;
  delete meta.villaDoubles;
  const current = backup.meta.currentQueId;
  if (current !== null) {
    if (villaSet.has(current)) {
      // נעצרה על הכרזה או על שאלת דאבל: השקופית הבאה של המשחק, מההתחלה
      meta.currentQueId = current - before(current, true) + 1;
      meta.phase = 'showing';
    } else {
      meta.currentQueId = current - before(current, false);
    }
  }
  const betStakes = mapKeys(backup.meta.betStakes);
  const betOutcomes = mapKeys(backup.meta.betOutcomes);
  const majorityBySlide = mapKeys(backup.meta.majorityBySlide);
  const drawWinners = mapKeys(backup.meta.drawWinners);
  if (drawWinners !== undefined) meta.drawWinners = drawWinners;
  if (betStakes !== undefined) meta.betStakes = betStakes;
  if (betOutcomes !== undefined) meta.betOutcomes = betOutcomes;
  if (majorityBySlide !== undefined) meta.majorityBySlide = majorityBySlide;
  return { ...backup, users, questions, meta };
}

/** מפה שמפתחותיה מזהי שקופיות (מחרוזות ב-JSON) — רק לשקופיות שקיימות בקובץ. */
function bySlideId<T>(
  raw: Readonly<Record<string, T>> | undefined,
  known: ReadonlyMap<number, number>,
  keep: (value: unknown) => value is T,
): Record<number, T> {
  const out: Record<number, T> = {};
  if (raw === undefined || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw)) {
    const slideId = Number(key);
    if (!known.has(slideId) || !keep(value)) continue;
    out[slideId] = value;
  }
  return out;
}

const isNumberMap = (v: unknown): v is Record<string, number> =>
  v !== null && typeof v === 'object' && Object.values(v as object).every((n) => typeof n === 'number');
const isOutcomeMap = (v: unknown): v is Record<string, BetOutcome> =>
  v !== null &&
  typeof v === 'object' &&
  Object.values(v as object).every(
    (o) => o !== null && typeof o === 'object' && typeof (o as BetOutcome).stake === 'number' && typeof (o as BetOutcome).delta === 'number',
  );
const isIdList = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === 'number');

/** מיפוי מחרוזת השלב מהגיבוי לשלב המנוע (תומך גם במחרוזות תיאוריות). */
function mapPhase(phase: string): GamePhase {
  if (phase === 'showing' || phase === 'voting' || phase === 'results' || phase === 'ended') return phase;
  if (phase.includes('vot')) return 'voting';
  if (phase.includes('result') || phase.includes('winner')) return 'results';
  if (phase.includes('end')) return 'ended';
  return 'showing';
}

/**
 * בונה GameSnapshot של המנוע מגיבוי — לשחזור. הניקוד, המיקום וההצבעות
 * פר-שקופית משוחזרים: votesBySlide נבנה מחדש מ-details.votes של כל משתמש
 * (נשמר בתוך מחרוזת ה-users שהשרת מחזיר תמיד), כך שסינון
 * correctlyAnsweredBefore ממשיך לעבוד גם אחרי קריסה. גיבויים ישנים בלי
 * details.votes משוחזרים עם votesBySlide ריק (ההתנהגות הקודמת).
 *
 * המיקום (`currentQueId`) נלקח קודם מ-meta. שרת הגיבוי שומר את ה-meta מספטמבר
 * 2026 (p_meta); גיבוי ישן, או שרת שעדיין לא עודכן, מגיע בלי meta תקין — ואז
 * מסיקים את המיקום מדגלי ה-display של השאלות (שכן הם נשמרים בתוך מחרוזת ה-JSON
 * של questions ותמיד חוזרים): השקופית המתקדמת ביותר שסומנה כמוצגת היא המקום שבו
 * המשחק נעצר. הימורים והכרעות "הרוב קובע" חוזרים רק עם meta.
 */
export function backupToSnapshot(game: GameFile, backup: BackupData): GameSnapshot {
  const scores: Record<string, number> = {};
  for (const [voterId, user] of Object.entries(backup.users)) {
    if (user.score !== 0) scores[voterId] = user.score;
  }
  const orderIndex = new Map(game.questions.map((s, i) => [s.id, i]));
  // שחזור ההצבעות פר-שקופית מ-details.votes (רק לשקופיות שקיימות בקובץ)
  const votesBySlide: Record<number, Record<string, number>> = {};
  for (const [voterId, user] of Object.entries(backup.users)) {
    const votes = user.details?.votes;
    if (votes === undefined) continue;
    for (const [slideIdStr, answerId] of Object.entries(votes)) {
      const slideId = Number(slideIdStr);
      if (!orderIndex.has(slideId) || typeof answerId !== 'number') continue;
      (votesBySlide[slideId] ??= {})[voterId] = answerId;
    }
  }
  const displayedIds = Object.values(backup.questions)
    .filter((q) => q.display && orderIndex.has(q.queId))
    .map((q) => q.queId);
  let currentSlideId: number;
  if (backup.meta.currentQueId !== null && orderIndex.has(backup.meta.currentQueId)) {
    currentSlideId = backup.meta.currentQueId; // meta תקין — המיקום המדויק
  } else if (displayedIds.length > 0) {
    // אין meta — השקופית המתקדמת ביותר מבין המוצגות (לפי סדר המשחק)
    currentSlideId = displayedIds.reduce((best, id) =>
      (orderIndex.get(id) ?? -1) > (orderIndex.get(best) ?? -1) ? id : best,
    );
  } else {
    currentSlideId = game.questions[0]?.id ?? 0;
  }
  const slidesCompleted = displayedIds.filter((id) => id !== currentSlideId);
  return {
    version: 1,
    gameId: game.id,
    roomId: game.room !== undefined && game.room !== '' ? game.room : null,
    seq: 0,
    savedAt: new Date().toISOString(),
    currentSlideId,
    phase: mapPhase(backup.meta.phase),
    scores,
    votesBySlide,
    slidesCompleted,
    firstClickWinners: {},
    betStakes: bySlideId(backup.meta.betStakes, orderIndex, isNumberMap),
    betOutcomes: bySlideId(backup.meta.betOutcomes, orderIndex, isOutcomeMap),
    majorityBySlide: bySlideId(backup.meta.majorityBySlide, orderIndex, isIdList),
  };
}

/**
 * בונה מרשם מגיבוי (fallback לשחזור במכשיר אחר שבו אין את המרשם ב-localStorage).
 * הקבוצות מהגיבוי שטוחות (בלי קטגוריות) — מאוחדות תחת קטגוריה אחת "קבוצות".
 */
export function rosterFromBackup(backup: BackupData): RosterData {
  const CAT = 'restored';
  const groups = backup.groups.map((g) => ({ id: g.id, name: g.name }));
  const memberships: RosterData['memberships'] = {};
  for (const g of backup.groups) {
    for (const memberId of g.memberIds) {
      memberships[memberId] = { ...(memberships[memberId] ?? {}), [CAT]: g.id };
    }
  }
  const players = Object.entries(backup.users).map(([id, u]) => ({ id, name: u.name }));
  return {
    players,
    categories: groups.length > 0 ? [{ id: CAT, name: 'קבוצות', groups }] : [],
    memberships,
    pendingNames: [], // גיבוי אינו נושא שמות ממתינים — הם נקשרים לפני המשחק
  };
}
