/**
 * «איך עונים» (setting.showJoinGuide): הדרכה קצרה לקהל על המסך, לפני השאלה
 * הראשונה — איך מצטרפים ואיך עונים, לפי מקור ההצבעות הפעיל (טלפונים, שלטים או
 * שניהם). מצוירת בקוד (src/render/JoinGuide.tsx), בלי וידאו, ולכן עובדת גם
 * בתוכנה בלי אינטרנט ובכל ערכת נושא.
 *
 * מתי היא מוצגת:
 *  - מקש H בלובי (או במסך ההתחברות של X) פותח אותה בכל משחק, ולחיצה נוספת סוגרת.
 *  - כשהבעלים הדליקו «איך עונים» בבונה, הרווח הראשון בלובי פותח אותה במקום
 *    להתחיל, פעם אחת בכל הפעלה; הרווח הבא סוגר אותה, ועוד רווח מתחיל את המשחק.
 *  - עם קהל סינתטי (דמו) היא לא נפתחת מעצמה.
 */

export type JoinGuideMode = 'phones' | 'clickers' | 'both';

/** מקור ההצבעות הפעיל → איזו הדרכה. null = אין מקור הצבעות, אין מה להדריך. */
export function joinGuideMode(src: { useSocket: boolean; useClicker: boolean }): JoinGuideMode | null {
  if (src.useSocket && src.useClicker) return 'both';
  if (src.useSocket) return 'phones';
  if (src.useClicker) return 'clickers';
  return null;
}

/** האם הרווח בלובי פותח את ההדרכה במקום להתחיל את המשחק. */
export function joinGuideAutoOpens(input: {
  showJoinGuide: boolean;
  mode: JoinGuideMode | null;
  shownThisRun: boolean;
  syntheticCrowd: boolean;
}): boolean {
  return input.showJoinGuide && input.mode !== null && !input.shownThisRun && !input.syntheticCrowd;
}

export interface JoinGuideStep {
  /** מזהה יציב (מפתח React ובדיקות). */
  id: string;
  icon: string;
  title: string;
  /** שורה נוספת קטנה מתחת לכותרת. */
  text: string;
  /** מה מצויר בצד: מספר גדול, מקלדת טלפון עם מקש מודגש, או כפתורי שלט. */
  visual:
    | { kind: 'big'; value: string; ltr: boolean }
    | { kind: 'keypad'; highlight: string }
    | { kind: 'clicker'; highlight: number }
    | { kind: 'names' };
}

/** כמה זמן כל צעד על המסך. */
export const JOIN_GUIDE_STEP_MS = 4500;

export interface JoinGuideInput {
  mode: JoinGuideMode;
  /** מספר החיוג לתצוגה (setting.joinDial או ברירת המחדל של המנוע). */
  dial: string;
  /** קוד המשחק (החדר). ריק = לא ידוע, והצעד אומר «הקוד שעל המסך». */
  code: string;
  /** האם יש QR בלובי. */
  hasQr: boolean;
  /** תשובות ממוספרות (1–4) או אותיות (A–D). */
  ansIsNumber: boolean;
}

/** הצעדים לפי הסדר. הצעד האחרון משותף: השם עולה על המסך. */
export function joinGuideSteps(input: JoinGuideInput): JoinGuideStep[] {
  const steps: JoinGuideStep[] = [];
  const phones = input.mode === 'phones' || input.mode === 'both';
  const clickers = input.mode === 'clickers' || input.mode === 'both';
  if (phones) {
    steps.push({
      id: 'dial',
      icon: '📞',
      title: 'מחייגים מכל טלפון',
      text: input.hasQr ? 'גם טלפון כשר. אפשר גם לסרוק את הקוד שעל המסך' : 'גם טלפון כשר, גם טלפון רגיל',
      visual: { kind: 'big', value: input.dial, ltr: true },
    });
    steps.push({
      id: 'code',
      icon: '🔢',
      title: 'מקישים את קוד המשחק',
      text: 'הקוד מופיע על המסך לאורך כל המשחק',
      visual: { kind: 'big', value: input.code !== '' ? input.code : '····', ltr: true },
    });
    steps.push({
      id: 'press-phone',
      icon: '☎️',
      title: 'כשהשאלה על המסך, מקישים את מספר התשובה',
      text: input.ansIsNumber
        ? 'תשובה 1 = מקש 1, תשובה 2 = מקש 2, וכן הלאה'
        : 'תשובה A = מקש 1, תשובה B = מקש 2, וכן הלאה',
      visual: { kind: 'keypad', highlight: '2' },
    });
  }
  if (clickers) {
    steps.push({
      id: 'press-clicker',
      icon: '🎛',
      title: phones ? 'יש לכם שלט? לוחצים על הכפתור של התשובה' : 'לוחצים בשלט על הכפתור של התשובה',
      text: 'כל כפתור בצבע של התשובה שעל המסך',
      visual: { kind: 'clicker', highlight: 1 },
    });
  }
  steps.push({
    id: 'names',
    icon: '✅',
    title: 'התשובה נקלטת מיד',
    text: 'השם שלכם עולה בצד המסך. עונים לפני שהזמן נגמר!',
    visual: { kind: 'names' },
  });
  return steps;
}
