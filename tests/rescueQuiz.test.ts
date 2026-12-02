/**
 * «חידון חילוץ» (slide.setting.rescueQuiz, src/app/rescueQuiz.ts): קריאת ההגדרה,
 * מי נספר בהצבעה, ומי חוזר — ויחד עם המנוע: מי שחוזר מקבל את הניקוד שהיה לו.
 */

import { describe, expect, it } from 'vitest';
import { GameEngine, parseGameFile } from '../src/engine/index.ts';
import { rescueQuizOf, rescueSelect, rescueVoteCounts } from '../src/app/rescueQuiz.ts';
import { fourAnswers, rawGame, rawSlide } from './helpers.ts';

function slideWith(rescue: unknown, type: 'trivia' | 'survey' = 'trivia', extra: Record<string, unknown> = {}) {
  const raw = rawGame([
    rawSlide({
      id: 1,
      type,
      que: 'ש',
      answers: fourAnswers(type === 'survey' ? 0 : 2),
      scoreForQue: 0,
      timeForQue: 15,
      settings: { ...(rescue === undefined ? {} : { rescueQuiz: rescue }), ...extra },
    }),
  ]);
  return parseGameFile(raw).questions[0]!;
}

describe('rescueQuizOf', () => {
  it('כבוי כשחסר או לא דלוק', () => {
    expect(rescueQuizOf(slideWith(undefined))).toBeNull();
    expect(rescueQuizOf(slideWith({ active: false }))).toBeNull();
  });
  it('ברירות מחדל: כל מי שצדק, עם הניקוד שהיה לו', () => {
    expect(rescueQuizOf(slideWith({ active: true }))).toEqual({ who: 'correct', fastestCount: 3, score: 'kept' });
    expect(rescueQuizOf(slideWith({ active: true, who: 'fastest', fastestCount: 2.7, score: 'zero' }))).toEqual({
      who: 'fastest',
      fastestCount: 2,
      score: 'zero',
    });
    expect(rescueQuizOf(slideWith({ active: true, who: 'x', fastestCount: -1, score: 'y' }))).toEqual({
      who: 'correct',
      fastestCount: 3,
      score: 'kept',
    });
  });
  it('לא בסקר ולא ב«הרוב קובע»', () => {
    expect(rescueQuizOf(slideWith({ active: true }, 'survey'))).toBeNull();
    expect(rescueQuizOf(slideWith({ active: true }, 'trivia', { majorityDecides: true }))).toBeNull();
  });
});

describe('rescueVoteCounts', () => {
  const removed = new Set(['out']);
  it('בחילוץ רק המוסרים, ובשאר השקופיות רק מי שבמשחק', () => {
    expect(rescueVoteCounts(true, removed, 'out')).toBe(true);
    expect(rescueVoteCounts(true, removed, 'in')).toBe(false);
    expect(rescueVoteCounts(false, removed, 'out')).toBe(false);
    expect(rescueVoteCounts(false, removed, 'in')).toBe(true);
  });
});

describe('rescueSelect', () => {
  const removed = new Set(['a', 'b', 'c', 'd']);
  const votes = { a: 2, b: 1, c: 2, d: 2, e: 2 };
  const correct = new Set([2]);
  it('המוסרים שצדקו, לפי סדר ההגעה', () => {
    expect(rescueSelect({ who: 'correct', fastestCount: 3, score: 'kept' }, ['d', 'b', 'a'], votes, correct, removed)).toEqual([
      'd',
      'a',
      'c',
    ]);
  });
  it('רק המהירים', () => {
    expect(rescueSelect({ who: 'fastest', fastestCount: 1, score: 'kept' }, ['c', 'a'], votes, correct, removed)).toEqual(['c']);
  });
});

describe('עם המנוע', () => {
  it('מי שהוסר וחולץ חוזר עם הניקוד שהיה לו', () => {
    const game = parseGameFile(
      rawGame([rawSlide({ id: 1, type: 'trivia', que: 'ש', answers: fourAnswers(2), scoreForQue: 10, timeForQue: 15 })]),
    );
    const engine = new GameEngine(game);
    engine.adjustScore('a', 30);
    engine.removeVoters(['a']);
    expect(engine.getState().scores.a).toBeUndefined();
    engine.restoreVoters(['a']);
    expect(engine.getState().scores.a).toBe(30);
  });
});
