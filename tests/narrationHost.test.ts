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
    const noGeneral: HostSetting = { ...HOST, remarks: HOST.remarks.filter((r) => r.who !== undefined) };
    const pick = revealRemark(noGeneral, BANK, emptyHostMemory(), { fastest: 'דבורה', streak: { name: 'יוסי', count: 3 } }, 1, 0)!;
    expect(pick.urls).toEqual(['name-yossi.mp3', 'host_streak_1.mp3']);
    const fast = revealRemark(noGeneral, BANK, emptyHostMemory(), { fastest: 'דבורה', streak: { name: 'יוסי', count: 4 } }, 1, 0)!;
    expect(fast.urls).toEqual(['name-dvora.mp3', 'host_fast_1.mp3']);
  });

  it('★ הערות הבעלים קודמות לשורת «המהיר ביותר», שמשתלבת פעם בשלוש הערות (בקשת לקוחה 2026-12-04)', () => {
    const owner: HostSetting = {
      frequency: 'high',
      names: { 'דבורה': 'name-dvora.mp3' },
      remarks: [1, 2, 3, 4, 5].map((n) => ({ situation: 'general' as const, url: `own-${n}.mp3` })),
    };
    let memory = emptyHostMemory();
    const said: string[] = [];
    for (let q = 1; q <= 10; q += 1) {
      const pick = revealRemark(owner, BANK, memory, { fastest: 'דבורה', streak: null }, q, 0);
      if (pick === null) continue;
      said.push(pick.urls[pick.urls.length - 1]!);
      memory = pick.memory;
    }
    expect(said).toEqual([
      'own-1.mp3', 'own-2.mp3', 'own-3.mp3', 'host_fast_1.mp3',
      'own-4.mp3', 'own-5.mp3',
      'host_fast_2.mp3', 'host_fast_3.mp3', 'host_fast_4.mp3', 'host_fast_1.mp3',
    ]);
  });

  it('★ הערה אישית על המהיר ביותר עדיין קודמת לכול', () => {
    const owner: HostSetting = {
      frequency: 'high',
      names: { 'דבורה': 'name-dvora.mp3' },
      remarks: [{ situation: 'general', url: 'own-1.mp3' }, { situation: 'fast', who: 'דבורה', url: 'dvora-fast.mp3' }],
    };
    expect(revealRemark(owner, BANK, emptyHostMemory(), { fastest: 'דבורה', streak: null }, 1, 0)!.urls).toEqual(['dvora-fast.mp3']);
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
  it('★ אחרי התשובה הנכונה — הערת המנחה במקום תגובת האווירה: קודם הערת הבעלים, אחר כך המהיר ביותר', () => {
    const facts = { fastest: 'דבורה', streak: null };
    const clips = run([...reveal(1, 1, facts), ...reveal(2, 2, facts)]);
    expect(clips[1]).toEqual(['score_correct_is.mp3', 'ans1.mp3', 'general-1.mp3']);
    expect(clips[3]).toEqual(['score_correct_is.mp3', 'ans1.mp3', 'name-dvora.mp3', 'host_fast_1.mp3']);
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

describe('הערות על קבוצות (בקשת נסים 2026-12-03)', () => {
  const GROUP_HOST: HostSetting = {
    ...HOST,
    groupRemarks: [
      { situation: 'general', group: 'הכחולים', url: 'blue-general.mp3' },
      { situation: 'lead', group: 'הכחולים', url: 'blue-lead.mp3' },
      { situation: 'lead', group: 'הצהובים', url: 'yellow-lead.mp3' },
    ],
  };
  const groupsShown = (groups: { name: string; points: number }[], over: Partial<DisplayedState> = {}) =>
    base({ phase: 'results', overlay: 'groups', groups, groupClips: { הכחולים: 'blue.mp3' }, host: GROUP_HOST, ...over });
  const off = (over: Partial<DisplayedState> = {}) => base({ phase: 'results', host: GROUP_HOST, ...over });

  it('readHostSetting קורא groupRemarks, וזורק מצב או שם לא תקינים', () => {
    const host = readHostSetting({
      frequency: 'low',
      names: {},
      remarks: [],
      groupRemarks: [
        { situation: 'lead', group: ' הכחולים ', url: 'a.mp3' },
        { situation: 'streak', group: 'הכחולים', url: 'b.mp3' },
        { situation: 'general', group: '', url: 'c.mp3' },
        { situation: 'general', group: 'הצהובים', url: '' },
      ],
    });
    expect(host).toEqual({ frequency: 'low', names: {}, remarks: [], groupRemarks: [{ situation: 'lead', group: 'הכחולים', url: 'a.mp3' }] });
    // קובץ בלי השדה נשאר בלי המפתח.
    expect(readHostSetting({ frequency: 'low', names: {}, remarks: [] })).toEqual({ frequency: 'low', names: {}, remarks: [] });
  });

  it('★ אחרי השורה על הקבוצה המובילה: קודם הערת lead שלה, בפתיחה הבאה general, ואחר כך כלום', () => {
    const lead = [{ name: 'הכחולים', points: 100 }, { name: 'הצהובים', points: 40 }];
    const at = (n: number) => ({ slideId: n, questionOrdinal: n });
    const clips = run([groupsShown(lead, at(1)), off(at(2)), groupsShown(lead, at(2)), off(at(3)), groupsShown(lead, at(3))]);
    expect(clips[0]).toEqual(['amb_group_lead_pre.mp3', 'blue.mp3', 'blue-lead.mp3']);
    expect(clips[2]).toEqual(['amb_group_lead_pre.mp3', 'blue.mp3', 'blue-general.mp3']);
    expect(clips[4]).toEqual(['amb_group_lead_pre.mp3', 'blue.mp3']);
  });

  it('בתיקו בראש הטבלה אין הערה על קבוצה', () => {
    const clips = run([groupsShown([{ name: 'הכחולים', points: 50 }, { name: 'הצהובים', points: 50 }])]);
    expect(clips[0]).toEqual(['amb_group_close.mp3']);
  });

  it('הערה על קבוצה שאינה מובילה לא נאמרת; וגם בלי קטע שם לקבוצה ההערה נאמרת אחרי ההפרש', () => {
    const clips = run([groupsShown([{ name: 'הצהובים', points: 90 }, { name: 'הכחולים', points: 40 }])]);
    expect(clips[0]).toEqual(['amb_group_gap_pre.mp3', ...clips[0]!.slice(1, -1), 'yellow-lead.mp3']);
    expect(clips[0]).not.toContain('blue-lead.mp3');
  });

  it('קטעי ההערות על קבוצות נטענים מראש', () => {
    const raw = rawGame([rawSlide({ id: 1, type: 'trivia', answers: fourAnswers(1) })]);
    (raw.setting as Record<string, unknown>).narration = {
      bank: {},
      host: { frequency: 'low', names: {}, remarks: [], groupRemarks: [{ situation: 'lead', group: 'א', url: 'gr.mp3' }] },
    };
    expect(hostClips(parseGameFile(raw))).toEqual(['gr.mp3']);
  });
});
