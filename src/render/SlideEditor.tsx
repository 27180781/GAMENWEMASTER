/**
 * עריכת שקופיות. משמש בשני מקומות:
 *   • מסך המנחה — עריכה חיה תוך כדי משחק (SlideEditor: רשימה + טופס זה לצד זה).
 *   • עורך המשחק המקומי — הרשימה והטופס יושבים בעמודות נפרדות של מעטפת העורך,
 *     ולכן הם מיוצאים גם בנפרד (SlideList / SlideForm).
 *
 * מדיה: קישור (URL) עובד תמיד. "בחר מהמחשב" — באופליין שומר לדיסק (trivia-media://),
 * ובאונליין מטמיע תמונה קטנה כ-data URL (וידאו/קובץ גדול באונליין — רק קישור).
 */

import { useEffect, useState } from 'react';
import { questionLabel, type GameFile, type Slide } from '../engine/index.ts';
import {
  addAnswer,
  BET_KINDS,
  defaultBetConfig,
  addSlide,
  changeSlideType,
  PICKABLE_SLIDE_TYPES,
  pickableAction,
  duplicateSlide,
  functionFormNodes,
  moveSlide,
  normalizeFunctionSlide,
  removeAnswer,
  removeSlide,
  setCorrect,
  slideSubtitle,
  slideTypeInfo,
  updateSlide,
  VOTABLE_TYPES,
} from '../app/slideEdit.ts';
import { hasAdvancedSettings, isMultiCorrect, toggleCorrect } from '../app/slideAdvanced.ts';
import { SlideAdvanced } from './SlideAdvanced.tsx';
import { SchemaFields } from './SchemaFields.tsx';
import { describeObject } from '../app/schemaForm.ts';
import { functionConfigSchema } from '../engine/schema.ts';
import type { SlideType } from '../engine/index.ts';
import { askConfirm } from './ConfirmDialog.tsx';
import { MediaField, mediaDisplayName } from './MediaField.tsx';
import { useHeldWhilePressed } from './pressHold.ts';
import {
  checkSlide,
  fieldLevel,
  fixSlide,
  issueCounts,
  looksLikeMediaRef,
  type IssueField,
  type IssueFix,
  type SlideIssue,
} from '../app/slideCheck.ts';

export { MediaField } from './MediaField.tsx';

/** שדות ההגדרה של שקופית "פעולת מערכת" — נגזרים מהסכימה פעם אחת. */
const FUNCTION_FIELDS = describeObject(functionConfigSchema).map((n) =>
  n.key === 'action' && n.kind === 'enum'
    ? { ...n, options: n.options.filter((o) => pickableAction(String(o.value))) }
    : n,
);

interface SlideEditorProps {
  game: GameFile;
  currentSlideId: number;
  /**
   * שלב המשחק בתצוגה. בזמן הצבעה פעילה השקופית הנוכחית נעולה לעריכה: שינוי
   * תשובות באמצע ההצבעה היה מבלבל את ספירת הקולות של אותה שאלה (הקולות מוצלבים
   * לפי מיקום התשובה). שאר השקופיות פתוחות לעריכה כרגיל.
   */
  phase?: string;
  onChange: (game: GameFile) => void;
}

/**
 * שדה מספר עם מחוון. המחוון הוא קיצור דרך בלבד — תיבת המספר לצדו מקבלת כל
 * ערך, כולל מעבר לתקרת המחוון (התקרה נמתחת לפי הערך הקיים כדי לא "לגזוז" אותו).
 */
function NumberSlider({
  label,
  value,
  min,
  max,
  onSet,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onSet: (n: number) => void;
}) {
  const top = Math.max(max, value);
  return (
    <div className="se-slider">
      <label className="se-label">{label}</label>
      <div className="se-slider-row">
        <input
          className="se-range"
          type="range"
          min={min}
          max={top}
          value={value}
          onChange={(e) => onSet(Number(e.target.value))}
        />
        <input
          className="se-input se-num"
          type="number"
          dir="ltr"
          value={value}
          onChange={(e) => onSet(Number(e.target.value) || 0)}
        />
      </div>
    </div>
  );
}

/**
 * הגדרות שקופית "פעולת מערכת". הכול נגזר מ-functionConfigSchema, ולכן פעולה
 * או שדה שיתווספו לסכימה יופיעו כאן לבד. מוצג בורר הפעולה + הבלוק של הפעולה
 * הנבחרת בלבד (ראו functionFormNodes).
 */
function FunctionConfigFields({
  game,
  index,
  slide,
  onChange,
}: {
  game: GameFile;
  index: number;
  slide: Slide;
  onChange: (game: GameFile) => void;
}) {
  const base = ['questions', String(index), 'function'];
  const action = slide.function?.action ?? '';
  const { top, section } = functionFormNodes(FUNCTION_FIELDS, action);
  // בחירת פעולה אחרת מביאה איתה מיד את שדות ברירת המחדל שלה
  const change = (next: GameFile) => onChange(normalizeFunctionSlide(next, index));
  return (
    <div className="se-function">
      <SchemaFields nodes={top} value={game} onChange={change} path={base} />
      {section !== null && section.kind === 'object' && (
        <SchemaFields
          nodes={section.children}
          value={game}
          onChange={change}
          path={[...base, section.key]}
        />
      )}
    </div>
  );
}

/**
 * הגדרות שקופית ההימור: לכל כרטיס — סוג האפשרות (בלי / אחוז / סכום קבוע / הכול),
 * הערך, ומכפיל זכייה פרטי; ולמטה מכפיל כללי ו"אפשר ניקוד שלילי". הכיתוב על
 * הכרטיס הוא התשובה עצמה (נערך ברשימת התשובות).
 */
function BetConfigFields({ slide, patch }: { slide: Slide; patch: (updater: (s: Slide) => Slide) => void }) {
  const cfg = slide.bet ?? defaultBetConfig(slide.question.answers.length);
  const setConfig = (next: Partial<typeof cfg>) => patch((s) => ({ ...s, bet: { ...(s.bet ?? cfg), ...next } }));
  const setOption = (i: number, part: Record<string, unknown>) =>
    patch((s) => {
      const base = s.bet ?? cfg;
      const options = base.options.map((o, j) => (j === i ? { ...o, ...part } : o));
      return { ...s, bet: { ...base, options } };
    });
  return (
    <div className="se-bet">
      <label className="se-label">אפשרויות ההימור (לפי סדר הכרטיסים)</label>
      {slide.question.answers.map((a, i) => {
        const o = cfg.options[i] ?? { kind: 'none' };
        const needsValue = o.kind === 'percent' || o.kind === 'fixed';
        return (
          <div className="se-bet-row" key={`${slide.id}-bet-${i}`}>
            <span className="se-bet-num">{i + 1}</span>
            <span className="se-bet-ans" title={a.ans}>
              {a.ans}
            </span>
            <select
              className="se-input se-bet-kind"
              value={o.kind}
              onChange={(e) => {
                const kind = e.target.value;
                setOption(i, {
                  kind,
                  ...(kind === 'percent' ? { value: o.value && o.value <= 100 ? o.value : 50 } : {}),
                  ...(kind === 'fixed' ? { value: o.value && o.value > 0 ? o.value : 100 } : {}),
                });
              }}
            >
              {BET_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
            {needsValue && (
              <input
                className="se-input se-bet-val"
                type="number"
                min={1}
                max={o.kind === 'percent' ? 100 : 100000}
                title={o.kind === 'percent' ? 'אחוז מהניקוד' : 'נקודות'}
                value={o.value ?? 0}
                onChange={(e) => setOption(i, { value: Number(e.target.value) || 0 })}
              />
            )}
            {o.kind !== 'none' && (
              <input
                className="se-input se-bet-val"
                type="number"
                min={0.5}
                step={0.5}
                title="מכפיל זכייה לאפשרות זו (ריק = הכללי)"
                placeholder={`×${cfg.payout}`}
                value={o.payout ?? ''}
                onChange={(e) => setOption(i, { payout: e.target.value === '' ? undefined : Number(e.target.value) || 1 })}
              />
            )}
          </div>
        );
      })}
      <div className="se-bet-row">
        <span className="se-bet-ans">מכפיל זכייה כללי (1 = כפול או כלום)</span>
        <input
          className="se-input se-bet-val"
          type="number"
          min={0.5}
          step={0.5}
          value={cfg.payout}
          onChange={(e) => setConfig({ payout: Number(e.target.value) > 0 ? Number(e.target.value) : 1 })}
        />
        <label className="se-bet-ans">
          <input
            type="checkbox"
            checked={cfg.allowNegative}
            onChange={(e) => setConfig({ allowNegative: e.target.checked })}
          />{' '}
          אפשר ניקוד שלילי
        </label>
      </div>
      <p className="se-type-note">
        ההימור חל על השאלה המנוקדת הבאה: מי שעונה עליה נכון מקבל את ההימור כפול המכפיל, מי
        שטועה או לא עונה מאבד אותו. גובה ההימור נקבע מהניקוד ברגע סגירת ההימור.
      </p>
    </div>
  );
}

interface SlideListProps {
  game: GameFile;
  selected: number;
  currentSlideId: number;
  phase?: string;
  onSelect: (index: number) => void;
  onChange: (game: GameFile) => void;
  /** סינון לפי חיפוש (ריק = הכול). מסונן בתצוגה בלבד — הקובץ לא נוגע. */
  filter?: string;
  /** כפתור "הוסף" מעל הרשימה. בעורך המקומי ההוספה נעשית מסרגל הסוגים. */
  showAdd?: boolean;
  /** סימון ליד כל שקופית שחסר בה משהו (slideCheck.ts). בעורך המקומי. */
  showChecks?: boolean;
}

/**
 * הכותרת של שקופית ברשימה: הנוסח, ובשקופית בלי נוסח משהו שמזהה אותה (שם
 * הקובץ של שקופית מדיה, הפעולה של שקופית פעולה), במקום «(ללא כותרת)».
 */
function listTitle(slide: Slide): { text: string; empty: boolean } {
  const label = questionLabel(slide.question, '');
  if (label.trim() !== '') return { text: label, empty: false };
  if (slide.type === 'media') {
    const src = [slide.openMedia.src, slide.backgroundMedia.src, slide.question.src].find((x) => x.trim() !== '');
    return src === undefined
      ? { text: 'עוד אין קובץ', empty: true }
      : { text: mediaDisplayName(src), empty: false };
  }
  if (slide.type === 'function') return { text: slideSubtitle(slide), empty: false };
  return { text: VOTABLE_TYPES.has(slide.type) ? 'עוד אין שאלה' : 'עוד אין טקסט', empty: true };
}

/** רשימת השקופיות — כרטיס לכל שקופית, עם פעולות סדר/שכפול/מחיקה. */
export function SlideList({
  game,
  selected,
  currentSlideId,
  phase,
  onSelect,
  onChange,
  filter = '',
  showAdd = true,
  showChecks = false,
}: SlideListProps) {
  /** מחיקה/סדר של השקופית שבהצבעה חסומים — כדי לא לשבש ספירת קולות. */
  const lockedAt = (i: number) => phase === 'voting' && game.questions[i]?.id === currentSlideId;
  const needle = filter.trim().toLowerCase();
  const shown = game.questions
    .map((q, i) => ({ q, i }))
    .filter(
      ({ q }) =>
        needle === '' ||
        `${listTitle(q).text} ${slideSubtitle(q)}`.toLowerCase().includes(needle),
    );

  return (
    <div className="se-list-col">
      {showAdd && (
        <div className="se-list-head">
          <h2 className="hc-section-title">שקופיות ({game.questions.length})</h2>
          <button
            className="se-add"
            onClick={() => onChange(addSlide(game, game.questions.length - 1))}
          >
            ➕ הוסף
          </button>
        </div>
      )}
      {shown.length === 0 ? (
        <p className="se-list-empty">
          {needle === '' ? 'אין עדיין שקופיות.' : 'לא נמצאו שקופיות מתאימות.'}
        </p>
      ) : (
        <ol className="se-list">
          {shown.map(({ q, i }) => {
            const info = slideTypeInfo(q.type);
            const issues = showChecks ? checkSlide(q) : [];
            const counts = issueCounts(issues);
            const flag = counts.errors > 0 ? 'error' : counts.warnings > 0 ? 'warn' : null;
            const title = listTitle(q);
            const subtitle =
              q.type === 'function' && title.text === slideSubtitle(q) ? info.label : slideSubtitle(q);
            return (
              <li key={q.id} className={`se-item${i === selected ? ' se-item--sel' : ''}`}>
                <button className="se-item-main" onClick={() => onSelect(i)}>
                  <span className="se-item-icon" title={info.label}>
                    {info.icon}
                  </span>
                  <span className="se-item-num">{i + 1}</span>
                  <span className="se-item-txt">
                    <span className={title.empty ? 'se-item-que se-item-que--empty' : 'se-item-que'}>
                      {title.text}
                    </span>
                    <span className="se-item-sub">{subtitle}</span>
                  </span>
                  {flag !== null && (
                    <span
                      className={`se-item-flag se-item-flag--${flag}`}
                      title={issues.map((x) => x.text).join('\n')}
                      aria-label={flag === 'error' ? 'חסרים פרטים בשקופית' : 'כדאי לבדוק את השקופית'}
                    >
                      {flag === 'error' ? counts.errors : '!'}
                    </span>
                  )}
                  {q.id === currentSlideId && <span className="se-item-now">עכשיו</span>}
                </button>
                <div className="se-item-ops">
                  <button
                    title={lockedAt(i) ? 'נעול — השקופית בהצבעה' : 'למעלה'}
                    disabled={lockedAt(i)}
                    onClick={() => onChange(moveSlide(game, i, -1))}
                  >
                    ⬆
                  </button>
                  <button
                    title={lockedAt(i) ? 'נעול — השקופית בהצבעה' : 'למטה'}
                    disabled={lockedAt(i)}
                    onClick={() => onChange(moveSlide(game, i, 1))}
                  >
                    ⬇
                  </button>
                  <button title="שכפול" onClick={() => onChange(duplicateSlide(game, i))}>
                    ⧉
                  </button>
                  <button
                    title={lockedAt(i) ? 'נעול — השקופית בהצבעה' : 'מחיקה'}
                    className="se-del"
                    disabled={game.questions.length <= 1 || lockedAt(i)}
                    onClick={() => {
                      void askConfirm('למחוק את השקופית?', { confirmLabel: 'מחיקה', danger: true }).then(
                        (ok) => {
                          if (ok) onChange(removeSlide(game, i));
                        },
                      );
                    }}
                  >
                    🗑
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

interface SlideFormProps {
  game: GameFile;
  selected: number;
  currentSlideId: number;
  phase?: string;
  onChange: (game: GameFile) => void;
  /** תוכן נוסף בתחתית הטופס. */
  footer?: React.ReactNode;
  /**
   * כפתור ⚙ "הגדרות שקופית מתקדמות" ליד נוסח השאלה. פעיל בעורך המקומי בלבד —
   * במסך המנחה, באמצע משחק, אין טעם לפתוח חלון הגדרות.
   */
  showAdvanced?: boolean;
  /**
   * בדיקת השקופית (slideCheck.ts): מה עוד חסר, סימון השדות ותיקון בלחיצה.
   * בעורך המקומי. במסך המנחה, באמצע משחק, היא רק הייתה מרעישה.
   */
  showChecks?: boolean;
}

/** בלי בדיקה: אותו מערך ריק בכל פעם. */
const NO_ISSUES: SlideIssue[] = [];

/** הכיתוב של כפתור התיקון לכל בעיה שיש לה תיקון בלחיצה. */
const FIX_LABEL: Record<IssueFix, string> = {
  srcToOpen: 'להעביר לקובץ שיוצג',
  bgToOpen: 'להציג עם קול',
};

/** «מה עוד חסר בשקופית»: רשימת הבעיות של השקופית, או «מוכנה». */
function SlideChecks({ issues, onFix }: { issues: SlideIssue[]; onFix: (fix: IssueFix) => void }) {
  if (issues.length === 0) {
    return (
      <p className="se-check se-check--ok" role="status">
        ✓ השקופית מוכנה למשחק
      </p>
    );
  }
  const errors = issues.some((i) => i.level === 'error');
  return (
    <div className={`se-check se-check--${errors ? 'error' : 'warn'}`} role="status">
      <b className="se-check-title">{errors ? 'מה עוד חסר בשקופית' : 'כדאי לבדוק'}</b>
      <ul className="se-check-list">
        {issues.map((issue, i) => (
          <li key={`${issue.field}-${i}`} className={`se-check-item se-check-item--${issue.level}`}>
            <span className="se-check-icon" aria-hidden="true">
              {issue.level === 'error' ? '⛔' : '⚠️'}
            </span>
            <span className="se-check-text">{issue.text}</span>
            {issue.fix !== undefined && (
              <button type="button" className="se-check-fix" onClick={() => onFix(issue.fix!)}>
                {FIX_LABEL[issue.fix]}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** תווית, הסבר ורמז לשדה הנוסח, לפי סוג השקופית. */
function queTexts(slide: Slide): { label: string; hint?: string; placeholder: string } {
  if (slide.type === 'subject') {
    return { label: 'הטקסט על המסך', placeholder: 'למשל: ברוכים הבאים! · סבב שני: תנ״ך' };
  }
  if (slide.type === 'media') {
    return {
      label: 'שם השקופית',
      hint: 'לא מוצג במשחק. עוזר למצוא את השקופית ברשימה.',
      placeholder: 'למשל: סרטון פתיחה',
    };
  }
  if (slide.type === 'function') {
    return {
      label: 'שם השקופית',
      hint: 'לא מוצג במשחק. עוזר למצוא את השקופית ברשימה.',
      placeholder: 'למשל: טבלת מובילים אחרי הסבב הראשון',
    };
  }
  if (slide.type === 'bet') return { label: 'הכיתוב מעל הכרטיסים', placeholder: 'על כמה מהנקודות שלכם אתם מהמרים?' };
  return { label: 'השאלה', placeholder: 'כתבו כאן את השאלה' };
}

/** הכותרת מעל רשימת התשובות, לפי הסוג ולפי מה שמסומן. */
function answersLabel(slide: Slide, multiCorrect: boolean): string {
  const majority = slide.setting.majorityDecides;
  if (slide.type === 'survey') return 'תשובות · בסקר אין תשובה נכונה';
  if (slide.type === 'bet') return 'הכיתובים על הכרטיסים';
  if (slide.type === 'ans_images') {
    return majority ? 'תמונות התשובה · הרוב קובע' : 'תמונות התשובה · סמנו את התמונה הנכונה';
  }
  if (majority) return 'תשובות · הרוב קובע את התשובה הנכונה';
  return multiCorrect ? 'תשובות · סמנו את כל התשובות הנכונות' : 'תשובות · סמנו את התשובה הנכונה';
}

/** החלפת התשובה ה-N בטקסט או בקובץ. */
function setAnswer(slide: Slide, index: number, ans: string): Slide {
  return {
    ...slide,
    question: {
      ...slide.question,
      answers: slide.question.answers.map((x, i) => (i === index ? { ...x, ans } : x)),
    },
  };
}

/**
 * סימון תמונה כנכונה בשקופית «תשובה בתמונה». בלי האילוצים של טריוויה: אפשר
 * לסמן אחת, כמה, או אף אחת (אז היא מנוקדת כמו סקר, ראו scoredLikeTrivia).
 */
function toggleImageCorrect(slide: Slide, index: number): Slide {
  return {
    ...slide,
    question: {
      ...slide.question,
      answers: slide.question.answers.map((x, i) => (i === index ? { ...x, correct: !x.correct } : x)),
    },
  };
}

/** טופס עריכת השקופית הנבחרת. */
export function SlideForm({
  game,
  selected,
  currentSlideId,
  phase,
  onChange,
  footer,
  showAdvanced = false,
  showChecks = false,
}: SlideFormProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  /**
   * "מספר תשובות נכונות" שהודלק זה עתה. הקובץ עצמו מעיד על המצב רק כשכבר יש
   * *שתי* תשובות נכונות — ולכן בלי הדגל הזה הדלקת המתג לא הייתה משנה כלום,
   * והמשתמש לא היה מקבל את תיבות הסימון שנועדו לאפשר לו לסמן את השנייה.
   */
  const [multiOn, setMultiOn] = useState(false);
  /**
   * «סרטון או תמונה לפני השאלה…» פתוח או סגור, לפי מה שהמשתמש בחר בשקופית
   * הזו. בלי בחירה הוא פתוח כשיש בו קובץ — ולא נסגר מתחת ליד כשמסירים אותו.
   */
  const [moreChoice, setMoreChoice] = useState<{ id: number; open: boolean } | null>(null);
  const slide: Slide | undefined = game.questions[selected];
  const votable = slide ? VOTABLE_TYPES.has(slide.type) : false;
  /** השקופית שמוצגת כרגע בהצבעה פעילה — נעולה לעריכה עד סיום ההצבעה. */
  const locked = phase === 'voting' && slide !== undefined && slide.id === currentSlideId;
  const patch = (updater: (s: Slide) => Slide) => {
    if (locked) return;
    onChange(updateSlide(game, selected, updater));
  };
  // הרשימה «מה עוד חסר» יושבת מעל התשובות. בזמן לחיצה היא לא משתנה, כדי
  // שהשמירה של השדה שיוצאים ממנו לא תזיז את הכפתור שמתחת לעכבר (pressHold.ts).
  const issues = useHeldWhilePressed(slide !== undefined && showChecks ? checkSlide(slide) : NO_ISSUES, slide?.id);

  if (slide === undefined) {
    return (
      <div className="se-form-col">
        <p className="se-empty">בחרו שקופית לעריכה, או הוסיפו חדשה מסרגל הסוגים.</p>
      </div>
    );
  }

  const info = slideTypeInfo(slide.type);
  const multiCorrect = multiOn || isMultiCorrect(slide);
  const level = (field: IssueField) => (showChecks ? fieldLevel(issues, field) : null);
  /** שם המחלקה של שדה, עם סימון כשנמצאה בו בעיה. */
  const marked = (base: string, field: IssueField) => {
    const l = level(field);
    return l === null ? base : `${base} se-input--${l}`;
  };

  const isMedia = slide.type === 'media';
  const isSubject = slide.type === 'subject';
  const isFunction = slide.type === 'function';
  // «טקסט / תמונה» רק היכן שהמנוע מציג שאלת תמונה: שאלה מצביעה (לא הימור) וכותרת.
  // שקופית שכבר שמורה במצב תמונה מקבלת את הבורר בכל מקרה, כדי שאפשר יהיה לחזור.
  const modeToggle =
    (votable && slide.type !== 'bet') || isSubject || slide.question.queMode === 'image';
  // מה שנשמר בקובץ, לא מה שמוצג בפועל: בעורך רוצים לראות "תמונה" גם לפני
  // שנבחרה תמונה — אחרת הלחיצה על הכפתור לא הייתה מראה כלום.
  const queMode = modeToggle && slide.question.queMode === 'image' ? 'image' : 'text';
  const que = queTexts(slide);
  const majority = slide.setting.majorityDecides;
  const hasOldAnswers = slide.question.answers.some((a) => a.ans.trim() !== '');
  const hasMoreMedia = slide.openMedia.src !== '' || (votable && slide.endMedia.src !== '');
  const moreOpen = moreChoice !== null && moreChoice.id === slide.id ? moreChoice.open : hasMoreMedia;

  /** הקובץ של שקופית מדיה: מוצג במסך מלא כשהשקופית נפתחת. */
  const mediaMain = isMedia && (
    <div className="se-media-main">
      <MediaField
        label="הקובץ שיוצג במסך מלא"
        value={slide.openMedia.src}
        onSet={(url) => patch((s) => ({ ...s, openMedia: { ...s.openMedia, src: url } }))}
        hint="תמונה, סרטון או שיר. סרטון מתנגן עם קול, ולחיצה על רווח מדלגת עליו."
        level={level('openMedia')}
      />
      <MediaField
        label="רקע אחרי שהקובץ נגמר"
        optional
        accept="visual"
        value={slide.backgroundMedia.src}
        onSet={(url) => patch((s) => ({ ...s, backgroundMedia: { ...s.backgroundMedia, src: url } }))}
        hint="נשאר על המסך עד הלחיצה הבאה, שעוברת לשקופית הבאה. בלי רקע המסך נשאר ריק."
      />
    </div>
  );

  const queField = (
    <>
      <div className="se-que-head">
        <label className="se-label">{que.label}</label>
        {showAdvanced && hasAdvancedSettings(slide.type) && (
          <button
            type="button"
            className="se-adv-btn"
            title="הגדרות שקופית מתקדמות"
            onClick={() => setAdvancedOpen(true)}
          >
            ⚙
          </button>
        )}
        {modeToggle && (
          <div className="se-que-mode" role="group" aria-label="סוג הנוסח">
            {(
              [
                ['text', 'טקסט'],
                ['image', 'תמונה'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                className={queMode === mode ? 'se-que-mode-btn on' : 'se-que-mode-btn'}
                onClick={() => patch((s) => ({ ...s, question: { ...s.question, queMode: mode } }))}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      {que.hint !== undefined && <p className="se-media-hint">{que.hint}</p>}
      {queMode === 'image' ? (
        <>
          {/* במצב תמונה זהו אותו שדה src של תמונת השאלה — ולכן הוא נערך כאן,
              במקום הנוסח, ולא פעמיים. */}
          <MediaField
            label=""
            accept="image"
            value={slide.question.src}
            onSet={(url) => patch((s) => ({ ...s, question: { ...s.question, src: url } }))}
            level={level('questionImage')}
          />
          <p className="se-type-note">
            {isSubject
              ? 'התמונה תוצג במשחק במסך מלא, במקום הטקסט.'
              : 'התמונה תוצג במשחק במקום נוסח השאלה. התשובות, הזמן והניקוד נשארים כרגיל.'}
          </p>
        </>
      ) : (
        <textarea
          className={marked(isMedia || isFunction ? 'se-input se-textarea se-textarea--name' : 'se-input se-textarea', 'que')}
          defaultValue={slide.question.que}
          placeholder={que.placeholder}
          rows={isMedia || isFunction ? 1 : 3}
          data-focus-key={`${slide.id}-que`}
          // המפתח כולל את הערך: נוסח שהשתנה מבחוץ (שינוי סוג להימור, תיקון)
          // מוצג מחדש, ולא נדרס בטקסט הישן ביציאה מהשדה.
          key={`${slide.id}-que-${slide.question.que}`}
          onBlur={(e) => {
            const value = e.target.value;
            if (value !== slide.question.que) patch((s) => ({ ...s, question: { ...s.question, que: value } }));
          }}
        />
      )}
    </>
  );

  return (
    <div className="se-form-col">
      <fieldset className="se-form" key={slide.id} disabled={locked}>
        {locked && (
          <p className="se-locked" role="status">
            🔒 השקופית הזו נמצאת כרגע בהצבעה — העריכה ננעלה כדי לא לשבש את
            ספירת הקולות. אפשר לערוך אותה מיד בסיום ההצבעה, או לערוך שקופית אחרת.
          </p>
        )}

        <div className="se-head">
          <span className="se-chip">
            {info.icon} {info.label}
          </span>
          <h2 className="se-head-title">שקופית {selected + 1}</h2>
          <select
            className="se-input se-type"
            title="שינוי סוג השקופית"
            value={slide.type}
            onChange={(e) => {
              if (locked) return;
              onChange(changeSlideType(game, selected, e.target.value as SlideType));
            }}
          >
            {PICKABLE_SLIDE_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.icon} {t.label}
              </option>
            ))}
          </select>
        </div>
        <p className="se-type-hint">{info.hint}</p>

        {showChecks && <SlideChecks issues={issues} onFix={(fix) => patch((s) => fixSlide(s, fix))} />}

        {/* בשקופית מדיה הקובץ הוא העיקר, והשם רק עוזר למצוא אותה ברשימה. */}
        {mediaMain}
        {queField}

        {!votable && !isFunction && hasOldAnswers && (
          <p className="se-type-note">
            בשקופית מסוג זה אין הצבעה, ולכן אין תשובות. התשובות שכבר נכתבו נשמרות
            ויחזרו אם תחזירו את הסוג.
          </p>
        )}

        {isFunction && (
          <>
            <label className="se-label">מה השקופית עושה</label>
            <FunctionConfigFields game={game} index={selected} slide={slide} onChange={onChange} />
          </>
        )}

        {slide.type === 'bet' && <BetConfigFields slide={slide} patch={patch} />}

        {votable && slide.type === 'ans_images' && (
          <div className="se-answers-wrap">
            <label className="se-label">{answersLabel(slide, multiCorrect)}</label>
            {!majority && (
              <p className="se-media-hint">
                אפשר לסמן כמה תמונות נכונות. בלי סימון, כל מי שעונה מקבל ניקוד, כמו בסקר.
              </p>
            )}
            <div className="se-img-answers">
              {slide.question.answers.map((a, ai) => {
                const isFile = looksLikeMediaRef(a.ans);
                const correct = !majority && a.correct;
                return (
                  <div
                    className={correct ? 'se-img-answer se-img-answer--correct' : 'se-img-answer'}
                    key={`${slide.id}-img-${ai}`}
                  >
                    <div className="se-img-answer-head">
                      <span className="se-img-answer-num">{ai + 1}</span>
                      {!majority && (
                        <label className="se-img-correct">
                          <input
                            type="checkbox"
                            checked={a.correct}
                            onChange={() => patch((s) => toggleImageCorrect(s, ai))}
                          />
                          נכונה
                        </label>
                      )}
                      <button
                        type="button"
                        className="se-answer-del"
                        title="הסרת התמונה מהתשובות"
                        disabled={slide.question.answers.length <= 2}
                        onClick={() => patch((s) => removeAnswer(s, ai))}
                      >
                        ✕
                      </button>
                    </div>
                    <MediaField
                      label=""
                      accept="image"
                      compact
                      value={isFile ? a.ans : ''}
                      level={level(`ans:${ai}`)}
                      onSet={(url) => patch((s) => setAnswer(s, ai, url))}
                    />
                    {!isFile && a.ans.trim() !== '' && (
                      <p className="se-img-answer-text">
                        כאן כתוב «{a.ans.trim()}», ולא נבחרה תמונה. בחרו תמונה במקומו.
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            <button type="button" className="se-add-answer" onClick={() => patch((s) => addAnswer(s))}>
              ➕ הוספת תמונה
            </button>
          </div>
        )}

        {votable && slide.type !== 'ans_images' && (
          <div className="se-answers-wrap">
            <label className="se-label">{answersLabel(slide, multiCorrect)}</label>
            <div className="se-answers">
              {slide.question.answers.map((a, ai) => (
                <div className="se-answer" key={`${slide.id}-ans-${ai}`}>
                  {/* במצב "מספר תשובות נכונות" הסימון הוא תיבות סימון ולא
                      בחירה יחידה — אחרת אי אפשר היה לסמן שתי תשובות נכונות
                      בעורך המקומי, אף שהמנוע והמערכת המקוונת תומכים בכך. */}
                  {slide.type === 'trivia' &&
                    !majority &&
                    (multiCorrect ? (
                      <input
                        type="checkbox"
                        className="se-tick"
                        title="תשובה נכונה"
                        checked={a.correct}
                        onChange={() => patch((s) => toggleCorrect(s, ai))}
                      />
                    ) : (
                      <input
                        type="radio"
                        className="se-tick"
                        name={`correct-${slide.id}`}
                        title="התשובה הנכונה"
                        checked={a.correct}
                        onChange={() => patch((s) => setCorrect(s, ai))}
                      />
                    ))}
                  {/* textarea ולא input: כדי ש-Enter יכניס שורה חדשה בתשובה,
                      כמו בשאלה. גדל לגובה התוכן ולא מוסיף פס גלילה. המפתח כולל
                      את הערך, כדי שאחרי מחיקת תשובה כל שדה יציג את התשובה שלו. */}
                  <textarea
                    className={marked('se-input se-answer-text', `ans:${ai}`)}
                    rows={a.ans.includes('\n') ? 2 : 1}
                    placeholder={`תשובה ${ai + 1}`}
                    defaultValue={a.ans}
                    key={`${slide.id}-ans-${ai}-${a.ans}`}
                    data-focus-key={`${slide.id}-ans-${ai}`}
                    onBlur={(e) => {
                      const value = e.target.value;
                      if (value !== a.ans) patch((s) => setAnswer(s, ai, value));
                    }}
                  />
                  <button
                    type="button"
                    className="se-answer-del"
                    title="הסר תשובה"
                    disabled={slide.question.answers.length <= 2}
                    onClick={() => patch((s) => removeAnswer(s, ai))}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
            <button type="button" className="se-add-answer" onClick={() => patch((s) => addAnswer(s))}>
              ➕ הוסף תשובה
            </button>
          </div>
        )}

        {votable && (
          <div className="se-num-row">
            <div className={level('time') === null ? 'se-num-cell' : `se-num-cell se-num-cell--${level('time')}`}>
              <NumberSlider
                label="זמן להצבעה (שניות)"
                value={slide.question.timeForQue}
                min={0}
                max={120}
                onSet={(n) => patch((s) => ({ ...s, question: { ...s.question, timeForQue: n } }))}
              />
            </div>
            {slide.type !== 'bet' && (
              <div
                className={level('score') === null ? 'se-num-cell' : `se-num-cell se-num-cell--${level('score')}`}
              >
                <NumberSlider
                  label={slide.type === 'survey' ? 'ניקוד על השתתפות' : 'ניקוד לתשובה נכונה'}
                  value={slide.question.scoreForQue}
                  min={0}
                  max={50}
                  onSet={(n) => patch((s) => ({ ...s, question: { ...s.question, scoreForQue: n } }))}
                />
              </div>
            )}
          </div>
        )}

        {(votable || isSubject) && (
          <>
            <label className="se-label se-label--section">מדיה</label>
            <div className="se-media-grid">
              {/* במצב תמונה השדה הזה כבר נערך למעלה, כנוסח. */}
              {queMode !== 'image' && slide.type !== 'bet' && (
                <MediaField
                  label={isSubject ? 'תמונה או שיר לשקופית' : 'תמונה לצד השאלה'}
                  optional
                  accept={isSubject ? 'imageAudio' : 'image'}
                  value={slide.question.src}
                  onSet={(url) => patch((s) => ({ ...s, question: { ...s.question, src: url } }))}
                  hint={
                    isSubject
                      ? 'תמונה מוצגת ליד הטקסט. שיר מתנגן כל עוד השקופית על המסך.'
                      : 'מוצגת ליד השאלה, כל זמן השאלה.'
                  }
                  level={level('questionImage')}
                />
              )}
              <MediaField
                label="רקע השקופית"
                optional
                accept="visual"
                value={slide.backgroundMedia.src}
                onSet={(url) => patch((s) => ({ ...s, backgroundMedia: { ...s.backgroundMedia, src: url } }))}
                hint={
                  isSubject
                    ? 'בלי רקע משלה מוצג «רקע מסך הפתיחה» מהגדרות המשחק.'
                    : 'בלי רקע משלה מוצג «רקע השאלות» מהגדרות המשחק.'
                }
              />
            </div>
            <details
              className="se-more"
              open={moreOpen}
              onToggle={(e) => {
                const open = e.currentTarget.open;
                if (open !== moreOpen) setMoreChoice({ id: slide.id, open });
              }}
            >
              <summary className="se-more-head">
                {votable ? '🎬 סרטון או תמונה לפני השאלה ואחרי התשובה' : '🎬 סרטון או תמונה לפני השקופית'}
              </summary>
              <div className="se-media-grid">
                <MediaField
                  label={votable ? 'לפני השאלה' : 'לפני השקופית'}
                  optional
                  value={slide.openMedia.src}
                  onSet={(url) => patch((s) => ({ ...s, openMedia: { ...s.openMedia, src: url } }))}
                  hint={
                    votable
                      ? 'מוצג במסך מלא כשהשקופית נפתחת. לחיצה על רווח ממשיכה לשאלה.'
                      : 'מוצג במסך מלא כשהשקופית נפתחת. לחיצה על רווח ממשיכה לטקסט.'
                  }
                />
                {votable && (
                  <MediaField
                    label="אחרי חשיפת התשובה"
                    optional
                    value={slide.endMedia.src}
                    onSet={(url) => patch((s) => ({ ...s, endMedia: { ...s.endMedia, src: url } }))}
                    hint="מוצג במסך מלא אחרי התוצאות, בלחיצה נוספת על רווח."
                  />
                )}
              </div>
            </details>
          </>
        )}

        {footer}
      </fieldset>

      {advancedOpen && (
        <SlideAdvanced
          game={game}
          slide={slide}
          patch={patch}
          multiCorrect={multiCorrect}
          onMultiCorrect={setMultiOn}
          onClose={() => setAdvancedOpen(false)}
        />
      )}
    </div>
  );
}

/** רשימה + טופס זה לצד זה — התצוגה של מסך המנחה. */
export function SlideEditor({ game, currentSlideId, phase, onChange }: SlideEditorProps) {
  const [selected, setSelected] = useState(0);
  // כשמתחלף המשחק (הד מהתצוגה) — משאירים את הבחירה בטווח.
  useEffect(() => {
    setSelected((s) => Math.min(s, Math.max(0, game.questions.length - 1)));
  }, [game.questions.length]);

  return (
    <div className="se-root">
      <SlideList
        game={game}
        selected={selected}
        currentSlideId={currentSlideId}
        {...(phase === undefined ? {} : { phase })}
        onSelect={setSelected}
        onChange={onChange}
      />
      <SlideForm
        game={game}
        selected={selected}
        currentSlideId={currentSlideId}
        {...(phase === undefined ? {} : { phase })}
        onChange={onChange}
      />
    </div>
  );
}
