/**
 * «המנחה האינטראקטיבי» (ENGINE-narration.md §4): בחירת ההערה לפי מצב המשחק,
 * התדירות, ושום הערה אישית פעמיים.
 */

import { describe, expect, it } from 'vitest';
import {
  emptyNarrationMemory,
  narrationStep,
  type DisplayedState,
  type NarrationMemory,
} from '../src/app/narration/narrationDirector.ts';
import {
  emptyHostMemory,
  longestLiveStreak,
  readHostSetting,
  remarkAbout,
  revealRemark,
  streakWorthy,
  type HostSetting,
} from '../src/app/narration/hostRemarks.ts';
import { hostClips } from '../src/app/narration/gameNarration.ts';
import { parseGameFile } from '../src/engine/index.ts';
import { fourAnswers, rawGame, rawSlide } from './helpers.ts';

const BANK = new Proxy({}, { get: (_t, key: string) => `${key}.mp3` }) as Record<string, string>;

const HOST: HostSetting = {
  frequency: 'high',
  names: { 'יוסי': 'name-yossi.mp3', 'דבורה': 'name-dvora.mp3' },
  remarks: [
    { situation: 'lead', who: 'יוסי', url: 'yossi-lead.mp3' },
    { situation: 'intro', who: 'דבורה', url: 'dvora-intro.mp3' },
    { situation: 'general', url: 'general-1.mp3' },
  ],
};

function base(over: Partial<DisplayedState> = {}): DisplayedState {
  return {
    stage: 'playing',
    phase: 'showing',
    slideId: 1,
    slideType: 'trivia',
    voteMode: 'clickers',
    votable: true,
    questionOrdinal: 1,
    answers: [
      { correct: true, clip: 'ans1.mp3' },
      { correct: false, clip: 'ans2.mp3' },
    ],
    questionClip: 'q1.mp3',
    correctClip: null,
    majorityDecides: false,
    activeMedia: null,
    questionShown: true,
    answersShown: 2,
    revealCorrect: false,
    timer: null,
    overlay: 'none',
    leaders: [],
    winners: [],
    winnersRevealed: 0,
    championShown: false,
    functionAction: null,
    functionDone: false,
    remaining: null,
    announceQuestionNumber: true,
    lobbyElapsedMs: 0,
    connectedCount: 0,
    questionTotal: 10,
    correctCount: null,
    votedCount: null,
    leaderIds: [],
    groups: [],
    groupClips: {},
    bet: null,
    boardMove: null,
    winnersPreview: false,
    enabled: true,
    audioUnlocked: true,
    bank: BANK,
    host: HOST,
    ...over,
  };
}

function run(states: DisplayedState[], from: NarrationMemory = emptyNarrationMemory()): string[][] {
  let memory = from;
  return states.map((s) => {
    const d = narrationStep(s, memory);
    memory = d.memory;
    return d.clips;
  });
}

/** חשיפת התשובה הנכונה בשקופית `slideId` (שאלה מספר `ordinal`). */
function reveal(slideId: number, ordinal: number, facts: NonNullable<DisplayedState['hostFacts']> | null, over: Partial<DisplayedState> = {}) {
  const shared = { slideId, questionOrdinal: ordinal, phase: 'results' as const, correctCount: 3, votedCount: 10, ...over };
  return [base(shared), base({ ...shared, revealCorrect: true, hostFacts: facts })];
}

describe('readHostSetting', () => {
  it('קובץ בלי מנחה — null; ערכים פגומים נזרקים בשקט', () => {
    expect(readHostSetting(undefined)).toBeNull();
    const host = readHostSetting({
      frequency: 'wild',
      names: { ' יוסי ': 'a.mp3', '': 'b.mp3', x: 5 },
      remarks: [{ situation: 'lead', url: 'r.mp3', who: 'יוסי' }, { situation: 'dance', url: 'z.mp3' }, { url: '' }],
    });
    expect(host).toEqual({
      frequency: 'normal',
      names: { 'יוסי': 'a.mp3' },
      remarks: [{ situation: 'lead', url: 'r.mp3', who: 'יוסי' }],
    });
  });

  it('השדה נשמר בטעינת הקובץ, והקטעים נטענים מראש', () => {
    const raw = rawGame([rawSlide({ id: 1, type: 'trivia', answers: fourAnswers(1) })]);
    (raw.setting as Record<string, unknown>).narration = { bank: {}, host: { frequency: 'low', names: { a: 'n.mp3' }, remarks: [{ situation: 'general', url: 'g.mp3' }] } };
    const game = parseGameFile(raw);
    expect(hostClips(game).sort()).toEqual(['g.mp3', 'n.mp3']);
  });
});

describe('בחירת ההערה', () => {
  it('★ הערה אישית קודמת לשם + משפט, ולא נאמרת פעמיים', () => {
    const first = remarkAbout(HOST, BANK, emptyHostMemory(), 'יוסי', 'lead', 3, 0)!;
    expect(first.urls).toEqual(['yossi-lead.mp3']);
    const second = remarkAbout(HOST, BANK, first.memory, 'יוסי', 'lead', 5, 0)!;
    expect(second.urls).toEqual(['name-yossi.mp3', 'host_lead_1.mp3']);
    const third = remarkAbout(HOST, BANK, second.memory, 'יוסי', 'lead', 7, 0)!;
    expect(third.urls[1]).toBe('host_lead_2.mp3'); // לא אותו משפט ברצף
  });

  it('★ משתתף בלי קטע שם ובלי הערה — אין מה לומר', () => {
    expect(remarkAbout(HOST, BANK, emptyHostMemory(), 'משה', 'fast', 1, 0)).toBeNull();
  });

  it('★ רצף ראוי קודם למהיר ביותר; רצף של 4 אינו ראוי', () => {
    expect([2, 3, 4, 5, 6, 7].map(streakWorthy)).toEqual([false, true, false, true, false, true]);
    const pick = revealRemark(HOST, BANK, emptyHostMemory(), { fastest: 'דבורה', streak: { name: 'יוסי', count: 3 } }, 1, 0)!;
    expect(pick.urls).toEqual(['name-yossi.mp3', 'host_streak_1.mp3']);
    const fast = revealRemark(HOST, BANK, emptyHostMemory(), { fastest: 'דבורה', streak: { name: 'יוסי', count: 4 } }, 1, 0)!;
    expect(fast.urls).toEqual(['name-dvora.mp3', 'host_fast_1.mp3']);
  });

  it('★ התדירות: «מעט» = לפחות 4 שאלות בין הערות', () => {
    const low = { ...HOST, frequency: 'low' as const };
    const a = revealRemark(low, BANK, emptyHostMemory(), { fastest: 'דבורה', streak: null }, 1, 0)!;
    expect(revealRemark(low, BANK, a.memory, { fastest: 'יוסי', streak: null }, 4, 0)).toBeNull();
    expect(revealRemark(low, BANK, a.memory, { fastest: 'יוסי', streak: null }, 5, 0)).not.toBeNull();
  });

  it('longestLiveStreak — שאלה בלי הצבעה שוברת את הרצף', () => {
    const c = new Set([1]);
    const streak = longestLiveStreak([
      { votes: { a: 1, b: 1 }, correct: c },
      { votes: { a: 1 }, correct: c },
      { votes: { a: 1, b: 1 }, correct: c },
    ]);
    expect(streak).toEqual({ voterId: 'a', count: 3 });
  });
});

describe('בתוך הבמאי', () => {
  it('★ אחרי התשובה הנכונה — הערת המנחה במקום תגובת האווירה', () => {
    const clips = run(reveal(1, 1, { fastest: 'דבורה', streak: null }));
    expect(clips[1]).toEqual(['score_correct_is.mp3', 'ans1.mp3', 'name-dvora.mp3', 'host_fast_1.mp3']);
  });

  it('★ בלי עובדות — הערה כללית, ובפעם הבאה (כשנגמרו) תגובת האווירה הרגילה', () => {
    const clips = run([...reveal(1, 1, null), ...reveal(2, 2, null, { correctCount: 0 })]);
    expect(clips[1]).toEqual(['score_correct_is.mp3', 'ans1.mp3', 'general-1.mp3']);
    expect(clips[3]!.at(-1)).toBe('amb_none_correct_1.mp3');
  });

  it('★ בלי מנחה — בדיוק כמו קודם', () => {
    const clips = run(reveal(1, 1, { fastest: 'דבורה', streak: null }, { host: null, correctCount: 10 }));
    expect(clips[1]).toEqual(['score_correct_is.mp3', 'ans1.mp3', 'amb_all_correct_1.mp3']);
  });

  it('★ לוח מובילים עם הובלה חדשה — ההערה האישית של המוביל במקום «יש מוביל חדש»', () => {
    const lb = (slideId: number, ordinal: number, ids: string[], names: string[]) =>
      base({ slideId, questionOrdinal: ordinal, phase: 'results', overlay: 'leaders', leaders: [100, 60], leaderIds: ids, leaderNames: names });
    const clips = run([lb(1, 1, ['d', 'y'], ['דבורה', 'יוסי']), lb(2, 2, ['y', 'd'], ['יוסי', 'דבורה'])]);
    expect(clips[1]!.at(-1)).toBe('yossi-lead.mp3');
    expect(clips[1]).not.toContain('amb_lead_change.mp3');
  });

  it('★ מסך ההתחברות — הערת היכרות למי שכבר התחבר, במקום פטפוט', () => {
    const lobby = (ms: number, names: string[]) =>
      base({ stage: 'opening', questionShown: false, answersShown: 0, lobbyElapsedMs: ms, connectedNames: names, connectedCount: names.length });
    const clips = run([lobby(0, []), lobby(46_000, ['דבורה']), lobby(92_000, ['דבורה'])]);
    expect(clips[1]).toEqual(['dvora-intro.mp3']);
    expect(clips[2]).not.toContain('dvora-intro.mp3');
  });
});
