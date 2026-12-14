/**
 * סידור עמודת "הגדרות המשחק" בעורך המקומי, כך שתהיה זהה למערכת יצירת המשחקים.
 *
 * הבעיה שזה פותר: עד כה העמודה נגזרה ישירות ממבנה ה-JSON, ולכן היא הציגה את
 * הסכימה ולא את המשחק — קבוצות בשם `nextSlide`, ושדה `limit` ("רישיון ומגבלות")
 * שהוא נתון פנימי של המערכת ולא משהו שמחבר משחק אמור לגעת בו.
 *
 * לכן הסידור כאן **מוצהר**: שש קבוצות בשמות שהמחבר מכיר, בדיוק כמו בעורך
 * המקוון. אבל לא ויתרנו על הגזירה האוטומטית — שדה בסכימה שאינו משויך לאף
 * קבוצה ואינו מוסתר במפורש נאסף ל"שדות נוספים", כך שגם שדה שיתווסף בעתיד
 * יישאר נגיש לעריכה במקום להיעלם בשקט. `unassigned` הוא בדיוק החישוב הזה.
 *
 * טהור (בלי React) כדי שיהיה ניתן לבדיקה: בדיקה מוודאת שכל שדה בסכימה או
 * משויך, או מוסתר במודע — ולא נופל בין הכיסאות.
 */

import { IS_FREE_EDITION } from '../edition.ts';
import { FREE_HIDDEN_GAME_SETTINGS } from '../engine/freeEdition.ts';
import type { FieldNode } from './schemaForm.ts';

export interface SettingsSection {
  /** מזהה יציב (גם למפתח React וגם לבדיקות). */
  id: string;
  title: string;
  icon: string;
  /** שדות מתוך `game.setting`, לפי הסדר שבו יוצגו. */
  keys: string[];
}

/**
 * שדות שאינם מוצגים בעורך — **בכוונה**.
 *
 * `limit` הוא הרישיון והמגבלות של המשחק: נתון שהמערכת קובעת, לא המחבר. הוא
 * נשמר בקובץ כרגיל (העורך שומר את האובייקט המלא) — פשוט אין לו פקד.
 *
 * `narration` הוא אותו סיפור: מילון כתובות של קטעי שמע שמערכת יצירת המשחקים
 * מייצרת (ENGINE-narration.md). אין מה לערוך בו ביד, והשתקה/ווליום נמצאים
 * במקום הנכון — תפריט המפעיל (ESC).
 *
 * `hostVideo` (וידאו המנחה בחלון הצפייה) ו-`hostVideoStage` («במה») מגיעים
 * מהרישיון ואינם הגדרות של המשחק, וכך גם `phonesUntil` (עד מתי החדר של המשחק).
 * `joinDial` (מספר החיוג להצטרפות) מגיע מהגדרה כללית של מערכת יצירת המשחקים.
 *
 * `winnersMedia` הוא רקע מסך המנצחים הישן. מסך המנצחים כולו בקוד ומתעלם ממנו
 * (במקומו יש `winnersStyle`), והשדה נשאר בקובץ רק בשביל מנועים ישנים.
 */
export const HIDDEN_SETTINGS = [
  'limit',
  'narration',
  'hostVideo',
  'hostVideoStage',
  'phonesUntil',
  'joinDial',
  'winnersMedia',
  // במהדורה החינמית: סוגי המשחק, ערכות הנושא וכל מה שרק במהדורה המלאה.
  ...(IS_FREE_EDITION ? [...FREE_HIDDEN_GAME_SETTINGS] : []),
];

/**
 * הקבוצות, בסדר ובשמות של העורך המקוון. `titleThroughoutGame` ו-`logo` יושבים
 * ב"כללי" יחד עם שם המשחק, שנערך בסרגל העליון.
 */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: 'general',
    title: 'כללי',
    icon: '⚙️',
    keys: ['logo', 'titleThroughoutGame', 'gameType', 'gameTypeSettings'],
  },
  {
    id: 'design',
    title: 'עיצוב ומדיה',
    icon: '🎨',
    keys: [
      'mainColor',
      'secondaryColor',
      'voterNameStyle',
      'showQuestionTypeLabel',
      'visualTheme',
      'winnersStyle',
      'gameMedia',
      'triviaMedia',
      'winnersListMedia',
      'sound',
    ],
  },
  {
    id: 'flow',
    title: 'מהלך המשחק',
    icon: '▶️',
    keys: ['allowChangeVote', 'autoTransition', 'showJoinGuide'],
  },
  {
    id: 'scoring',
    title: 'ניקוד ומנצחים',
    icon: '🏆',
    keys: ['multiWinners', 'winnersListCount', 'showWinnersListAfter', 'showAllCorrect', 'secretPrize'],
  },
  {
    id: 'advanced',
    title: 'הגדרות מתקדמות',
    icon: '🎛',
    keys: ['ansIsNumber'],
  },
];

/**
 * שדות בסכימה שאינם משויכים לאף קבוצה ואינם מוסתרים — הרשת שמונעת ששדה עתידי
 * ייעלם מהעורך. בדרך כלל ריק, ואז קבוצת "שדות נוספים" אינה מוצגת כלל.
 */
export function unassignedSettings(nodes: FieldNode[]): FieldNode[] {
  const claimed = new Set<string>([...HIDDEN_SETTINGS]);
  for (const section of SETTINGS_SECTIONS) for (const key of section.keys) claimed.add(key);
  return nodes.filter((n) => !claimed.has(n.key));
}

/** שדות הקבוצה לפי הסדר המוצהר. שדה שאינו בסכימה מדולג בשקט. */
export function sectionNodes(nodes: FieldNode[], section: SettingsSection): FieldNode[] {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const hidden = new Set<string>(HIDDEN_SETTINGS);
  return section.keys.flatMap((key) => {
    if (hidden.has(key)) return [];
    const node = byKey.get(key);
    return node === undefined ? [] : [node];
  });
}
