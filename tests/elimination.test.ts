/**
 * «הדחה» (gameType: elimination): הכללים הטהורים ב-src/app/elimination.ts,
 * הדירוג בסוף (GameEngine.setRankBoost) והסכמה של הקובץ.
 */
import { describe, expect, it } from 'vitest';
import { GameEngine, parseGameFile } from '../src/engine/index.ts';
import {
  canVote,
  computeElimination,
  countsForElimination,
  DEFAULT_STRIKES,
  eliminationRank,
  eliminationView,
  livesLeft,
  normalizeStrikes,
  roundWorthShowing,
} from '../src/app/elimination.ts';
import { fourAnswers, makeGame, makeSnapshot, rawGame, rawSlide } from './helpers.ts';

/** חמש שאלות טריוויה (הנכונה: 1) וסקר אחד באמצע. */
function game() {
  return makeGame([
    rawSlide({ id: 1, type: 'trivia', que: 'q1', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 20 }),
    rawSlide({ id: 2, type: 'trivia', que: 'q2', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 20 }),
    rawSlide({ id: 3, type: 'survey', que: 'סקר', answers: fourAnswers(0), timeForQue: 20 }),
    rawSlide({ id: 4, type: 'trivia', que: 'q4', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 20 }),
    rawSlide({ id: 5, type: 'trivia', que: 'q5', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 20 }),
    rawSlide({ id: 6, type: 'trivia', que: 'q6', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 20 }),
  ]);
}

const all = () => true;

function run(votesBySlide: Record<number, Record<string, number>>, limit = 1, opts: { decided?: (id: number) => boolean; beforeIndex?: number; ignore?: Set<string> } = {}) {
  return computeElimination({
    slides: game().questions,
    votesBySlide,
    decided: opts.decided ?? ((id) => votesBySlide[id] !== undefined),
    limit,
    ...(opts.beforeIndex !== undefined ? { beforeIndex: opts.beforeIndex } : {}),
    ...(opts.ignore ? { ignore: opts.ignore } : {}),
  });
}

describe('normalizeStrikes', () => {
  it('1–5, ברירת מחדל 2', () => {
    expect(normalizeStrikes(undefined)).toBe(DEFAULT_STRIKES);
    expect(normalizeStrikes('3')).toBe(3);
    expect(normalizeStrikes(0)).toBe(1);
    expect(normalizeStrikes(9)).toBe(5);
    expect(normalizeStrikes(2.6)).toBe(3);
    expect(normalizeStrikes('x')).toBe(2);
  });
});

describe('countsForElimination', () => {
  it('רק שאלות עם תשובה נכונה', () => {
    const g = game();
    expect(g.questions.map(countsForElimination)).toEqual([true, true, false, true, true, true]);
  });
});

describe('computeElimination', () => {
  it('טעות אחת מדיחה כשהמכסה 1; מי שלא ענה = טעות', () => {
    const s = run({ 1: { a: 1, b: 2, c: 1 }, 2: { a: 1 } });
    // c לא ענה על שאלה 2 → הודח בה
    expect(s.outAt).toEqual({ b: 1, c: 2 });
    expect(s.alive).toEqual(['a']);
    expect(s.winner).toBe('a');
    expect(s.decidedAt).toBe(2);
  });

  it('שתי טעויות: הראשונה רק מורידה «חיים»', () => {
    const s = run({ 1: { a: 1, b: 2, c: 2 }, 2: { a: 1, b: 2, c: 1 } }, 2);
    expect(s.strikes).toEqual({ a: 0, b: 2, c: 1 });
    expect(s.outAt).toEqual({ b: 2 });
    expect(s.alive).toEqual(['a', 'c']);
    expect(s.last).toMatchObject({ slideId: 2, round: 2, eliminated: ['b'], struck: [], rescued: false, aliveAfter: 2 });
    expect(livesLeft(s, 'c')).toBe(1);
    expect(livesLeft(s, 'b')).toBe(0);
    expect(livesLeft(s, 'zz')).toBeNull();
    expect(s.winner).toBeNull();
  });

  it('«כולם טעו»: אף אחד לא מודח והטעויות של השאלה מתבטלות', () => {
    const s = run({ 1: { a: 2, b: 3 }, 2: { a: 1, b: 2 } });
    expect(s.rescuedRounds).toBe(1);
    expect(s.outAt).toEqual({ b: 2 });
    expect(s.strikes.a).toBe(0);
    expect(s.winner).toBe('a');
  });

  it('«כולם טעו» גם כשחלק רק מאבדים «חיים» אינו הצלה', () => {
    // a עם טעות אחת קודמת יודח, b רק יאבד חיים → לא כולם יוצאים, אין הצלה
    const s = run({ 1: { a: 2, b: 1 }, 2: { a: 2, b: 2 } }, 2);
    expect(s.rescuedRounds).toBe(0);
    expect(s.outAt).toEqual({ a: 2 });
    expect(s.alive).toEqual(['b']);
  });

  it('סקר לא נספר', () => {
    const s = run({ 1: { a: 1, b: 1 }, 3: { a: 1, b: 4 } });
    expect(s.rounds).toBe(1);
    expect(s.outAt).toEqual({});
  });

  it('מי שמצטרף באיחור מקבל טעות על כל שאלה שהחמיץ', () => {
    const s = run({ 1: { a: 1, b: 1 }, 2: { a: 1, b: 1, late: 1 } }, 2);
    expect(s.strikes.late).toBe(1);
    expect(s.last?.joined).toEqual(['late']);
    expect(livesLeft(s, 'late')).toBe(1);
  });

  it('שאלה שבוטלה ב«כולם טעו» לא נספרת למצטרף מאוחר', () => {
    const s = run({ 1: { a: 2, b: 2 }, 2: { a: 1, b: 1, late: 1 } }, 1);
    expect(s.rescuedRounds).toBe(1);
    expect(s.strikes.late).toBe(0);
  });

  it('מי שהגיע עם מכסה מלאה יוצא מיד', () => {
    const s = run({ 1: { a: 1, b: 1 }, 2: { a: 1, b: 1, late: 1 } }, 1);
    expect(s.outAt.late).toBe(2);
    expect(s.last?.eliminated).toEqual(['late']);
  });

  it('beforeIndex: רק השאלות שלפני השקופית הנוכחית', () => {
    const votes = { 1: { a: 1, b: 2, c: 1 }, 2: { a: 1, c: 2 } };
    const before = run(votes, 1, { beforeIndex: 1 });
    expect(before.outAt).toEqual({ b: 1 });
    const now = run(votes, 1);
    expect(now.outAt).toEqual({ b: 1, c: 2 });
  });

  it('decided: שאלה שעוד לא הוכרעה לא נספרת', () => {
    const s = run({ 1: { a: 1, b: 2 }, 2: { a: 2, b: 1 } }, 1, { decided: (id) => id === 1 });
    expect(s.rounds).toBe(1);
    expect(s.outAt).toEqual({ b: 1 });
  });

  it('ignore: שלט המנחה ומי שהוסר לא משתתפים', () => {
    const s = run({ 1: { a: 1, host: 3, b: 1 } }, 1, { ignore: new Set(['host']) });
    expect(s.participants).toEqual(['a', 'b']);
  });

  it('משתתף יחיד אינו «מנצח»', () => {
    const s = run({ 1: { a: 1 } });
    expect(s.winner).toBeNull();
  });

  it('המנצח נקבע פעם אחת, בשאלה שבה נשאר לבד', () => {
    const s = run({ 1: { a: 1, b: 2 }, 2: { a: 1 }, 4: { a: 1 } });
    expect(s.winner).toBe('a');
    expect(s.decidedAt).toBe(1);
  });

  it('דטרמיניסטי: סדר המפתחות לא משנה', () => {
    const a = run({ 1: { z: 1, y: 2, x: 2 }, 2: { z: 1, x: 1 } }, 2);
    const b = run({ 1: { x: 2, y: 2, z: 1 }, 2: { x: 1, z: 1 } }, 2);
    expect(a).toEqual(b);
  });
});

describe('canVote', () => {
  it('מודח לא מצביע; חדש רק אם עוד לא הגיע למכסה', () => {
    const s = run({ 1: { a: 1, b: 2 } }, 2);
    expect(canVote(s, 'a')).toBe(true);
    expect(canVote(s, 'b')).toBe(true); // טעות אחת מתוך שתיים
    expect(canVote(s, 'new')).toBe(true); // יחמיץ שאלה אחת → טעות אחת
    const s2 = run({ 1: { a: 1, b: 2 }, 2: { a: 1, b: 2 } }, 2);
    expect(canVote(s2, 'b')).toBe(false);
    expect(canVote(s2, 'new')).toBe(false); // החמיץ שתיים
  });
});

describe('eliminationRank + GameEngine.getWinners', () => {
  it('מי שנשאר קודם, אחריו מי שהודח מאוחר, ובתוך דרגה לפי הניקוד', () => {
    const s = run({ 1: { a: 1, b: 2, c: 1, d: 3 }, 2: { a: 1, c: 2 } });
    const rank = eliminationRank(s);
    expect(rank).toEqual({ a: 3, b: 1, c: 2, d: 1 });

    const engine = new GameEngine(game());
    // ניקוד: d הכי גבוה, אבל הודח ראשון
    engine.adjustScore('d', 100);
    engine.adjustScore('b', 50);
    engine.adjustScore('c', 5);
    engine.setRankBoost(rank);
    expect(engine.getWinners(10).map((w) => w.voterId)).toEqual(['a', 'c', 'd', 'b']);
    // a בלי נקודות עדיין מדורג ראשון
    expect(engine.getWinners(1)[0]).toEqual({ voterId: 'a', score: 0 });
    engine.setRankBoost(null);
    expect(engine.getWinners(10).map((w) => w.voterId)).toEqual(['d', 'b', 'c']);
  });
});

describe('תצוגה', () => {
  it('roundWorthShowing: רק כשמישהו הודח, «כולם טעו» או הכרעה', () => {
    const quiet = run({ 1: { a: 1, b: 2 } }, 2);
    expect(roundWorthShowing(quiet, 1)).toBe(false);
    const out = run({ 1: { a: 1, b: 2, c: 1 } }, 1);
    expect(roundWorthShowing(out, 1)).toBe(true);
    expect(roundWorthShowing(out, 2)).toBe(false);
    const rescued = run({ 1: { a: 2, b: 2 } }, 1);
    expect(roundWorthShowing(rescued, 1)).toBe(true);
  });

  it('eliminationView', () => {
    const s = run({ 1: { a: 1, b: 2, c: 3 } }, 1);
    expect(eliminationView(s, (id) => id.toUpperCase())).toEqual({
      round: 1,
      eliminated: ['B', 'C'],
      struckCount: 0,
      rescued: false,
      alive: 1,
      total: 3,
      winner: 'A',
      limit: 1,
    });
  });
});

describe('סכמה', () => {
  it('gameType elimination נשמר, ו-strikes מנורמל', () => {
    const g = parseGameFile(
      rawGame([rawSlide({ id: 1, type: 'trivia', que: 'q', answers: fourAnswers(1) })], {}),
    );
    expect(g.setting.gameType).toBe('classic');
    expect(g.setting.gameTypeSettings.elimination.strikes).toBe(2);

    const raw = rawGame([rawSlide({ id: 1, type: 'trivia', que: 'q', answers: fourAnswers(1) })]);
    const setting = raw.setting as Record<string, unknown>;
    setting.gameType = 'elimination';
    setting.gameTypeSettings = { snakesLadders: { progression: 'dice' }, elimination: { strikes: 3 } };
    const e = parseGameFile(raw);
    expect(e.setting.gameType).toBe('elimination');
    expect(e.setting.gameTypeSettings.elimination.strikes).toBe(3);

    setting.gameTypeSettings = { elimination: { strikes: 'abc' } };
    expect(parseGameFile(raw).setting.gameTypeSettings.elimination.strikes).toBe(2);
    setting.gameTypeSettings = { elimination: { strikes: 12 } };
    expect(parseGameFile(raw).setting.gameTypeSettings.elimination.strikes).toBe(5);
  });

  it('משחק אמיתי: הצבעות דרך המנוע נגזרות נכון', () => {
    const engine = new GameEngine(game());
    engine.dispatch({ type: 'ADVANCE', at: 0 });
    engine.dispatch({ type: 'VOTE_SNAPSHOT', snapshot: makeSnapshot(1, 1, { a: 1, b: 2 }), at: 100 });
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: 2000 });
    const st = engine.getState();
    const s = computeElimination({
      slides: engine.getGame().questions,
      votesBySlide: st.votesBySlide,
      decided: all,
      limit: 1,
    });
    expect(s.outAt).toEqual({ b: 1 });
    expect(s.winner).toBe('a');
  });
});
