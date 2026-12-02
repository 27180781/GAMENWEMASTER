/**
 * «פרסים באמצע המשחק» (בקשת נסים 2026-12-02): שאלת פרס, ראש בראש, הראשון שעונה נכון,
 * משימה וקופסת הפתעה על שקופית «הגרלה» (drawSlide.ts, prizeQuestion.ts), וסינון ההקשות
 * בשאלת הפרס (groupRestriction.ts).
 */

import { describe, expect, it } from 'vitest';
import { drawAwardsNow, drawConfigOf, drawRound, type DrawPoolInput } from '../src/app/drawSlide.ts';
import {
  prizeActive,
  prizeCandidates,
  prizeLine,
  prizeLinkFor,
  prizeRuleLine,
  resolvePrizeWinners,
} from '../src/app/prizeQuestion.ts';
import { restrictSnapshotToVoters } from '../src/app/groupRestriction.ts';
import { maskPrizeView } from '../src/live/snapshot.ts';
import { parseGameFile } from '../src/engine/index.ts';
import { fourAnswers, makeGame, rawSlide } from './helpers.ts';

const drawSlide = (draw: unknown, id: number) => ({
  ...rawSlide({ id, type: 'subject' }),
  type: 'function',
  function: { action: 'draw', draw },
});
const trivia = (id: number, correct = 2) =>
  rawSlide({ id, type: 'trivia', que: `ש${id}`, answers: fourAnswers(correct), scoreForQue: 10, timeForQue: 15 });

describe('drawConfigOf — איך זוכים', () => {
  it('קובץ ישן: מיד בהגרלה, בלי קופסה ובלי משימה', () => {
    const g = makeGame([drawSlide({ pool: 'all' }, 1)]);
    expect(drawConfigOf(g.questions[0]!)).toMatchObject({ challenge: 'none', rule: 'each', task: '', mystery: false });
    expect(drawAwardsNow(drawConfigOf(g.questions[0]!)!)).toBe(true);
  });

  it('שאלת פרס, ראש בראש, משימה וקופסה נקראים', () => {
    const g = makeGame([
      drawSlide({ challenge: 'question', rule: 'fastest', mystery: true }, 1),
      drawSlide({ challenge: 'task', task: '  לשיר שיר חנוכה  ' }, 2),
      drawSlide({ challenge: 'nonsense', rule: 'x' }, 3),
    ]);
    const [q, t, bad] = g.questions.map((s) => drawConfigOf(s)!);
    expect(q).toMatchObject({ challenge: 'question', rule: 'fastest', mystery: true });
    expect(drawAwardsNow(q!)).toBe(false);
    expect(t).toMatchObject({ challenge: 'task', task: 'לשיר שיר חנוכה' });
    expect(drawAwardsNow(t!)).toBe(true);
    expect(bad).toMatchObject({ challenge: 'none', rule: 'each' });
  });

  it('«הראשון שעונה נכון» אינו מגריל אף אחד', () => {
    const g = makeGame([trivia(1), drawSlide({ challenge: 'first', winners: 3 }, 2)]);
    const cfg = drawConfigOf(g.questions[1]!)!;
    const input: DrawPoolInput = {
      config: cfg,
      known: ['a', 'b'],
      scores: {},
      votesBySlide: {},
      game: g,
      slideIndex: 1,
      ranking: [],
      groupNamesOf: () => [],
      takenHere: [],
      takenElsewhere: new Set(),
    };
    expect(drawRound(input)).toMatchObject({ pool: [], total: 0 });
  });
});

describe('prizeLinkFor — איזו שאלה היא שאלת הפרס', () => {
  const g = makeGame([
    trivia(1),
    drawSlide({ challenge: 'question', winners: 2 }, 2),
    rawSlide({ id: 3, type: 'subject' }),
    trivia(4),
    trivia(5),
    drawSlide({ challenge: 'none' }, 6),
    trivia(7),
    drawSlide({ challenge: 'first' }, 8),
    trivia(9),
  ]);

  it('השאלה המנוקדת הראשונה אחרי ההכרזה, גם אחרי שקופית טקסט', () => {
    expect(prizeLinkFor(g, 3)?.drawSlide.id).toBe(2);
    expect(prizeLinkFor(g, 8)?.config.challenge).toBe('first');
  });

  it('השאלה שאחריה, שאלה לפני ההגרלה, והגרלה רגילה — לא', () => {
    expect(prizeLinkFor(g, 4)).toBeNull();
    expect(prizeLinkFor(g, 0)).toBeNull();
    expect(prizeLinkFor(g, 6)).toBeNull();
    expect(prizeLinkFor(g, 1)).toBeNull();
  });

  it('מי עונה: המוגרלים, או כולם ב-"first"; בלי מוגרלים — שאלה רגילה', () => {
    const q = prizeLinkFor(g, 3)!;
    expect(prizeCandidates(q, { 2: [{ id: 'a', bonus: 0 }, { id: 'b', bonus: 0 }] })).toEqual(['a', 'b']);
    expect(prizeActive(q, {})).toBe(false);
    expect(prizeActive(q, { 2: [{ id: 'a', bonus: 0 }] })).toBe(true);
    const f = prizeLinkFor(g, 8)!;
    expect(prizeCandidates(f, {})).toBeNull();
    expect(prizeActive(f, {})).toBe(true);
  });
});

describe('resolvePrizeWinners — מי זכה', () => {
  const votes = { a: 2, b: 2, c: 1, d: 2 };
  const correctIds = new Set([2]);
  const arrival = ['d', 'c', 'b', 'a'];

  it('כל מוגרל שצדק', () => {
    expect(
      resolvePrizeWinners({ config: { challenge: 'question', rule: 'each' }, candidates: ['a', 'c'], votes, correctIds, arrival }),
    ).toEqual(['a']);
  });

  it('ראש בראש: רק המהיר מבין המוגרלים שצדקו', () => {
    expect(
      resolvePrizeWinners({ config: { challenge: 'question', rule: 'fastest' }, candidates: ['a', 'b'], votes, correctIds, arrival }),
    ).toEqual(['b']);
  });

  it('הראשון שעונה נכון מכל המשתתפים; מי שהוסר לא זוכה', () => {
    expect(resolvePrizeWinners({ config: { challenge: 'first', rule: 'each' }, candidates: null, votes, correctIds, arrival })).toEqual([
      'd',
    ]);
    expect(
      resolvePrizeWinners({
        config: { challenge: 'first', rule: 'each' },
        candidates: null,
        votes,
        correctIds,
        arrival,
        removed: new Set(['d']),
      }),
    ).toEqual(['b']);
  });

  it('אף אחד לא צדק — אין זוכים', () => {
    expect(
      resolvePrizeWinners({ config: { challenge: 'question', rule: 'each' }, candidates: ['c'], votes, correctIds, arrival }),
    ).toEqual([]);
  });
});

describe('restrictSnapshotToVoters — רק המוגרלים מצביעים', () => {
  it('הקשות של מי שלא הוגרל נזרקות, והמונים מחושבים מחדש', () => {
    const out = restrictSnapshotToVoters(
      { seq: 1, slideId: 1, counts: { '1': 2, '2': 1 }, total: 3, voters: { a: 1, b: 1, c: 2 }, firstVoter: 'b' },
      new Set(['a', 'c']),
    );
    expect(out.voters).toEqual({ a: 1, c: 2 });
    expect(out.counts).toEqual({ '1': 1, '2': 1 });
    expect(out.total).toBe(2);
    expect(out.firstVoter).toBeUndefined();
  });
});

describe('תצוגה', () => {
  it('שורת הפרס ושורת הכלל', () => {
    expect(prizeLine('שובר', 50)).toBe('שובר + 50 נקודות');
    expect(prizeLine('', 50)).toBe('50 נקודות במשחק');
    expect(prizeRuleLine({ challenge: 'first', fastest: false, players: [] })).toBe('הראשון שעונה נכון זוכה');
    expect(prizeRuleLine({ challenge: 'question', fastest: false, players: ['דנה'] })).toBe('עונה לבד: דנה');
    expect(prizeRuleLine({ challenge: 'question', fastest: true, players: ['דנה', 'יוסי'] })).toBe('ראש בראש: דנה · יוסי');
  });

  it('מסך הצפייה: שם שהוא טלפון מוסווה', () => {
    const v = maskPrizeView({
      challenge: 'question',
      fastest: false,
      prize: '',
      bonusPoints: 0,
      mystery: false,
      players: ['0501234567', 'דנה'],
      winners: ['0501234567'],
    });
    expect(v.players[0]).not.toContain('1234');
    expect(v.players[1]).toBe('דנה');
    expect(v.winners![0]).not.toContain('1234');
  });
});

describe('פרס סודי למקום הראשון (setting.secretPrize)', () => {
  it('טקסט נשמר, וחסר או לא טקסט = ריק', () => {
    const base = makeGame([trivia(1)]);
    const raw = JSON.parse(JSON.stringify(base)) as Record<string, unknown> & { setting: Record<string, unknown> };
    expect(base.setting.secretPrize).toBe('');
    raw.setting.secretPrize = '  שובר לנופש  ';
    expect(parseGameFile(raw).setting.secretPrize).toBe('שובר לנופש');
    raw.setting.secretPrize = 7;
    expect(parseGameFile(raw).setting.secretPrize).toBe('');
  });
});
