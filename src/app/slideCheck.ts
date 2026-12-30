/**
 * «בדיקת המשחק» של העורך המקומי: מה חסר או שגוי בכל שקופית ובמשחק כולו.
 *
 * הסכמה (schema.ts) פוסלת רק מה שהמנוע לא יכול לנגן בכלל (שאלה עם פחות
 * משתי תשובות, טריוויה בלי תשובה נכונה). כל השאר עובר: שאלה בלי נוסח, תשובה
 * ריקה, שקופית מדיה בלי קובץ, זמן הצבעה 0 שסוגר את ההצבעה מיד, ותשובת תמונה
 * שהיא בכלל טקסט (המנוע מצייר ‎<img src="טקסט">‎ שבור). עד עכשיו הדברים האלה
 * התגלו רק מול הקהל. כאן הם נבדקים בזמן העריכה.
 *
 * שתי רמות:
 *   • error — מה שבטוח ייראה שבור או לא יעבוד במשחק.
 *   • warn  — כנראה טעות, אבל ייתכן שזה מכוון (ניקוד 0, טקסט ברירת מחדל).
 * הבדיקה לעולם אינה חוסמת שמירה: משחק חצי־גמור נשמר כמו שהוא.
 *
 * בלי React ובלי תלות בממשק, כדי שהבדיקות (tests/slideCheck.test.ts) ירוצו מהר.
 */

import {
  classifyMediaUrl,
  isVotableSlide,
  scoredLikeTrivia,
  type GameFile,
  type Slide,
} from '../engine/index.ts';
import { IS_FREE_EDITION } from '../edition.ts';
import { FREE_FUNCTION_ACTIONS } from '../engine/freeEdition.ts';

export type IssueLevel = 'error' | 'warn';

/**
 * איזה שדה בטופס הבעיה נוגעת אליו, כדי לסמן אותו. `ans:N` = התשובה ה-N
 * (מ-0). השאר: נוסח, תמונת השאלה, התשובות כרשימה, התשובה הנכונה, זמן, ניקוד,
 * הקובץ של שקופית מדיה, שאר המדיה של השקופית והגדרות הפעולה.
 */
export type IssueField =
  | 'que'
  | 'questionImage'
  | 'answers'
  | 'correct'
  | 'time'
  | 'score'
  | 'openMedia'
  | 'media'
  | 'function'
  | 'name'
  | `ans:${number}`;

/** תיקון בלחיצה אחת. */
export type IssueFix =
  /** שקופית מדיה: הקובץ נבחר בשדה ש«מדיה» לא מציגה — מעבירים אותו לקובץ שיוצג. */
  | 'srcToOpen'
  /** שקופית מדיה: סרטון שנבחר כרקע (מתנגן בלי קול) — מעבירים אותו לקובץ שיוצג. */
  | 'bgToOpen';

export interface SlideIssue {
  level: IssueLevel;
  field: IssueField;
  /** שדות נוספים שאותה בעיה מסמנת (למשל כמה תשובות ריקות בהודעה אחת). */
  also?: IssueField[];
  text: string;
  fix?: IssueFix;
}

export interface GameIssue extends SlideIssue {
  /** מיקום השקופית ברשימה (מ-0), או null לבעיה של המשחק כולו. */
  index: number | null;
}

export interface GameCheck {
  issues: GameIssue[];
  errors: number;
  warnings: number;
}

/** הטקסטים שהעורך מכניס לשקופית חדשה. מי שלא שינה אותם כנראה שכח. */
const NEW_QUESTION_TEXT = 'שאלה חדשה';
const PLACEHOLDER_ANSWER = /^תשובה \d+$/;

/** כתובת ולא טקסט חופשי: קישור, קובץ מקומי, או נתיב עם סיומת של מדיה. */
const URL_LIKE = /^(https?:|blob:|data:|trivia-media:|file:)/i;

/**
 * האם התשובה היא קובץ ולא טקסט חופשי. משמש גם את העורך, כדי לזהות תשובות
 * טקסט בשקופית «תשובה בתמונה» (למשל אחרי שינוי סוג משאלה רגילה).
 */
export function looksLikeMediaRef(value: string): boolean {
  return isUrlLike(value);
}

function isUrlLike(value: string): boolean {
  const text = value.trim();
  if (text === '') return false;
  if (URL_LIKE.test(text)) return true;
  return !/\s/.test(text) && classifyMediaUrl(text) !== 'unknown';
}

/** האם הקובץ יורד מהאינטרנט בזמן המשחק (ולכן לא יוצג בלי חיבור). */
function isOnline(value: string): boolean {
  const text = value.trim();
  return /^https?:/i.test(text) || classifyMediaUrl(text) === 'youtube';
}

/** סוג הקובץ לצורך הבדיקה: תמונה, סרטון, שמע, יוטיוב, או לא ידוע. */
function kindOf(value: string): ReturnType<typeof classifyMediaUrl> {
  const text = value.trim();
  if (/^data:image\//i.test(text)) return 'image';
  if (/^data:video\//i.test(text)) return 'video';
  if (/^data:audio\//i.test(text)) return 'audio';
  return classifyMediaUrl(text);
}

function answerName(slide: Slide, index: number): string {
  return slide.type === 'ans_images' ? `תמונה ${index + 1}` : `תשובה ${index + 1}`;
}

/** «1», «1 ו-2», «1, 2 ו-3» — מספרי התשובות (מ-0) כמו שכותבים אותם בעברית. */
function hebrewNumbers(indexes: readonly number[]): string {
  const nums = indexes.map((i) => String(i + 1));
  if (nums.length <= 1) return nums.join('');
  return `${nums.slice(0, -1).join(', ')} ו-${nums[nums.length - 1]}`;
}

/** הודעה אחת לכמה תשובות עם אותה בעיה, שמסמנת את כל השדות שלהן. */
function groupedAnswers(
  indexes: readonly number[],
  one: (index: number) => string,
  many: (list: string) => string,
): Pick<SlideIssue, 'field' | 'also' | 'text'> {
  const fields = indexes.map((i) => `ans:${i}` as const);
  return {
    field: fields[0]!,
    ...(fields.length > 1 ? { also: fields.slice(1) } : {}),
    text: indexes.length === 1 ? one(indexes[0]!) : many(hebrewNumbers(indexes)),
  };
}

function checkVotable(slide: Slide, out: SlideIssue[]): void {
  const q = slide.question;
  const answers = q.answers;

  // שקופית שעוד לא נכתב בה כלום: הודעה אחת, ולא רשימה של כל שדה ריק.
  const blank =
    slide.type !== 'bet' &&
    q.que.trim() === '' &&
    q.src.trim() === '' &&
    answers.every((a) => a.ans.trim() === '');
  if (blank) {
    out.push({
      level: 'error',
      field: 'que',
      text:
        slide.type === 'ans_images'
          ? 'השקופית עוד ריקה: כתבו את השאלה ובחרו תמונה לכל תשובה.'
          : 'השקופית עוד ריקה: כתבו את השאלה ואת התשובות.',
    });
    return;
  }

  // נוסח השאלה
  if (q.queMode === 'image') {
    if (q.src.trim() === '') {
      out.push({
        level: 'error',
        field: 'questionImage',
        text: 'נבחר «תמונה» כשאלה, אבל לא נבחרה תמונה.',
      });
    } else if (kindOf(q.src) !== 'image' && kindOf(q.src) !== 'unknown') {
      out.push({
        level: 'error',
        field: 'questionImage',
        text: 'הקובץ שנבחר כשאלה אינו תמונה. בשאלה מוצגת תמונה בלבד.',
      });
    }
  } else if (q.que.trim() === '') {
    out.push({ level: 'error', field: 'que', text: 'חסר נוסח השאלה.' });
  } else if (q.que.trim() === NEW_QUESTION_TEXT) {
    out.push({ level: 'warn', field: 'que', text: 'נוסח השאלה עדיין «שאלה חדשה».' });
  }

  // התשובות
  if (answers.length < 2) {
    out.push({ level: 'error', field: 'answers', text: 'צריך לפחות שתי תשובות.' });
  }
  const seen = new Map<string, number>();
  const empty = answers.flatMap((a, i) => (a.ans.trim() === '' ? [i] : []));
  if (empty.length > 0) {
    out.push({
      level: 'error',
      ...(slide.type === 'ans_images'
        ? groupedAnswers(
            empty,
            (i) => `לא נבחרה תמונה לתשובה ${i + 1}.`,
            (list) => `לא נבחרו תמונות לתשובות ${list}.`,
          )
        : groupedAnswers(
            empty,
            (i) => `${answerName(slide, i)} ריקה.`,
            (list) => `תשובות ${list} ריקות.`,
          )),
    });
  }
  answers.forEach((answer, i) => {
    const text = answer.ans.trim();
    const field = `ans:${i}` as const;
    if (text === '') return; // נאסף למעלה, בהודעה אחת
    if (slide.type === 'ans_images') {
      if (!isUrlLike(text)) {
        out.push({
          level: 'error',
          field,
          text: `${answerName(slide, i)} היא טקסט ולא תמונה. בחרו לה תמונה.`,
        });
      } else {
        const kind = kindOf(text);
        if (kind === 'video' || kind === 'audio' || kind === 'youtube') {
          out.push({
            level: 'error',
            field,
            text: `${answerName(slide, i)} אינה תמונה. כאן מוצגות תמונות בלבד.`,
          });
        }
      }
      return;
    }
    if (PLACEHOLDER_ANSWER.test(text)) {
      out.push({ level: 'warn', field, text: `${answerName(slide, i)} עדיין «${text}».` });
    }
    const key = text.toLocaleLowerCase();
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    else {
      out.push({
        level: 'warn',
        field,
        text: `${answerName(slide, i)} זהה ל${answerName(slide, first)}.`,
      });
    }
  });

  // התשובה הנכונה
  const majority = slide.setting.majorityDecides;
  const correct = answers.filter((a) => a.correct).length;
  if (slide.type === 'trivia' && !majority && answers.length >= 2) {
    if (correct === 0) {
      out.push({ level: 'error', field: 'correct', text: 'לא סומנה תשובה נכונה.' });
    } else if (correct === answers.length) {
      out.push({ level: 'warn', field: 'correct', text: 'כל התשובות מסומנות כנכונות.' });
    }
  }
  if (slide.type === 'ans_images' && !majority && answers.length >= 2) {
    if (correct === 0) {
      out.push({
        level: 'warn',
        field: 'correct',
        text: 'לא סומנה תמונה נכונה: כל מי שיענה יקבל ניקוד, כמו בסקר.',
      });
    } else if (correct === answers.length) {
      out.push({
        level: 'warn',
        field: 'correct',
        text: 'כל התמונות מסומנות כנכונות: כל מי שיענה יקבל ניקוד, כמו בסקר.',
      });
    }
  }

  // זמן וניקוד
  if (typeof q.timeForQue === 'number' && q.timeForQue <= 0) {
    out.push({
      level: 'error',
      field: 'time',
      text: 'זמן ההצבעה הוא 0: ההצבעה תיסגר מיד ואף אחד לא יספיק לענות.',
    });
  }
  const rescue = (slide.setting as Record<string, unknown>)['rescueQuiz'];
  const rescueOn =
    typeof rescue === 'object' &&
    rescue !== null &&
    (rescue as { active?: unknown }).active === true;
  if (
    scoredLikeTrivia(slide) &&
    !rescueOn &&
    !slide.setting.descendingScore.active &&
    typeof q.scoreForQue === 'number' &&
    q.scoreForQue <= 0
  ) {
    out.push({
      level: 'warn',
      field: 'score',
      text: 'הניקוד הוא 0: מי שיענה נכון לא יקבל נקודות.',
    });
  }

  // תמונה לצד השאלה: המנוע מציג אותה כתמונה בלבד
  if (q.queMode !== 'image' && q.src.trim() !== '') {
    const kind = kindOf(q.src);
    if (kind === 'video' || kind === 'audio' || kind === 'youtube') {
      out.push({
        level: 'warn',
        field: 'questionImage',
        text: 'ליד השאלה מוצגת תמונה בלבד, ולכן הסרטון או השיר שנבחרו לא יופיעו. סרטון בוחרים ב«לפני השאלה».',
      });
    }
  }
}

function checkMedia(slide: Slide, out: SlideIssue[]): void {
  if (slide.openMedia.src.trim() !== '') return;
  if (slide.question.src.trim() !== '') {
    out.push({
      level: 'error',
      field: 'openMedia',
      text: 'הקובץ שנבחר לא יוצג: בשקופית מדיה מוצג רק «הקובץ שיוצג במסך מלא».',
      fix: 'srcToOpen',
    });
    return;
  }
  const background = slide.backgroundMedia.src.trim();
  if (background === '') {
    out.push({ level: 'error', field: 'openMedia', text: 'לא נבחר קובץ להצגה.' });
    return;
  }
  const kind = kindOf(background);
  if (kind === 'video' || kind === 'youtube') {
    out.push({
      level: 'warn',
      field: 'openMedia',
      text: 'הסרטון נבחר כרקע, ולכן הוא יתנגן בלי קול. כדי לשמוע אותו בחרו אותו כקובץ שיוצג במסך מלא.',
      fix: 'bgToOpen',
    });
  }
}

function checkSubject(slide: Slide, out: SlideIssue[]): void {
  const q = slide.question;
  if (q.queMode === 'image') {
    if (q.src.trim() === '') {
      out.push({
        level: 'error',
        field: 'questionImage',
        text: 'נבחר «תמונה» לשקופית, אבל לא נבחרה תמונה.',
      });
    } else if (kindOf(q.src) !== 'image' && kindOf(q.src) !== 'unknown') {
      out.push({
        level: 'error',
        field: 'questionImage',
        text: 'הקובץ שנבחר אינו תמונה. כאן מוצגת תמונה בלבד.',
      });
    }
    return;
  }
  const side = kindOf(q.src);
  if (q.src.trim() !== '' && (side === 'video' || side === 'youtube')) {
    out.push({
      level: 'warn',
      field: 'questionImage',
      text: 'בשקופית כותרת מוצגים תמונה או שיר בלבד, ולכן הסרטון לא יופיע. סרטון בוחרים ב«לפני השקופית», או בשקופית מדיה.',
    });
  }
  const empty =
    q.que.trim() === '' &&
    q.src.trim() === '' &&
    slide.openMedia.src.trim() === '' &&
    slide.backgroundMedia.src.trim() === '';
  if (empty)
    out.push({ level: 'warn', field: 'que', text: 'השקופית ריקה: אין בה טקסט ואין תמונה.' });
}

function checkFunction(slide: Slide, out: SlideIssue[]): void {
  const fn = slide.function;
  if (fn === undefined) {
    out.push({ level: 'error', field: 'function', text: 'לא נבחרה פעולה לשקופית.' });
    return;
  }
  if (IS_FREE_EDITION && !(FREE_FUNCTION_ACTIONS as ReadonlySet<string>).has(fn.action)) {
    out.push({
      level: 'error',
      field: 'function',
      text: 'הפעולה שנבחרה אינה זמינה במהדורה החינמית.',
    });
    return;
  }
  if (fn.action === 'api' && (fn.api?.url ?? '').trim() === '') {
    out.push({ level: 'error', field: 'function', text: 'חסרה כתובת לשליחת הנתונים.' });
  }
}

/** כל קובצי המדיה של השקופית (בלי קריינות), לבדיקת «מהאינטרנט». */
function slideMedia(slide: Slide): string[] {
  const list = [
    slide.openMedia.src,
    slide.endMedia.src,
    slide.backgroundMedia.src,
    slide.question.src,
    slide.setting.slidBackgroundMedia.src,
  ];
  if (slide.type === 'ans_images') list.push(...slide.question.answers.map((a) => a.ans));
  return list;
}

/** הבעיות של שקופית אחת, לפי הסדר שבו השדות מופיעים בטופס. */
export function checkSlide(slide: Slide): SlideIssue[] {
  const out: SlideIssue[] = [];
  if (isVotableSlide(slide)) checkVotable(slide, out);
  else if (slide.type === 'media') checkMedia(slide, out);
  else if (slide.type === 'subject') checkSubject(slide, out);
  else if (slide.type === 'function') checkFunction(slide, out);

  if (slideMedia(slide).some((src) => src.trim() !== '' && isOnline(src))) {
    out.push({
      level: 'warn',
      field: 'media',
      text: 'יש בשקופית קובץ מהאינטרנט: הוא יוצג רק כשהמחשב מחובר לאינטרנט.',
    });
  }
  return out;
}

/** מספר הבעיות בכל רמה, לתגית ליד השקופית ברשימה. */
export function issueCounts(issues: readonly SlideIssue[]): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const issue of issues) {
    if (issue.level === 'error') errors += 1;
    else warnings += 1;
  }
  return { errors, warnings };
}

/** הבדיקה של המשחק כולו: הבעיות של כל שקופית, ומה שנוגע למשחק עצמו. */
export function checkGame(game: GameFile): GameCheck {
  const issues: GameIssue[] = [];
  if (game.name.trim() === '') {
    issues.push({ index: null, level: 'warn', field: 'name', text: 'למשחק אין שם.' });
  }
  if (!game.questions.some((slide) => isVotableSlide(slide))) {
    issues.push({
      index: null,
      level: 'warn',
      field: 'answers',
      text: 'אין במשחק אף שאלה שעונים עליה.',
    });
  }
  game.questions.forEach((slide, index) => {
    for (const issue of checkSlide(slide)) issues.push({ ...issue, index });
    if (slide.type === 'bet' && !hasDecidingQuestion(game.questions, index)) {
      issues.push({
        index,
        level: 'warn',
        field: 'function',
        text: 'אחרי ההימור אין שאלה עם תשובה נכונה שתכריע אותו.',
      });
    }
  });
  const counts = issueCounts(issues);
  return { issues, ...counts };
}

/** האם אחרי ההימור יש שאלה מנוקדת שמכריעה אותו (לפני הימור נוסף). */
function hasDecidingQuestion(slides: readonly Slide[], betIndex: number): boolean {
  for (let i = betIndex + 1; i < slides.length; i += 1) {
    const slide = slides[i];
    if (slide === undefined) break;
    if (slide.type === 'bet') return false;
    if (scoredLikeTrivia(slide)) return true;
  }
  return false;
}

/** החלת תיקון בלחיצה. מחזיר את השקופית כמו שהיא כשאין מה לתקן. */
export function fixSlide(slide: Slide, fix: IssueFix): Slide {
  if (
    fix === 'srcToOpen' &&
    slide.question.src.trim() !== '' &&
    slide.openMedia.src.trim() === ''
  ) {
    return {
      ...slide,
      openMedia: { ...slide.openMedia, src: slide.question.src },
      question: { ...slide.question, src: '', queMode: 'text' },
    };
  }
  if (
    fix === 'bgToOpen' &&
    slide.backgroundMedia.src.trim() !== '' &&
    slide.openMedia.src.trim() === ''
  ) {
    return {
      ...slide,
      openMedia: { ...slide.openMedia, src: slide.backgroundMedia.src },
      backgroundMedia: { ...slide.backgroundMedia, src: '' },
    };
  }
  return slide;
}

/** האם יש בעיה בשדה מסוים (לסימון השדה בטופס). */
export function fieldLevel(issues: readonly SlideIssue[], field: IssueField): IssueLevel | null {
  let level: IssueLevel | null = null;
  for (const issue of issues) {
    if (issue.field !== field && !(issue.also ?? []).includes(field)) continue;
    if (issue.level === 'error') return 'error';
    level = 'warn';
  }
  return level;
}
