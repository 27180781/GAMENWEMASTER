/**
 * סכמות Zod לקובץ המשחק + נרמול (SPEC סעיף 3).
 *
 * עקרונות:
 * - שדות מספריים ריקים מגיעים כ-"" ומנורמלים לברירות מחדל בתוך transform
 *   (time=15, score=0, seconds=0) — קובץ תקין לעולם לא נופל על זה.
 * - מספר תשובות משתנה (3/4/5) — אין הנחת 4.
 * - צבעים: HEX של 6 או 8 ספרות (עם אלפא).
 * - assets[].type לא אמין (YouTube רשום כ-"image") — הזיהוי האמיתי נעשה
 *   לפי URL ב-classify.ts, והסכמה לא מגבילה את הערך.
 */

import { normalizeVisualTheme, VISUAL_THEME_LABELS } from './visualThemes.ts';
import { normalizeWinnersStyle, WINNERS_STYLE_LABELS } from './winnersStyles.ts';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// עזרי נרמול
// ---------------------------------------------------------------------------

/** מספר שיכול להגיע כמחרוזת ריקה — מנורמל לברירת מחדל. */
const emptyableNumber = (defaultValue: number) =>
  z
    .union([z.number(), z.literal('')], {
      errorMap: () => ({ message: 'חייב להיות מספר או מחרוזת ריקה ("")' }),
    })
    .transform((v) => (v === '' ? defaultValue : v));

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/, 'חייב להיות צבע HEX של 6 או 8 ספרות (עם אלפא)');

const mediaRef = z.object({ src: z.string() });
const soundRef = z.object({ src: z.string().nullable() });

// ---------------------------------------------------------------------------
// קריינות אוטומטית (ENGINE-narration.md) — שכבה אופציונלית לחלוטין
// ---------------------------------------------------------------------------

/**
 * הגדרות הקריין ברמת המשחק. **קובץ בלי `narration` נטען ומתנהג בדיוק כמו
 * היום** — כל השדות אופציונליים עם ברירת מחדל, ו-`bank` הוא מילון
 * `bank_key → url` של הביטויים הקבועים של הקול שנבחר (מפתח חסר = המנוע מדלג
 * על הביטוי בשקט).
 */
export const narrationSettingSchema = z
  .object({
    enabled: z.boolean().optional().default(true),
    voice: z.string().optional().default(''),
    announceQuestionNumber: z.boolean().optional().default(true),
    /** האם להנמיך את סאונד המשחק בזמן שהקריין מדבר (ברירת מחדל: לא נוגעים בו). */
    duck: z.boolean().optional().default(false),
    bankVersion: z.number().optional().default(1),
    bank: z.record(z.string()).optional().default({}),
    /**
     * קטעי שמות הקבוצות של המשחק הזה (`שם הקבוצה בדיוק כמו במרשם → כתובת`).
     * שמות קבוצות אינם בבנק כי הם משתנים ממשחק למשחק; שם חסר = הקריין אומר
     * את הביטוי הכללי בלי השם.
     */
    groups: z.record(z.string()).optional().default({}),
    /**
     * «המנחה האינטראקטיבי» (ENGINE-narration.md §4): תדירות, קטעי שמות המשתתפים
     * והערות שנכתבו מראש. נקרא דרך readHostSetting (app/narration/hostRemarks.ts),
     * שזורק בשקט כל דבר פגום — ולכן כאן בלי סכמה מחמירה.
     */
    host: z.unknown().optional(),
  })
  .passthrough();

/** קטעי הקריינות של שקופית: השאלה, קטע לכל תשובה (באותו סדר), והתשובה הנכונה. */
export const slideNarrationSchema = z
  .object({
    question: z.string().nullable().optional().default(null),
    answers: z.array(z.string().nullable()).optional().default([]),
    correct: z.string().nullable().optional().default(null),
  })
  .passthrough();

// ---------------------------------------------------------------------------
// שאלות הדאבל של הגרלת הווילה (חנוכה 2026; החוזה: INTEGRATION.md)
// ---------------------------------------------------------------------------

/**
 * מה שקרה לשאלת דאבל בכל הארץ, כפי שמערכת יצירת המשחקים ספרה כשהמשחק נטען:
 * כמה משפחות כבר ענו עליה בהפעלה שנספרה, הממוצע של אחוז המשפחה שצדק (0–100),
 * ו-`atLeast[k]` = כמה מהן קיבלו בה לפחות k כרטיסים (k = 0..10).
 */
export const villaDoubleStatsSchema = z.object({
  families: z.number().int().min(0),
  avg: z.number().min(0).max(100),
  atLeast: z.array(z.number().int().min(0)).max(11),
});

/**
 * `run` של שאלות הדאבל: ההפעלה (ה-`startedAt` שלה, במילישניות) שהשאלות כבר
 * הופיעו בה. הן מופיעות פעם אחת בכל משחק, ולכן השרת מחזיר אותן אחרי זה רק לרענון
 * של אותה הפעלה, עם המספר שלה (villaDouble.ts › villaResume). ערך שאינו מספר
 * שלם תקין הופך ל-1-, שאף הפעלה אינה מתאימה לו: השרת התכוון להפעלה מסוימת, ולכן
 * בספק הן לא מוצגות.
 */
const villaRunSchema = z
  .union([z.number().int().min(0), z.string().regex(/^\d{1,16}$/).transform(Number)])
  .optional()
  .catch(-1);

/**
 * שקופית trivia שהיא שאלת דאבל: מערכת יצירת המשחקים הכניסה אותה למשחק של
 * הזמנה שנכנסה להגרלה. `tickets` = ההפעלה הזאת עוד יכולה לזכות בכרטיסים (false
 * אחרי שהכרטיסים כבר נספרו, אחרי ההגרלה, ובמשחק בדיקה שאינו נספר). `run` = רק
 * ההפעלה הזאת מקבלת אותן (ראו villaRunSchema).
 */
export const villaDoubleSchema = z
  .object({
    n: z.number().int().min(1),
    of: z.number().int().min(1),
    poolId: z.string(),
    tickets: z.boolean().optional().default(false),
    stats: villaDoubleStatsSchema.optional().catch(undefined),
    run: villaRunSchema,
  })
  .passthrough();

/** שקופית subject שמכריזה על שאלת הדאבל שאחריה. */
export const villaDoubleIntroSchema = z
  .object({
    n: z.number().int().min(1),
    of: z.number().int().min(1),
    tickets: z.boolean().optional().default(false),
    run: villaRunSchema,
  })
  .passthrough();

// ---------------------------------------------------------------------------
// שקופית (SPEC 3.2 + 3.3)
// ---------------------------------------------------------------------------

export const answerSchema = z.object({
  ans: z.string(),
  correct: z.boolean(),
  id: z.number(),
});

export const slideSettingsSchema = z.object({
  // שינוי הצבעה בזמן הטיימר (ההצבעה האחרונה קובעת) — פעיל רק כשמסומן במפורש
  // ב-JSON. חסר/false = כמו קודם, ההצבעה הראשונה ננעלת ואי אפשר לשנות. אופציונלי
  // עם ברירת מחדל false כדי שקבצים בלי השדה ייטענו כרגיל (בלי אפשרות שינוי).
  allowChangeVote: z.boolean().optional().default(false),
  /**
   * מונה הצבעות חי: בזמן ההצבעה מוצג ליד כל תשובה כמה בחרו בה (ואחוז), כדי
   * שהקהל יראה איפה הרוב ואם יש "אפקט עדר". חסר/false = כמו קודם — המספרים
   * נחשפים רק אחרי סגירת ההצבעה.
   */
  liveVoteCounts: z.boolean().optional().default(false),
  /**
   * "הרוב קובע": אין תשובה נכונה מראש — בסגירת ההצבעה התשובה (או התשובות,
   * בתיקו) שקיבלה הכי הרבה קולות נעשית הנכונה, ומי שבחר בה מקבל את הניקוד.
   * דגלי `correct` שהגיעו בקובץ מתאפסים בטעינה. ראו majority.ts.
   */
  majorityDecides: z.boolean().optional().default(false),
  /**
   * «חידון חילוץ»: רק מי שהוסר מהמשחק (שקופית «הסרת שחקנים») עונה על השאלה הזו,
   * ובחשיפת התשובה מי שצדק חוזר למשחק (ראו src/app/rescueQuiz.ts). `who`: כל מי
   * שצדק, או רק `fastestCount` המהירים. `score`: חוזרים עם הניקוד שהיה להם
   * (`kept`) או מאפס (`zero`). חסר = כבוי, כך שקבצים ישנים מתנהגים כמו קודם.
   */
  rescueQuiz: z
    .object({
      active: z.boolean().optional().default(false),
      who: z.preprocess((v) => (v === 'fastest' ? 'fastest' : 'correct'), z.enum(['correct', 'fastest'])),
      fastestCount: z.preprocess(
        (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 1 ? Math.floor(v) : 3),
        z.number(),
      ),
      score: z.preprocess((v) => (v === 'zero' ? 'zero' : 'kept'), z.enum(['kept', 'zero'])),
    })
    .optional(),
  slideStartVoting: z.boolean(),
  playAfterClicking: z.boolean(),
  exitGame: z.boolean(),
  correctlyAnsweredBefore: z.boolean(),
  firstClicker: z.boolean(),
  answerIsSequenceClicks: z.boolean(),
  fullscreen: z.boolean(),
  scoringReduction: z.object({
    active: z.boolean(),
    seconds: emptyableNumber(0),
    score: emptyableNumber(0),
  }),
  /**
   * ניקוד יורד: הניקוד צולל ברציפות מ-`maxScore` לאפס לאורך `timeForQue`, ומי
   * שעונה נכון מקבל את הערך שהיה על המסך ברגע הלחיצה (ראו scoring.ts). כשדולק
   * הוא מחליף את `scoreForQue` ואת `scoringReduction`. אופציונלי עם ברירת מחדל
   * כבויה — קבצים שנוצרו לפני השדה נטענים כרגיל; ‎""‎ ב-`maxScore` הוא כלל
   * הריקון של מערכת יצירת המשחקים ומנורמל ל-1000, כמו ברירת המחדל בעורך שלה.
   */
  descendingScore: z
    .object({
      active: z.boolean().optional().default(false),
      maxScore: emptyableNumber(1000).optional().default(1000),
    })
    .optional()
    .default({ active: false, maxScore: 1000 }),
  /**
   * חשיפה הדרגתית של תמונת השאלה: מטושטשת ב-`blur` פיקסלים לפני ההצבעה,
   * מתבהרת ברציפות לאורך `timeForQue` וחדה כשההצבעה נסגרת (ראו imageReveal.ts).
   * אופציונלי עם ברירת מחדל כבויה; ‎""‎ ב-`blur` (כלל הריקון) מנורמל ל-48.
   */
  imageReveal: z
    .object({
      active: z.boolean().optional().default(false),
      blur: emptyableNumber(48).optional().default(48),
    })
    .optional()
    .default({ active: false, blur: 48 }),
  slidBackgroundMedia: mediaRef,
  automaticSkip: z.object({
    active: z.boolean(),
    seconds: emptyableNumber(0),
  }),
  showInLoop: z.boolean(),
  /**
   * הגבלת שקופית לקבוצה אחת: רק משתתפים ששייכים ל-groupName יכולים להצביע
   * בשקופית הזו; הקשות של השאר נזרקות (הניקוד שלהם נשאר כפי שהוא — הם פשוט
   * לא משתתפים בשאלה). `groupName` הוא שם הקבוצה בדיוק כפי שהוא מופיע בשדה
   * `users` של קובץ המשחק. אופציונלי עם ברירת מחדל כבויה, כדי שקבצים בלי
   * השדה (וגרסאות מנוע ישנות) ימשיכו לעבוד ללא שינוי.
   */
  groupRestriction: z
    .object({
      active: z.boolean().optional().default(false),
      groupName: z.string().optional().default(''),
    })
    .optional()
    .default({ active: false, groupName: '' }),
})
  /**
   * כמו ב-question ובשקופית: שדות שאיננו מכירים נשמרים. מערכת יצירת המשחקים
   * שולחת כאן למשל `typingAnswer` לשקופיות "הקלדה" — שדה שהמנוע אינו משתמש
   * בו, אבל מחיקתו בשמירה מהעורך המקומי הייתה משנה את הקובץ של הלקוח.
   */
  .passthrough();

/**
 * שמות-סוג חלופיים שמערכת יצירת המשחקים מייצרת, ממופים לסוגים של המנוע —
 * כדי לקבל קבצים "כמו שהם" בלי לדרוש שינוי במערכת החיצונית. הבולט: `multiselect`
 * (שאלת רב-ברירה עם תשובה נכונה) = `trivia` אצלנו.
 */
const SLIDE_TYPE_ALIASES: Record<string, string> = {
  multiselect: 'trivia',
  multi_select: 'trivia',
  multiple: 'trivia',
  multichoice: 'trivia',
  quiz: 'trivia',
  poll: 'survey',
  images: 'ans_images',
  ans_image: 'ans_images',
  image_answers: 'ans_images',
  text: 'subject',
};

export const slideTypeSchema = z.preprocess(
  (v) => (typeof v === 'string' && SLIDE_TYPE_ALIASES[v] !== undefined ? SLIDE_TYPE_ALIASES[v] : v),
  z.enum(['trivia', 'survey', 'ans_images', 'media', 'subject', 'function', 'bet']),
);

/** שקופיות שמקבלות הצבעות. ההימור מצביע כמו סקר (בלי תשובה נכונה) — ראו bet.ts. */
const VOTABLE_TYPES = new Set(['trivia', 'survey', 'ans_images', 'bet']);

/**
 * שקופית "פונקציה" (type: "function") — כשמגיעים אליה היא מבצעת פעולת מערכת:
 *   • action "api"    — שולחת את כל נתוני המשחק ל-webhook (function.api).
 *   • action "screen" — מציגה במקום השקופית מסך מנצחים/מובילים
 *                        (function.screen.type: "winners" | "leaderboard").
 *   • action "score"  — פעולת ניקוד (function.score.operation: "reset_all"
 *                        לאיפוס ניקוד כל המשתתפים; פתוח להרחבה).
 *   • action "players"— הסרת/השארת משתתפים (function.players: mode/unit/
 *                        amount/selection) כך שלא ישתתפו יותר.
 *   • action "restore_players" — החזרת כל מי שהוסר ב-"players" למשחק, עם הניקוד
 *                        שהיה לו ברגע ההסרה. בלי תת-קונפיג. פעולה נפרדת ולא
 *                        mode של players בכוונה: מנוע ישן נופל בפעולה לא מוכרת
 *                        ל-"api" בלי כתובת (לא עושה כלום), ואילו mode לא מוכר
 *                        היה מתפרש אצלו כ-"remove" ומסיר שחקנים.
 *   • action "draw"   — הגרלה בין המשתתפים (function.draw): מי משתתף, כמה זוכים,
 *                        סגנון, משך, צלילים, על מה מגרילים ובונוס לזוכה. הכללים
 *                        ב-src/app/drawSlide.ts. מנוע ישן נופל ל-"api" בלי כתובת.
 *   • action "duel"   — «דו־קרב» (function.duel): הגרלת שני מתמודדים, וה-rounds
 *                        השאלות המנוקדות שאחריה הן קרב ביניהם. הכללים ב-src/app/duel.ts.
 * הקונפיג נשמר ברמת השקופית תחת `function` (לא בתוך setting). כל השדות
 * סלחניים כדי לתמוך בקבצים שנוצרו לפני שהוגדרו כל האפשרויות.
 */
/**
 * שדה מחרוזת עם ערכים מוכרים. הוולידציה נשארת `z.string()` **בכוונה**: קובץ
 * משחק קיים שנשמר עם ערך אחר ימשיך להיטען (המנוע ממילא נופל לברירת מחדל),
 * ורק העורך מציג בורר במקום שדה טקסט חופשי. הרשימה נשמרת ב-`describe` ולכן
 * נגזרת מהסכימה כמו כל השאר — ראו parseChoice ב-schemaForm.ts.
 */
function choice(options: Record<string, string>, fallback: string) {
  return z.string().describe(`choice:${JSON.stringify(options)}`).default(fallback);
}

export const functionConfigSchema = z.object({
  action: choice(
    {
      api: 'שליחת נתוני המשחק ל-API',
      screen: 'הצגת מסך (מנצחים / מובילים)',
      score: 'פעולה על הניקוד',
      players: 'הסרת משתתפים מהמשחק',
      restore_players: 'החזרת כל המשתתפים שהוסרו',
      draw: 'הגרלה בין המשתתפים',
      duel: 'דו־קרב בין שני משתתפים',
    },
    'api',
  ),
  api: z
    .object({
      url: z.string().default(''),
      method: choice({ GET: 'GET', POST: 'POST' }, 'GET'),
    })
    .optional(),
  screen: z
    .object({
      type: choice({ winners: 'מסך מנצחים', leaderboard: 'טבלת מובילים' }, 'winners'),
      // מנגינה למסך (בקשת לקוחה 2026-12-04): נבחרת בעורך מהספרייה. חסר = ברירת המחדל
      // (src/app/screenSound.ts).
      music: z.object({ src: z.string().optional().default('') }).passthrough().optional().catch(undefined),
    })
    .optional(),
  score: z
    .object({
      operation: choice({ reset_all: 'איפוס הניקוד של כל המשתתפים' }, 'reset_all'),
    })
    .optional(),
  players: z
    .object({
      mode: choice({ remove: 'להסיר את הנבחרים', keep: 'להשאיר רק את הנבחרים' }, 'remove'),
      unit: choice({ percent: 'אחוזים', count: 'מספר משתתפים' }, 'percent'),
      // amount נדרש רק ל-random/top/bottom; בבחירת "groups" הוא לא נשלח.
      amount: emptyableNumber(0).optional(),
      selection: choice(
        {
          random: 'אקראי',
          top: 'בעלי הניקוד הגבוה',
          bottom: 'בעלי הניקוד הנמוך',
          groups: 'לפי שיוך לקבוצות',
        },
        'random',
      ),
      groups: z.array(z.string()).optional().default([]),
    })
    .optional(),
  /** הגרלה (action "draw") — ראו src/app/drawSlide.ts. כל השדות סלחניים. */
  draw: z
    .object({
      pool: choice(
        {
          all: 'כל המשתתפים',
          active: 'רק מי שהצביע במשחק',
          correct_last: 'מי שענה נכון על השאלה האחרונה',
          top: 'המובילים בניקוד',
          bottom: 'המדורגים האחרונים',
          groups: 'חברי קבוצות נבחרות',
        },
        'all',
      ),
      topCount: emptyableNumber(10).optional(),
      topMode: choice({ count: 'מספר קבוע', percent: 'אחוז מהמדורגים' }, 'count'),
      topPercent: emptyableNumber(10).optional(),
      groups: z.array(z.string()).optional().default([]),
      winners: emptyableNumber(1).optional(),
      perGroup: z.boolean().optional().default(false),
      excludePrevious: z.boolean().optional().default(true),
      weighted: z.boolean().optional().default(false),
      style: choice({ names: 'שמות מתחלפים', wheel: 'גלגל מזל' }, 'names'),
      spinSeconds: emptyableNumber(5).optional(),
      playSound: z.boolean().optional().default(true),
      music: z.object({ src: z.string().optional().default('') }).passthrough().optional().catch(undefined),
      prize: z.string().optional().default(''),
      bonusPoints: emptyableNumber(0).optional(),
      text: z.string().optional().default('').catch(''),
      /** «פרסים באמצע המשחק» — איך זוכים (src/app/drawSlide.ts, prizeQuestion.ts). */
      challenge: choice(
        {
          none: 'מי שהוגרל זוכה מיד',
          question: 'שאלת פרס: זוכה רק אם יענה נכון',
          first: 'הראשון שעונה נכון על השאלה הבאה',
          task: 'משימה לזוכה',
        },
        'none',
      ).catch('none'),
      rule: choice({ each: 'כל מוגרל שצדק זוכה', fastest: 'ראש בראש: רק המהיר שצדק' }, 'each').catch('each'),
      task: z.string().optional().default('').catch(''),
      mystery: z.boolean().optional().default(false).catch(false),
      /**
       * תמונת הפרס (בקשת לקוחה של האקסטרים 2026-12-03 דרך נסים: «קופסת הפתעה אמיתית שאח"כ מתחלפת
       * לתמונה של הפרס»): עם mystery היא בתוך הקופסה ונחשפת כשהקופסה נפתחת; בלעדיו היא מוצגת ליד הפרס.
       */
      prizeImage: z.object({ src: z.string().optional().default('') }).passthrough().optional().catch(undefined),
    })
    .passthrough()
    .optional(),
  /** «דו־קרב» (action "duel") — ראו src/app/duel.ts. כל השדות סלחניים. */
  duel: z
    .object({
      pick: choice(
        {
          all: 'הגרלה מכולם',
          active: 'הגרלה ממי שהצביע',
          top: 'הגרלה מהמובילים',
          top2: 'שני המובילים',
          groups: 'נציג מכל אחת משתי קבוצות',
        },
        'active',
      ).catch('active'),
      topCount: emptyableNumber(10).optional().catch(undefined),
      groups: z.array(z.string()).optional().default([]).catch([]),
      rounds: emptyableNumber(3).optional().catch(undefined),
      audience: choice({ watch: 'הקהל צופה', play: 'הקהל עונה במקביל' }, 'watch').catch('watch'),
      bonusPoints: emptyableNumber(200).optional().catch(undefined),
      prize: z.string().optional().default('').catch(''),
      onLose: choice({ none: 'כלום', remove: 'המפסיד מוסר מהמשחק' }, 'none').catch('none'),
      excludePrevious: z.boolean().optional().default(true).catch(true),
      style: choice({ names: 'שמות מתחלפים', wheel: 'גלגל מזל' }, 'names').catch('names'),
    })
    .passthrough()
    .optional(),
});

/**
 * שקופית "הימור" (type: "bet") — שקופית הצבעה שבה הכרטיסים הם אפשרויות
 * הימור על השאלה המנוקדת הבאה. `question.answers` הם הכיתובים על הכרטיסים
 * (וכפתורי ההצבעה 1..N, כמו בסקר), ו-`bet.options` — באותו סדר — המשמעות של
 * כל כרטיס: `none` (בלי הימור) · `percent` (value = אחוז מהניקוד) · `fixed`
 * (value = נקודות) · `all` (כל הניקוד). `payout` הוא מכפיל הזכייה (1 = כפול
 * או כלום), ניתן לדריסה לכל אפשרות; `allowNegative` מאפשר לרדת מתחת לאפס.
 * הכללים המלאים ב-bet.ts ו-SPEC §5.3. סלחני כמו function: קונפיג חסר או קצר
 * מושלם ב"בלי הימור", כדי שקובץ לא ייפסל בגלל השדה הזה.
 */
export const betOptionSchema = z
  .object({
    kind: choice(
      { none: 'בלי הימור', percent: 'אחוז מהניקוד', fixed: 'סכום קבוע', all: 'כל הניקוד' },
      'none',
    ),
    value: emptyableNumber(0).optional(),
    payout: emptyableNumber(1).optional(),
  })
  .passthrough();

export const betConfigSchema = z
  .object({
    options: z.array(betOptionSchema).optional().default([]),
    payout: emptyableNumber(1).optional().default(1),
    allowNegative: z.boolean().optional().default(false),
  })
  .passthrough();

type BetConfigParsed = z.infer<typeof betConfigSchema>;

/** משלים/מקצר את רשימת האפשרויות למספר הכרטיסים — אפשרות חסרה = "בלי הימור". */
function normalizeBetConfig(config: BetConfigParsed | undefined, answerCount: number): BetConfigParsed {
  const base = config ?? { options: [], payout: 1, allowNegative: false };
  const options = base.options.slice(0, answerCount);
  while (options.length < answerCount) options.push({ kind: 'none' });
  return { ...base, options };
}

/**
 * ניקוד ברירת המחדל לשקופית מנוקדת שהגיעה בלי ערך ניקוד.
 *
 * מערכת יצירת המשחקים מציגה למחבר 7 כשלא נבחר ניקוד, ולכן 7 הוא הערך הנכון.
 * (בעבר המסלול המקוון נפל ל-7 והמסלול האופליין ל-3, ואותה שקופית הייתה שווה
 * ניקוד שונה לפי הדרך שבה הרצת את המשחק. תוקן אצלם ל-7 בשני המסלולים.)
 *
 * חל **רק על שקופיות מנוקדות**: בטקסט/מדיה/פונקציה ‎""‎ הוא כלל הריקון הרגיל
 * ומשמעותו "אין ניקוד", ושם הוא נשאר 0.
 */
const DEFAULT_SCORE_FOR_VOTABLE = 7;

export const slideSchema = z
  .preprocess((raw) => {
    // רשת ביטחון בלבד: בקבצים אמיתיים שקופית מנוקדת תמיד נושאת מספר. אם בכל
    // זאת יגיע ‎""‎, עדיף להסכים עם המסלול המקוון מאשר לשתוק ולנקד באפס.
    if (typeof raw !== 'object' || raw === null) return raw;
    const slide = raw as Record<string, unknown>;
    const question = slide['question'];
    if (typeof question !== 'object' || question === null) return raw;
    if ((question as Record<string, unknown>)['scoreForQue'] !== '') return raw;
    const type = slideTypeSchema.safeParse(slide['type']);
    if (!type.success || !VOTABLE_TYPES.has(type.data)) return raw;
    // הימור מצביע אבל אינו מנוקד — "" הוא כלל הריקון הרגיל, לא ניקוד חסר.
    if (type.data === 'bet') return raw;
    return {
      ...slide,
      question: { ...question, scoreForQue: DEFAULT_SCORE_FOR_VOTABLE },
    };
  }, z
  .object({
    id: z.number(),
    type: slideTypeSchema,
    question: z.object({
      que: z.string(),
      /**
       * האם נוסח השאלה הוא טקסט או **תמונה**. במצב 'image' מערכת יצירת המשחקים
       * שולחת ‎que: ""‎ ואת התמונה ב-`src`, והיא מוצגת במקום נוסח השאלה —
       * התשובות, הזמן והניקוד נשארים כרגיל. חסר = 'text', כמו כל הקבצים שנוצרו
       * עד עכשיו. סלחני בכוונה (z.string ולא enum): ערך לא מוכר נופל ל'טקסט'
       * בזמן ההצגה במקום לפסול את הקובץ כולו.
       */
      queMode: choice({ text: 'טקסט', image: 'תמונה' }, 'text'),
      scoreForQue: emptyableNumber(0),
      timeForQue: emptyableNumber(15),
      answers: z.array(answerSchema),
      src: z.string(),
      /**
       * «שאלה של…» (שאלות מהאורחים בבונה): שם האורח שכתב את השאלה. מוצג
       * כתווית מעל השאלה (askedBy.ts). חסר, או ערך שאינו מחרוזת = אין תווית.
       */
      askedBy: z.string().optional().catch(undefined),
    })
      /**
       * שדות שאיננו מכירים נשמרים ולא נמחקים. Zod מסנן כברירת מחדל מפתחות
       * לא ידועים, והעורך המקומי שומר את האובייקט ה*מפוענח* — כלומר כל שדה
       * שמערכת יצירת המשחקים תוסיף היה נמחק מהקובץ לצמיתות ברגע שמישהו יערוך
       * אותו כאן. עדיף לשמור נתון שאיננו מציגים מאשר להשמיד אותו.
       */
      .passthrough(),
    openMedia: mediaRef,
    endMedia: mediaRef,
    backgroundMedia: mediaRef,
    setting: slideSettingsSchema,
    // רק בשקופית "פונקציה"; אופציונלי כדי לא לפגוע בשאר סוגי השקופיות.
    function: functionConfigSchema.optional(),
    // רק בשקופית "הימור"; מנורמל בהמשך למספר הכרטיסים.
    bet: betConfigSchema.optional(),
    /**
     * קטעי הקריינות של השקופית (אופציונלי לגמרי). `catch` מוודא שאובייקט
     * פגום *לא* מפיל את השקופית ואת המשחק כולו — הוא פשוט נזרק, והשקופית
     * מתנהגת כאילו אין לה קריינות.
     */
    narration: slideNarrationSchema.optional().catch(undefined),
    /**
     * שאלת דאבל של הגרלת הווילה, ומסך ההכרזה שלפניה (אופציונליים לגמרי; ראו
     * INTEGRATION.md). כמו בקריינות, אובייקט פגום נזרק בלי להפיל את השקופית.
     */
    double: villaDoubleSchema.optional().catch(undefined),
    doubleIntro: villaDoubleIntroSchema.optional().catch(undefined),
  })
  // כמו ב-question: לא מוחקים שדות שאיננו מכירים.
  .passthrough()
  .superRefine((slide, ctx) => {
    if (VOTABLE_TYPES.has(slide.type)) {
      if (slide.question.answers.length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['question', 'answers'],
          message: `שקופית מסוג ${slide.type} חייבת לפחות 2 תשובות`,
        });
      }
      if (
        slide.type === 'trivia' &&
        !slide.setting.majorityDecides &&
        !slide.question.answers.some((a) => a.correct)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['question', 'answers'],
          message: 'שקופית trivia חייבת לפחות תשובה נכונה אחת (correct: true)',
        });
      }
    }
  })
  .transform((slide) => {
    // חוזה המערכת: ההצבעה מהטלפון/קליקר היא *מספר הכפתור*, כלומר מיקום התשובה
    // על המסך (1..N). כל השרשרת (ספירה, ניקוד, תצוגה) מצליבה לפי answer.id —
    // לכן מנרמלים כאן את ה-id למיקום התצוגה. בקבצים תקינים (id == מיקום) זה
    // no-op; קובץ עם מזהים לא-רציפים/מעורבבים מיושר, ודגלי correct נשארים
    // צמודים לתשובה שלהם.
    if (!VOTABLE_TYPES.has(slide.type)) return slide;
    let next = slide;
    if (!next.question.answers.every((a, i) => a.id === i + 1)) {
      next = {
        ...next,
        question: {
          ...next.question,
          answers: next.question.answers.map((a, i) => ({ ...a, id: i + 1 })),
        },
      };
    }
    // הימור: אפשרות לכל כרטיס, תמיד — כך התצוגה והניקוד לא בודקים גבולות.
    if (next.type === 'bet') {
      next = { ...next, bet: normalizeBetConfig(next.bet, next.question.answers.length) };
    }
    // "הרוב קובע": הנכונה נקבעת בזמן אמת — סימון שהגיע בקובץ אינו תקף.
    if (next.setting.majorityDecides && next.question.answers.some((a) => a.correct)) {
      next = {
        ...next,
        question: {
          ...next.question,
          answers: next.question.answers.map((a) => ({ ...a, correct: false })),
        },
      };
    }
    return next;
  }));

// ---------------------------------------------------------------------------
// הגדרות גלובליות (SPEC 3.4)
// ---------------------------------------------------------------------------

/**
 * מעברים אוטומטיים — ברירת מחדל למשחק (מגיע מה-JSON, ניתן לדריסה בהגדרות).
 * כל השדות אופציונליים עם ברירת מחדל, כדי שקבצים ישנים (בלי autoTransition)
 * ייטענו כרגיל.
 */
const autoTransitionSchema = z
  .object({
    showAnswersAfterQuestion: z.boolean().default(false),
    startTimerAfterLastAnswer: z.boolean().default(false),
    showCorrectAnswerAfterTimer: z.boolean().default(false),
    nextSlide: z
      .object({
        active: z.boolean().default(false),
        seconds: z.number().default(6),
      })
      .default({ active: false, seconds: 6 }),
    // מעבר אוטומטי של מדיה (חל על *כל* קבצי המדיה: openMedia לפני שאלה,
    // endMedia אחריה, ומסכי מדיה עצמאיים):
    //   image.active/seconds — תמונה עוברת אוטומטית אחרי X שניות.
    //   video.playToEnd — סרטון (אחסון רגיל + יוטיוב) מתנגן עד הסוף ואז עובר.
    // ברירת המחדל שומרת על ההתנהגות הקיימת (מעבר ידני) לקבצים בלי השדה.
    media: z
      .object({
        image: z
          .object({
            active: z.boolean().default(false),
            seconds: z.number().default(5),
          })
          .default({ active: false, seconds: 5 }),
        video: z
          .object({
            playToEnd: z.boolean().default(false),
          })
          .default({ playToEnd: false }),
      })
      .default({ image: { active: false, seconds: 5 }, video: { playToEnd: false } }),
  })
  .default({
    showAnswersAfterQuestion: false,
    startTimerAfterLastAnswer: false,
    showCorrectAnswerAfterTimer: false,
    nextSlide: { active: false, seconds: 6 },
    media: { image: { active: false, seconds: 5 }, video: { playToEnd: false } },
  });

export const globalSettingsSchema = z.object({
  titleThroughoutGame: z.string(),
  ansIsNumber: z.boolean(),
  /**
   * איך מוצג שם המצביע שמתעופף בצד המסך עם כל הצבעה: 'plain' — טקסט לבן עם צל
   * על הרקע (כפי שהיה תמיד); 'bubble' — בתוך בועת דיבור שמצביעה על האווטר.
   * חסר/לא מוכר = 'plain', כך שקבצים ישנים נראים בדיוק כמו קודם.
   */
  voterNameStyle: z
    .string()
    .optional()
    .default('plain')
    .transform((v) => (v === 'bubble' ? 'bubble' : 'plain'))
    .describe(
      `choice:${JSON.stringify({
        plain: 'טקסט על הרקע',
        bubble: 'בתוך בועת דיבור',
      })}`,
    ),
  /**
   * ערכת הנושא החזותית של המשחק (src/render/visualThemes.ts): משנה מראה בלבד —
   * צורה, מסגרת, גופן ותנועה — לא פריסה ולא צבעים. חסר/לא מוכר = 'classic', כך
   * שקבצים ישנים (וערכות שמנוע ישן עוד לא מכיר) נראים בדיוק כמו קודם.
   */
  visualTheme: z
    .unknown()
    .transform((v) => normalizeVisualTheme(v))
    .describe(
      `choice:${JSON.stringify(VISUAL_THEME_LABELS)}`,
    ),
  /**
   * סגנון מסך המנצחים בסוף המשחק (ובשקופית «מסך מנצחים» באמצע), כולו בקוד ובצבעי
   * המשחק (src/engine/winnersStyles.ts, src/render/winners/). חסר/לא מוכר = 'stage'
   * («הבמה»), כך שגם קובץ ישן מקבל את המסך החדש.
   */
  winnersStyle: z
    .unknown()
    .transform((v) => normalizeWinnersStyle(v))
    .describe(
      `choice:${JSON.stringify(WINNERS_STYLE_LABELS)}`,
    ),
  /**
   * תווית סוג השאלה בראש מסך השאלה: «📊 סקר · אין תשובה נכונה» מעל סקר, ו«🗳 הרוב
   * קובע את התשובה» מעל שקופית «הרוב קובע». רק `false` מסתיר אותן; חסר או כל ערך
   * אחר = מוצגות, כך שקבצים ישנים נראים בדיוק כמו קודם. תוויות ההימור והקבוצה
   * נשארות תמיד: הן אומרות למשתתפים מה על הכף ומי עונה.
   */
  showQuestionTypeLabel: z.preprocess((v) => v !== false, z.boolean()),
  /**
   * «כל מי שענה נכון»: אחרי חשיפת התשובה הנכונה, רווח נוסף פותח מסך עם השמות
   * של כל מי שצדק לפי סדר המהירות (ראו src/app/correctList.ts). רק `true` מדליק;
   * חסר או כל ערך אחר = כבוי, כך שקבצים ישנים מתנהגים בדיוק כמו קודם.
   */
  showAllCorrect: z.preprocess((v) => v === true, z.boolean()),
  /**
   * «פרס סודי למקום הראשון» (בקשת נסים 2026-12-02): טקסט שנחשף במסך המנצחים הסופי
   * רק אחרי שהמקום הראשון עולה לבמה (src/render/winners/WinnersScreen.tsx). חסר, ריק
   * או לא טקסט = בלי, כך שקבצים ישנים נראים בדיוק כמו קודם.
   */
  secretPrize: z.preprocess((v) => (typeof v === 'string' ? v.trim().slice(0, 120) : ''), z.string()),
  /**
   * «איך עונים»: הרווח הראשון בלובי פותח הדרכה מצוירת לקהל (איך מצטרפים ואיך
   * עונים, לפי מקור ההצבעות) לפני שהמשחק מתחיל; ראו src/app/joinGuide.ts. רק
   * `true` מדליק; חסר או כל ערך אחר = כבוי. מקש H בלובי פותח אותה בכל משחק.
   */
  showJoinGuide: z.preprocess((v) => v === true, z.boolean()),
  // שינוי הצבעה בזמן הטיימר לכל המשחק (ההצבעה האחרונה קובעת) — הגדרה גלובלית
  // שחלה על *כל* השקופיות. חסר/false = כבוי גלובלית, וכל שקופית נקבעת לפי
  // slide.setting.allowChangeVote שלה (התנהגות קודמת). true = כל המשחק מאפשר.
  allowChangeVote: z.boolean().optional().default(false),
  // כמה זוכים מוצגים במסך המנצחים הסופי (בסוף המשחק).
  multiWinners: z.number(),
  // פעם בכמה שאלות להציג אוטומטית את טבלת המובילים באמצע המשחק.
  // null / '' / חסר = מכובה; מספר = כל N שאלות.
  showWinnersListAfter: z
    .union([z.number(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (typeof v === 'number' ? v : null)),
  // כמה מובילים מוצגים בטבלת המובילים בכל הצגה (נפרד מ-multiWinners). ברירת
  // מחדל 5, כדי שקבצים ישנים בלי השדה ימשיכו לעבוד.
  winnersListCount: emptyableNumber(5).optional().default(5),
  mainColor: hexColor,
  secondaryColor: hexColor,
  gameMedia: mediaRef,
  logo: mediaRef,
  triviaMedia: mediaRef,
  winnersListMedia: mediaRef,
  /**
   * רקע מסך המנצחים הישן (וידאו או תמונה שהשמות הונחו מעליו). מסך המנצחים החדש
   * כולו בקוד ומתעלם ממנו, והוא לא נטען מראש. השדה נשאר בקובץ (ברירת מחדל
   * `{src:''}`) רק כדי שמנועים ישנים, שדורשים אותו, ימשיכו לפתוח קבצים שנשמרו כאן.
   */
  winnersMedia: mediaRef.default({ src: '' }),
  sound: z.object({
    playersConnectingMediaSound: soundRef,
    showQuestionMediaSound: soundRef,
    winnersMediaSound: soundRef,
    winnersListMediaSound: soundRef,
    genericMediaSound: soundRef,
    timerMediaSound: soundRef,
    inShowAnsMediaSound: soundRef,
  }),
  // סוג המשחק (clickers / phones) ומגבלת המשתתפים לפי הרישיון (number).
  // number ריק כ-"" מנורמל, ואם חסר — אין הגבלה (Infinity בפועל).
  limit: z.object({
    type: z.string(),
    number: emptyableNumber(Number.MAX_SAFE_INTEGER).optional(),
  }),
  // מעברים אוטומטיים — ברירת מחדל למשחק (ניתן לדריסה בהגדרות ולשמירה ב-localStorage)
  autoTransition: autoTransitionSchema,
  /**
   * קריינות אוטומטית — קיימת רק כשמערכת יצירת המשחקים שולחת אותה. `catch`
   * שומר על הכלל החשוב: אובייקט קריינות פגום נזרק בשקט ואינו פוסל את המשחק.
   */
  narration: narrationSettingSchema.optional().catch(undefined),
  /**
   * וידאו וקול של המנחה בחלון הצפייה (LIVE-VIEW.md) — תוספת בתשלום לרישיון
   * טלפונים. מערכת יצירת המשחקים שולחת `true` רק כשהרישיון הפעיל כולל אותה.
   * כאן זה קובע רק אם המנחה רואה את הכפתורים: השרת בודק את אותו שדה בעצמו
   * (server/live-video.mjs) לפני שהוא פותח שידור.
   */
  hostVideo: z.boolean().optional().catch(undefined),
  /**
   * «במה» (LIVE-VIEW.md): משתתפים מדליקים מצלמה בקישור הצפייה, והמנחה מעלה עד 9
   * מהם למסך של כולם. תוספת על וידאו המנחה; כמו `hostVideo`, מערכת יצירת
   * המשחקים שולחת `true` רק כשהרישיון כולל אותה, והשרת בודק את אותו שדה בעצמו
   * (server/live-stage.mjs).
   */
  hostVideoStage: z.boolean().optional().catch(undefined),
  /**
   * עד מתי החדר (`room`) של המשחק שייך לו: תוקף רישיון הטלפונים, ISO. מערכת
   * יצירת המשחקים שולחת אותו בחבילת אופליין רק כשהחדר בא מרישיון טלפונים או
   * «גם וגם». החדר חוזר למאגר דקות אחרי שהרישיון פג וניתן ללקוח הבא, ותוכנת
   * ההרצה אינה בודקת תוקף, ולכן אחרי התאריך הזה ריבוע הטלפונים נעלם
   * (phonesExpired ב-src/app/gameLicense.ts) והקליקרים נשארים. חסר או לא
   * תאריך = בלי הגבלה, כמו עד היום.
   */
  phonesUntil: z.string().optional().catch(undefined),
  /**
   * מספר החיוג להצטרפות למשחקי טלפונים, לתצוגה («1700-111-948»). מערכת יצירת
   * המשחקים שולחת אותו ב-JSON של משחק עם חדר, מתוך הגדרה אחת שם, כדי שהחלפת
   * הקו לא תחכה לגרסת מנוע. חסר או פגום = JOIN_DIAL_DISPLAY (joinDialDisplay
   * ב-src/app/urlParams.ts).
   */
  joinDial: z.string().optional().catch(undefined),
  /**
   * סוג המשחק. חסר/לא מוכר = 'classic' — המשחק הרגיל, בדיוק כפי שהיה. סוגים
   * נוספים מוסיפים שכבת חוויה מעל אותו מנוע שאלות (ראו gameTypeSettings).
   */
  gameType: z
    .string()
    .optional()
    .default('classic')
    .transform((v): 'classic' | 'snakes_ladders_team' | 'elimination' | 'conquest_team' =>
      v === 'snakes_ladders_team' || v === 'elimination' || v === 'conquest_team' ? v : 'classic',
    )
    // המטא-דאטה נשמרת גם אחרי ה-transform, כדי שהעורך יציג בורר בעברית ולא
    // תיבת טקסט עם הערך האנגלי הגולמי (ראו parseChoice ב-schemaForm.ts).
    .describe(
      `choice:${JSON.stringify({
        classic: 'משחק קלאסי',
        snakes_ladders_team: 'סולמות וחבלים קבוצתי',
        elimination: 'הדחה: האחרון שנשאר מנצח',
        conquest_team: 'כיבוש שטחים קבוצתי',
      })}`,
    ),
  /** הגדרות ייעודיות לסוג המשחק. כולן אופציונליות עם ברירות מחדל שמישות. */
  gameTypeSettings: z
    .object({
      snakesLadders: z
        .object({
          /**
           * איך נקבעת ההתקדמות בלוח:
           *   'dice'    — הקבוצה עם אחוז ההצלחה הגבוה ביותר "מטילה קובייה".
           *   'percent' — כל קבוצה מתקדמת לפי אחוז ההצלחה שלה.
           */
          progression: z
            .string()
            .optional()
            .default('percent')
            .transform((v) => (v === 'dice' ? 'dice' : 'percent'))
            .describe(
              `choice:${JSON.stringify({
                percent: 'לפי אחוז ההצלחה של כל קבוצה',
                dice: 'הטלת קובייה לקבוצה המובילה',
              })}`,
            ),
          /**
           * שמות הקבוצות שהבונה הגדיר למרוץ («שמות הקבוצות» בעורך), לפי הסדר:
           * הקבוצה הראשונה היא מספר 1 במסך ההתחברות לקבוצות. כך משחק טלפונים
           * בלי רשימת משתתפים מראש עדיין מקבל קבוצות, והמשתתפים מצטרפים אליהן
           * בהקשה. חסר/פגום = []; קבוצות שמגיעות מהמשתתפים (groupName) נוספות
           * אחריהן. ריקות וכפולות נזרקות, עד 9 (מספר אחד בשלט).
           */
          teams: z
            .array(z.unknown())
            .optional()
            .catch(undefined)
            .transform((v) => {
              const out: string[] = [];
              for (const t of v ?? []) {
                if (typeof t !== 'string') continue;
                const name = t.trim().slice(0, 40);
                if (name !== '' && !out.includes(name)) out.push(name);
              }
              return out.slice(0, 9);
            }),
        })
        .optional()
        .default({ progression: 'percent', teams: [] }),
      /**
       * «הדחה» (gameType: elimination, src/app/elimination.ts): מי שצובר `strikes`
       * טעויות יוצא מהמשחק (גם מי שלא ענה נחשב טעות), והאחרון שנשאר מנצח. 1–5,
       * חסר/פגום = 2. מערכת יצירת המשחקים שולחת את האובייקט רק במשחק הדחה.
       */
      elimination: z
        .object({
          strikes: z
            .union([z.number(), z.literal(''), z.null()])
            .optional()
            .catch(undefined)
            .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(5, Math.max(1, Math.round(v))) : 2)),
        })
        .optional()
        .default({ strikes: 2 }),
      /**
       * «כיבוש שטחים קבוצתי» (gameType: conquest_team, src/app/conquest.ts): הקבוצות
       * כובשות משבצות במפה אחרי כל שאלה מנוקדת, ומנצחת מי שמחזיקה הכי הרבה שטח.
       *   board  — 24 (6×4) או 36 (6×6) משבצות; חסר/פגום = 24.
       *   attack — 'best' (רק הקבוצה המובילה בשאלה כובשת) או 'above_average'
       *            (כל קבוצה שעברה את הממוצע); חסר/פגום = 'best'.
       *   bigWin — כמה משבצות כובשת קבוצה שענתה 80% ומעלה, 1–3; חסר/פגום = 2.
       *   teams  — שמות הקבוצות, כמו ב-snakesLadders.teams (עד 9).
       * מערכת יצירת המשחקים שולחת את האובייקט רק במשחק מהסוג הזה.
       */
      conquest: z
        .object({
          board: z
            .union([z.number(), z.string(), z.null()])
            .optional()
            .catch(undefined)
            .transform((v): 24 | 36 => (v === 36 || v === '36' ? 36 : 24)),
          attack: z
            .string()
            .optional()
            .catch(undefined)
            .transform((v): 'best' | 'above_average' => (v === 'above_average' ? 'above_average' : 'best'))
            .describe(
              `choice:${JSON.stringify({
                best: 'רק הקבוצה שענתה הכי טוב',
                above_average: 'כל קבוצה שעברה את הממוצע',
              })}`,
            ),
          bigWin: z
            .union([z.number(), z.literal(''), z.null()])
            .optional()
            .catch(undefined)
            .transform((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(3, Math.max(1, Math.round(v))) : 2)),
          teams: z
            .array(z.unknown())
            .optional()
            .catch(undefined)
            .transform((v) => {
              const out: string[] = [];
              for (const t of v ?? []) {
                if (typeof t !== 'string') continue;
                const name = t.trim().slice(0, 40);
                if (name !== '' && !out.includes(name)) out.push(name);
              }
              return out.slice(0, 9);
            }),
        })
        .optional()
        .default({ board: 24, attack: 'best', bigWin: 2, teams: [] }),
    })
    .optional()
    .default({
      snakesLadders: { progression: 'percent', teams: [] },
      elimination: { strikes: 2 },
      conquest: { board: 24, attack: 'best', bigWin: 2, teams: [] },
    }),
});

export type AutoTransition = z.infer<typeof autoTransitionSchema>;

// ---------------------------------------------------------------------------
// Manifest נכסים — type לא אמין, נשמר כמו שהוא לתיעוד בלבד
// ---------------------------------------------------------------------------

export const assetEntrySchema = z.object({
  src: z.string(),
  progress: z.number(),
  name: z.string(),
  type: z.string(),
});

// ---------------------------------------------------------------------------
// שמות שממתינים לשלט (pendingUsers) — משתתפים שהועלו בבונה בלי מספר שלט
// ---------------------------------------------------------------------------

/**
 * משתתף מרשימת המשתתפים בבונה שאין לו עדיין מספר שלט. הוא אינו נכנס ל-`users`
 * (שם המפתח הוא המספר), אלא לתור "קליטת שלטים בלחיצה": השלט הבא שנלחץ יקבל
 * אותו. `id` הוא מזהה המשתתף בבונה ('' אם חסר).
 */
export interface PendingUser {
  id: string;
  name: string;
  groupName: string;
}

/**
 * נרמול `pendingUsers` — מערך, או מחרוזת JSON של מערך (כמו `users`). לעולם לא
 * נכשל: רשומה פגומה נזרקת, ושדה חסר או פגום הוא רשימה ריקה. שדה עליון שנכשל
 * היה מפיל את טעינת המשחק כולו, ושמות הם תוספת שאינה שווה את זה.
 */
export function normalizePendingUsers(raw: unknown): PendingUser[] {
  let value: unknown = raw;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return [];
    try {
      value = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  const out: PendingUser[] = [];
  for (const entry of value) {
    if (entry === null || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const name = typeof e.name === 'string' ? e.name.trim() : '';
    if (name === '') continue;
    const id = typeof e.id === 'string' || typeof e.id === 'number' ? String(e.id).trim() : '';
    const groupName = typeof e.groupName === 'string' ? e.groupName.trim() : '';
    out.push({ id, name, groupName });
  }
  return out;
}

// ---------------------------------------------------------------------------
// המבנה העליון (SPEC 3.1)
// ---------------------------------------------------------------------------

// קובץ משחק אונליין מכיל את כל השדות; קובץ אופליין (data.json ב-ZIP) דק
// יותר. לכן השדות שאינם מהותיים למנוע הם אופציונליים עם ברירת מחדל.
export const gameFileSchema = z.object({
  name: z.string(),
  id: z.string().optional().default(''),
  questions: z.array(slideSchema).min(1, 'קובץ משחק חייב לפחות שקופית אחת'),
  setting: globalSettingsSchema,
  assets: z.array(assetEntrySchema).optional().default([]),
  createdAt: z.string().optional().default(''),
  cloudinaryFolder: z.string().optional().default(''),
  credit: z.string().nullable().optional().default(null),
  users: z.string().optional().default('{}'),
  /** משתתפים בלי מספר שלט — ממתינים לשיוך בלחיצה (ראו normalizePendingUsers). */
  pendingUsers: z.unknown().optional().transform(normalizePendingUsers),
  // room (קוד החדר / קוד המשחק) יכול להגיע כמספר (למשל 2047) או כמחרוזת —
  // מנרמלים למחרוזת (או null) לשימוש כ-GAME_ID מול שרת ההצבעות.
  room: z
    .union([z.string(), z.number()])
    .nullable()
    .optional()
    .transform((value) => (value === null || value === undefined ? null : String(value))),
  baseUrl: z.string().optional().default(''),
  cloudinaryAbsolutePathImage: z.string().optional().default(''),
  cloudinaryAbsolutePathVideo: z.string().optional().default(''),
});

// ---------------------------------------------------------------------------
// טיפוסים מנורמלים (אחרי transform — כל השדות המספריים הם number)
// ---------------------------------------------------------------------------

export type Answer = z.infer<typeof answerSchema>;
export type NarrationSetting = z.infer<typeof narrationSettingSchema>;
export type SlideNarration = z.infer<typeof slideNarrationSchema>;
export type VillaDouble = z.infer<typeof villaDoubleSchema>;
export type VillaDoubleIntro = z.infer<typeof villaDoubleIntroSchema>;
export type VillaDoubleStats = z.infer<typeof villaDoubleStatsSchema>;
export type SlideSettings = z.infer<typeof slideSettingsSchema>;
export type SlideType = z.infer<typeof slideTypeSchema>;
export type Slide = z.infer<typeof slideSchema>;
export type GlobalSettings = z.infer<typeof globalSettingsSchema>;
export type AssetEntry = z.infer<typeof assetEntrySchema>;
export type GameFile = z.infer<typeof gameFileSchema>;

export function isVotableSlide(slide: Slide): boolean {
  return VOTABLE_TYPES.has(slide.type);
}

/** האם לשקופית יש ולו קטע קריינות אחד (שאלה / תשובה / תשובה נכונה). */
export function slideHasNarrationClips(slide: Slide): boolean {
  const n = slide.narration;
  if (!n) return false;
  return (
    (n.question !== null && n.question !== '') ||
    (n.correct !== null && n.correct !== '') ||
    n.answers.some((a) => a !== null && a !== '')
  );
}

/**
 * האם המשחק מגיע עם קריינות פעילה: אובייקט `setting.narration` קיים, דלוק, ויש
 * לו ולו קטע אחד לנגן (ביטוי מהבנק או קטע של שקופית). כל תשובה אחרת = המנוע
 * מתנהג בדיוק כמו קובץ בלי קריינות.
 */
export function hasNarration(game: GameFile): boolean {
  const narration = game.setting.narration;
  if (!narration || !narration.enabled) return false;
  if (Object.keys(narration.bank).length > 0) return true;
  return game.questions.some(slideHasNarrationClips);
}
