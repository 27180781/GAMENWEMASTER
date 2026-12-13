/**
 * רמזי מקשים למנחה לפי מצב המשחק — פונקציה טהורה (נבדקת ביחידה). מחזירה את
 * הפעולה של הרווח בשלב הנוכחי + מקשי המספרים הרלוונטיים כרגע, כדי שפס ההנחיות
 * התחתון יראה למנחה בדיוק מה אפשר ללחוץ ("רווח: הצגת תשובה · 1: מובילים · ...").
 * הלוגיקה של הרווח משקפת את advanceStep ב-GameHost.
 */

import type { GamePhase, ActiveMedia } from '../engine/types.ts';

export interface HostHint {
  /** תווית המקש (למשל "רווח", "1", "4/5", "N"). */
  key: string;
  /** מה המקש עושה בשלב הנוכחי. */
  label: string;
}

export interface HostHintInput {
  phase: GamePhase;
  activeMedia: ActiveMedia;
  slideType: string;
  votable: boolean;
  totalAnswers: number;
  questionShown: boolean;
  answersShown: number;
  revealCorrect: boolean;
  /** האם יש שקופית הבאה (אחרת "רווח" מסיים למסך המנצחים). */
  hasNextSlide: boolean;
  /** האם יש חלוקה לקבוצות — אז מקש 4 בחשיפת התשובה פותח את דירוג הקבוצות. */
  hasGroups?: boolean;
  /** תוצאות הימור ממתינות להצגה (אחרי חשיפת התשובה) — הרווח הבא פותח אותן. */
  betPending?: boolean;
  /** מסך תוצאות ההימור פתוח — הרווח סוגר אותו וממשיך. */
  betOverlay?: boolean;
  /** «כל מי שענה נכון» ממתין להצגה (אחרי חשיפת התשובה) — הרווח הבא פותח אותו. */
  correctPending?: boolean;
  /** מסך «כל מי שענה נכון» פתוח — הרווח סוגר אותו וממשיך. */
  correctOverlay?: boolean;
  /** «תוצאת הדאבל» ממתינה (שאלת דאבל של הגרלת הווילה, אחרי החשיפה) — הרווח הבא פותח אותה. */
  doublePending?: boolean;
  /** מסך «תוצאת הדאבל» פתוח — הרווח סוגר אותו וממשיך. */
  doubleOverlay?: boolean;
  /**
   * פס הקבוצות בצד מסך השאלה (groupRail.ts): האם הוא מוצג. חסר = אין למשחק
   * קבוצות, ואז אין רמז למקש G.
   */
  groupRail?: boolean;
  /**
   * «מסך מנצחים» בשקופית פונקציה (screenWinners.ts): המקום שהרווח הבא חושף
   * (3, 2, 1…); null או חסר — אין מה לחשוף, והרווח עובר לשקופית הבאה.
   */
  screenNextPlace?: number | null;
  /**
   * שקופית «הגרלה» (drawSlide.ts): מה הרווח עושה — מגריל (עם מספר הזוכה הבא),
   * ממתין לסוף הסיבוב, או null/חסר כשאין מה להגריל.
   */
  drawNext?: { kind: 'draw'; place: number; total: number } | { kind: 'wait' } | null;
}

/** השקופיות שפס הקבוצות מופיע בהן (מסך השאלה) — רק בהן רמז המקש G. */
const RAIL_HINT_SLIDES = new Set(['trivia', 'survey', 'ans_images']);

/** מה עושה הרווח (מקש 0) בשלב הנוכחי. */
function spaceAction(a: HostHintInput): string {
  if (a.betOverlay) return 'המשך (סגירת תוצאות ההימור)';
  if (a.doubleOverlay) return a.betPending ? 'תוצאות ההימור' : 'המשך (סגירת תוצאת הדאבל)';
  if (a.correctOverlay) {
    if (a.doublePending) return 'תוצאת הדאבל';
    return a.betPending ? 'תוצאות ההימור' : 'המשך (סגירת «ענו נכון»)';
  }
  if (a.activeMedia !== null) return 'המשך (סיום המדיה)';
  const bet = a.slideType === 'bet';
  if (a.phase === 'showing' && a.votable) {
    if (!a.questionShown) return bet ? 'הצגת ההימור' : 'הצגת השאלה';
    if (a.answersShown < a.totalAnswers) return bet ? 'הצגת אפשרות הימור' : 'הצגת תשובה';
    return bet ? 'פתיחת ההימור + טיימר' : 'פתיחת ההצבעה + טיימר';
  }
  if (a.phase === 'showing' && typeof a.screenNextPlace === 'number' && a.screenNextPlace > 0) {
    return a.screenNextPlace === 1 ? 'חשיפת המקום הראשון' : `חשיפת מקום ${a.screenNextPlace}`;
  }
  if (a.phase === 'showing' && a.drawNext) {
    if (a.drawNext.kind === 'wait') return 'מגריל…';
    return a.drawNext.total > 1 ? `הגרלת זוכה ${a.drawNext.place}` : 'הגרלה';
  }
  if (a.phase === 'showing') return a.hasNextSlide ? 'השקופית הבאה' : 'סיום המשחק';
  if (a.phase === 'voting') return bet ? 'סגירת ההימור' : 'סיום ההצבעה';
  if (a.phase === 'results') {
    if (!a.revealCorrect) {
      if (bet) return 'חשיפת ההימורים';
      return a.slideType === 'trivia' ? 'חשיפת התשובה הנכונה' : 'חשיפת התוצאות';
    }
    if (a.correctPending) return 'כל מי שענה נכון';
    if (a.doublePending) return 'תוצאת הדאבל';
    if (a.betPending) return 'תוצאות ההימור';
    return a.hasNextSlide ? 'השקופית הבאה' : 'סיום המשחק';
  }
  return 'המשך';
}

/**
 * רשימת רמזי המקשים לשלב הנוכחי: רווח (פעולה משתנה) + מקשי מספרים לפי הקשר.
 * 4/5 (‎±10 שניות) ו-6 (השהיה) רלוונטיים רק בזמן הצבעה; 1/2/3/N תמיד במשחק,
 * ו-G (פס הקבוצות) במסך השאלה של משחק עם קבוצות.
 */
export function hostKeyHints(a: HostHintInput): HostHint[] {
  const hints: HostHint[] = [{ key: 'רווח', label: spaceAction(a) }];
  if (a.phase === 'voting') {
    hints.push({ key: '4/5', label: '‎+10 / ‎−10 שניות' });
    hints.push({ key: '6', label: 'השהיה / המשך' });
  }
  // בשלב חשיפת התשובה — מקש 4 פותח דירוג קבוצות (אם יש חלוקה לקבוצות),
  // ומקש 5 פותח את פירוט הצבעות השחקנים.
  if (a.phase === 'results') {
    if (a.hasGroups) hints.push({ key: '4', label: 'דירוג קבוצות' });
    if (a.votable) hints.push({ key: '5', label: 'פירוט הצבעות' });
  }
  hints.push({ key: '1', label: 'טבלת מובילים' });
  hints.push({ key: '2', label: 'צעד אחורה' });
  hints.push({ key: '3', label: 'מחיאות כפיים' });
  if (a.groupRail !== undefined && RAIL_HINT_SLIDES.has(a.slideType)) {
    hints.push({ key: 'G', label: a.groupRail ? 'הסתרת פס הקבוצות' : 'פס הקבוצות' });
  }
  hints.push({ key: 'N', label: a.hasNextSlide ? 'דילוג לשקופית הבאה' : 'סיום המשחק' });
  return hints;
}

/**
 * מה מוצג על המסך מחוץ לשקופית עצמה — כדי שפס ההנחיות ושורת הכפתורים יופיעו
 * בכל מסך, ותמיד יהיה אפשר להתקדם גם בלי מקלדת (בקשת נסים 2026-12-13). הסדר
 * כאן הוא סדר הבדיקה של מקשי המקלדת ב-GameHost: מה שחוסם את המקלדת קודם.
 */
export type HostScreenHintInput =
  /** מסך ההתחברות לקבוצות של משחק לוח (סולמות וחבלים / כיבוש): רווח ממשיך. */
  | { screen: 'board-connect' }
  /** הגרלה (R) פתוחה: רווח סוגר אותה. */
  | { screen: 'raffle' }
  /** «איך עונים» פתוח: רווח סוגר אותו (ובלובי שבו הוא נפתח לבד, הרווח הבא מתחיל). */
  | { screen: 'join-guide' }
  /** מסך ההתחברות של X באמצע המשחק: רווח חוזר למשחק מאותה נקודה. */
  | { screen: 'lobby-overlay' }
  /** מסך ההתחברות לפני ההתחלה. `guidePending`: הרווח הראשון פותח את «איך עונים». */
  | { screen: 'opening'; guidePending: boolean }
  /**
   * מסך המנצחים בסוף. `nextPlace`: המקום שהרווח הבא חושף (3, 2, 1), או null
   * כשכולם נחשפו והרווח עובר למסך הניקוד של כולם.
   */
  | { screen: 'winners'; nextPlace: number | null; groupsOpen: boolean; hasGroups: boolean }
  /** מסך הניקוד של כל המשתתפים, אחרי המנצחים. */
  | { screen: 'scoreboard'; groupsOpen: boolean; hasGroups: boolean }
  /**
   * בזמן המשחק. `overlay`: מסך שפתוח מעל השקופית ושהרווח סוגר (טבלת המובילים,
   * דירוג הקבוצות, ההדחה, הלוח), כדי שהכפתור יגיד מה הוא עושה באמת.
   */
  | { screen: 'playing'; overlay: 'leaders' | 'groups' | 'other' | null; hints: HostHintInput };

/** רמזי המקשים לכל מסך: הראשון תמיד הרווח (ההתקדמות), כמו ב-hostKeyHints. */
export function hostScreenHints(s: HostScreenHintInput): HostHint[] {
  switch (s.screen) {
    case 'board-connect':
      return [{ key: 'רווח', label: 'המשך (כולם בחרו קבוצה)' }];
    case 'raffle':
      return [{ key: 'רווח', label: 'סגירת ההגרלה' }];
    case 'join-guide':
      return [{ key: 'רווח', label: 'סגירת «איך עונים»' }];
    case 'lobby-overlay':
      return [
        { key: 'רווח', label: 'חזרה למשחק' },
        { key: 'H', label: 'איך עונים' },
      ];
    case 'opening':
      return s.guidePending
        ? [{ key: 'רווח', label: 'איך עונים' }]
        : [
            { key: 'רווח', label: 'התחלת המשחק' },
            { key: 'H', label: 'איך עונים' },
            { key: '3', label: 'מחיאות כפיים' },
          ];
    case 'winners': {
      const space = s.groupsOpen
        ? 'סגירת דירוג הקבוצות'
        : s.nextPlace === null
          ? 'הניקוד של כולם'
          : s.nextPlace === 1
            ? 'חשיפת המקום הראשון'
            : `חשיפת מקום ${s.nextPlace}`;
      const hints: HostHint[] = [{ key: 'רווח', label: space }];
      hints.push({ key: '2', label: 'צעד אחורה' });
      if (s.hasGroups && !s.groupsOpen) hints.push({ key: '4', label: 'דירוג קבוצות' });
      hints.push({ key: '3', label: 'מחיאות כפיים' });
      return hints;
    }
    case 'scoreboard': {
      const hints: HostHint[] = [
        { key: 'רווח', label: s.groupsOpen ? 'סגירת דירוג הקבוצות' : 'העמוד הבא' },
        { key: '2', label: 'חזרה למנצחים' },
      ];
      if (s.hasGroups && !s.groupsOpen) hints.push({ key: '4', label: 'דירוג קבוצות' });
      hints.push({ key: '3', label: 'מחיאות כפיים' });
      return hints;
    }
    case 'playing': {
      const hints = hostKeyHints(s.hints);
      if (s.overlay === 'leaders') hints[0] = { key: 'רווח', label: 'סגירת טבלת המובילים' };
      else if (s.overlay === 'groups') hints[0] = { key: 'רווח', label: 'סגירת דירוג הקבוצות' };
      else if (s.overlay === 'other') hints[0] = { key: 'רווח', label: 'המשך' };
      return hints;
    }
  }
}
