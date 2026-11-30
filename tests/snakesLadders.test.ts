/**
 * בדיקות ללוגיקת "סולמות וחבלים קבוצתי": אחוזי הצלחה לכל קבוצה, התקדמות
 * (אחוזים/קובייה), סולמות וחבלים, וגבולות הלוח.
 */
import { describe, expect, it } from 'vitest';
import {
  applyJump,
  autoAssignToTeams,
  BOARD_SIZE,
  boardCategoryId,
  boardRaceReady,
  boardStandings,
  ensureBoardTeams,
  DEFAULT_LADDERS,
  DEFAULT_SNAKES,
  EMPTY_BOARD,
  hasWinner,
  MAX_STEPS,
  membersByGroup,
  playRound,
  rebuildBoard,
  rollDice,
  stepsForPercent,
  type BoardState,
} from '../src/app/snakesLadders.ts';
import { addCategory, addGroup, assignGroupByNumber, EMPTY_ROSTER } from '../src/app/roster.ts';

/** אדום: a,b · כחול: c,d,e · (f אינו משויך — מחוץ למשחק הקבוצתי) */
function roster() {
  let r = addCategory(EMPTY_ROSTER, 'צבע', 'cat1');
  r = addGroup(r, 'cat1', 'אדום', 'g1');
  r = addGroup(r, 'cat1', 'כחול', 'g2');
  r = assignGroupByNumber(r, 'a', 'cat1', 1);
  r = assignGroupByNumber(r, 'b', 'cat1', 1);
  r = assignGroupByNumber(r, 'c', 'cat1', 2);
  r = assignGroupByNumber(r, 'd', 'cat1', 2);
  r = assignGroupByNumber(r, 'e', 'cat1', 2);
  return r;
}

const round = (over: Partial<Parameters<typeof playRound>[0]> = {}) =>
  playRound({
    roster: roster(),
    categoryId: 'cat1',
    votes: {},
    correctAnswerIds: [2],
    progression: 'percent',
    seed: 1,
    board: EMPTY_BOARD,
    ...over,
  });

describe('עזרי לוח', () => {
  it('boardCategoryId מחזיר את הקטגוריה הראשונה עם קבוצות', () => {
    expect(boardCategoryId(roster())).toBe('cat1');
    expect(boardCategoryId(EMPTY_ROSTER)).toBeNull();
  });

  it('membersByGroup מקבץ רק משויכים', () => {
    const m = membersByGroup(roster(), 'cat1');
    expect(m.g1!.sort()).toEqual(['a', 'b']);
    expect(m.g2!.sort()).toEqual(['c', 'd', 'e']);
    expect(Object.values(m).flat()).not.toContain('f'); // לא משויך → מחוץ למשחק
  });

  it('stepsForPercent: 0%→0, 100%→MAX_STEPS, וחסום בטווח', () => {
    expect(stepsForPercent(0)).toBe(0);
    expect(stepsForPercent(100)).toBe(MAX_STEPS);
    expect(stepsForPercent(80)).toBe(4);
    expect(stepsForPercent(40)).toBe(2);
    expect(stepsForPercent(-50)).toBe(0);
    expect(stepsForPercent(999)).toBe(MAX_STEPS);
  });

  it('rollDice דטרמיניסטי ובטווח 1..6', () => {
    for (let s = 0; s < 50; s++) {
      const v = rollDice(s);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
      expect(rollDice(s)).toBe(v); // אותו seed → אותה תוצאה
    }
  });

  it('applyJump מזהה סולם וחבל', () => {
    const ladderFrom = Number(Object.keys(DEFAULT_LADDERS)[0]);
    expect(applyJump(ladderFrom)).toEqual({ to: DEFAULT_LADDERS[ladderFrom], jump: 'ladder' });
    const snakeFrom = Number(Object.keys(DEFAULT_SNAKES)[0]);
    expect(applyJump(snakeFrom)).toEqual({ to: DEFAULT_SNAKES[snakeFrom], jump: 'snake' });
    // משבצת פנויה (לא כניסת סולם ולא כניסת נחש) — בלי קפיצה
    expect(applyJump(10)).toEqual({ to: 10, jump: null });
  });
});

describe('playRound — התקדמות לפי אחוזים', () => {
  it('אחוז מחושב מכלל חברי הקבוצה (מי שלא ענה = טעות)', () => {
    // אדום: a נכון, b לא ענה → 1/2 = 50%. כחול: c,d נכון, e טעות → 2/3 = 67%.
    const b = round({ votes: { a: 2, c: 2, d: 2, e: 1 } });
    const red = b.lastRound.find((g) => g.name === 'אדום')!;
    const blue = b.lastRound.find((g) => g.name === 'כחול')!;
    expect(red.percent).toBe(50);
    expect(red.answered).toBe(1);
    expect(red.members).toBe(2);
    expect(blue.percent).toBe(67);
    expect(blue.answered).toBe(3);
  });

  it('כל קבוצה מתקדמת לפי האחוז שלה', () => {
    const b = round({ votes: { a: 2, b: 2, c: 2, d: 1, e: 1 } }); // אדום 100%, כחול 33%
    const red = b.lastRound.find((g) => g.name === 'אדום')!;
    const blue = b.lastRound.find((g) => g.name === 'כחול')!;
    expect(red.steps).toBe(MAX_STEPS);
    expect(blue.steps).toBe(stepsForPercent(33));
  });

  it('אף אחד לא ענה — אין תזוזה', () => {
    const b = round({ votes: {} });
    expect(b.lastRound.every((g) => g.steps === 0 && g.to === 0)).toBe(true);
  });

  it('בסקר (בלי תשובה נכונה) כל מי שענה נחשב נכון', () => {
    const b = round({ votes: { a: 4, b: 1 }, correctAnswerIds: [] });
    expect(b.lastRound.find((g) => g.name === 'אדום')!.percent).toBe(100);
  });

  it('סולם מרים את הקבוצה', () => {
    // מציבים את אדום כך שנחיתה תיפול בדיוק על סולם
    const entry = Number(Object.keys(DEFAULT_LADDERS)[0]);
    const board: BoardState = { ...EMPTY_BOARD, positions: { g1: entry - MAX_STEPS } };
    const b = round({ votes: { a: 2, b: 2 }, board }); // אדום 100% → MAX_STEPS
    const red = b.lastRound.find((g) => g.name === 'אדום')!;
    expect(red.landed).toBe(entry);
    expect(red.jump).toBe('ladder');
    expect(red.to).toBe(DEFAULT_LADDERS[entry]);
    expect(b.positions.g1).toBe(DEFAULT_LADDERS[entry]);
  });

  it('חבל מפיל את הקבוצה', () => {
    const entry = Number(Object.keys(DEFAULT_SNAKES)[0]);
    const board: BoardState = { ...EMPTY_BOARD, positions: { g1: entry - MAX_STEPS } };
    const b = round({ votes: { a: 2, b: 2 }, board });
    const red = b.lastRound.find((g) => g.name === 'אדום')!;
    expect(red.jump).toBe('snake');
    expect(red.to).toBe(DEFAULT_SNAKES[entry]);
    expect(red.to).toBeLessThan(red.landed);
  });

  it('לא חורגים מקצה הלוח', () => {
    const board: BoardState = { ...EMPTY_BOARD, positions: { g1: BOARD_SIZE - 1 } };
    const b = round({ votes: { a: 2, b: 2 }, board });
    expect(b.positions.g1).toBe(BOARD_SIZE);
    expect(hasWinner(b)).toBe(true);
  });

  it('אינו משנה את מצב הלוח הקודם (אימוטבילי)', () => {
    const board: BoardState = { ...EMPTY_BOARD, positions: { g1: 5 } };
    round({ votes: { a: 2, b: 2 }, board });
    expect(board.positions.g1).toBe(5);
  });
});

describe('playRound — התקדמות לפי קובייה', () => {
  it('רק הקבוצה המובילה מתקדמת, לפי הטלה', () => {
    // אדום 100% · כחול 33% → אדום מנצח את ההטלה
    const b = round({ progression: 'dice', votes: { a: 2, b: 2, c: 2, d: 1, e: 1 }, seed: 7 });
    expect(b.diceWinner).toBe('g1');
    expect(b.lastDice).toBe(rollDice(7));
    expect(b.lastRound.find((g) => g.name === 'אדום')!.steps).toBe(rollDice(7));
    expect(b.lastRound.find((g) => g.name === 'כחול')!.steps).toBe(0);
  });

  it('אף קבוצה לא ענתה נכון — אין הטלה ואין תזוזה', () => {
    const b = round({ progression: 'dice', votes: { a: 1, c: 1 } }); // אין נכונות
    expect(b.lastDice).toBeNull();
    expect(b.diceWinner).toBeNull();
    expect(b.lastRound.every((g) => g.steps === 0)).toBe(true);
  });

  it('שובר-שוויון יציב כשהאחוזים זהים', () => {
    const votes = { a: 2, b: 2, c: 2, d: 2, e: 2 }; // שתיהן 100%
    const first = round({ progression: 'dice', votes, seed: 3 }).diceWinner;
    expect(round({ progression: 'dice', votes, seed: 3 }).diceWinner).toBe(first);
  });
});

describe('boardStandings', () => {
  it('ממוין לפי מיקום, עם סימון סיום', () => {
    const board: BoardState = { ...EMPTY_BOARD, positions: { g1: 4, g2: BOARD_SIZE } };
    const s = boardStandings(roster(), 'cat1', board);
    expect(s[0]!.name).toBe('כחול');
    expect(s[0]!.finished).toBe(true);
    expect(s[1]!.name).toBe('אדום');
    expect(s[1]!.finished).toBe(false);
  });
});

describe('חוק "אין נשיכה כפולה" — מונע לולאה אינסופית', () => {
  /**
   * בהתקדמות לפי אחוזים, קבוצה שעונה נכון בעקביות מתקדמת מספר צעדים *קבוע*,
   * ולכן עלולה לנחות שוב ושוב על אותו נחש ולחזור לאותה משבצת לנצח. החוק פותר
   * זאת: הנחש אינו נושך פעמיים ברצף.
   */
  it('נחש זהה פעמיים ברצף — בפעם השנייה מדלגים והקבוצה מתקדמת', () => {
    const entry = Number(Object.keys(DEFAULT_SNAKES)[3]); // 27
    const target = DEFAULT_SNAKES[entry]!; // 22
    const start = entry - MAX_STEPS; // 22 — נחיתה מדויקת על הנחש
    expect(start).toBe(target); // התרחיש שיוצר את הלולאה

    // סבב 1: נחיתה על הנחש → נפילה חזרה
    const b1 = round({ votes: { a: 2, b: 2 }, board: { ...EMPTY_BOARD, positions: { g1: start } } });
    const r1 = b1.lastRound.find((g) => g.name === 'אדומים' || g.name === 'אדום')!;
    expect(r1.jump).toBe('snake');
    expect(b1.positions.g1).toBe(target);
    expect(b1.lastSnake.g1).toBe(entry);

    // סבב 2: נחיתה על *אותו* נחש → מדלגים, הקבוצה נשארת על משבצת הנחיתה
    const b2 = round({ votes: { a: 2, b: 2 }, board: b1 });
    const r2 = b2.lastRound.find((g) => g.name === 'אדומים' || g.name === 'אדום')!;
    expect(r2.jump).toBeNull();
    expect(b2.positions.g1).toBe(entry); // התקדמה! לא נתקעה
    expect(b2.lastSnake.g1).toBeUndefined(); // החסינות נוצלה
  });

  it('נחש אחר (לא אותו אחד) כן נושך', () => {
    const b1: BoardState = { ...EMPTY_BOARD, positions: { g1: 9 }, lastSnake: { g1: 27 } };
    const b2 = round({ votes: { a: 2, b: 2 }, board: b1 }); // 9+5=14 → נחש אחר
    expect(b2.lastRound.find((g) => g.groupId === 'g1')!.jump).toBe('snake');
  });

  it('משחק ארוך של קבוצה מושלמת מסתיים — אין לולאה אינסופית', () => {
    let b: BoardState = EMPTY_BOARD;
    let rounds = 0;
    while (!hasWinner(b) && rounds < 40) {
      b = round({ votes: { a: 2, b: 2 }, board: b }); // אדומים 100% בכל סבב
      rounds += 1;
    }
    expect(hasWinner(b)).toBe(true); // הגיעה לסוף
    expect(rounds).toBeLessThan(40);
  });
});

describe('rebuildBoard — שחזור הלוח מגיבוי', () => {
  /** שקופית מצביעה מינימלית: תשובה 2 היא הנכונה. */
  const slide = (id: number) => ({
    id,
    type: 'trivia',
    question: {
      answers: [
        { id: 1, correct: false },
        { id: 2, correct: true },
      ],
    },
  });
  const slides = [slide(1), slide(2), slide(3)];
  const opts = { roster: roster(), categoryId: 'cat1', progression: 'percent' as const };

  it('שחזור זהה בדיוק להרצה חיה של אותם סבבים', () => {
    const votes: Record<number, Record<string, number>> = {
      1: { a: 2, b: 2, c: 2, d: 1, e: 1 },
      2: { a: 2, b: 1, c: 2, d: 2, e: 2 },
    };
    // הרצה "חיה": סבב אחרי סבב, בדיוק כמו במשחק
    let live: BoardState = EMPTY_BOARD;
    for (const s of [1, 2]) {
      live = round({ votes: votes[s]!, board: live, seed: s });
    }
    const restored = rebuildBoard(slides, votes, new Set([1, 2]), opts);
    expect(restored.positions).toEqual(live.positions);
    expect(restored.lastSnake).toEqual(live.lastSnake);
  });

  it('מריץ רק שקופיות שהושלמו — השקופית הנוכחית לא נבלעת', () => {
    const votes = { 1: { a: 2, b: 2 }, 2: { a: 2, b: 2 } };
    // רק שקופית 1 הושלמה; 2 היא הנוכחית וסבבה ירוץ חי אחרי החשיפה
    const only1 = rebuildBoard(slides, votes, new Set([1]), opts);
    const both = rebuildBoard(slides, votes, new Set([1, 2]), opts);
    expect(only1.positions.g1).toBeLessThan(both.positions.g1!);
  });

  it('בלי שקופיות שהושלמו מחזיר לוח ריק', () => {
    expect(rebuildBoard(slides, {}, new Set(), opts)).toEqual(EMPTY_BOARD);
  });

  it('מדלג על שקופיות לא-מצביעות (media/players) גם אם הושלמו', () => {
    const withMedia = [slide(1), { ...slide(2), type: 'media' }, slide(3)];
    const votes = { 1: { a: 2, b: 2 }, 2: { a: 2, b: 2 } };
    const built = rebuildBoard(withMedia, votes, new Set([1, 2]), opts);
    const onlyVotable = rebuildBoard(slides, votes, new Set([1]), opts);
    expect(built.positions).toEqual(onlyVotable.positions);
  });

  it('התקדמות בקובייה משוחזרת זהה (seed = מזהה השקופית)', () => {
    const diceOpts = { ...opts, progression: 'dice' as const };
    const votes = { 1: { a: 2, b: 2, c: 2, d: 2, e: 2 }, 2: { a: 2, b: 2, c: 2, d: 2, e: 2 } };
    const a = rebuildBoard(slides, votes, new Set([1, 2]), diceOpts);
    const b = rebuildBoard(slides, votes, new Set([1, 2]), diceOpts);
    expect(a.positions).toEqual(b.positions); // דטרמיניסטי
    expect(a.lastDice).not.toBeNull();
  });
});

describe('קבוצה שהגיעה לסוף הלוח', () => {
  const atEnd: BoardState = { ...EMPTY_BOARD, positions: { g1: BOARD_SIZE, g2: 3 }, finishOrder: ['g1'] };

  it('מסומנת כמי שסיימה רק בסבב שבו הגיעה, ולא שוב בסבבים שאחריו', () => {
    const b1 = round({ votes: { a: 2, b: 2 }, board: { ...EMPTY_BOARD, positions: { g1: BOARD_SIZE - 1 } } });
    expect(b1.lastRound.find((r) => r.groupId === 'g1')!.finishedNow).toBe(true);
    expect(b1.finishOrder).toEqual(['g1']);
    const b2 = round({ votes: { a: 2, b: 2, c: 2 }, board: b1 });
    expect(b2.lastRound.find((r) => r.groupId === 'g1')!.finishedNow).toBe(false);
    expect(b2.finishOrder).toEqual(['g1']);
  });

  it('אינה זזה יותר (אחוזים)', () => {
    const b = round({ votes: { a: 2, b: 2 }, board: atEnd });
    const g1 = b.lastRound.find((r) => r.groupId === 'g1')!;
    expect(g1.steps).toBe(0);
    expect(b.positions.g1).toBe(BOARD_SIZE);
  });

  it('אינה מתחרה על הקובייה: ההטלה עוברת לקבוצה הטובה מבין השאר', () => {
    const b = round({ progression: 'dice', votes: { a: 2, b: 2, c: 2 }, board: atEnd });
    expect(b.diceWinner).toBe('g2');
    expect(b.positions.g2).toBeGreaterThan(3);
  });

  it('הדירוג: מי שסיימה ראשונה במקום הראשון, גם כששתיים בסוף', () => {
    const both: BoardState = { ...EMPTY_BOARD, positions: { g1: BOARD_SIZE, g2: BOARD_SIZE }, finishOrder: ['g2', 'g1'] };
    const s = boardStandings(roster(), 'cat1', both);
    expect(s.map((g) => [g.name, g.place])).toEqual([
      ['כחול', 1],
      ['אדום', 2],
    ]);
  });

  it('קבוצות באותה משבצת שלא סיימו חולקות מקום', () => {
    const s = boardStandings(roster(), 'cat1', { ...EMPTY_BOARD, positions: { g1: 5, g2: 5 } });
    expect(s.map((g) => g.place)).toEqual([1, 1]);
  });

  it('שתי קבוצות שסיימו באותו סבב: לפי אחוז ההצלחה בסבב', () => {
    const b = round({
      votes: { a: 2, b: 1, c: 2, d: 2, e: 2 }, // אדום 50%, כחול 100%
      board: { ...EMPTY_BOARD, positions: { g1: BOARD_SIZE - 1, g2: BOARD_SIZE - 1 } },
    });
    expect(b.finishOrder).toEqual(['g2', 'g1']);
  });
});

describe('קבוצות מהבונה ושיבוץ אוטומטי', () => {
  it('ensureBoardTeams מוסיף את הקבוצות לפי הסדר, פעם אחת, ובראש הקטגוריות', () => {
    let r = addCategory(EMPTY_ROSTER, 'אחר', 'old');
    r = addGroup(r, 'old', 'x', 'gx');
    const a = ensureBoardTeams(r, ['ירוקים', 'אדומים'], 'המשחק');
    expect(a.categories[0]!.name).toBe('המשחק');
    expect(a.categories[0]!.groups.map((g) => g.name)).toEqual(['ירוקים', 'אדומים']);
    expect(boardCategoryId(a)).toBe(a.categories[0]!.id);
    const b = ensureBoardTeams(a, ['ירוקים', 'אדומים', 'כחולים'], 'המשחק');
    expect(b.categories[0]!.groups.map((g) => g.name)).toEqual(['ירוקים', 'אדומים', 'כחולים']);
    expect(ensureBoardTeams(b, ['ירוקים'], 'המשחק')).toBe(b);
    expect(ensureBoardTeams(b, [], 'המשחק')).toBe(b);
  });

  it('autoAssignToTeams משבץ את מי שבלי קבוצה לקבוצה הקטנה, ולא נוגע במשויכים', () => {
    // אדום: a,b · כחול: c,d,e
    const r = autoAssignToTeams(roster(), 'cat1', ['c', 'x2', 'x1', 'x3']);
    expect(r.memberships.c!.cat1).toBe('g2');
    // לפי סדר המזהים: x1 → אדום (2<3), x2 → אדום? עכשיו 3=3 → הראשונה (אדום), x3 → כחול
    expect(r.memberships.x1!.cat1).toBe('g1');
    expect(r.memberships.x2!.cat1).toBe('g1');
    expect(r.memberships.x3!.cat1).toBe('g2');
    expect(autoAssignToTeams(r, 'cat1', ['a', 'x1'])).toBe(r);
  });

  it('boardRaceReady: צריך שתי קבוצות עם חברים', () => {
    expect(boardRaceReady(roster())).toBe(true);
    let r = addCategory(EMPTY_ROSTER, 'צבע', 'cat1');
    r = addGroup(r, 'cat1', 'אדום', 'g1');
    r = addGroup(r, 'cat1', 'כחול', 'g2');
    expect(boardRaceReady(r)).toBe(false);
    r = assignGroupByNumber(r, 'a', 'cat1', 1);
    expect(boardRaceReady(r)).toBe(false);
    r = assignGroupByNumber(r, 'b', 'cat1', 2);
    expect(boardRaceReady(r)).toBe(true);
  });
});
