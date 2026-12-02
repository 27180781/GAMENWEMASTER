/**
 * «דו־קרב» (בקשת נסים 2026-12-02, בעקבות סקירת «המוח הכובש»): שקופית פונקציה שמגרילה
 * שני מתמודדים, והשאלות המנוקדות שאחריה הן סיבובי הקרב (src/app/duel.ts).
 */

import { describe, expect, it } from 'vitest';
import { drawAwardsNow, drawConfigOf, isDrawSlide, winnersElsewhere } from '../src/app/drawSlide.ts';
import {
  duelConfigOf,
  duelContenders,
  duelLinkFor,
  duelMajority,
  duelPrizeLine,
  duelTally,
  readDuelRound,
  resolveDuelRound,
  writeDuelRound,
  type DuelTally,
} from '../src/app/duel.ts';
import { prizeLinkFor } from '../src/app/prizeQuestion.ts';
import { maskDuelView } from '../src/live/snapshot.ts';
import { fourAnswers, makeGame, rawSlide } from './helpers.ts';

const duelSlide = (duel: unknown, id: number) => ({
  ...rawSlide({ id, type: 'subject' }),
  type: 'function',
  function: { action: 'duel', duel },
});
const drawSlide = (id: number) => ({
  ...rawSlide({ id, type: 'subject' }),
  type: 'function',
  function: { action: 'draw', draw: {} },
});
const trivia = (id: number, correct = 2) =>
  rawSlide({ id, type: 'trivia', que: `ש${id}`, answers: fourAnswers(correct), scoreForQue: 10, timeForQue: 15 });
const subject = (id: number) => rawSlide({ id, type: 'subject' });

const zero: DuelTally = { wins: [0, 0], correct: [0, 0], decidedAt: null };

describe('duelConfigOf', () => {
  it('ברירות המחדל, וערכים לא חוקיים נופלים אליהן', () => {
    const g = makeGame([duelSlide({}, 1), duelSlide({ rounds: 4, bonusPoints: 99999, topCount: 1, pick: 'x', prize: '  ספר  ' }, 2)]);
    expect(duelConfigOf(g.questions[0]!)).toMatchObject({
      pick: 'active',
      rounds: 3,
      audience: 'watch',
      bonusPoints: 200,
      onLose: 'none',
      excludePrevious: true,
      topCount: 10,
    });
    expect(duelConfigOf(g.questions[1]!)).toMatchObject({ rounds: 3, bonusPoints: 1000, topCount: 2, pick: 'active', prize: 'ספר' });
  });

  it('דו־קרב הוא הגרלה של שני מתמודדים בלי פרס מיידי', () => {
    const g = makeGame([duelSlide({ pick: 'top2', rounds: 5, bonusPoints: 300 }, 1)]);
    const s = g.questions[0]!;
    expect(isDrawSlide(s)).toBe(true);
    const cfg = drawConfigOf(s)!;
    expect(cfg).toMatchObject({ pool: 'top', topCount: 2, winners: 2, bonusPoints: 0, duel: { rounds: 5, bonusPoints: 300 } });
    expect(drawAwardsNow(cfg)).toBe(false);
  });

  it('שתי קבוצות: מתמודד אחד מכל קבוצה; קבוצה אחת נופלת למי שהצביע', () => {
    const g = makeGame([duelSlide({ pick: 'groups', groups: ['א', 'ב'] }, 1), duelSlide({ pick: 'groups', groups: ['א'] }, 2)]);
    expect(drawConfigOf(g.questions[0]!)).toMatchObject({ pool: 'groups', perGroup: true, winners: 1, groups: ['א', 'ב'] });
    expect(drawConfigOf(g.questions[1]!)).toMatchObject({ pool: 'active', perGroup: false, winners: 2 });
  });

  it('שאלה אחרי דו־קרב אינה שאלת פרס', () => {
    const g = makeGame([duelSlide({}, 1), trivia(2)]);
    expect(prizeLinkFor(g, 1)).toBeNull();
  });
});

describe('duelLinkFor', () => {
  it('הסיבובים הם השאלות המנוקדות שאחרי השקופית, עד מספר הסיבובים', () => {
    const g = makeGame([duelSlide({ rounds: 3 }, 1), trivia(2), subject(3), trivia(4), trivia(5), trivia(6)]);
    expect(duelLinkFor(g, 1)).toMatchObject({ round: 0, before: [] });
    expect(duelLinkFor(g, 2)).toBeNull(); // שקופית נושא
    expect(duelLinkFor(g, 3)).toMatchObject({ round: 1, before: [2] });
    expect(duelLinkFor(g, 4)).toMatchObject({ round: 2, before: [2, 4] });
    expect(duelLinkFor(g, 5)).toBeNull(); // אחרי שלושה סיבובים
  });

  it('שקופית הגרלה בדרך סוגרת את הקרב', () => {
    const g = makeGame([duelSlide({ rounds: 3 }, 1), trivia(2), drawSlide(3), trivia(4)]);
    expect(duelLinkFor(g, 3)).toBeNull();
  });
});

describe('resolveDuelRound', () => {
  const votes = { a: 2, b: 2, c: 2 };
  const correctIds = new Set([2]);

  it('הראשון מבין השניים שענה נכון לוקח את הסיבוב; אחר שאינו מתמודד לא נחשב', () => {
    const r = resolveDuelRound({ contenders: ['a', 'b'], rounds: 3, round: 0, prev: zero, votes, correctIds, arrival: ['c', 'b', 'a'] });
    expect(r).toEqual({ winner: 'b', correct: ['a', 'b'] });
  });

  it('רוב מכריע מוקדם (2 מתוך 3)', () => {
    const prev: DuelTally = { wins: [1, 0], correct: [1, 0], decidedAt: null };
    const r = resolveDuelRound({ contenders: ['a', 'b'], rounds: 3, round: 1, prev, votes: { a: 2, b: 1 }, correctIds, arrival: ['b', 'a'] });
    expect(r).toEqual({ winner: 'a', correct: ['a'], final: 'a' });
  });

  it('שאלה אחת: מי שלקח מנצח', () => {
    const r = resolveDuelRound({ contenders: ['a', 'b'], rounds: 1, round: 0, prev: zero, votes: { a: 1, b: 2 }, correctIds, arrival: ['a', 'b'] });
    expect(r.final).toBe('b');
  });

  it('תיקו בסוף: יותר תשובות נכונות מנצח, ואחרת תיקו', () => {
    const prev: DuelTally = { wins: [1, 1], correct: [2, 1], decidedAt: null };
    const nobody = { a: 1, b: 1 };
    expect(resolveDuelRound({ contenders: ['a', 'b'], rounds: 3, round: 2, prev, votes: nobody, correctIds, arrival: [] }).final).toBe('a');
    const even: DuelTally = { wins: [1, 1], correct: [1, 1], decidedAt: null };
    expect(resolveDuelRound({ contenders: ['a', 'b'], rounds: 3, round: 2, prev: even, votes: nobody, correctIds, arrival: [] })).toEqual({
      winner: null,
      correct: [],
      final: null,
    });
  });

  it('רוב לפי מספר הסיבובים', () => {
    expect([1, 3, 5].map(duelMajority)).toEqual([1, 2, 3]);
  });
});

describe('שמירת הסיבובים בתוצאות ההגרלה', () => {
  it('נכתב ונקרא בחזרה, כולל הכרעה, בונוס והסרה', () => {
    const rec = { winner: 'a', correct: ['a', 'b'], final: 'a', removed: 'b', bonus: 200 };
    expect(readDuelRound(writeDuelRound(rec))).toEqual(rec);
    expect(readDuelRound(writeDuelRound({ winner: null, correct: [], final: null, bonus: 0 }))).toEqual({
      winner: null,
      correct: [],
      final: null,
      bonus: 0,
    });
    expect(readDuelRound(undefined)).toBeNull();
  });

  it('הספירה, המתמודדים, ומי שזכה במקום אחר לא כולל סימוני קרב', () => {
    const results = {
      1: [
        { id: 'a', bonus: 0 },
        { id: 'b', bonus: 0 },
      ],
      2: writeDuelRound({ winner: 'a', correct: ['a'], bonus: 0 }),
      4: writeDuelRound({ winner: 'a', correct: ['a', 'b'], final: 'a', bonus: 200 }),
    };
    expect(duelContenders(results, 1)).toEqual(['a', 'b']);
    const t = duelTally(['a', 'b'], [readDuelRound(results[2]), readDuelRound(results[4])], [2, 4]);
    expect(t).toEqual({ wins: [2, 0], correct: [2, 1], decidedAt: 4 });
    expect([...winnersElsewhere(results, 9)].sort()).toEqual(['a', 'b']);
  });
});

describe('מה מוצג', () => {
  it('שורת הפרס', () => {
    expect(duelPrizeLine('', 200)).toBe('+200 נקודות');
    expect(duelPrizeLine('ספר', 0)).toBe('ספר');
    expect(duelPrizeLine('ספר', 100)).toBe('ספר + 100 נקודות');
    expect(duelPrizeLine('', 0)).toBe('');
  });

  it('מסך הצפייה מסווה מספרי טלפון', () => {
    const v = maskDuelView({
      round: 1,
      rounds: 3,
      names: ['0501234567', 'דנה'],
      wins: [1, 0],
      roundWinner: '0501234567',
      champion: null,
      prize: '',
      bonusPoints: 200,
      loserRemoved: null,
    });
    expect(v.names[0]).not.toContain('1234');
    expect(v.names[1]).toBe('דנה');
    expect(v.roundWinner).toBe(v.names[0]);
  });
});
