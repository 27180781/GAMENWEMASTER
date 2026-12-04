/**
 * הבמאי של הקריינות — הטבלה ב-ENGINE-narration.md 2.1, כלל אחר כלל.
 *
 * שלושת הכללים שנבדקים כאן שוב ושוב: הקריינות נגררת אחרי המסך (כל שינוי
 * מבטל), אינה חוזרת על עצמה בתוך ביקור בשקופית, ולעולם אינה חוסמת (מפתח בנק
 * חסר או קטע null מדולגים).
 */

import { describe, expect, it } from 'vitest';
import {
  emptyNarrationMemory,
  narrationStep,
  type DisplayedState,
  type NarrationDrawView,
  type NarrationDecision,
  type NarrationMemory,
} from '../src/app/narration/narrationDirector.ts';
import {
  narrationAnswers,
  narrationRevealMatches,
  playableGroupClips,
  questionOrdinal,
  questionTotal,
} from '../src/app/narration/gameNarration.ts';
import { AMB_LOBBY, AMB_START, AMB_VOTING } from '../src/app/narration/ambience.ts';
import { parseGameFile } from '../src/engine/index.ts';
import { fourAnswers, rawGame, rawSlide } from './helpers.ts';

/**
 * בנק "מלא" — אבל **בלי קבוצת האווירה** (`amb_*`): בדיוק בנק של משחק שנוצר
 * לפני שהקבוצה נוספה. כל מפתח אחר מחזיר קובץ בשם שלו, כך שהבדיקות קריאות.
 * הקריאות העובדתיות חייבות להישמע בדיוק כמו קודם גם בקובץ כזה.
 */
const BANK = new Proxy(
  {},
  { get: (_target, key: string) => (key.startsWith('amb_') ? undefined : `${key}.mp3`) },
) as Record<string, string>;

/** בנק שכולל גם את קטעי האווירה — לבדיקות של סעיף 1.2. */
const AMB_BANK = new Proxy(
  {},
  { get: (_target, key: string) => `${key}.mp3` },
) as Record<string, string>;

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
    questionShown: false,
    answersShown: 0,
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
    questionTotal: 1,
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
    ...over,
  };
}

/** מריץ רצף מצבים ומחזיר את ההחלטות, עם זיכרון שנשמר ביניהן. */
function runSteps(states: DisplayedState[], from = emptyNarrationMemory()): NarrationDecision[] {
  let memory: NarrationMemory = from;
  const decisions: NarrationDecision[] = [];
  for (const state of states) {
    const decision = narrationStep(state, memory);
    memory = decision.memory;
    decisions.push(decision);
  }
  return decisions;
}

const clipsOf = (states: DisplayedState[]) => runSteps(states).map((d) => d.clips);

/** "ברוכים הבאים" ומיד אחריו הוראות ההצבעה (משחק שלטים — ברירת המחדל של `base`). */
const WELCOME = ['flow_welcome.mp3', 'flow_howto_clickers.mp3'];

describe('הצגת השאלה', () => {
  it('★ שאלה מוצגת → "שאלה מספר" + המספר + נוסח השאלה', () => {
    const [d] = runSteps([base({ questionShown: true })]);
    expect(d!.clips).toEqual(['flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3']);
  });

  it('כשההכרזה כבויה — רק נוסח השאלה', () => {
    const [d] = runSteps([base({ questionShown: true, announceQuestionNumber: false })]);
    expect(d!.clips).toEqual(['q1.mp3']);
  });

  it('שקופית שאינה שאלה (הימור) אינה מקבלת מספר — אלא "סיבוב הימורים"', () => {
    const [d] = runSteps([
      base({ slideType: 'bet', questionOrdinal: 0, questionShown: true, questionClip: 'bet.mp3' }),
    ]);
    expect(d!.clips).toEqual(['bet_round.mp3', 'bet.mp3']);
  });

  it('★ אותו מצב פעמיים — אין מה לומר בפעם השנייה', () => {
    const state = base({ questionShown: true });
    expect(clipsOf([state, state])).toEqual([
      ['flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3'],
      [],
    ]);
  });
});

describe('חשיפת תשובות', () => {
  it('★ תשובה k → "תשובה מספר" + k + הקטע של התשובה', () => {
    const states = [
      base({ questionShown: true }),
      base({ questionShown: true, answersShown: 1 }),
      base({ questionShown: true, answersShown: 2 }),
    ];
    expect(clipsOf(states).slice(1)).toEqual([
      ['flow_answer_number.mp3', 'num_f_1.mp3', 'ans1.mp3'],
      ['flow_answer_number.mp3', 'num_f_2.mp3', 'ans2.mp3'],
    ]);
  });

  it('תשובה בלי קטע (תשובות-תמונה) — אומרים את המספר בלבד', () => {
    const answers = [
      { correct: true, clip: null },
      { correct: false, clip: null },
    ];
    const [, d] = runSteps([
      base({ questionShown: true, answers }),
      base({ questionShown: true, answersShown: 1, answers }),
    ]);
    expect(d!.clips).toEqual(['flow_answer_number.mp3', 'num_f_1.mp3']);
  });

  it('★ צעד אחורה וקדימה אינו מקריא שוב', () => {
    const states = [
      base({ questionShown: true, answersShown: 1 }),
      base({ questionShown: true, answersShown: 2 }),
      base({ questionShown: true, answersShown: 1 }), // אחורה
      base({ questionShown: true, answersShown: 2 }), // וקדימה
    ];
    const clips = clipsOf(states);
    expect(clips[1]).toHaveLength(3);
    expect(clips[2]).toEqual([]);
    expect(clips[3]).toEqual([]);
  });

  it('חשיפה מלאה בבת אחת (מקש N) אומרת רק את האחרונה', () => {
    const [, d] = runSteps([
      base({ questionShown: true }),
      base({ questionShown: true, answersShown: 2 }),
    ]);
    expect(d!.clips).toEqual(['flow_answer_number.mp3', 'num_f_2.mp3', 'ans2.mp3']);
  });

  it('★ שקופית אחרת = ביקור חדש — והשאלה מוקראת שוב', () => {
    const states = [
      base({ questionShown: true }),
      base({ slideId: 2, questionOrdinal: 2, questionShown: true, questionClip: 'q2.mp3' }),
    ];
    expect(clipsOf(states)[1]).toEqual(['flow_question_number.mp3', 'num_f_2.mp3', 'q2.mp3']);
  });
});

describe('הצבעה וטיימר', () => {
  const opened = base({ questionShown: true, answersShown: 2, phase: 'voting' });

  it('★ ההצבעה נפתחה → "הצביעו עכשיו"', () => {
    const [, d] = runSteps([base({ questionShown: true, answersShown: 2 }), opened]);
    expect(d!.clips).toEqual(['flow_vote_open.mp3']);
  });

  it('★ עשר שניות אחרונות — פעם אחת, ורק כשהזמן הכולל ≥ 20', () => {
    const tick = (remaining: number, total = 30) =>
      base({ ...opened, timer: { remaining, total, paused: false } });
    const clips = clipsOf([tick(30), tick(12), tick(9.8), tick(8), tick(4)]);
    expect(clips[2]).toEqual(['timer_ten_left.mp3']);
    expect(clips[3]).toEqual([]);
    expect(clips[4]).toEqual([]);
  });

  it('טיימר קצר (15 שניות) — לא מכריזים "עשר שניות"', () => {
    const tick = (remaining: number) =>
      base({ ...opened, timer: { remaining, total: 15, paused: false } });
    expect(clipsOf([tick(15), tick(9), tick(3)]).flat()).not.toContain('timer_ten_left.mp3');
  });

  it('חלון הצבעה חדש מאפס את הנעילה של "עשר שניות"', () => {
    const tick = (remaining: number) =>
      base({ ...opened, timer: { remaining, total: 30, paused: false } });
    const back = base({ questionShown: true, answersShown: 2 }); // חזרה לפני ההצבעה
    const clips = clipsOf([tick(30), tick(5), back, tick(30), tick(5)]);
    expect(clips[1]).toEqual(['timer_ten_left.mp3']);
    expect(clips[4]).toEqual(['timer_ten_left.mp3']);
  });

  it('עצירה והמשך של המנחה', () => {
    const tick = (paused: boolean) =>
      base({ ...opened, timer: { remaining: 20, total: 30, paused } });
    const clips = clipsOf([tick(false), tick(true), tick(false)]);
    expect(clips[1]).toEqual(['timer_paused.mp3']);
    expect(clips[2]).toEqual(['timer_resumed.mp3']);
  });

  it('★ ההצבעה נסגרה → "הזמן נגמר"; בהימור → "ההימור נסגר"', () => {
    const closed = base({ questionShown: true, answersShown: 2, phase: 'results' });
    expect(clipsOf([opened, closed])[1]).toEqual(['timer_times_up.mp3']);
    const betOpen = base({ ...opened, slideType: 'bet', questionOrdinal: 0 });
    const betClosed = base({ ...closed, slideType: 'bet', questionOrdinal: 0 });
    expect(clipsOf([betOpen, betClosed])[1]).toEqual(['bet_closed.mp3']);
  });
});

describe('חשיפת התשובה הנכונה', () => {
  const results = (over: Partial<DisplayedState> = {}) =>
    base({ questionShown: true, answersShown: 2, phase: 'results', ...over });

  it('★ תשובה נכונה אחת → "התשובה הנכונה היא" + הקטע שלה', () => {
    const [, d] = runSteps([results(), results({ revealCorrect: true })]);
    expect(d!.clips).toEqual(['score_correct_is.mp3', 'ans1.mp3']);
  });

  it('★ בחירה מרובה → "התשובות הנכונות הן" + כל הקטעים', () => {
    const answers = [
      { correct: true, clip: 'ans1.mp3' },
      { correct: true, clip: 'ans2.mp3' },
    ];
    const [, d] = runSteps([results({ answers }), results({ revealCorrect: true, answers })]);
    expect(d!.clips).toEqual(['score_correct_multi.mp3', 'ans1.mp3', 'ans2.mp3']);
  });

  it('★ תשובה נכונה בלי קטע (תשובות-תמונה) → מספרה, בלי לומר את הפתיח פעמיים', () => {
    const answers = [
      { correct: false, clip: null },
      { correct: true, clip: null },
    ];
    const [, d] = runSteps([
      results({ answers, slideType: 'ans_images' }),
      results({ revealCorrect: true, answers, slideType: 'ans_images' }),
    ]);
    // score_correct_number = "התשובה הנכונה היא תשובה מספר" — משפט שלם בפני
    // עצמו, ולכן הוא מחליף את score_correct_is ("התשובה הנכונה היא").
    expect(d!.clips).toEqual(['score_correct_number.mp3', 'num_f_2.mp3']);
    expect(d!.clips).not.toContain('score_correct_is.mp3');
  });

  it('★ בחירה מרובה בלי קטעים → פתיח אחד + "תשובה מספר" לכל אחת', () => {
    const answers = [
      { correct: true, clip: null },
      { correct: false, clip: null },
      { correct: true, clip: null },
    ];
    const [, d] = runSteps([
      results({ answers, slideType: 'ans_images' }),
      results({ revealCorrect: true, answers, slideType: 'ans_images' }),
    ]);
    expect(d!.clips).toEqual([
      'score_correct_multi.mp3',
      'flow_answer_number.mp3',
      'num_f_1.mp3',
      'flow_answer_number.mp3',
      'num_f_3.mp3',
    ]);
    expect(d!.clips.filter((c) => c.startsWith('score_correct_'))).toHaveLength(1);
  });

  it('★ מעורב: קטע לאחת, מספר לשנייה — הפתיח נאמר פעם אחת', () => {
    const answers = [
      { correct: true, clip: 'ans1.mp3' },
      { correct: true, clip: null },
    ];
    const [, d] = runSteps([results({ answers }), results({ revealCorrect: true, answers })]);
    expect(d!.clips).toEqual([
      'score_correct_multi.mp3',
      'ans1.mp3',
      'flow_answer_number.mp3',
      'num_f_2.mp3',
    ]);
  });

  it('★ "הרוב קובע" בלי קטע → "הרוב קובע" + "תשובה מספר N" (בלי פתיח כפול)', () => {
    const answers = [
      { correct: false, clip: null },
      { correct: true, clip: null },
    ];
    const [, d] = runSteps([
      results({ answers, majorityDecides: true }),
      results({ revealCorrect: true, answers, majorityDecides: true }),
    ]);
    expect(d!.clips).toEqual(['misc_majority.mp3', 'flow_answer_number.mp3', 'num_f_2.mp3']);
    expect(d!.clips).not.toContain('score_correct_number.mp3');
  });

  it('★ סקר → "תוצאות הסקר" בלבד', () => {
    const [, d] = runSteps([
      results({ slideType: 'survey' }),
      results({ revealCorrect: true, slideType: 'survey' }),
    ]);
    expect(d!.clips).toEqual(['misc_poll_results.mp3']);
  });

  it('★ "הרוב קובע" → "הרוב קובע" + התשובה שנבחרה', () => {
    const [, d] = runSteps([
      results({ majorityDecides: true }),
      results({ revealCorrect: true, majorityDecides: true }),
    ]);
    expect(d!.clips).toEqual(['misc_majority.mp3', 'ans1.mp3']);
  });

  it('שקופית הימור — אין הכרזת תשובה נכונה', () => {
    const [, d] = runSteps([
      results({ slideType: 'bet', questionOrdinal: 0 }),
      results({ revealCorrect: true, slideType: 'bet', questionOrdinal: 0 }),
    ]);
    expect(d!.clips).toEqual([]);
  });

  it('קטע "תשובה נכונה" מוכן בקובץ גובר על הרכבת הקטעים', () => {
    const [, d] = runSteps([
      results({ correctClip: 'correct.mp3' }),
      results({ revealCorrect: true, correctClip: 'correct.mp3' }),
    ]);
    expect(d!.clips).toEqual(['score_correct_is.mp3', 'correct.mp3']);
  });
});

describe('שכבות מעל המשחק', () => {
  it('★ מסך המובילים → "לוח המובילים" + שלושת הראשונים עם הניקוד', () => {
    const [d] = runSteps([base({ overlay: 'leaders', leaders: [1000, 2, 1] })]);
    expect(d!.clips).toEqual([
      'lb_title.mp3',
      'lb_place_1.mp3',
      'thousands_1000.mp3',
      'unit_points.mp3',
      'lb_place_2.mp3',
      'num_f_2_construct.mp3',
      'unit_points.mp3',
      'lb_place_3.mp3',
      'unit_point_one.mp3',
    ]);
  });

  it('★ מסך תוצאות ההימור → "תוצאות ההימור"', () => {
    const [d] = runSteps([base({ overlay: 'betResults' })]);
    expect(d!.clips).toEqual(['bet_results.mp3']);
  });

  it('★ "ההימור הגדול של הסבב" + הזכייה שעל המסך — ורק כשיש זוכה', () => {
    const results = (biggestWin: number, bank = BANK) =>
      runSteps([
        base({
          overlay: 'betResults',
          bank,
          bet: { anyStake: true, biggestWin, biggestLoss: 0, leaderScore: 1000 },
        }),
      ])[0]!.clips;
    expect(results(150)).toEqual([
      'bet_results.mp3',
      'bet_biggest.mp3',
      'hundreds_100.mp3',
      'tens_v_50.mp3',
      'unit_points.mp3',
    ]);
    expect(results(0)).toEqual(['bet_results.mp3']); // אף אחד לא זכה
    expect(results(0.4)).toEqual(['bet_results.mp3']); // מתעגל לאפס
    // בנק בלי הפתיח — גם הסכום לא נאמר לבדו
    const noBiggest = new Proxy(
      {},
      { get: (_target, key: string) => (key === 'bet_biggest' ? undefined : `${key}.mp3`) },
    ) as Record<string, string>;
    expect(results(150, noBiggest)).toEqual(['bet_results.mp3']);
  });

  it('★ שכבה שאינה מוקראת (תפריט/הגדרות/הגרלה) — שקט, וביטול של מה שמתנגן', () => {
    const [, d] = runSteps([base({ questionShown: true }), base({ questionShown: true, overlay: 'other' })]);
    expect(d!.clips).toEqual([]);
    expect(d!.cancel).toBe(true);
  });

  it('★ מדיה חוסמת — שקט מוחלט', () => {
    const [d] = runSteps([base({ questionShown: true, activeMedia: 'open' })]);
    expect(d!.clips).toEqual([]);
  });
});

describe('מסכי הפתיחה, המנצחים והניקוד', () => {
  it('★ מסך פתיחה → "ברוכים הבאים", פעם אחת למשחק', () => {
    const clips = clipsOf([
      base({ stage: 'opening' }),
      base({ stage: 'opening' }),
      base({ questionShown: true }),
      base({ stage: 'opening' }),
    ]);
    expect(clips[0]).toEqual(WELCOME);
    expect(clips[1]).toEqual([]);
    expect(clips[3]).toEqual([]);
  });

  it('★ מסך המנצחים: הכרזה בכניסה, ואז מקום-מקום מהאחרון לראשון', () => {
    const winners = [100, 90, 80, 70, 60];
    const at = (revealed: number, championShown = false) =>
      base({ stage: 'winners', winners, winnersRevealed: revealed, championShown });
    const clips = clipsOf([at(0), at(1), at(2), at(3), at(4), at(5), at(5, true)]);
    expect(clips[0]).toEqual(['lb_winners.mp3']);
    expect(clips[1]).toEqual([]); // מקום 5 — שותק
    expect(clips[2]).toEqual([]); // מקום 4 — שותק
    expect(clips[3]).toEqual(['lb_place_3.mp3', 'tens_80.mp3', 'unit_points.mp3']);
    expect(clips[4]).toEqual(['lb_place_2.mp3', 'tens_90.mp3', 'unit_points.mp3']);
    expect(clips[5]).toEqual([]); // המקום הראשון — המסך מתופף, השם עוד לא עלה
    expect(clips[6]).toEqual([
      'lb_winner.mp3',
      'lb_place_1.mp3',
      'hundreds_100.mp3',
      'unit_points.mp3',
    ]);
  });

  it('★ המקום הראשון נאמר רק כשהשם על המסך: שקט בזמן התיפוף, ופעם אחת בביקור', () => {
    const winners = [100, 90];
    const at = (revealed: number, championShown = false) =>
      base({ stage: 'winners', winners, winnersRevealed: revealed, championShown });
    const [entry, second, drum, shown, again, back, drumAgain, shownAgain] = runSteps([
      at(0),
      at(1), // מקום 2
      at(2), // הלחיצה על המקום הראשון — המסך מתופף
      at(2, true), // השם עלה
      at(2, true), // אותו מצב שוב — אין מה לומר
      at(1), // צעד אחורה — המקום הראשון מוסתר
      at(2), // ושוב קדימה: תיפוף
      at(2, true), // השם עלה שוב — כבר נאמר בביקור הזה
    ]);
    expect(entry!.clips).toEqual(['lb_winners.mp3']);
    expect(second!.clips).toEqual(['lb_place_2.mp3', 'tens_90.mp3', 'unit_points.mp3']);
    // הלחיצה עוצרת את מה שמתנגן (המקום השני) ושותקת עד שהשם עולה
    expect(drum!.clips).toEqual([]);
    expect(drum!.cancel).toBe(true);
    expect(shown!.clips).toEqual([
      'lb_winner.mp3',
      'lb_place_1.mp3',
      'hundreds_100.mp3',
      'unit_points.mp3',
    ]);
    expect(again!.clips).toEqual([]);
    expect(again!.cancel).toBe(false);
    expect(back!.clips).toEqual([]);
    expect(drumAgain!.clips).toEqual([]);
    expect(shownAgain!.clips).toEqual([]);
  });

  it('★ מנצח יחיד: הלחיצה הראשונה היא כבר התיפוף, והשם נאמר אחריו', () => {
    const at = (revealed: number, championShown = false) =>
      base({ stage: 'winners', winners: [100], winnersRevealed: revealed, championShown });
    const clips = clipsOf([at(0), at(1), at(1, true)]);
    expect(clips[0]).toEqual(['lb_winners.mp3']);
    expect(clips[1]).toEqual([]);
    expect(clips[2]).toEqual(['lb_winner.mp3', 'lb_place_1.mp3', 'hundreds_100.mp3', 'unit_points.mp3']);
  });

  it('★ לוח הניקוד המלא → "לוח המובילים" + "תודה שהשתתפתם"', () => {
    const [d] = runSteps([base({ stage: 'scoreboard' })]);
    expect(d!.clips).toEqual(['lb_title.mp3', 'flow_thanks.mp3']);
  });

  it('★ תצוגה מקדימה של המנצחים (W) — שקט, והסיום האמיתי עדיין מוכרז', () => {
    const winners = [100, 90, 80];
    const preview = (over: Partial<DisplayedState> = {}) =>
      base({ stage: 'winners', winners, winnersPreview: true, ...over });
    const clips = clipsOf([
      base({ questionShown: true }), // באמצע המשחק
      preview(), // W — הצצה
      preview({ winnersRevealed: 3 }), // גם חשיפת פודיום בהצצה
      preview({ stage: 'scoreboard', winnersRevealed: 3 }), // עד לוח הניקוד
      base({ questionShown: true }), // W שוב — חזרה למשחק
      base({ stage: 'winners', winners, winnersRevealed: 3, championShown: true }), // הסיום האמיתי
      base({ stage: 'scoreboard', winners }),
    ]);
    expect(clips[1]).toEqual([]);
    expect(clips[2]).toEqual([]);
    expect(clips[3]).toEqual([]);
    // חזרה לאותה שקופית אינה ביקור חדש — השאלה לא מוקראת שוב
    expect(clips[4]).toEqual([]);
    expect(clips[5]).toEqual([
      'lb_winners.mp3',
      'lb_place_3.mp3',
      'tens_80.mp3',
      'unit_points.mp3',
      'lb_place_2.mp3',
      'tens_90.mp3',
      'unit_points.mp3',
      'lb_winner.mp3',
      'lb_place_1.mp3',
      'hundreds_100.mp3',
      'unit_points.mp3',
    ]);
    // flow_thanks (חד-פעמי למשחק) לא נצרך בהצצה
    expect(clips[6]).toEqual(['lb_title.mp3', 'flow_thanks.mp3']);
  });

  it('★ הצצה מבטלת את מה שמתנגן (המסך השתנה) בלי לומר דבר', () => {
    const [, d] = runSteps([
      base({ questionShown: true }),
      base({ stage: 'winners', winners: [100], winnersPreview: true }),
    ]);
    expect(d!.clips).toEqual([]);
    expect(d!.cancel).toBe(true);
  });
});

describe('שקופיות פונקציה', () => {
  it('★ איפוס ניקוד → "הניקוד מתאפס"', () => {
    const [d] = runSteps([
      base({ slideType: 'function', votable: false, questionOrdinal: 0, functionAction: 'score' }),
    ]);
    expect(d!.clips).toEqual(['score_reset.mp3']);
  });

  it('★ הישרדות → "סיבוב הישרדות", ואחרי ההסרה "נשארו במשחק" + מספר', () => {
    const survival = (over: Partial<DisplayedState> = {}) =>
      base({
        slideType: 'function',
        votable: false,
        questionOrdinal: 0,
        functionAction: 'players',
        ...over,
      });
    const clips = clipsOf([survival(), survival({ functionDone: true, remaining: 12 })]);
    expect(clips[0]).toEqual(['surv_round.mp3']);
    expect(clips[1]).toEqual(['surv_remaining.mp3', 'num_m_12.mp3', 'unit_participants.mp3']);
  });

  it('★ שקופית הישרדות שנייה — הכניסה שקטה עד שההסרה בוצעה *בה*', () => {
    const survival = (over: Partial<DisplayedState> = {}) =>
      base({
        slideType: 'function',
        votable: false,
        questionOrdinal: 0,
        functionAction: 'players',
        ...over,
      });
    // ה-host מדווח functionDone רק על התוצאה של השקופית המוצגת (ראו GameHost):
    // בכניסה לשקופית 7 היא עדיין false, גם אחרי שהשקופית 3 הסירה משתתפים.
    const clips = clipsOf([
      survival({ slideId: 3, functionDone: true, remaining: 12 }),
      survival({ slideId: 7, functionDone: false, remaining: 12 }),
      survival({ slideId: 7, functionDone: true, remaining: 8 }),
    ]);
    expect(clips[0]).toEqual([
      'surv_round.mp3',
      'surv_remaining.mp3',
      'num_m_12.mp3',
      'unit_participants.mp3',
    ]);
    expect(clips[1]).toEqual(['surv_round.mp3']);
    expect(clips[2]).toEqual(['surv_remaining.mp3', 'num_m_8.mp3', 'unit_participants.mp3']);
  });

  it('שקופית API — שקט', () => {
    const [d] = runSteps([
      base({ slideType: 'function', votable: false, questionOrdinal: 0, functionAction: 'api' }),
    ]);
    expect(d!.clips).toEqual([]);
  });
});

describe('כללי הזהב', () => {
  it('★ קריינות כבויה/מושתקת — שקט מוחלט', () => {
    const [d] = runSteps([base({ questionShown: true, enabled: false })]);
    expect(d!.clips).toEqual([]);
  });

  it('★ מפתח בנק חסר מדולג — והמשפט ממשיך', () => {
    const bank = { flow_question_number: 'qn.mp3' }; // בלי num_f_1
    const [d] = runSteps([base({ questionShown: true, bank })]);
    expect(d!.clips).toEqual(['qn.mp3', 'q1.mp3']);
  });

  it('אין ולו קטע אחד — לא אומרים כלום (ולא מבטלים סתם)', () => {
    const [d] = runSteps([base({ questionShown: true, bank: {}, questionClip: null })]);
    expect(d!.clips).toEqual([]);
  });

  it('★ כל שינוי במצב המוצג מבטל את מה שמתנגן', () => {
    const decisions = runSteps([
      base({ questionShown: true }),
      base({ questionShown: true }), // אותו מצב — אין ביטול
      base({ questionShown: true, answersShown: 1 }),
    ]);
    expect(decisions[0]!.cancel).toBe(true);
    expect(decisions[1]!.cancel).toBe(false);
    expect(decisions[2]!.cancel).toBe(true);
  });

  it('שינוי שאין לו קריינות (למשל פתיחת תפריט) עדיין משתיק', () => {
    const decisions = runSteps([
      base({ questionShown: true }),
      base({ questionShown: true, overlay: 'other' }),
      base({ questionShown: true, overlay: 'other' }),
    ]);
    expect(decisions[1]).toMatchObject({ clips: [], cancel: true });
    expect(decisions[2]).toMatchObject({ clips: [], cancel: false });
  });

  it('כניסה מחדש לשקופית אחרי סוף המשחק = ביקור חדש', () => {
    const clips = clipsOf([
      base({ questionShown: true }),
      base({ questionShown: true, phase: 'ended' }),
      base({ questionShown: true }),
    ]);
    expect(clips[2]).toEqual(['flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3']);
  });
});

/**
 * נעילת autoplay (דפדפן/טלפונים): עד האינטראקציה הראשונה של המפעיל הנגן זורק
 * כל משפט. מה שנאמר פעם אחת למשחק אינו נשרף עליו — הוא ממתין לצעד הראשון שבו
 * האודיו פתוח, כל עוד המסך שלו עדיין מוצג. משפטי השקופית אינם חוזרים באיחור.
 */
describe('★ אודיו נעול — מה שנאמר פעם אחת למשחק אינו אובד', () => {
  const locked = (over: Partial<DisplayedState> = {}) => base({ audioUnlocked: false, ...over });
  const lockedAmb = (over: Partial<DisplayedState> = {}) => locked({ bank: AMB_BANK, ...over });
  const amb = (over: Partial<DisplayedState> = {}) => base({ bank: AMB_BANK, ...over });

  it('★ "ברוכים הבאים" ממתין בלובי עד שהאודיו נפתח — ואז נאמר פעם אחת', () => {
    const clips = clipsOf([
      locked({ stage: 'opening' }),
      locked({ stage: 'opening' }),
      base({ stage: 'opening' }), // המפעיל נגע בלובי
      base({ stage: 'opening' }),
    ]);
    expect(clips).toEqual([[], [], WELCOME, []]);
  });

  it('★ "ברוכים הבאים" אינו נאמר מעל שכבה — הקליק על ⚙ שפתח את האודיו, או תפריט ESC', () => {
    const clips = clipsOf([
      locked({ stage: 'opening' }),
      base({ stage: 'opening', overlay: 'other' }), // ההגדרות נפתחו באותו קליק
      base({ stage: 'opening', overlay: 'other' }),
      base({ stage: 'opening' }), // ההגדרות נסגרו — הלובי שוב על המסך
      base({ stage: 'opening' }),
    ]);
    expect(clips).toEqual([[], [], [], WELCOME, []]);
  });

  it('"ברוכים הבאים" אינו תלוי במדיית הפתיחה של השקופית הראשונה (היא עוד לא על המסך)', () => {
    const clips = clipsOf([base({ stage: 'opening', activeMedia: 'open' })]);
    expect(clips[0]).toEqual(WELCOME);
  });

  it('"ברוכים הבאים" שלא נאמר בלובי אינו נאמר אחרי שהמשחק התחיל', () => {
    const clips = clipsOf([locked({ stage: 'opening' }), base({ questionShown: true })]);
    expect(clips[1]).toEqual(['flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3']);
  });

  it('★ המקש שפותח את האודיו ומתחיל את המשחק — "מתחילים!" נאמר עם השאלה', () => {
    const clips = clipsOf([lockedAmb({ stage: 'opening' }), amb({ questionShown: true })]);
    expect(clips[1]).toEqual(['amb_start_1.mp3', 'flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3']);
  });

  it('★ "מתחילים!" שנדחה נאמר בצעד הראשון שבו האודיו פתוח — פעם אחת', () => {
    const clips = clipsOf([
      lockedAmb({ stage: 'opening' }),
      lockedAmb({ questionShown: true }), // המשחק התחיל בלי אינטראקציה
      amb({ questionShown: true }), // עכשיו האודיו נפתח
      amb({ questionShown: true, answersShown: 1 }),
    ]);
    expect(clips[1]!.filter((c) => c.startsWith('amb_start'))).toEqual([]);
    expect(clips[2]).toEqual(['amb_start_1.mp3']);
    expect(clips[3]!.filter((c) => c.startsWith('amb_start'))).toEqual([]);
  });

  /** שקופית שאלה מספר n, מוצגת, עם אודיו נעול או פתוח. */
  const questionAt = (n: number, over: Partial<DisplayedState> = {}) =>
    amb({
      slideId: n,
      questionOrdinal: n,
      questionTotal: 10,
      questionShown: true,
      questionClip: `q${n}.mp3`,
      ...over,
    });
  const startsOf = (clips: string[][]) => clips.map((c) => c.filter((x) => x.startsWith('amb_start')));

  it('★ "מתחילים!" שנדחה אינו קופץ שקופיות אחר כך — כשהאודיו נפתח רק בשאלה 5', () => {
    const clips = clipsOf([
      lockedAmb({ stage: 'opening' }),
      ...[1, 2, 3, 4, 5].map((n) => questionAt(n, { audioUnlocked: false })), // שלט המנחה, בלי מגע במסך
      questionAt(5), // המפעיל נוגע במסך הגדול
      questionAt(5, { phase: 'voting' }),
      questionAt(6),
    ]);
    expect(startsOf(clips).flat()).toEqual([]);
  });

  it('"מתחילים!" שנדחה יורד גם כשהמקש שפותח את האודיו כבר מעביר לשקופית הבאה', () => {
    const clips = clipsOf([
      lockedAmb({ stage: 'opening' }),
      questionAt(1, { audioUnlocked: false }),
      questionAt(2),
    ]);
    expect(clips[2]).toEqual(['amb_next_1.mp3', 'flow_question_number.mp3', 'num_f_2.mp3', 'q2.mp3']);
  });

  it('"מתחילים!" שנדחה אינו נאמר לפני לוח המובילים שנפתח מעל השאלה הראשונה', () => {
    const clips = clipsOf([
      lockedAmb({ stage: 'opening' }),
      questionAt(1, { audioUnlocked: false }),
      questionAt(1, { overlay: 'leaders', leaders: [30, 10] }), // מקש 1 — גם פותח את האודיו
      questionAt(1),
    ]);
    expect(startsOf(clips).flat()).toEqual([]);
    expect(clips[2]![0]).toBe('lb_title.mp3');
  });

  it('"מתחילים!" שנדחה ממתין מתחת לתפריט המפעיל, ונאמר כשהשאלה הראשונה חוזרת למסך', () => {
    const clips = clipsOf([
      lockedAmb({ stage: 'opening' }),
      questionAt(1, { audioUnlocked: false }),
      questionAt(1, { overlay: 'other' }), // קליק בתוך התפריט פתח את האודיו
      questionAt(1),
    ]);
    expect(startsOf(clips)).toEqual([[], [], [], ['amb_start_1.mp3']]);
  });

  it('מדיה חוסמת בשקופית הראשונה עדיין רק דוחה את "מתחילים!" — גם כשהמנחה מדלג עליה', () => {
    const clips = clipsOf([
      amb({ stage: 'opening' }),
      questionAt(1, { questionShown: false, activeMedia: 'open' }),
      questionAt(2),
    ]);
    expect(clips[2]![0]).toBe('amb_start_1.mp3');
  });

  it('★ משפטי השקופית נצרכים כרגיל — אינם חוזרים באיחור כשהאודיו נפתח', () => {
    const clips = clipsOf([locked({ questionShown: true }), base({ questionShown: true })]);
    expect(clips[0]).toEqual(['flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3']); // הנגן זורק
    expect(clips[1]).toEqual([]);
  });

  it('★ "חצי הדרך" על אודיו נעול — עובר לשאלה הבאה, ולא אובד', () => {
    const question = (ordinal: number, over: Partial<DisplayedState> = {}) =>
      amb({
        slideId: ordinal,
        questionOrdinal: ordinal,
        questionTotal: 8,
        questionShown: true,
        questionClip: `q${ordinal}.mp3`,
        ...over,
      });
    const clips = clipsOf([
      question(5, { audioUnlocked: false }),
      question(5), // אותה שקופית — קריאת האווירה שלה כבר עברה
      question(6),
      question(7),
    ]);
    expect(clips[0]!.filter((c) => c.startsWith('amb_'))).toEqual([]);
    expect(clips[1]).toEqual([]);
    expect(clips[2]![0]).toBe('amb_half.mp3');
    expect(clips[3]).not.toContain('amb_half.mp3');
  });

  it('★ "תודה שהשתתפתם" בלוח הניקוד ממתין לאודיו', () => {
    const clips = clipsOf([
      locked({ stage: 'scoreboard' }),
      base({ stage: 'scoreboard' }),
      base({ stage: 'scoreboard' }),
    ]);
    expect(clips).toEqual([[], ['lb_title.mp3', 'flow_thanks.mp3'], []]);
  });
});

/**
 * רגרסיה: ב-GameHost איפוס שלבי החשיפה קורה ב-effect, ולכן בקומיט שבו מזהה
 * השקופית כבר התחלף `reveal` עדיין מתאר את השקופית הקודמת. הצמד הזה סימן
 * בשקופית החדשה את השאלה ואת כל התשובות כ"כבר נאמרו", ובקומיט שאחריו המשפט
 * שהתחיל בוטל — כלומר שקט מלא מהשקופית השנייה והלאה.
 */
describe('מעבר שקופית — הצמד שקופית/חשיפה', () => {
  interface Commit {
    slideId: number;
    /** לאיזו שקופית שייך ה-reveal של הקומיט הזה. */
    revealSlide: number;
    questionShown: boolean;
    answersShown: number;
  }

  function runHost(commits: Commit[], guard: boolean): string[][] {
    let memory: NarrationMemory = emptyNarrationMemory();
    const out: string[][] = [];
    for (const c of commits) {
      if (guard && !narrationRevealMatches(c.revealSlide, c.slideId)) {
        out.push([]); // ה-host מדלג על הקומיט ומבטל — בלי לגעת בזיכרון
        continue;
      }
      const d = narrationStep(
        base({
          slideId: c.slideId,
          questionOrdinal: c.slideId,
          questionClip: `q${c.slideId}.mp3`,
          questionShown: c.questionShown,
          answersShown: c.answersShown,
        }),
        memory,
      );
      memory = d.memory;
      out.push(d.clips);
    }
    return out;
  }

  /** שקופית 1 מוקראת במלואה, ואז מעבר לשקופית 2 בדיוק כפי שה-host מרנדר. */
  const COMMITS: Commit[] = [
    { slideId: 1, revealSlide: 1, questionShown: true, answersShown: 0 },
    { slideId: 1, revealSlide: 1, questionShown: true, answersShown: 1 },
    { slideId: 1, revealSlide: 1, questionShown: true, answersShown: 2 },
    // ↓ הקומיט הביניימי: שקופית 2, אבל reveal עדיין של שקופית 1
    { slideId: 2, revealSlide: 1, questionShown: true, answersShown: 2 },
    { slideId: 2, revealSlide: 2, questionShown: true, answersShown: 0 },
    { slideId: 2, revealSlide: 2, questionShown: true, answersShown: 1 },
    { slideId: 2, revealSlide: 2, questionShown: true, answersShown: 2 },
  ];

  it('★ עם הדילוג — השקופית השנייה מוקראת במלואה', () => {
    const clips = runHost(COMMITS, true);
    expect(clips[3]).toEqual([]); // הקומיט הביניימי — שקט, ובלי לזכור דבר
    expect(clips[4]).toEqual(['flow_question_number.mp3', 'num_f_2.mp3', 'q2.mp3']);
    expect(clips[5]).toEqual(['flow_answer_number.mp3', 'num_f_1.mp3', 'ans1.mp3']);
    expect(clips[6]).toEqual(['flow_answer_number.mp3', 'num_f_2.mp3', 'ans2.mp3']);
  });

  it('בלי הדילוג — השאלה נקטעת ואף תשובה אינה מוכרזת (הבאג שתוקן)', () => {
    const clips = runHost(COMMITS, false);
    expect(clips[3]).not.toEqual([]); // נאמר מיד בכניסה...
    expect(clips[4]).toEqual([]); // ...ובוטל קומיט אחר כך
    expect(clips[5]).toEqual([]);
    expect(clips[6]).toEqual([]);
  });
});

/**
 * קריאות האווירה (ENGINE-narration.md 1.1 ו-1.2). כל הבדיקות כאן רצות מול
 * `AMB_BANK` — בנק שכולל את קבוצת `amb_*`. כל שאר הקובץ רץ מול `BANK` שאינו
 * מכיר אותה, ולכן הוא גם הבדיקה שמשחק ותיק פשוט שקט יותר ולא משתנה.
 */
describe('קריאות אווירה', () => {
  const amb = (over: Partial<DisplayedState> = {}) => base({ bank: AMB_BANK, ...over });

  describe('מסך ההתחברות', () => {
    const lobby = (lobbyElapsedMs: number, connectedCount = 0) =>
      amb({ stage: 'opening', lobbyElapsedMs, connectedCount });

    it('★ קריאה כל ~45 שניות, בניסוחים מתחלפים', () => {
      const clips = clipsOf([lobby(0), lobby(30_000), lobby(45_000), lobby(50_000), lobby(90_000)]);
      expect(clips[0]).toEqual(WELCOME);
      expect(clips[1]).toEqual([]); // עוד לא הגיע הזמן
      expect(clips[2]).toEqual(['amb_lobby_1.mp3']);
      expect(clips[3]).toEqual([]); // לא חוזרת לעתים קרובות יותר
      expect(clips[4]).toEqual(['amb_lobby_6.mp3']);
    });

    it('★ כל קריאה שלישית היא מספר המחוברים, וכל רביעית חוזרת על ההוראות', () => {
      const clips = clipsOf([
        lobby(0, 12),
        lobby(45_000, 12),
        lobby(90_000, 12),
        lobby(135_000, 12),
        lobby(180_000, 12),
        lobby(225_000, 12),
      ]);
      expect(clips[3]).toEqual(['amb_connected_pre.mp3', 'num_m_12.mp3', 'unit_participants.mp3']);
      expect(clips[4]).toEqual(['flow_howto_clickers.mp3']); // למי שהגיע מאוחר
      expect(clips[5]).toEqual(['amb_lobby_2.mp3']); // וממשיכים בסיבוב
    });

    it('כשמספר המחוברים אינו ידוע — ניסוח כללי במקום המספר', () => {
      const clips = clipsOf([lobby(0), lobby(45_000), lobby(90_000), lobby(135_000)]);
      expect(clips[3]).toEqual(['amb_lobby_2.mp3']);
    });

    it('★ מדיית פתיחה בשקופית הראשונה אינה משתיקה את הלובי (היא עוד לא על המסך)', () => {
      const clips = clipsOf([
        amb({ stage: 'opening', lobbyElapsedMs: 0, activeMedia: 'open' }),
        amb({ stage: 'opening', lobbyElapsedMs: 45_000, activeMedia: 'open' }),
        amb({ stage: 'opening', lobbyElapsedMs: 90_000, activeMedia: 'open' }),
      ]);
      expect(clips).toEqual([WELCOME, ['amb_lobby_1.mp3'], ['amb_lobby_6.mp3']]);
    });

    it('★ שעון לובי שנדגם באיחור משתנה של מילישניות — עדיין קריאה כל 45 שניות', () => {
      // הדגימות של setInterval מאחרות בכמה מילישניות, בכל פעם בכמות אחרת: 45,004
      // ואחריה 90,001 הן הפרש של 44,997 — ובלי סובלנות הקריאה הייתה גולשת ל-95.
      const steps = Array.from({ length: 49 }, (_, k) => lobby(k * 5_000 + ((k * 37) % 7), 0));
      const said = runSteps(steps)
        .map((d, k) => (d.clips.length > 0 ? k : -1))
        .filter((k) => k > 0);
      expect(said).toEqual([9, 18, 27, 36, 45]);
    });

    it('שכבה שאינה מוקראת מעל מסך ההתחברות — שקט', () => {
      const clips = clipsOf([
        lobby(0),
        amb({ stage: 'opening', lobbyElapsedMs: 45_000, overlay: 'other' }),
      ]);
      expect(clips[1]).toEqual([]);
    });

    it('★ הפטפוט נפסק ברגע שהמשחק מתחיל', () => {
      const clips = clipsOf([
        lobby(0),
        amb({ questionShown: true, lobbyElapsedMs: 300_000 }),
        amb({ questionShown: true, lobbyElapsedMs: 600_000 }),
      ]);
      expect(clips.flat().filter((c) => c.startsWith('amb_lobby'))).toEqual([]);
    });
  });

  describe('פתיחה, מעבר לשאלה הבאה, חצי הדרך והשאלה האחרונה', () => {
    it('★ "מתחילים!" ביציאה ממסך הפתיחה — פעם אחת למשחק', () => {
      const clips = clipsOf([
        amb({ stage: 'opening' }),
        amb({ questionShown: true }),
        amb({ stage: 'opening' }),
        amb({ slideId: 2, questionShown: true, questionClip: 'q2.mp3' }),
      ]);
      expect(clips[1]).toEqual([
        'amb_start_1.mp3',
        'flow_question_number.mp3',
        'num_f_1.mp3',
        'q1.mp3',
      ]);
      expect(clips[3]).not.toContain('amb_start_2.mp3');
      expect(clips[3]!.filter((c) => c.startsWith('amb_start'))).toEqual([]);
    });

    const q = (ordinal: number, total: number) =>
      amb({
        slideId: ordinal,
        questionOrdinal: ordinal,
        questionTotal: total,
        questionShown: true,
        questionClip: `q${ordinal}.mp3`,
      });

    it('★ "השאלה הבאה" לפני מספר השאלה — ובניסוחים מתחלפים', () => {
      const clips = clipsOf([q(1, 10), q(2, 10), q(3, 10)]);
      expect(clips[0]).toEqual(['flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3']);
      expect(clips[1]).toEqual([
        'amb_next_1.mp3',
        'flow_question_number.mp3',
        'num_f_2.mp3',
        'q2.mp3',
      ]);
      expect(clips[2]![0]).toBe('amb_next_2.mp3');
    });

    it('★ "עברנו את חצי הדרך" — פעם אחת, בשאלה שחוצה את החצי', () => {
      const clips = clipsOf([q(1, 10), q(2, 10), q(5, 10), q(6, 10), q(7, 10)]);
      expect(clips[2]![0]).toBe('amb_next_2.mp3'); // 5 מתוך 10 — עוד לא חצי
      expect(clips[3]![0]).toBe('amb_half.mp3');
      expect(clips[4]![0]).toBe('amb_next_3.mp3'); // ואחריה חוזרים לרגיל
    });

    it('★ בשקופית שחצתה את החצי — קריאת אווירה אחת, ולא "ממשיכים הלאה" באמצע', () => {
      // "חצי הדרך" הוא חד-פעמי למשחק, אבל קריאת האווירה של השאלה היא
      // פעם-אחת-לביקור: בלי מפתח קבוע, הצעד הבא באותה שקופית (חשיפת תשובה)
      // היה מקבל "ממשיכים הלאה" אחרי שהשאלה כבר הוקראה.
      const half = (over: Partial<DisplayedState> = {}) =>
        amb({
          slideId: 4,
          questionOrdinal: 4,
          questionTotal: 6,
          questionShown: true,
          questionClip: 'q4.mp3',
          ...over,
        });
      const clips = clipsOf([half(), half({ answersShown: 1 }), half({ answersShown: 2 })]);
      expect(clips[0]).toEqual([
        'amb_half.mp3',
        'flow_question_number.mp3',
        'num_f_4.mp3',
        'q4.mp3',
      ]);
      expect(clips[1]).toEqual(['flow_answer_number.mp3', 'num_f_1.mp3', 'ans1.mp3']);
      expect(clips[2]).toEqual(['flow_answer_number.mp3', 'num_f_2.mp3', 'ans2.mp3']);
      expect(clips.flat().filter((c) => c.startsWith('amb_'))).toEqual(['amb_half.mp3']);
    });

    it('במשחק קצר (פחות משש שאלות) אין "חצי הדרך"', () => {
      const clips = clipsOf([q(1, 4), q(2, 4), q(3, 4)]);
      expect(clips.flat()).not.toContain('amb_half.mp3');
    });

    it('★ "השאלה האחרונה" במקום "השאלה הבאה"', () => {
      const clips = clipsOf([q(9, 10), q(10, 10)]);
      expect(clips[1]).toEqual([
        'amb_last_question.mp3',
        'flow_question_number.mp3',
        'num_f_10.mp3',
        'q10.mp3',
      ]);
    });

    it('בנק בלי קבוצת האווירה — בדיוק המשפט העובדתי, בלי חורים', () => {
      const clips = clipsOf([
        base({ slideId: 6, questionOrdinal: 6, questionTotal: 10, questionShown: true }),
      ]);
      expect(clips[0]).toEqual(['flow_question_number.mp3', 'num_f_6.mp3', 'q1.mp3']);
    });
  });

  describe('חלון ההצבעה', () => {
    const opened = { questionShown: true, answersShown: 2, phase: 'voting' as const };
    const tick = (remaining: number, total: number) =>
      amb({ ...opened, timer: { remaining, total, paused: false } });

    it('★ "תחשבו טוב" אחרי חצי מזמן ההצבעה, ו"מהר!" בשתי השניות האחרונות', () => {
      const clips = clipsOf([tick(15, 15), tick(10, 15), tick(7, 15), tick(3, 15), tick(2, 15)]);
      expect(clips[1]).toEqual([]);
      expect(clips[2]).toEqual(['amb_voting_1.mp3']);
      expect(clips[3]).toEqual([]); // שלוש שניות — עדיין לא "מהר!"
      expect(clips[4]).toEqual(['amb_hurry.mp3']);
    });

    it('★ "עשר שניות אחרונות" מנצח את "מהר!" כששניהם נופלים יחד', () => {
      const clips = clipsOf([tick(30, 30), tick(2, 30), tick(1, 30)]);
      expect(clips[1]).toEqual(['timer_ten_left.mp3']);
      expect(clips[2]).toEqual([]);
    });

    it('חלון הצבעה חדש מאפס גם את קריאות האווירה', () => {
      const back = amb({ questionShown: true, answersShown: 2 });
      const clips = clipsOf([tick(15, 15), tick(7, 15), back, tick(15, 15), tick(7, 15)]);
      expect(clips[1]).toEqual(['amb_voting_1.mp3']);
      expect(clips[4]).toEqual(['amb_voting_2.mp3']);
    });
  });

  describe('תגובה לתשובה הנכונה', () => {
    const reveal = (correctCount: number | null, votedCount: number | null, over: Partial<DisplayedState> = {}) => {
      const shared = { questionShown: true, answersShown: 2, phase: 'results' as const, correctCount, votedCount, ...over };
      return clipsOf([amb(shared), amb({ ...shared, revealCorrect: true })])[1]!;
    };

    it('★ כולם צדקו', () => {
      expect(reveal(10, 10)).toEqual(['score_correct_is.mp3', 'ans1.mp3', 'amb_all_correct_1.mp3']);
    });

    it('★ אף אחד לא צדק', () => {
      expect(reveal(0, 10).at(-1)).toBe('amb_none_correct_1.mp3');
    });

    it('★ יותר משני שלישים — ובדיוק שני שלישים כבר לא', () => {
      expect(reveal(7, 10).at(-1)).toBe('amb_most_correct.mp3');
      expect(reveal(6, 9)).toEqual(['score_correct_is.mp3', 'ans1.mp3']);
    });

    it('★ פחות מחמישית — ובדיוק חמישית כבר לא', () => {
      expect(reveal(1, 6).at(-1)).toBe('amb_few_correct.mp3');
      expect(reveal(2, 10)).toEqual(['score_correct_is.mp3', 'ans1.mp3']);
    });

    it('★ שקופית הצבעה בלי תשובה נכונה כלל — גם המשפט העובדתי וגם התגובה שותקים', () => {
      // תשובה-בתמונה שלא סומנה בה תשובה נכונה היא הגדרה נתמכת (היא פשוט אינה
      // מנוקדת). אין תשובה נכונה לפספס, ולכן אין "אף אחד לא צדק".
      expect(
        reveal(0, 5, {
          slideType: 'ans_images',
          answers: [
            { correct: false, clip: null },
            { correct: false, clip: null },
          ],
        }),
      ).toEqual([]);
    });

    it('★ לכל תוצאה מונה ניסוחים משלה — "כולם" ו"אף אחד" אינם חולקים מונה', () => {
      const at = (slideId: number, correctCount: number) =>
        amb({
          slideId,
          questionShown: true,
          answersShown: 2,
          phase: 'results',
          revealCorrect: true,
          correctCount,
          votedCount: 5,
        });
      const said = clipsOf([at(1, 5), at(2, 0), at(3, 5), at(4, 0)]).map(
        (c) => c.filter((x) => x.startsWith('amb_'))[0],
      );
      expect(said).toEqual([
        'amb_all_correct_1.mp3',
        'amb_none_correct_1.mp3',
        'amb_all_correct_2.mp3',
        'amb_none_correct_2.mp3',
      ]);
    });

    it('★ מספרים לא ידועים, סקר, הימור ו"הרוב קובע" — בלי תגובה', () => {
      expect(reveal(null, null)).toEqual(['score_correct_is.mp3', 'ans1.mp3']);
      expect(reveal(10, 10, { slideType: 'survey' })).toEqual(['misc_poll_results.mp3']);
      expect(reveal(10, 10, { slideType: 'bet', questionOrdinal: 0 })).toEqual([]);
      expect(reveal(10, 10, { majorityDecides: true })).toEqual([
        'misc_majority.mp3',
        'ans1.mp3',
      ]);
    });
  });

  describe('לוח המובילים', () => {
    const lb = (slideId: number, leaders: number[], leaderIds: string[]) =>
      amb({ slideId, overlay: 'leaders', leaders, leaderIds });

    it('★ הפרש → תיקו → חילופי הובלה', () => {
      const clips = clipsOf([
        lb(1, [100, 60], ['a', 'b']),
        lb(2, [120, 120], ['a', 'b']),
        lb(3, [130, 120], ['b', 'a']),
      ]);
      expect(clips[0]!.slice(-3)).toEqual(['amb_lead_gap_pre.mp3', 'tens_40.mp3', 'unit_points.mp3']);
      expect(clips[1]!.at(-1)).toBe('amb_tie_top.mp3');
      expect(clips[2]!.at(-1)).toBe('amb_lead_change.mp3');
    });

    it('★ הפרש שמתעגל לאפס ("ניקוד יורד") — תיקו, ולא "אפס נקודות"', () => {
      // על המסך שניהם מראים 10, ולכן זה תיקו גם באוזן.
      const clips = clipsOf([lb(1, [10.4, 10.1], ['a', 'b'])]);
      expect(clips[0]!.at(-1)).toBe('amb_tie_top.mp3');
      expect(clips[0]).not.toContain('num_f_0.mp3');
    });

    it('★ מוביל יחיד — אין "ההפרש בין הראשון לשני"', () => {
      // רק מי שצבר ניקוד נמצא ברשימה; בתחילת המשחק זה יכול להיות אחד בלבד,
      // ואז ההפרש ה"מחושב" הוא כל ניקוד המוביל.
      const clips = clipsOf([lb(1, [998], ['a'])]);
      expect(clips[0]!.filter((c) => c.startsWith('amb_'))).toEqual([]);
      expect(clips[0]![1]).toBe('lb_place_1.mp3');
    });

    it('★ פתיח שקטעי המספר שאחריו חסרים בבנק — הפתיח לא נאמר לבדו', () => {
      const numberish = (key: string) =>
        /^(num_|tens_|hundreds_|thousands_|unit_)/.test(key);
      const partial = new Proxy(
        {},
        { get: (_t, key: string) => (numberish(key) ? undefined : `${key}.mp3`) },
      ) as Record<string, string>;
      const clips = clipsOf([
        base({ bank: partial, overlay: 'leaders', leaders: [100, 60], leaderIds: ['a', 'b'] }),
      ]);
      expect(clips[0]).toEqual(['lb_title.mp3', 'lb_place_1.mp3', 'lb_place_2.mp3']);
    });

    it('לוח מובילים ראשון אינו "חילופי הובלה"', () => {
      const clips = clipsOf([lb(1, [100, 60], ['a', 'b'])]);
      expect(clips[0]).not.toContain('amb_lead_change.mp3');
    });
  });

  describe('מסך הקבוצות', () => {
    const gs = (groups: { name: string; points: number }[], groupClips: Record<string, string> = {}) =>
      clipsOf([amb({ overlay: 'groups', groups, groupClips })])[0]!;

    it('★ קטע שם הקבוצה המובילה', () => {
      expect(gs([{ name: 'הכחולים', points: 100 }, { name: 'הצהובים', points: 40 }], { הכחולים: 'blue.mp3' })).toEqual([
        'amb_group_lead_pre.mp3',
        'blue.mp3',
      ]);
    });

    it('★ גם הובלה צמודה אומרת את שם הקבוצה — הקטע נוצר לכל משחק בנפרד', () => {
      expect(gs([{ name: 'הכחולים', points: 100 }, { name: 'הצהובים', points: 95 }], { הכחולים: 'blue.mp3' })).toEqual([
        'amb_group_lead_pre.mp3',
        'blue.mp3',
      ]);
    });

    it('★ קבוצה בלי קטע שם — אומרים את ההפרש במקום', () => {
      expect(gs([{ name: 'הכחולים', points: 100 }, { name: 'הצהובים', points: 40 }])).toEqual([
        'amb_group_gap_pre.mp3',
        'tens_60.mp3',
        'unit_points.mp3',
      ]);
    });

    it('★ קבוצה יחידה בלי קטע שם — הביטוי השלם, ולא חצי משפט', () => {
      // `amb_group_lead_pre` הוא "הקבוצה המובילה כרגע" — בלי שם הוא נגמר באוויר.
      expect(gs([{ name: 'הכחולים', points: 100 }])).toEqual(['amb_group_close.mp3']);
    });

    it('★ הפרש שמתעגל לאפס (ניקוד קבוצתי הוא ממוצע) — "צמודות", בלי "אפס נקודות"', () => {
      const clips = gs([{ name: 'א', points: 1.75 }, { name: 'ב', points: 1.4 }]);
      expect(clips).toEqual(['amb_group_close.mp3']);
      expect(clips).not.toContain('num_f_0.mp3');
    });

    it('★ בלי קטע שם — ההפרש המעוגל, גם כשהוא קטן', () => {
      expect(gs([{ name: 'הכחולים', points: 100 }, { name: 'הצהובים', points: 95 }])).toEqual([
        'amb_group_gap_pre.mp3',
        'num_f_5.mp3',
        'unit_points.mp3',
      ]);
    });

    it('★ בתחילת המשחק, כשכל הקבוצות על אפס — "הקבוצות צמודות"', () => {
      expect(gs([{ name: 'א', points: 0 }, { name: 'ב', points: 0 }])).toEqual([
        'amb_group_close.mp3',
      ]);
    });

    it('★ קטע שם שלא נטען (נתיב אופליין שבור, 404) — ההפרש, ולא "הקבוצה המובילה כרגע…" ושקט', () => {
      const raw = rawGame([rawSlide({ id: 1, type: 'trivia', answers: fourAnswers(1) })]);
      (raw.setting as Record<string, unknown>).narration = {
        bank: {},
        groups: { הכחולים: 'blue.mp3', הצהובים: 'yellow.mp3' },
      };
      const game = parseGameFile(raw);
      const failed = new Set(['blue.mp3']);
      const groupClips = playableGroupClips(game, (url) => failed.has(url));
      expect(groupClips).toEqual({ הצהובים: 'yellow.mp3' });
      expect(gs([{ name: 'הכחולים', points: 100 }, { name: 'הצהובים', points: 40 }], groupClips)).toEqual([
        'amb_group_gap_pre.mp3',
        'tens_60.mp3',
        'unit_points.mp3',
      ]);
      // ...וקטע שעוד לא נוסה (או שנטען) נשאר
      expect(playableGroupClips(game, () => false)).toEqual({
        הכחולים: 'blue.mp3',
        הצהובים: 'yellow.mp3',
      });
    });
  });

  describe('מנצחים, הימור, הישרדות, הגרלה ולוח', () => {
    it('★ מסך המנצחים: פתיח, בלי רולאדה (המסך מתופף בעצמו), וברכה אחרי המקום הראשון', () => {
      const winners = [100, 90, 80];
      const at = (winnersRevealed: number, championShown = false) =>
        amb({ stage: 'winners', winners, winnersRevealed, championShown });
      const clips = clipsOf([at(0), at(1), at(2), at(3), at(3, true)]);
      expect(clips[0]).toEqual(['amb_winners_intro.mp3', 'lb_winners.mp3']);
      expect(clips[1]).toEqual(['lb_place_3.mp3', 'tens_80.mp3', 'unit_points.mp3']);
      // התיפוף של המסך: הקריין שותק, ו«רולאדת תופים» כבר לא נאמרת בכלל
      expect(clips[3]).toEqual([]);
      expect(clips[4]).toEqual([
        'lb_winner.mp3',
        'lb_place_1.mp3',
        'hundreds_100.mp3',
        'unit_points.mp3',
        'amb_congrats.mp3',
      ]);
      expect(clips.flat()).not.toContain('amb_drumroll.mp3');
    });

    it('★ דירוג הקבוצות מעל מסכי הסיום (מקש 4): הקבוצה המובילה, וההכרזות של המסך ממתינות לסגירה', () => {
      const winners = [100, 90, 80];
      const groups = [
        { name: 'הכחולים', points: 100 },
        { name: 'הצהובים', points: 40 },
      ];
      const groupClips = { הכחולים: 'blue.mp3' };
      const end = (over: Partial<DisplayedState>) => amb({ winners, groups, groupClips, ...over });
      const [open, closed, reopened, scoreboardOpen, scoreboard] = runSteps([
        end({ stage: 'winners', overlay: 'groups' }),
        end({ stage: 'winners' }),
        end({ stage: 'winners', overlay: 'groups' }),
        end({ stage: 'scoreboard', overlay: 'groups' }),
        end({ stage: 'scoreboard' }),
      ]);
      expect(open!.clips).toEqual(['amb_group_lead_pre.mp3', 'blue.mp3']);
      expect(closed!.clips).toEqual(['amb_winners_intro.mp3', 'lb_winners.mp3']);
      expect(closed!.cancel).toBe(true);
      // באותו מסך — לא חוזר על עצמו
      expect(reopened!.clips).toEqual([]);
      // מסך חדש (הניקוד של כולם) — שוב הקבוצה המובילה, ו"תודה" אחרי הסגירה
      expect(scoreboardOpen!.clips).toEqual(['amb_group_lead_pre.mp3', 'blue.mp3']);
      expect(scoreboard!.clips).toEqual(['lb_title.mp3', 'flow_thanks.mp3']);
    });

    it('★ "אמיצים!" כשההצבעה על ההימור נפתחת', () => {
      const bet = { slideType: 'bet', questionOrdinal: 0, questionShown: true, questionClip: 'bet.mp3' };
      const clips = clipsOf([amb(bet), amb({ ...bet, phase: 'voting' })]);
      expect(clips[1]).toEqual(['flow_vote_open.mp3', 'amb_bet_brave.mp3']);
    });

    it('★ תוצאות ההימור: אין מהמרים / זכייה גדולה / הפסד גדול', () => {
      const results = (bet: DisplayedState['bet']) => clipsOf([amb({ overlay: 'betResults', bet })])[0]!;
      expect(results({ anyStake: false, biggestWin: 0, biggestLoss: 0, leaderScore: 100 })).toEqual([
        'bet_results.mp3',
        'amb_bet_none.mp3',
      ]);
      expect(results({ anyStake: true, biggestWin: 60, biggestLoss: 0, leaderScore: 100 })).toEqual([
        'bet_results.mp3',
        'bet_biggest.mp3',
        'tens_60.mp3',
        'unit_points.mp3',
        'amb_bet_big_win.mp3',
      ]);
      expect(results({ anyStake: true, biggestWin: 10, biggestLoss: 70, leaderScore: 100 })).toEqual([
        'bet_results.mp3',
        'bet_biggest.mp3',
        'num_f_10.mp3',
        'unit_points.mp3',
        'amb_bet_big_loss.mp3',
      ]);
      expect(results({ anyStake: true, biggestWin: 10, biggestLoss: 10, leaderScore: 100 })).toEqual([
        'bet_results.mp3',
        'bet_biggest.mp3',
        'num_f_10.mp3',
        'unit_points.mp3',
      ]);
    });

    it('★ הישרדות: מתח לפני, רווחה אחרי', () => {
      const survival = (over: Partial<DisplayedState> = {}) =>
        amb({ slideType: 'function', votable: false, questionOrdinal: 0, functionAction: 'players', ...over });
      const clips = clipsOf([survival(), survival({ functionDone: true, remaining: 8 })]);
      expect(clips[0]).toEqual(['amb_surv_tension.mp3', 'surv_round.mp3']);
      expect(clips[1]).toEqual([
        'surv_remaining.mp3',
        'num_m_8.mp3',
        'unit_participants.mp3',
        'amb_surv_relief.mp3',
      ]);
    });

    it('★ הגרלה — ניסוחים מתחלפים', () => {
      const clips = clipsOf([
        amb({ slideId: 1, overlay: 'raffle' }),
        amb({ slideId: 2, overlay: 'raffle' }),
      ]);
      expect(clips[0]).toEqual(['amb_raffle_1.mp3']);
      expect(clips[1]).toEqual(['amb_raffle_2.mp3']);
    });

    it('★ לוח הסולמות — לפי כיוון התזוזה', () => {
      const board = (boardMove: DisplayedState['boardMove']) =>
        clipsOf([amb({ overlay: 'board', boardMove })])[0]!;
      expect(board('climb')).toEqual(['amb_board_climb.mp3']);
      expect(board('fall')).toEqual(['amb_board_fall.mp3']);
      expect(board(null)).toEqual(['amb_board_move.mp3']);
    });
  });

  describe('כללי הזהב חלים גם על האווירה', () => {
    it('★ משחק בלי קריינות (בנק ריק, בלי קטעים) — שקט מוחלט לאורך כל המהלך', () => {
      const silent = (over: Partial<DisplayedState> = {}) =>
        base({ bank: {}, questionClip: null, answers: [], ...over });
      const clips = clipsOf([
        silent({ stage: 'opening' }),
        silent({ stage: 'opening', lobbyElapsedMs: 200_000, connectedCount: 9 }),
        silent({ questionShown: true, questionOrdinal: 2, questionTotal: 8 }),
        silent({ questionShown: true, phase: 'voting', timer: { remaining: 3, total: 30, paused: false } }),
        silent({ questionShown: true, phase: 'results', revealCorrect: true, correctCount: 0, votedCount: 5 }),
        silent({ overlay: 'leaders', leaders: [10, 1], leaderIds: ['a', 'b'] }),
        silent({ overlay: 'groups', groups: [{ name: 'x', points: 5 }] }),
        silent({ overlay: 'raffle' }),
        silent({ overlay: 'board', boardMove: 'climb' }),
        silent({ stage: 'winners', winners: [10], winnersRevealed: 1 }),
        silent({ stage: 'scoreboard' }),
      ]);
      expect(clips.flat()).toEqual([]);
    });

    it('★ קריינות מושתקת — גם האווירה שותקת', () => {
      const clips = clipsOf([amb({ stage: 'opening', lobbyElapsedMs: 90_000, enabled: false })]);
      expect(clips[0]).toEqual([]);
    });

    it('★ מדיה חוסמת — האווירה אינה מתנגנת מעליה', () => {
      const clips = clipsOf([
        amb({ slideId: 5, questionOrdinal: 5, questionTotal: 10, questionShown: true, activeMedia: 'open' }),
      ]);
      expect(clips[0]).toEqual([]);
    });
  });
});

/**
 * משוב לקוח (2026-10): הקהל לא ידע שבסקר אין תשובה נכונה, ולא ידע איך מצביעים.
 * מפתחות חדשים בבנק — `misc_poll_intro` ו-`flow_howto_clickers` / `_phones` /
 * `_both` (לפי מקורות ההצבעה הפעילים) — ועוד ניסוחי לובי ופתיחה. בנק שנוצר
 * לפניהם חייב להישמע בדיוק כמו קודם.
 */
describe('★ סקר, הוראות הצבעה ו«מוכנים?»', () => {
  /** בנק מלא שאינו מכיר את המפתחות שנמסרו — כמו בנק שנוצר לפני שנוספו. */
  const bankWithout = (...missing: string[]) =>
    new Proxy(
      {},
      { get: (_target, key: string) => (missing.includes(key) ? undefined : `${key}.mp3`) },
    ) as Record<string, string>;

  it('★ משחק טלפונים → "ברוכים הבאים" ואחריו הוראות לטלפון', () => {
    const clips = clipsOf([base({ stage: 'opening', voteMode: 'phones' })]);
    expect(clips[0]).toEqual(['flow_welcome.mp3', 'flow_howto_phones.mp3']);
  });

  it('★ ההוראות נאמרות פעם אחת למשחק, גם כשחוזרים ללובי', () => {
    const clips = clipsOf([
      base({ stage: 'opening' }),
      base({ questionShown: true }),
      base({ stage: 'opening' }),
    ]);
    expect(clips[0]).toEqual(WELCOME);
    expect(clips[2]).toEqual([]);
  });

  it('★ בנק בלי ההוראות → רק "ברוכים הבאים", כמו קודם', () => {
    const bank = bankWithout('flow_howto_clickers', 'flow_howto_phones', 'flow_howto_both');
    expect(clipsOf([base({ stage: 'opening', bank })])[0]).toEqual(['flow_welcome.mp3']);
    expect(clipsOf([base({ stage: 'opening', bank, voteMode: 'phones' })])[0]).toEqual([
      'flow_welcome.mp3',
    ]);
  });

  it('★ שאלת סקר → "שאלה מספר" + המספר + «שאלת סקר, אין תשובה נכונה» + הנוסח', () => {
    const [d] = runSteps([base({ slideType: 'survey', questionShown: true })]);
    expect(d!.clips).toEqual([
      'flow_question_number.mp3',
      'num_f_1.mp3',
      'misc_poll_intro.mp3',
      'q1.mp3',
    ]);
  });

  it('שאלת סקר בלי הכרזת מספר → הפתיח והנוסח', () => {
    const [d] = runSteps([
      base({ slideType: 'survey', questionShown: true, announceQuestionNumber: false }),
    ]);
    expect(d!.clips).toEqual(['misc_poll_intro.mp3', 'q1.mp3']);
  });

  it('שאלת טריוויה אינה מקבלת את פתיח הסקר', () => {
    const [d] = runSteps([base({ questionShown: true })]);
    expect(d!.clips).not.toContain('misc_poll_intro.mp3');
  });

  it('★ בנק בלי פתיח הסקר → שאלת סקר נשמעת כמו קודם', () => {
    const [d] = runSteps([
      base({ slideType: 'survey', questionShown: true, bank: bankWithout('misc_poll_intro') }),
    ]);
    expect(d!.clips).toEqual(['flow_question_number.mp3', 'num_f_1.mp3', 'q1.mp3']);
  });

  it('★ שלטים וטלפונים יחד → הוראות לשניהם', () => {
    const clips = clipsOf([base({ stage: 'opening', voteMode: 'both' })]);
    expect(clips[0]).toEqual(['flow_welcome.mp3', 'flow_howto_both.mp3']);
  });

  it('★ בלי מקור הצבעה אמיתי (קהל מדומה) → בלי הוראות', () => {
    const clips = clipsOf([base({ stage: 'opening', voteMode: 'none' })]);
    expect(clips[0]).toEqual(['flow_welcome.mp3']);
  });

  type VoteMode = DisplayedState['voteMode'];
  const lobbyRun = (voteMode: VoteMode) =>
    clipsOf(
      Array.from({ length: 30 }, (_, i) =>
        base({ stage: 'opening', bank: AMB_BANK, voteMode, lobbyElapsedMs: i * 45_000 }),
      ),
    ).flat();

  it('★ «השלטים ביד?» רק כשהשלטים הם מקור הצבעה', () => {
    expect(lobbyRun('phones')).not.toContain('amb_lobby_4.mp3');
    expect(lobbyRun('none')).not.toContain('amb_lobby_4.mp3');
    expect(lobbyRun('phones')).toContain('amb_lobby_6.mp3');
    expect(lobbyRun('clickers')).toContain('amb_lobby_4.mp3');
    expect(lobbyRun('both')).toContain('amb_lobby_4.mp3');
  });

  it('★ החלפת מקור ההצבעה בלובי אינה מחזירה ניסוח ברצף (מונה אחד לשתי הרשימות)', () => {
    const lines = clipsOf(
      Array.from({ length: 24 }, (_, i) =>
        base({
          stage: 'opening',
          bank: AMB_BANK,
          voteMode: i < 6 ? 'phones' : i < 12 ? 'both' : i < 18 ? 'phones' : 'clickers',
          lobbyElapsedMs: i * 45_000,
        }),
      ),
    )
      .flat()
      .filter((clip) => clip.startsWith('amb_lobby'));
    for (let i = 1; i < lines.length; i += 1) expect(lines[i]).not.toBe(lines[i - 1]);
  });

  it('★ ההוראות חוזרות בלובי לפי מקור ההצבעה, ולא בלי מקור', () => {
    const howtos = (voteMode: VoteMode) =>
      lobbyRun(voteMode).filter((clip) => clip.startsWith('flow_howto'));
    // אחת בפתיחה, ועוד אחת בכל קריאה רביעית שאינה מספר המחוברים.
    expect(howtos('phones').length).toBeGreaterThan(2);
    expect(new Set(howtos('phones'))).toEqual(new Set(['flow_howto_phones.mp3']));
    expect(new Set(howtos('both'))).toEqual(new Set(['flow_howto_both.mp3']));
    expect(howtos('none')).toEqual([]);
  });

  it('בנק בלי ההוראות → הקריאה הרביעית בלובי היא ניסוח רגיל', () => {
    const bank = new Proxy(
      {},
      { get: (_target, key: string) => (key.startsWith('flow_howto') ? undefined : `${key}.mp3`) },
    ) as Record<string, string>;
    const at = (lobbyElapsedMs: number) => base({ stage: 'opening', bank, lobbyElapsedMs });
    const clips = clipsOf([at(45_000), at(90_000), at(135_000), at(180_000)]);
    // מספר המחוברים לא ידוע, ולכן גם השלישית ניסוח — והרביעית היא הניסוח הרביעי בסבב.
    expect(clips[3]).toEqual([`${AMB_LOBBY[3]}.mp3`]);
  });

  /**
   * האודיו נפתח רגע לפני תור הפטפוט: בלי ההמתנה, הקריאה שמגיעה חמש שניות
   * אחר כך הייתה קוטעת את ההוראות באמצע, והן אינן נאמרות שוב.
   */
  it('★ הפטפוט אינו קוטע את ההוראות — ממתין להן, ואינו הולך לאיבוד', () => {
    const at = (lobbyElapsedMs: number, audioUnlocked = true) =>
      base({ stage: 'opening', bank: AMB_BANK, lobbyElapsedMs, audioUnlocked });
    const decisions = runSteps([
      at(0, false),
      at(40_000),
      at(45_000),
      at(55_000),
      at(60_000),
      at(100_000),
      at(105_000),
    ]);
    const clips = decisions.map((d) => d.clips);
    expect(clips[0]).toEqual([]); // אודיו נעול
    expect(clips[1]).toEqual(WELCOME);
    expect(clips[2]).toEqual([]); // תור הפטפוט הגיע, אבל ההוראות עוד מתנגנות
    expect(decisions[2]!.cancel).toBe(false);
    expect(clips[3]).toEqual([]);
    expect(clips[4]).toEqual(['amb_lobby_1.mp3']); // 20 שניות אחרי ההוראות
    expect(clips[5]).toEqual([]); // והבאה 45 שניות אחריה, לא לפי הלוח הישן
    expect(clips[6]).toEqual(['amb_lobby_6.mp3']);
  });

  it('★ בנק בלי ההוראות: «ברוכים הבאים» לבדו אינו מעכב את הפטפוט, כמו קודם', () => {
    const bank = new Proxy(
      {},
      { get: (_target, key: string) => (key.startsWith('flow_howto') ? undefined : `${key}.mp3`) },
    ) as Record<string, string>;
    const at = (lobbyElapsedMs: number, audioUnlocked = true) =>
      base({ stage: 'opening', bank, lobbyElapsedMs, audioUnlocked });
    const clips = clipsOf([at(0, false), at(40_000), at(45_000)]);
    expect(clips[1]).toEqual(['flow_welcome.mp3']);
    expect(clips[2]).toEqual(['amb_lobby_1.mp3']);
  });

  /**
   * שכבה פתוחה בלובי (קליטת שלטים, מרשם, תפריט) דקות ארוכות: השעון רץ והקריאות
   * מוחמצות. אסור להשלים אותן בצרור — כל קריאה קוטעת את הקודמת, וגם את
   * ההוראות כשהן בתור.
   */
  it('★ אחרי שכבה ארוכה בלובי — קריאה אחת, והבאה רק 45 שניות אחריה', () => {
    const at = (lobbyElapsedMs: number, overlay: DisplayedState['overlay'] = 'none') =>
      base({ stage: 'opening', bank: AMB_BANK, voteMode: 'both', connectedCount: 12, lobbyElapsedMs, overlay });
    const steps = [at(0), at(15_000, 'other'), at(150_000, 'other'), at(295_000, 'other')];
    for (let t = 300_000; t <= 400_000; t += 5_000) steps.push(at(t));
    const said = runSteps(steps)
      .map((d, i) => ({ t: steps[i]!.lobbyElapsedMs, clips: d.clips }))
      .filter((step) => step.t >= 300_000 && step.clips.length > 0)
      .map((step) => step.t);
    expect(said).toEqual([300_000, 345_000, 390_000]);
  });

  it('ריצה חדשה כשהלובי כבר פתוח (שעון שלא התאפס) — בלי צרור קריאות', () => {
    const at = (lobbyElapsedMs: number) =>
      base({ stage: 'opening', bank: AMB_BANK, voteMode: 'both', lobbyElapsedMs });
    const steps = Array.from({ length: 21 }, (_, i) => at(400_000 + i * 5_000));
    const said = runSteps(steps, emptyNarrationMemory(3))
      .map((d, i) => ({ t: steps[i]!.lobbyElapsedMs, n: d.clips.length }))
      .filter((step) => step.n > 0)
      .map((step) => step.t);
    // ההוראות ב-400, הקריאה שהגיעה לתורה ממתינה להן 20 שניות, והבאה 45 אחריה.
    expect(said).toEqual([400_000, 420_000, 465_000]);
  });

  it('«כמעט כולם כאן» אינו נאמר בדקות הראשונות של הלובי, גם כשהסיבוב מוגרל', () => {
    for (let seed = 0; seed < AMB_LOBBY.length; seed += 1) {
      const first = runSteps(
        Array.from({ length: 5 }, (_, i) =>
          base({ stage: 'opening', bank: AMB_BANK, lobbyElapsedMs: i * 45_000 }),
        ),
        emptyNarrationMemory(seed),
      ).flatMap((d) => d.clips);
      expect(first).not.toContain('amb_lobby_nearly.mp3');
    }
  });

  it('האודיו נפתח בדיוק בתור הפטפוט → ההוראות לבדן, והקריאה אחרי ההמתנה', () => {
    const at = (lobbyElapsedMs: number, audioUnlocked = true) =>
      base({ stage: 'opening', bank: AMB_BANK, lobbyElapsedMs, audioUnlocked });
    const clips = clipsOf([at(0, false), at(50_000), at(55_000), at(65_000), at(70_000)]);
    expect(clips[1]).toEqual(WELCOME); // בלי משפט שנדבק אליהן
    expect(clips[2]).toEqual([]);
    expect(clips[3]).toEqual([]);
    expect(clips[4]).toEqual(['amb_lobby_1.mp3']);
  });

  /**
   * לובי בדפדפן: האודיו נעול עד הקליק הראשון, וקריאות הלובי עוברות בשקט. החזרה
   * על ההוראות נספרת ממתי שנשמעו באמת — אחרת הקריאה הבאה אחריהן (או אפילו
   * אותו צעד) הייתה שוב אותן הוראות.
   */
  it('★ ההוראות לא חוזרות מיד אחרי שנשמעו, בכל רגע שבו האודיו נפתח', () => {
    for (let unlock = 5_000; unlock <= 400_000; unlock += 5_000) {
      const steps = Array.from({ length: 160 }, (_, k) =>
        base({
          stage: 'opening',
          bank: AMB_BANK,
          connectedCount: 12,
          lobbyElapsedMs: k * 5_000,
          audioUnlocked: k * 5_000 >= unlock,
        }),
      );
      const heard = runSteps(steps)
        .map((d, k) => ({ t: k * 5_000, clips: d.clips }))
        .filter((step) => step.t >= unlock && step.clips.length > 0);
      expect(heard[0]).toEqual({ t: unlock, clips: WELCOME });
      // המשפט הבא — לפחות 20 שניות אחרי ההוראות, ואף פעם לא שוב ההוראות.
      expect(heard[1]!.t - unlock).toBeGreaterThanOrEqual(20_000);
      const lines = heard.slice(1).map((step) => step.clips);
      const firstRepeat = lines.findIndex((clips) => clips.includes('flow_howto_clickers.mp3'));
      expect(firstRepeat).toBeGreaterThanOrEqual(3); // לפחות שלוש קריאות אחרות לפניה
      for (const clips of lines) expect(clips.length).toBeLessThanOrEqual(3);
    }
  });

  it('★ ההגדרות נסגרות כשקריאה בתור → «ברוכים הבאים» וההוראות פעם אחת, בלי קריאה צמודה', () => {
    const at = (lobbyElapsedMs: number, overlay: DisplayedState['overlay'], audioUnlocked: boolean) =>
      base({ stage: 'opening', bank: AMB_BANK, connectedCount: 12, lobbyElapsedMs, overlay, audioUnlocked });
    const steps: DisplayedState[] = [];
    for (let t = 0; t < 150_000; t += 5_000) steps.push(at(t, 'none', false));
    for (let t = 150_000; t < 185_000; t += 5_000) steps.push(at(t, 'other', true)); // קליק על ⚙
    for (let t = 185_000; t <= 260_000; t += 5_000) steps.push(at(t, 'none', true));
    const heard = runSteps(steps)
      .map((d, k) => ({ t: steps[k]!.lobbyElapsedMs, clips: d.clips }))
      .filter((step) => step.t >= 150_000 && step.clips.length > 0); // לפני הקליק — נזרק בנגן
    expect(heard[0]).toEqual({ t: 185_000, clips: WELCOME });
    expect(heard[1]!.t).toBe(205_000);
    expect(heard[1]!.clips).not.toContain('flow_howto_clickers.mp3');
  });

  it('★ «כמעט כולם כאן» רק מהקריאה החמישית, גם בלי הוראות שתופסות את הרביעית', () => {
    const fifth = new Set<string>();
    for (let seed = 0; seed < AMB_LOBBY.length; seed += 1) {
      const lines = runSteps(
        Array.from({ length: 6 }, (_, i) =>
          base({ stage: 'opening', bank: AMB_BANK, voteMode: 'none', lobbyElapsedMs: i * 45_000 }),
        ),
        emptyNarrationMemory(seed),
      )
        .slice(1)
        .map((d) => d.clips);
      expect(lines).toHaveLength(5);
      for (const clips of lines.slice(0, 4)) expect(clips).not.toContain('amb_lobby_nearly.mp3');
      fifth.add(lines[4]![0]!);
    }
    expect(fifth).toContain('amb_lobby_nearly.mp3');
  });

  it('★ החלפת מקור ההצבעה בכל רגע ובכל ריצה — אף ניסוח לובי אינו חוזר ברצף', () => {
    const modes: [VoteMode, VoteMode][] = [
      ['phones', 'clickers'],
      ['clickers', 'phones'],
      ['none', 'both'],
      ['both', 'none'],
    ];
    for (const [before, after] of modes) {
      for (let seed = 0; seed < AMB_LOBBY.length; seed += 1) {
        for (let switchAt = 1; switchAt <= 12; switchAt += 1) {
          const lines = runSteps(
            Array.from({ length: 16 }, (_, i) =>
              base({
                stage: 'opening',
                bank: AMB_BANK,
                voteMode: i < switchAt ? before : after,
                lobbyElapsedMs: i * 45_000,
              }),
            ),
            emptyNarrationMemory(seed),
          )
            .flatMap((d) => d.clips)
            .filter((clip) => clip.startsWith('amb_lobby'));
          for (let i = 1; i < lines.length; i += 1) expect(lines[i]).not.toBe(lines[i - 1]);
        }
      }
    }
  });

  it('★ אחרי «מוכנים?» בלובי — «מתחילים!» אינו פותח שוב ב«מוכנים?»', () => {
    // seed 3: הלובי אומר amb_lobby_3 ואז amb_lobby_7 («מי מוכן למשחק?»), ו«מתחילים!»
    // היה amb_start_4 («מוכנים? יוצאים לדרך!»).
    const startAfter = (lobbySteps: number) => {
      const steps = Array.from({ length: lobbySteps }, (_, i) =>
        base({ stage: 'opening', bank: AMB_BANK, lobbyElapsedMs: i * 45_000 }),
      );
      steps.push(base({ bank: AMB_BANK, questionShown: true }));
      return runSteps(steps, emptyNarrationMemory(3)).at(-1)!.clips[0];
    };
    expect(startAfter(2)).toBe('amb_start_4.mp3'); // אחרי amb_lobby_3 — כרגיל
    expect(startAfter(3)).toBe('amb_start_5.mp3'); // אחרי «מי מוכן למשחק?»
  });

  it('★ «מתחילים!» משתנה מריצה לריצה — כל הניסוחים נשמעים', () => {
    const startOf = (seed: number) =>
      runSteps(
        [base({ stage: 'opening', bank: AMB_BANK }), base({ bank: AMB_BANK, questionShown: true })],
        emptyNarrationMemory(seed),
      )[1]!.clips[0];
    const heard = new Set(Array.from({ length: AMB_START.length }, (_, seed) => startOf(seed)));
    expect(heard).toEqual(new Set(AMB_START.map((key) => `${key}.mp3`)));
  });

  it('★ גם הלובי פותח בניסוח אחר בכל ריצה, ועדיין לא חוזר על עצמו ברצף', () => {
    const lobbyOf = (seed: number) =>
      runSteps(
        Array.from({ length: 12 }, (_, i) =>
          base({ stage: 'opening', bank: AMB_BANK, lobbyElapsedMs: i * 45_000 }),
        ),
        emptyNarrationMemory(seed),
      )
        .flatMap((d) => d.clips)
        .filter((clip) => clip.startsWith('amb_lobby'));
    const firsts = new Set(Array.from({ length: AMB_LOBBY.length }, (_, seed) => lobbyOf(seed)[0]));
    // כל ניסוח יכול לפתוח, חוץ מ«כמעט כולם כאן».
    expect(firsts).toEqual(
      new Set(AMB_LOBBY.filter((key) => key !== 'amb_lobby_nearly').map((key) => `${key}.mp3`)),
    );
    for (let seed = 0; seed < AMB_LOBBY.length; seed += 1) {
      const lines = lobbyOf(seed);
      for (let i = 1; i < lines.length; i += 1) expect(lines[i]).not.toBe(lines[i - 1]);
    }
  });

  it('★ בסקר אין «מי שבטוח, שילחץ», וסקר אחרי טריוויה אינו חוזר על הניסוח שלה', () => {
    const heard = new Set<string>();
    for (let seed = 0; seed < AMB_VOTING.length * 2; seed += 1) {
      const steps: DisplayedState[] = [];
      const kinds: string[] = [];
      for (let slide = 1; slide <= 8; slide += 1) {
        const slideType = slide % 2 === 0 ? 'survey' : 'trivia';
        const at = (remaining: number) =>
          base({
            bank: AMB_BANK,
            slideId: slide,
            slideType,
            questionShown: true,
            answersShown: 2,
            phase: 'voting',
            timer: { remaining, total: 15, paused: false },
          });
        steps.push(at(15), at(7));
        kinds.push(slideType);
      }
      const voting = runSteps(steps, emptyNarrationMemory(seed))
        .flatMap((d) => d.clips)
        .filter((clip) => clip.startsWith('amb_voting'));
      expect(voting).toHaveLength(8);
      voting.forEach((clip, i) => {
        if (kinds[i] === 'survey') expect(clip).not.toBe('amb_voting_3.mp3');
        if (i > 0) expect(clip).not.toBe(voting[i - 1]);
        heard.add(clip);
      });
    }
    expect(heard).toContain('amb_voting_3.mp3'); // בטריוויה הוא עדיין בסבב
  });

  it('★ טריוויה וסקר לסירוגין לאורך משחק — «מי שבטוח, שילחץ» לא נעלם מהסבב', () => {
    for (let seed = 0; seed < 6; seed += 1) {
      const steps: DisplayedState[] = [];
      for (let slide = 1; slide <= 16; slide += 1) {
        const at = (remaining: number) =>
          base({
            bank: AMB_BANK,
            slideId: slide,
            slideType: slide % 2 === 0 ? 'survey' : 'trivia',
            questionShown: true,
            answersShown: 2,
            phase: 'voting',
            timer: { remaining, total: 15, paused: false },
          });
        steps.push(at(15), at(7));
      }
      const voting = runSteps(steps, emptyNarrationMemory(seed))
        .flatMap((d) => d.clips)
        .filter((clip) => clip.startsWith('amb_voting'));
      expect(voting).toHaveLength(16);
      // גם בחצי השני של המשחק כל שלושת הניסוחים עוד נשמעים (בלי נעילה על שניים).
      expect(new Set(voting.slice(8))).toEqual(
        new Set(AMB_VOTING.map((key) => `${key}.mp3`)),
      );
      for (let i = 1; i < voting.length; i += 1) expect(voting[i]).not.toBe(voting[i - 1]);
    }
  });

  it('★ «מוכנים?» בפתיחה — הניסוחים החדשים בסבב של "מתחילים"', () => {
    expect(AMB_START).toContain('amb_start_4');
    expect(AMB_START).toContain('amb_start_5');
    expect(AMB_LOBBY).toContain('amb_lobby_6');
    expect(AMB_LOBBY).toContain('amb_lobby_7');
  });
});

describe('שאלת דאבל של הגרלת הווילה — לא נספרת במספר השאלה', () => {
  // 1 שאלה · 2 מסך הכרזה · 3 שאלת דאבל (נכונה 3) · 4 שאלה. השרת מוסיף את 2 ו-3
  // (get-game-json), והבונה לא רואה אותן: הן לא מזיזות את מספרי השאלות, כמו
  // בטבלת המובילים (leaderboardSchedule.ts).
  const game = parseGameFile(
    rawGame([
      rawSlide({ id: 1, type: 'trivia', answers: fourAnswers(1) }),
      {
        ...rawSlide({ id: 2, type: 'subject', que: 'שאלת דאבל' }),
        doubleIntro: { n: 1, of: 1, tickets: true },
      },
      {
        ...rawSlide({ id: 3, type: 'trivia', answers: fourAnswers(3) }),
        double: { n: 1, of: 1, poolId: 'q-a', tickets: true },
      },
      rawSlide({ id: 4, type: 'trivia', answers: fourAnswers(2) }),
    ]),
  );

  it('★ השאלה שאחרי הדאבל מוכרזת כשאלה 2, והיא «השאלה האחרונה»', () => {
    expect([1, 2, 3, 4].map((id) => questionOrdinal(game, id))).toEqual([1, 0, 0, 2]);
    expect(questionTotal(game)).toBe(2);
  });

  it('★ בדאבל עצמו: בלי «שאלה מספר», מספר התשובה, ו«התשובה הנכונה היא תשובה מספר 3»', () => {
    // לשאלת הדאבל אין קטעי קריינות (השרת לא מקליט אותה), כמו לשקופית שנערכה אחרי ההקלטה.
    const slide = game.questions.find((q) => q.id === 3)!;
    const at = (over: Partial<DisplayedState>) =>
      base({
        slideId: 3,
        questionOrdinal: questionOrdinal(game, 3),
        questionTotal: questionTotal(game),
        answers: narrationAnswers(slide),
        questionClip: null,
        questionShown: true,
        ...over,
      });
    const clips = clipsOf([
      at({}),
      at({ answersShown: 1 }),
      at({ answersShown: 4, phase: 'results' }),
      at({ answersShown: 4, phase: 'results', revealCorrect: true }),
    ]);
    expect(clips[0]).toEqual([]);
    expect(clips[1]).toEqual(['flow_answer_number.mp3', 'num_f_1.mp3']);
    expect(clips[3]).toEqual(['score_correct_number.mp3', 'num_f_3.mp3']);
    expect(clips.flat()).not.toContain('flow_question_number.mp3');
  });
});

describe('שקופית טקסט ושקופית הגרלה', () => {
  const amb = (over: Partial<DisplayedState> = {}) => base({ bank: AMB_BANK, ...over });

  it('★ שקופית טקסט: הקריין מקריא את הטקסט שלה, פעם אחת', () => {
    const text = (over: Partial<DisplayedState> = {}) =>
      base({ slideType: 'subject', votable: false, questionOrdinal: 0, questionClip: 't.mp3', ...over });
    expect(clipsOf([text(), text()])).toEqual([['t.mp3'], []]);
  });

  it('שקופית טקסט בלי קטע — שקט', () => {
    expect(clipsOf([base({ slideType: 'subject', votable: false, questionOrdinal: 0, questionClip: null })])).toEqual([[]]);
  });

  const draw = (d: Partial<NarrationDrawView>, over: Partial<DisplayedState> = {}) =>
    amb({
      slideType: 'function',
      votable: false,
      questionOrdinal: 0,
      functionAction: 'draw',
      questionClip: null,
      draw: { revealed: 0, spinning: false, late: false, justRevealed: false, winnerName: null, ...d },
      ...over,
    });

  it('★ הגרלה: הטקסט שנכתב, «והמזל נופל על…» לפני העצירה, ו«מזל טוב» בחשיפה', () => {
    const clips = clipsOf([
      draw({}, { questionClip: 'intro.mp3' }),
      draw({ spinning: true }, { questionClip: 'intro.mp3' }),
      draw({ spinning: true, late: true }, { questionClip: 'intro.mp3' }),
      draw({ revealed: 1, justRevealed: true, winnerName: 'דנה' }, { questionClip: 'intro.mp3' }),
      draw({ revealed: 1, winnerName: 'דנה' }, { questionClip: 'intro.mp3' }),
    ]);
    expect(clips[0]).toEqual(['intro.mp3']);
    expect(clips[1]).toEqual([]);
    expect(clips[2]).toEqual(['amb_draw_lands.mp3']);
    expect(clips[3]).toEqual(['amb_draw_congrats_1.mp3']);
    expect(clips[4]).toEqual([]);
  });

  it('בלי טקסט: «הגרלה!» מהבנק; עם קטע שם מהמנחה: השם לפני «מזל טוב»', () => {
    const host = { frequency: 'normal' as const, names: { דנה: 'dana.mp3' }, remarks: [] };
    const clips = clipsOf([
      draw({}, { host }),
      draw({ revealed: 1, justRevealed: true, winnerName: 'דנה' }, { host }),
    ]);
    expect(clips[0]).toEqual(['amb_raffle_1.mp3']);
    expect(clips[1]).toEqual(['dana.mp3', 'amb_draw_congrats_1.mp3']);
  });

  it('כניסה חוזרת לשקופית עם זוכים — לא מכריזים שוב', () => {
    expect(clipsOf([draw({ revealed: 2, winnerName: 'דנה' })])).toEqual([[]]);
  });
});

describe('דו־קרב', () => {
  const host = { frequency: 'normal' as const, names: { דנה: 'dana.mp3', יוסי: 'yossi.mp3' }, remarks: [] };
  const opening = (d: Partial<NarrationDrawView>, over: Partial<DisplayedState> = {}) =>
    base({
      bank: AMB_BANK,
      slideType: 'function',
      votable: false,
      questionOrdinal: 0,
      functionAction: 'draw',
      questionClip: null,
      draw: { revealed: 0, spinning: false, late: false, justRevealed: false, winnerName: null, noCongrats: true, duel: true, ...d },
      ...over,
    });

  it('★ פתיחה: «דו־קרב!», שמות המתמודדים בלי «מזל טוב», ו«הקרב מתחיל» אחרי השני', () => {
    const clips = clipsOf([
      opening({}, { host }),
      opening({ revealed: 1, justRevealed: true, winnerName: 'דנה' }, { host }),
      opening({ revealed: 2, justRevealed: true, winnerName: 'יוסי' }, { host }),
    ]);
    expect(clips[0]).toEqual(['duel_intro_1.mp3']);
    expect(clips[1]).toEqual(['dana.mp3']);
    expect(clips[2]).toEqual(['yossi.mp3', 'duel_ready.mp3']);
  });

  it('בנק שלא הוקלט עם משפטי הקרב — «הגרלה!» כמו קודם', () => {
    const bank = new Proxy({}, { get: (_t, key: string) => (key.startsWith('duel_') ? undefined : `${key}.mp3`) }) as Record<string, string>;
    expect(clipsOf([opening({}, { bank })])[0]).toEqual(['amb_raffle_1.mp3']);
  });

  const round = (duel: Partial<NonNullable<DisplayedState['duel']>>, over: Partial<DisplayedState> = {}) =>
    base({
      bank: AMB_BANK,
      host,
      duel: { round: 2, rounds: 3, roundWinner: null, champion: null, loserRemoved: false, ...duel },
      ...over,
    });

  it('★ «סיבוב שני בדו־קרב» במקום «שאלה מספר N»', () => {
    expect(clipsOf([round({}, { questionShown: true })])[0]).toEqual(['duel_round_2.mp3', 'q1.mp3']);
    expect(clipsOf([round({ round: 1, rounds: 1 }, { questionShown: true })])[0]).toEqual(['duel_round_single.mp3', 'q1.mp3']);
  });

  const revealed = { questionShown: true, phase: 'results' as const, answersShown: 2, revealCorrect: true };

  it('★ אחרי החשיפה: מי לקח את הסיבוב, במקום תגובת האווירה', () => {
    const [d] = runSteps([round({ roundWinner: 'דנה' }, revealed)]);
    expect(d!.clips.slice(-2)).toEqual(['dana.mp3', 'duel_round_to.mp3']);
    const [none] = runSteps([round({ roundWinner: '' }, revealed)]);
    expect(none!.clips.at(-1)).toBe('duel_round_none.mp3');
    const [noName] = runSteps([round({ roundWinner: 'רותי' }, revealed)]);
    expect(noName!.clips.at(-1)).toBe('duel_round_point.mp3');
  });

  it('★ השאלה המכריעה: המנצח, «מזל טוב», והמפסיד שיוצא; תיקו', () => {
    const [d] = runSteps([round({ roundWinner: 'יוסי', champion: 'יוסי', loserRemoved: true }, revealed)]);
    expect(d!.clips.slice(-4)).toEqual(['yossi.mp3', 'duel_champion_named.mp3', 'duel_champion_congrats_1.mp3', 'duel_loser_out.mp3']);
    const [anon] = runSteps([round({ roundWinner: 'רותי', champion: 'רותי' }, revealed)]);
    expect(anon!.clips.slice(-2)).toEqual(['duel_champion.mp3', 'duel_champion_congrats_1.mp3']);
    const [tie] = runSteps([round({ roundWinner: '', champion: '' }, revealed)]);
    expect(tie!.clips.at(-1)).toBe('duel_tie.mp3');
  });
});
