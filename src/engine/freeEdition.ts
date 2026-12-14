/**
 * המהדורה החינמית (src/edition.ts; בקשת נסים 2026-12-14): תוכנת אופליין לשלטים
 * בלבד, בלי הפונקציות המיוחדות, שאינה מתעדכנת מלבד תיקוני באגים ותפעול.
 *
 * מה כלול: טריוויה, סקר, בחירה מרובה, תשובה בתמונה, שקופיות טקסט ומדיה, מדיה
 * וצלילים, טבלת מובילים, מסך מנצחים, קבוצות, שמות לפי שלטים וקליטת שלטים
 * בלחיצה, והגדרות השקופית הבסיסיות (שינוי תשובה, הראשון שעונה, מעבר אוטומטי,
 * הפחתת ניקוד במדרגות, רקע לשקופית).
 *
 * מה רק במהדורה המלאה: טלפונים, קריינות, הימור, הגרלה, דו־קרב, קריאת API, הדחה,
 * כיבוש שטחים, סולמות וחבלים, ערכות נושא חוץ מ«קלאסי», סגנונות מסך מנצחים,
 * וידאו מנחה, «איך עונים», «כל מי שענה נכון», פרס סודי, «הרוב קובע», מונה
 * הצבעות חי, ניקוד יורד, תמונה מתבהרת, שיוך שאלה לקבוצה, חידון חילוץ, «שאלה
 * של…» ושאלות הדאבל.
 *
 * כאן שני דברים: הרשימות (מה העורך מציע), ו-`stripForFreeEdition`, שרץ על
 * הקובץ הגולמי לפני הסכימה (src/engine/loader.ts). כך גם משחק שהורד מהבונה עם
 * רישיון, ובו תכונות של המהדורה המלאה, נטען כמשחק פשוט: התכונות יורדות ממנו,
 * ושקופית שכולה תכונה כזו (הימור, הגרלה, דו־קרב) לא נכנסת.
 *
 * טהור (בלי React ובלי Electron) כדי שיהיה ניתן לבדיקה.
 */

/** סוגי השקופיות שהמהדורה החינמית מציעה ומריצה. */
export const FREE_SLIDE_TYPES: ReadonlySet<string> = new Set([
  'trivia',
  'survey',
  'ans_images',
  'media',
  'subject',
  'function',
]);

/**
 * פעולות שקופית «פעולת מערכת» שבמהדורה החינמית: מסך מנצחים / מובילים באמצע,
 * איפוס ניקוד, הסרת משתתפים והחזרתם. בלי `api` (שולחת נתונים לשרת), `draw`
 * ו-`duel`.
 */
export const FREE_FUNCTION_ACTIONS: ReadonlySet<string> = new Set([
  'screen',
  'score',
  'players',
  'restore_players',
]);

/** הגדרות המשחק (setting.*) שאינן מוצגות בעורך של המהדורה החינמית. */
export const FREE_HIDDEN_GAME_SETTINGS: ReadonlySet<string> = new Set([
  'gameType',
  'gameTypeSettings',
  'visualTheme',
  'winnersStyle',
  'showJoinGuide',
  'showAllCorrect',
  'secretPrize',
]);

/** הגדרות השקופית המתקדמות (חלון ⚙) שאינן במהדורה החינמית. */
export const FREE_HIDDEN_SLIDE_SETTINGS: ReadonlySet<string> = new Set([
  'majorityDecides',
  'groupRestriction',
  'liveVoteCounts',
  'descendingScore',
  'imageReveal',
]);

/** שדות של המשחק שיורדים במהדורה החינמית (setting.*). */
const DROPPED_GAME_SETTINGS = [
  'narration',
  'hostVideo',
  'hostVideoStage',
  'hostVideoLimit',
  'phonesUntil',
  'joinDial',
  'gameTypeSettings',
  'secretPrize',
  'showJoinGuide',
  'showAllCorrect',
] as const;

/** שדות של שקופית (setting.*) שיורדים. */
const DROPPED_SLIDE_SETTINGS = [
  'majorityDecides',
  'groupRestriction',
  'liveVoteCounts',
  'descendingScore',
  'imageReveal',
  'rescueQuiz',
] as const;

/** שמות-סוג חלופיים מהבונה (כמו ב-schema.ts), כדי לסנן לפי הסוג האמיתי. */
const TYPE_ALIASES: Record<string, string> = {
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

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function slideType(slide: Obj): string {
  const t = slide['type'];
  if (typeof t !== 'string') return '';
  return TYPE_ALIASES[t] ?? t;
}

/** האם שקופית נשארת במהדורה החינמית. */
export function keepsSlideInFreeEdition(slide: unknown): boolean {
  if (!isObj(slide)) return true; // הסכימה תטפל בשקופית פגומה כרגיל
  // שאלות הדאבל של הגרלת הווילה (ומסך ההכרזה שלהן) מגיעות רק מהבונה.
  if (slide['double'] !== undefined || slide['doubleIntro'] !== undefined) return false;
  const type = slideType(slide);
  if (type === '') return true;
  if (!FREE_SLIDE_TYPES.has(type)) return false;
  if (type === 'function') {
    const fn = slide['function'];
    const action = isObj(fn) && typeof fn['action'] === 'string' ? fn['action'] : 'api';
    return FREE_FUNCTION_ACTIONS.has(action);
  }
  return true;
}

function stripSlide(slide: unknown): unknown {
  if (!isObj(slide)) return slide;
  const next: Obj = { ...slide };
  delete next['narration'];
  if (isObj(next['question'])) {
    const question: Obj = { ...next['question'] };
    delete question['askedBy'];
    next['question'] = question;
  }
  if (isObj(next['setting'])) {
    const setting: Obj = { ...next['setting'] };
    // «הרוב קובע» בלי הדגל היה טריוויה בלי תשובה נכונה. במהדורה החינמית היא
    // נטענת כסקר: אותן תשובות, ההתפלגות מוצגת, ואף אחד לא מאבד ניקוד.
    // «תשובה בתמונה» נשארת כמו שהיא: בלי תשובה נכונה היא כבר מנוקדת כהשתתפות
    // (scoring.ts), וכסקר התמונות היו מוצגות ככתובות.
    if (setting['majorityDecides'] === true && slideType(next) === 'trivia') next['type'] = 'survey';
    for (const key of DROPPED_SLIDE_SETTINGS) delete setting[key];
    next['setting'] = setting;
  }
  if (isObj(next['function'])) {
    const fn: Obj = { ...next['function'] };
    delete fn['draw'];
    delete fn['duel'];
    delete fn['api'];
    next['function'] = fn;
  }
  return next;
}

/**
 * הקובץ הגולמי (אחרי JSON.parse, לפני הסכימה) כפי שהמהדורה החינמית מריצה אותו.
 * לא משנה את הקלט. ערך שאינו אובייקט חוזר כמו שהוא, והסכימה תדחה אותו כרגיל.
 */
export function stripForFreeEdition(data: unknown): unknown {
  if (!isObj(data)) return data;
  const next: Obj = { ...data };
  // החדר שייך לרישיון טלפונים; במהדורה החינמית אין טלפונים.
  delete next['room'];
  if (isObj(next['setting'])) {
    const setting: Obj = { ...next['setting'] };
    for (const key of DROPPED_GAME_SETTINGS) delete setting[key];
    setting['gameType'] = 'classic';
    setting['visualTheme'] = 'classic';
    setting['winnersStyle'] = 'stage';
    if (isObj(setting['limit'])) setting['limit'] = { ...setting['limit'], type: 'clickers' };
    next['setting'] = setting;
  }
  if (Array.isArray(next['questions'])) {
    next['questions'] = next['questions'].filter(keepsSlideInFreeEdition).map(stripSlide);
  }
  return next;
}
