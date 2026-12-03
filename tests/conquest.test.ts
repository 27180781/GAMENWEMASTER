/**
 * «כיבוש שטחים קבוצתי» (gameType: conquest_team): הכללים הטהורים ב-src/app/conquest.ts
 * והסכמה של הקובץ.
 */
import { describe, expect, it } from 'vitest';
import {
  conquestStandings,
  emptyConquest,
  nextHome,
  normalizeConquest,
  playConquestRound,
  rebuildConquest,
  tilesOf,
  type ConquestState,
} from '../src/app/conquest.ts';
import { addCategory, addGroup, assignGroupByNumber, EMPTY_ROSTER } from '../src/app/roster.ts';
import { parseGameFile } from '../src/engine/index.ts';
import { fourAnswers, rawGame, rawSlide } from './helpers.ts';

/** אדום: a,b · כחול: c,d · ירוק: e,f · (ריקה — בלי חברים) */
function roster() {
  let r = addCategory(EMPTY_ROSTER, 'קבוצות', 'cat');
  r = addGroup(r, 'cat', 'אדום', 'g1');
  r = addGroup(r, 'cat', 'כחול', 'g2');
  r = addGroup(r, 'cat', 'ירוק', 'g3');
  r = addGroup(r, 'cat', 'ריקה', 'g4');
  for (const [p, n] of [['a', 1], ['b', 1], ['c', 2], ['d', 2], ['e', 3], ['f', 3]] as const)
    r = assignGroupByNumber(r, p, 'cat', n);
  return r;
}

const SETTINGS = normalizeConquest({});

function round(votes: Record<string, number>, state: ConquestState = emptyConquest(), over: Partial<Parameters<typeof playConquestRound>[0]> = {}) {
  return playConquestRound({
    roster: roster(),
    categoryId: 'cat',
    votes,
    correctAnswerIds: [1],
    settings: SETTINGS,
    seed: 7,
    state,
    ...over,
  });
}

describe('conquest settings', () => {
  it('normalizes', () => {
    expect(normalizeConquest(undefined)).toEqual({ board: 24, attack: 'best', bigWin: 2 });
    expect(normalizeConquest({ board: 36, attack: 'above_average', bigWin: 9 })).toEqual({ board: 36, attack: 'above_average', bigWin: 3 });
    expect(normalizeConquest({ board: 50, attack: 'x', bigWin: 0 })).toEqual({ board: 24, attack: 'best', bigWin: 1 });
  });

  it('the file schema reads conquest_team and its settings', () => {
    const g = parseGameFile(
      rawGame([rawSlide({ id: 1, type: 'trivia', que: 'q', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 20 })], {
        setting: {
          ...(rawGame([]).setting as Record<string, unknown>),
          gameType: 'conquest_team',
          gameTypeSettings: { conquest: { board: 36, attack: 'above_average', bigWin: 3, teams: ['א', 'ב', 'א', ''] } },
        },
      }),
    );
    expect(g.setting.gameType).toBe('conquest_team');
    expect(g.setting.gameTypeSettings.conquest).toEqual({ board: 36, attack: 'above_average', bigWin: 3, teams: ['א', 'ב'] });
    const plain = parseGameFile(rawGame([rawSlide({ id: 1, type: 'trivia', que: 'q', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 20 })]));
    expect(plain.setting.gameType).toBe('classic');
    expect(plain.setting.gameTypeSettings.conquest).toEqual({ board: 24, attack: 'best', bigWin: 2, teams: [] });
  });
});

describe('homes', () => {
  it('spread far apart, starting at the corner', () => {
    const owner: (string | null)[] = Array(24).fill(null);
    expect(nextHome(owner)).toBe(0);
    owner[0] = 'x';
    expect(nextHome(owner)).toBe(23); // הפינה הנגדית
  });

  it('only teams with members get a home', () => {
    const s = round({});
    expect(Object.keys(s.homes).sort()).toEqual(['g1', 'g2', 'g3']);
    expect(s.homes.g4).toBeUndefined();
  });
});

describe('a round', () => {
  it('best: only the leading team conquers one tile next to its home', () => {
    // אדום 100% (שניים נכון) → bigWin 2; כחול 50%; ירוק 0%.
    const s = round({ a: 1, b: 1, c: 1, d: 2, e: 2 });
    const red = s.lastRound.find((r) => r.groupId === 'g1')!;
    expect(red.percent).toBe(100);
    expect(red.gained).toHaveLength(2);
    expect(s.lastRound.find((r) => r.groupId === 'g2')!.gained).toHaveLength(0);
    expect(tilesOf(s)).toEqual({ g1: 3, g2: 1, g3: 1 });
  });

  it('below 80% conquers a single tile', () => {
    let r = roster();
    r = assignGroupByNumber(r, 'x', 'cat', 1); // אדום: a,b,x
    const s = playConquestRound({ roster: r, categoryId: 'cat', votes: { a: 1, b: 1 }, correctAnswerIds: [1], settings: SETTINGS, seed: 1, state: emptyConquest() });
    expect(s.lastRound.find((g) => g.groupId === 'g1')!.percent).toBe(67);
    expect(s.lastRound.find((g) => g.groupId === 'g1')!.gained).toHaveLength(1);
  });

  it('above_average: every team at or over the average conquers', () => {
    const s = round({ a: 1, b: 1, c: 1, e: 2 }, emptyConquest(), { settings: { ...SETTINGS, attack: 'above_average' } });
    // אדום 100, כחול 50, ירוק 0 → ממוצע 50.
    expect(s.lastRound.filter((r) => r.gained.length > 0).map((r) => r.groupId).sort()).toEqual(['g1', 'g2']);
  });

  it('nobody correct — nothing changes on the map', () => {
    const s = round({ a: 2, c: 2 });
    expect(s.lastRound.every((r) => r.gained.length === 0)).toBe(true);
    expect(tilesOf(s)).toEqual({ g1: 1, g2: 1, g3: 1 });
  });

  it('a poll is not a round', () => {
    const before = emptyConquest();
    expect(round({ a: 1 }, before, { correctAnswerIds: [] })).toBe(before);
  });

  it('a tie at the top: both conquer', () => {
    const s = round({ a: 1, b: 1, c: 1, d: 1 });
    expect(s.lastRound.filter((r) => r.gained.length > 0).map((r) => r.groupId).sort()).toEqual(['g1', 'g2']);
  });

  it('is deterministic', () => {
    expect(round({ a: 1, b: 1 })).toEqual(round({ a: 1, b: 1 }));
  });
});

describe('a full map', () => {
  it('fills every free tile, then takes rival tiles but never a home', () => {
    let s = emptyConquest();
    for (let i = 0; i < 60; i++) s = round({ a: 1, b: 1 }, s, { seed: i + 1 });
    const t = tilesOf(s);
    expect(t.g1! + t.g2! + t.g3!).toBe(24);
    expect(s.owner[s.homes.g2!]).toBe('g2');
    expect(s.owner[s.homes.g3!]).toBe('g3');
    expect(t.g2).toBe(1);
    expect(t.g3).toBe(1);
  });
});

describe('standings and rebuild', () => {
  it('ranks by tiles, then by total percent', () => {
    let s = round({ a: 1, b: 1 });
    s = round({ c: 1, e: 1 }, s, { seed: 2 }); // כחול 50 וירוק 50 → שתיהן כובשות 1
    const st = conquestStandings(roster(), 'cat', s);
    expect(st[0]!.groupId).toBe('g1');
    expect(st.map((g) => g.tiles)).toEqual([3, 2, 2]);
    expect(st[1]!.place).toBe(2);
    expect(st[2]!.place).toBe(2); // תיקו מלא: אותו שטח ואותו סכום אחוזים
  });

  it('rebuilds the same map from saved votes, skipping polls and open slides', () => {
    const slides = [
      { id: 1, type: 'trivia', question: { answers: [{ id: 1, correct: true }, { id: 2, correct: false }] } },
      { id: 2, type: 'survey', question: { answers: [{ id: 1, correct: false }] } },
      { id: 3, type: 'trivia', question: { answers: [{ id: 1, correct: true }, { id: 2, correct: false }] } },
      { id: 4, type: 'trivia', question: { answers: [{ id: 1, correct: true }] } },
    ];
    const votes = { 1: { a: 1, b: 1 }, 2: { c: 1 }, 3: { c: 1, d: 1 }, 4: { e: 1, f: 1 } };
    const rebuilt = rebuildConquest(slides, votes, new Set([1, 2, 3]), { roster: roster(), categoryId: 'cat', settings: SETTINGS });
    let live = round(votes[1], emptyConquest(), { seed: 1 });
    live = round(votes[3], live, { seed: 3 });
    expect(rebuilt).toEqual(live);
    expect(rebuilt.rounds).toBe(2);
  });
});
