import { describe, it, expect } from 'vitest';
import {
  hostKeyHints,
  hostScreenHints,
  type HostHintInput,
  type HostScreenHintInput,
} from '../src/app/hostHints.ts';

const base: HostHintInput = {
  phase: 'showing',
  activeMedia: null,
  slideType: 'trivia',
  votable: true,
  totalAnswers: 4,
  questionShown: false,
  answersShown: 0,
  revealCorrect: false,
  hasNextSlide: true,
};
const space = (a: Partial<HostHintInput>) => hostKeyHints({ ...base, ...a })[0]!.label;
const keys = (a: Partial<HostHintInput>) => hostKeyHints({ ...base, ...a }).map((h) => h.key);

describe('hostKeyHints — פעולת הרווח לפי שלב', () => {
  it('שאלה טרם הוצגה → הצגת השאלה', () => {
    expect(space({ questionShown: false })).toBe('הצגת השאלה');
  });
  it('שאלה הוצגה, לא כל התשובות → הצגת תשובה', () => {
    expect(space({ questionShown: true, answersShown: 1 })).toBe('הצגת תשובה');
  });
  it('כל התשובות חשופות → פתיחת הצבעה + טיימר', () => {
    expect(space({ questionShown: true, answersShown: 4 })).toBe('פתיחת ההצבעה + טיימר');
  });
  it('הצבעה → סיום ההצבעה', () => {
    expect(space({ phase: 'voting' })).toBe('סיום ההצבעה');
  });
  it('תוצאות trivia בלי חשיפה → חשיפת התשובה הנכונה', () => {
    expect(space({ phase: 'results', revealCorrect: false, slideType: 'trivia' })).toBe(
      'חשיפת התשובה הנכונה',
    );
  });
  it('תוצאות סקר/תמונות בלי חשיפה → חשיפת התוצאות', () => {
    expect(space({ phase: 'results', revealCorrect: false, slideType: 'ans_images' })).toBe(
      'חשיפת התוצאות',
    );
  });
  it('אחרי חשיפה → השקופית הבאה', () => {
    expect(space({ phase: 'results', revealCorrect: true })).toBe('השקופית הבאה');
  });
  it('מדיה חוסמת מוצגת → המשך (סיום המדיה)', () => {
    expect(space({ activeMedia: 'open' })).toBe('המשך (סיום המדיה)');
  });
  it('שקופית מדיה/טקסט → השקופית הבאה', () => {
    expect(space({ phase: 'showing', votable: false, slideType: 'subject' })).toBe('השקופית הבאה');
  });
  it('שקופית אחרונה → סיום המשחק', () => {
    expect(space({ phase: 'results', revealCorrect: true, hasNextSlide: false })).toBe(
      'סיום המשחק',
    );
  });
  it('★ תוצאות הימור ממתינות → הרווח פותח אותן; כשהמסך פתוח → סוגר וממשיך', () => {
    expect(space({ phase: 'results', revealCorrect: true, betPending: true })).toBe(
      'תוצאות ההימור',
    );
    expect(space({ phase: 'results', revealCorrect: true, betOverlay: true })).toBe(
      'המשך (סגירת תוצאות ההימור)',
    );
    // בלי הימור ממתין — כרגיל
    expect(space({ phase: 'results', revealCorrect: true, betPending: false })).toBe(
      'השקופית הבאה',
    );
  });
  it('★ «כל מי שענה נכון» ממתין → הרווח פותח אותו; פתוח → סוגר (ולתוצאות ההימור אם יש)', () => {
    const r = { phase: 'results', revealCorrect: true } as const;
    expect(space({ ...r, correctPending: true })).toBe('כל מי שענה נכון');
    expect(space({ ...r, correctPending: true, betPending: true })).toBe('כל מי שענה נכון');
    expect(space({ ...r, correctOverlay: true })).toBe('המשך (סגירת «ענו נכון»)');
    expect(space({ ...r, correctOverlay: true, betPending: true })).toBe('תוצאות ההימור');
  });
  it('★ שקופית הימור — הניסוח מדבר על הימור ולא על שאלה', () => {
    const bet = { slideType: 'bet', votable: true };
    expect(space({ ...bet, questionShown: false })).toBe('הצגת ההימור');
    expect(space({ ...bet, questionShown: true, answersShown: 1 })).toBe('הצגת אפשרות הימור');
    expect(space({ ...bet, questionShown: true, answersShown: 4 })).toBe('פתיחת ההימור + טיימר');
    expect(space({ ...bet, phase: 'voting' })).toBe('סגירת ההימור');
    expect(space({ ...bet, phase: 'results', revealCorrect: false })).toBe('חשיפת ההימורים');
    expect(space({ ...bet, phase: 'results', revealCorrect: true })).toBe('השקופית הבאה');
  });
});

describe('hostKeyHints — «מסך מנצחים» בשקופית פונקציה', () => {
  const screen = { phase: 'showing', votable: false, slideType: 'function' } as const;
  it('★ הרווח חושף את המקומות מהאחרון לראשון', () => {
    expect(space({ ...screen, screenNextPlace: 3 })).toBe('חשיפת מקום 3');
    expect(space({ ...screen, screenNextPlace: 2 })).toBe('חשיפת מקום 2');
    expect(space({ ...screen, screenNextPlace: 1 })).toBe('חשיפת המקום הראשון');
  });
  it('כולם על המסך — השקופית הבאה (או סיום המשחק בשקופית האחרונה)', () => {
    expect(space({ ...screen, screenNextPlace: null })).toBe('השקופית הבאה');
    expect(space({ ...screen, screenNextPlace: null, hasNextSlide: false })).toBe('סיום המשחק');
  });
  it('מדיה חוסמת קודמת לחשיפה, כמו ב-advanceStep', () => {
    expect(space({ ...screen, screenNextPlace: 3, activeMedia: 'open' })).toBe('המשך (סיום המדיה)');
  });
});

describe('hostKeyHints — שקופית «הגרלה»', () => {
  const draw = { phase: 'showing', votable: false, slideType: 'function' } as const;
  it('הרווח מגריל את הזוכה הבא, ובזמן סיבוב ממתין', () => {
    expect(space({ ...draw, drawNext: { kind: 'draw', place: 1, total: 1 } })).toBe('הגרלה');
    expect(space({ ...draw, drawNext: { kind: 'draw', place: 2, total: 3 } })).toBe('הגרלת זוכה 2');
    expect(space({ ...draw, drawNext: { kind: 'wait' } })).toBe('מגריל…');
  });
  it('כל הזוכים הוגרלו — השקופית הבאה', () => {
    expect(space({ ...draw, drawNext: null })).toBe('השקופית הבאה');
  });
});

describe('hostKeyHints — מקשי מספרים לפי הקשר', () => {
  it('בזמן הצבעה מציג 4/5 ו-6', () => {
    expect(keys({ phase: 'voting' })).toEqual(['רווח', '4/5', '6', '1', '2', '3', 'N']);
  });
  it('מחוץ להצבעה — בלי 4/5 ו-6', () => {
    expect(keys({ phase: 'showing' })).toEqual(['רווח', '1', '2', '3', 'N']);
  });
  it('בשלב חשיפת התשובה (results) מציג את מקש 5 — פירוט הצבעות', () => {
    expect(keys({ phase: 'results', votable: true })).toEqual(['רווח', '5', '1', '2', '3', 'N']);
    // שקופית לא-מצביעה — בלי 5
    expect(keys({ phase: 'results', votable: false })).toEqual(['רווח', '1', '2', '3', 'N']);
  });

  it('בחשיפת התשובה עם חלוקה לקבוצות — מקש 4 (דירוג קבוצות) מופיע לפני 5', () => {
    expect(keys({ phase: 'results', votable: true, hasGroups: true })).toEqual([
      'רווח',
      '4',
      '5',
      '1',
      '2',
      '3',
      'N',
    ]);
    // גם בשקופית לא-מצביעה מקש 4 עדיין רלוונטי (דירוג מצטבר), בלי 5
    expect(keys({ phase: 'results', votable: false, hasGroups: true })).toEqual([
      'רווח',
      '4',
      '1',
      '2',
      '3',
      'N',
    ]);
    // בזמן הצבעה 4/5 נשארים קיצורי הטיימר (לא דירוג קבוצות)
    expect(keys({ phase: 'voting', hasGroups: true })).toEqual([
      'רווח',
      '4/5',
      '6',
      '1',
      '2',
      '3',
      'N',
    ]);
  });
});

describe('hostKeyHints — G, פס הקבוצות', () => {
  it('במשחק עם קבוצות, במסך השאלה — G לפני N, והכיתוב לפי המצב', () => {
    expect(keys({ phase: 'voting', groupRail: true })).toEqual([
      'רווח',
      '4/5',
      '6',
      '1',
      '2',
      '3',
      'G',
      'N',
    ]);
    const label = (shown: boolean) =>
      hostKeyHints({ ...base, groupRail: shown }).find((h) => h.key === 'G')?.label;
    expect(label(true)).toBe('הסתרת פס הקבוצות');
    expect(label(false)).toBe('פס הקבוצות');
  });

  it('בלי קבוצות, או בשקופית שאין בה פס — בלי G', () => {
    expect(keys({ phase: 'voting' })).not.toContain('G');
    expect(keys({ slideType: 'subject', votable: false, groupRail: true })).not.toContain('G');
    expect(keys({ slideType: 'bet', groupRail: true })).not.toContain('G');
  });
});

describe('hostScreenHints — כפתור התקדמות בכל מסך (בלי מקלדת)', () => {
  const first = (s: HostScreenHintInput) => hostScreenHints(s)[0]!;
  it('מסך ההתחברות לפני ההתחלה → התחלת המשחק, ו-H «איך עונים»', () => {
    const hints = hostScreenHints({ screen: 'opening', guidePending: false });
    expect(hints[0]).toEqual({ key: 'רווח', label: 'התחלת המשחק' });
    expect(hints.map((h) => h.key)).toContain('H');
  });
  it('«איך עונים» דלוק בקובץ → הרווח הראשון פותח אותו', () => {
    expect(first({ screen: 'opening', guidePending: true }).label).toBe('איך עונים');
  });
  it('«איך עונים» פתוח / הגרלה / מסך X → הרווח סוגר', () => {
    expect(first({ screen: 'join-guide' }).label).toBe('סגירת «איך עונים»');
    expect(first({ screen: 'raffle' }).label).toBe('סגירת ההגרלה');
    expect(first({ screen: 'lobby-overlay' }).label).toBe('חזרה למשחק');
    expect(first({ screen: 'board-connect' }).key).toBe('רווח');
  });
  it('מסך המנצחים חושף מקום אחרי מקום, ואחר כך הניקוד של כולם', () => {
    const w = { screen: 'winners' as const, groupsOpen: false, hasGroups: false };
    expect(first({ ...w, nextPlace: 3 }).label).toBe('חשיפת מקום 3');
    expect(first({ ...w, nextPlace: 1 }).label).toBe('חשיפת המקום הראשון');
    expect(first({ ...w, nextPlace: null }).label).toBe('הניקוד של כולם');
    expect(hostScreenHints({ ...w, nextPlace: 2 }).map((h) => h.key)).toContain('2');
    expect(first({ ...w, nextPlace: 2, groupsOpen: true, hasGroups: true }).label).toBe(
      'סגירת דירוג הקבוצות',
    );
  });
  it('מסך הניקוד → העמוד הבא, ו-2 חוזר למנצחים', () => {
    const hints = hostScreenHints({ screen: 'scoreboard', groupsOpen: false, hasGroups: true });
    expect(hints[0]!.label).toBe('העמוד הבא');
    expect(hints.map((h) => h.key)).toEqual(['רווח', '2', '4', '3']);
  });
  it('במשחק: כמו hostKeyHints, ומסך מעל השקופית משנה את כיתוב הרווח', () => {
    expect(hostScreenHints({ screen: 'playing', overlay: null, hints: base })).toEqual(
      hostKeyHints(base),
    );
    expect(first({ screen: 'playing', overlay: 'leaders', hints: base }).label).toBe(
      'סגירת טבלת המובילים',
    );
    expect(first({ screen: 'playing', overlay: 'other', hints: base }).label).toBe('המשך');
  });
  it('בכל מסך הכפתור הראשון הוא ההתקדמות (רווח)', () => {
    const all: HostScreenHintInput[] = [
      { screen: 'board-connect' },
      { screen: 'raffle' },
      { screen: 'join-guide' },
      { screen: 'lobby-overlay' },
      { screen: 'opening', guidePending: false },
      { screen: 'opening', guidePending: true },
      { screen: 'winners', nextPlace: null, groupsOpen: false, hasGroups: false },
      { screen: 'scoreboard', groupsOpen: false, hasGroups: false },
      { screen: 'playing', overlay: null, hints: base },
    ];
    for (const s of all) expect(first(s).key).toBe('רווח');
  });
});
