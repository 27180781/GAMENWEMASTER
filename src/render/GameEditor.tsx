/**
 * עורך המשחק המקומי (אופליין) — עורך את קובץ המשחק ושומר אותו לחבילת ה-ZIP
 * שעל הדיסק, כך שהשינויים נשארים גם אחרי סגירה ופתיחה מחדש.
 *
 * המבנה: סרגל עליון · עמודת הגדרות המשחק (נגזרות מהסכימה) · רשימת השקופיות ·
 * לוח העריכה של השקופית הנבחרת, עם סרגל סוגים להוספה מהירה. עריכת השקופית
 * עצמה נעשית ברכיבים המשותפים עם מסך המנחה (SlideList / SlideForm).
 *
 * מדיה שנוספת נשמרת בשמירה *לתוך החבילה*: הכתובת הזמנית שלה תקפה לסשן הזה
 * בלבד, ובלי ההטמעה הפתיחה הבאה הייתה מציגה מדיה חסרה (ראו saveEditedGame).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameFile } from '../engine/index.ts';
import { SlideForm, SlideList } from './SlideEditor.tsx';
import { SchemaFields } from './SchemaFields.tsx';
import { describeObject } from '../app/schemaForm.ts';
import { globalSettingsSchema } from '../engine/schema.ts';
import {
  SETTINGS_SECTIONS,
  sectionNodes,
  unassignedSettings,
} from '../app/editorLayout.ts';
import {
  addSlideOfType,
  applyToAllSlides,
  shuffleSlides,
  SLIDE_TYPES,
  PICKABLE_SLIDE_TYPES,
  VOTABLE_TYPES,
} from '../app/slideEdit.ts';
import { canQuit, desktopQuit, saveEditedGame } from '../app/clickerBridge.ts';
import { checkGame, type GameCheck } from '../app/slideCheck.ts';
import { insertImportedQuestions, type ImportedQuestion } from '../app/questionImport.ts';
import { ImportExcelDialog } from './ImportExcelDialog.tsx';
import { LicenseFields } from './NewGameDialog.tsx';
import { IS_FREE_EDITION } from '../edition.ts';
import { applyLicense, licenseFromGame, licenseProblem } from '../app/gameLicense.ts';
import { askChoice, askConfirm } from './ConfirmDialog.tsx';
import { useHeldWhilePressed } from './pressHold.ts';

/** עץ השדות נגזר פעם אחת — הסכימה קבועה לאורך חיי התוכנה. */
const SETTING_FIELDS = describeObject(globalSettingsSchema);

/**
 * שדות שאינם משויכים לאף קבוצה. בדרך כלל ריק — אבל אם יתווסף שדה לסכימה, עדיף
 * שיופיע כאן מאשר שייעלם מהעורך בשקט (ראו editorLayout.ts).
 */
const EXTRA_SETTINGS = unassignedSettings(SETTING_FIELDS);

interface GameEditorProps {
  game: GameFile;
  /** שמירת הגרסה הערוכה גם בזיכרון (כדי שהמשחק שירוץ יהיה המעודכן). */
  onApply: (game: GameFile) => void;
  onClose: () => void;
  /**
   * משחק שנבנה במחשב: הרישיון שלו (קליקרים/טלפונים, משתתפים, קוד חדר) נערך
   * כאן. במשחק שהורד הרישיון מגיע מהמערכת, ולכן הקבוצה מוסתרת.
   */
  licenseEditable?: boolean;
}

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; media: number; errors: number }
  | { kind: 'nothing' }
  | { kind: 'error'; message: string }
  // יבוא מאקסל נכנס לטיוטה בלבד — בניגוד לבונה, שם הוא נכתב מיד — ולכן
  // ההודעה אומרת במפורש שעוד צריך לשמור.
  | { kind: 'imported'; count: number };

/**
 * "כלים" — פעולות מיידיות על כל השקופיות יחד, כמו בעורך המקוון. שתיהן משנות
 * הרבה שקופיות בבת אחת ואין להן ביטול, ולכן שתיהן מאחורי אישור.
 */
function GameTools({ game, onChange }: { game: GameFile; onChange: (g: GameFile) => void }) {
  const [time, setTime] = useState('');
  const [score, setScore] = useState('');
  const votable = game.questions.filter((q) => VOTABLE_TYPES.has(q.type)).length;

  const applyAll = async () => {
    const values: { timeForQue?: number; scoreForQue?: number } = {};
    if (time.trim() !== '') values.timeForQue = Number(time);
    if (score.trim() !== '') values.scoreForQue = Number(score);
    if (values.timeForQue === undefined && values.scoreForQue === undefined) return;
    if (!(await askConfirm(`להחיל על ${votable} השקופיות המצביעות? הערכים הקיימים יידרסו.`))) return;
    onChange(applyToAllSlides(game, values));
    setTime('');
    setScore('');
  };

  return (
    <>
      <button
        type="button"
        className="ge-tool"
        disabled={votable < 2}
        onClick={() => {
          void askConfirm('לערבב את סדר השאלות? אי אפשר לבטל.').then((ok) => {
            if (ok) onChange(shuffleSlides(game));
          });
        }}
      >
        🔀 ערבוב סדר השאלות
      </button>
      <p className="ge-hint">
        מעורבבות השאלות בלבד. שקופיות טקסט, מדיה ופונקציה נשארות במקומן.
      </p>

      <div className="ge-tool-block">
        <b>החלה על כל השקופיות</b>
        <p className="ge-hint">
          עדכון זמן מענה וניקוד לכל {votable} השאלות בבת אחת. שדה שנשאר ריק לא ישתנה.
        </p>
        <div className="ge-tool-row">
          <label className="ge-field">
            <span>זמן מענה (שניות)</span>
            <input type="number" dir="ltr" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
          <label className="ge-field">
            <span>ניקוד</span>
            <input type="number" dir="ltr" value={score} onChange={(e) => setScore(e.target.value)} />
          </label>
        </div>
        <button
          type="button"
          className="ge-tool"
          disabled={votable === 0 || (time.trim() === '' && score.trim() === '')}
          onClick={() => void applyAll()}
        >
          החל על כל השקופיות
        </button>
      </div>
    </>
  );
}

/** אקורדיון בעמודת ההגדרות. */
function Section({
  title,
  icon,
  open,
  children,
}: {
  title: string;
  icon: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  return (
    <details className="ge-acc" open={open === true}>
      <summary className="ge-acc-head">
        <span className="ge-acc-icon">{icon}</span>
        <span className="ge-acc-title">{title}</span>
        <span className="ge-acc-chev">⌄</span>
      </summary>
      <div className="ge-acc-body">{children}</div>
    </details>
  );
}

/**
 * «בדיקת המשחק» בסרגל העליון: כמה דברים חסרים במשחק, ובלחיצה הרשימה המלאה.
 * לחיצה על שורה פותחת את השקופית שלה.
 */
function GameCheckButton({ check, onGo }: { check: GameCheck; onGo: (index: number | null) => void }) {
  const [open, setOpen] = useState(false);
  // הכיתוב משנה את רוחב הכפתור. בזמן לחיצה הוא נשאר כמו שהיה, כדי שהשמירה של
  // השדה שיוצאים ממנו לא תזיז את הכפתור מתחת לעכבר (pressHold.ts).
  const shown = useHeldWhilePressed(check, null);
  const tone = shown.errors > 0 ? 'error' : shown.warnings > 0 ? 'warn' : 'ok';
  const label =
    shown.errors > 0
      ? `⛔ ${shown.errors} לתיקון${shown.warnings > 0 ? ` · ⚠️ ${shown.warnings}` : ''}`
      : shown.warnings > 0
        ? `⚠️ ${shown.warnings} לבדיקה`
        : '✓ המשחק מוכן';
  return (
    <div className="ge-check">
      <button
        type="button"
        className={`ge-check-btn ge-check-btn--${tone}`}
        aria-expanded={open}
        title="בדיקת המשחק: מה חסר או שגוי בשקופיות"
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </button>
      {open && (
        <>
          <div className="ge-check-backdrop" onClick={() => setOpen(false)} />
          <div className="ge-check-panel" role="dialog" aria-label="בדיקת המשחק">
            <div className="ge-check-panel-head">
              <b>בדיקת המשחק</b>
              <button type="button" className="ge-check-close" title="סגירה" onClick={() => setOpen(false)}>
                ✕
              </button>
            </div>
            {check.issues.length === 0 ? (
              <p className="ge-check-empty">✓ לא נמצא שום דבר חסר. אפשר לשמור ולהפעיל.</p>
            ) : (
              <>
                <p className="ge-check-lead">
                  {check.errors > 0
                    ? '⛔ = ייראה שבור או לא יעבוד במשחק. ⚠️ = כדאי לבדוק. לחיצה על שורה פותחת את השקופית.'
                    : 'לחיצה על שורה פותחת את השקופית.'}
                </p>
                <ul className="ge-check-list">
                  {check.issues.map((issue, i) => (
                    <li key={`${issue.index ?? 'game'}-${issue.field}-${i}`}>
                      <button
                        type="button"
                        className={`ge-check-row ge-check-row--${issue.level}`}
                        onClick={() => {
                          onGo(issue.index);
                          setOpen(false);
                        }}
                      >
                        <span className="ge-check-icon" aria-hidden="true">
                          {issue.level === 'error' ? '⛔' : '⚠️'}
                        </span>
                        <span className="ge-check-where">
                          {issue.index === null ? 'המשחק' : `שקופית ${issue.index + 1}`}
                        </span>
                        <span className="ge-check-text">{issue.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * מוציא את המיקוד משדה טקסט, כדי שמה שהוקלד בו יישמר בטיוטה (onBlur).
 * מחזיר פעולה שמחזירה את המיקוד לאותו שדה (גם אם נבנה מחדש: לפי
 * data-focus-key), עם הסמן במקומו — כדי ש-Ctrl+S לא יקטע את ההקלדה.
 */
function commitTyping(): () => void {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el === document.body) return () => {};
  const key = el.dataset['focusKey'];
  const text = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : null;
  let range: [number | null, number | null] | null = null;
  try {
    if (text !== null) range = [text.selectionStart, text.selectionEnd];
  } catch {
    // שדה מספר: אין לו מיקום סמן
  }
  el.blur();
  return () => {
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    const target = el.isConnected
      ? el
      : key !== undefined
        ? document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)
        : null;
    if (target === null) return;
    target.focus();
    if (range !== null && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) {
      try {
        target.setSelectionRange(range[0], range[1]);
      } catch {
        // שדה מספר
      }
    }
  };
}

export function GameEditor({ game, onApply, onClose, licenseEditable = false }: GameEditorProps) {
  const [draft, setDraft] = useState<GameFile>(game);
  const [dirty, setDirty] = useState(false);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  /**
   * הטיוטה האחרונה שאנחנו עצמנו החלנו כלפי מעלה. בלעדיה, onApply שאחרי שמירה
   * מחזיר לנו את אותו משחק כ-prop חדש — והאפקט שלמטה היה מאפס מיד את חיווי
   * "נשמר" ואת הטיוטה, כך שההודעה הייתה מהבהבת ונעלמת.
   */
  const appliedRef = useRef<GameFile | null>(null);
  /**
   * הטיוטה והמצב העדכניים, גם לפני שהמסך התרנדר מחדש. Ctrl+S ו«שמירה
   * ויציאה» מוציאים את המיקוד משדה (וכך מה שהוקלד נכנס לטיוטה) ושומרים מיד
   * באותו אירוע; ה-state של React עוד לא מכיר את השינוי באותו רגע.
   */
  const draftRef = useRef<GameFile>(game);
  const dirtyRef = useRef(false);
  /** עולה בכל שינוי: שינוי שנעשה בזמן שהשמירה רצה לא יסומן בטעות כשמור. */
  const revRef = useRef(0);
  /** אחרי «יציאה» מותר לסגור את התוכנה בלי לשאול שוב. */
  const allowUnloadRef = useRef(false);
  const [selected, setSelected] = useState(0);
  const [search, setSearch] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const cardsRef = useRef<HTMLDivElement>(null);
  /** עולה ביבוא ובמעבר מ«בדיקת המשחק» — כדי לגלול את הרשימה לשקופית שנבחרה. */
  const [scrollTick, setScrollTick] = useState(0);

  const markDirty = (value: boolean) => {
    dirtyRef.current = value;
    setDirty(value);
  };

  // המשחק התחלף *מבחוץ* (נטען משחק אחר) — מתחילים ממנו מחדש.
  useEffect(() => {
    if (appliedRef.current === game) return;
    draftRef.current = game;
    setDraft(game);
    markDirty(false);
    setSave({ kind: 'idle' });
  }, [game]);

  // מחיקת שקופיות עלולה להוציא את הבחירה מהטווח.
  useEffect(() => {
    setSelected((s) => Math.min(s, Math.max(0, draft.questions.length - 1)));
  }, [draft.questions.length]);

  useEffect(() => {
    if (scrollTick === 0) return;
    cardsRef.current?.querySelector('.se-item--sel')?.scrollIntoView({ block: 'center' });
  }, [scrollTick]);

  const edit = (next: GameFile) => {
    draftRef.current = next;
    revRef.current += 1;
    setDraft(next);
    markDirty(true);
    setSave({ kind: 'idle' });
  };

  const check = useMemo(() => checkGame(draft), [draft]);

  const license = licenseEditable ? licenseFromGame(draft) : null;
  const licenseError = license === null ? null : licenseProblem(license);
  // במהדורה החינמית משחק שנבנה במחשב תמיד לשלטים וללא הגבלה, ואין מה לערוך.
  // רק משחק שנפתח עם מגבלת משתתפים (נשמרה בגרסה קודמת) מציג את החלק, כדי
  // שאפשר יהיה להסיר אותה. לפי המשחק כפי שנפתח, כדי שהחלק לא ייעלם באמצע.
  const showLicense =
    license !== null && (!IS_FREE_EDITION || licenseFromGame(game).limit !== null);

  /** שמירה לקובץ המשחק. מחזיר האם נשמר. */
  const doSave = async (): Promise<boolean> => {
    commitTyping();
    const current = draftRef.current;
    const currentLicense = licenseEditable ? licenseFromGame(current) : null;
    const problem = currentLicense === null ? null : licenseProblem(currentLicense);
    if (problem !== null) {
      setSave({ kind: 'error', message: `רישיון: ${problem}` });
      return false;
    }
    const rev = revRef.current;
    setSave({ kind: 'saving' });
    const res = await saveEditedGame(JSON.stringify(current));
    if (!res.ok) {
      setSave({ kind: 'error', message: res.error ?? 'השמירה נכשלה' });
      return false;
    }
    // שינוי שנעשה בזמן השמירה עוד לא בקובץ — נשאר «לא שמור».
    if (revRef.current === rev) markDirty(false);
    setSave({ kind: 'saved', media: res.addedMedia ?? 0, errors: checkGame(current).errors });
    appliedRef.current = current; // שהחזרה מלמעלה לא תיראה כטעינת משחק אחר
    onApply(current); // מהרגע הזה גם המשחק שבזיכרון הוא המעודכן
    return true;
  };

  /** Ctrl+S: שומר גם את מה שמוקלד ברגע זה בשדה, ומחזיר אליו את הסמן. */
  const saveNow = async () => {
    const refocus = commitTyping();
    if (dirtyRef.current) await doSave();
    else setSave({ kind: 'nothing' });
    window.setTimeout(refocus, 0);
  };

  /**
   * יש שינויים שלא נשמרו: «לשמור לפני היציאה?». מחזיר האם אפשר לצאת (נשמר,
   * או שבחרו לצאת בלי לשמור).
   */
  const askBeforeLeaving = async (): Promise<boolean> => {
    commitTyping();
    if (!dirtyRef.current) return true;
    const choice = await askChoice(
      'השינויים שעשיתם במשחק עוד לא נשמרו בקובץ המשחק.',
      [
        { value: 'save', label: '💾 שמירה ויציאה', tone: 'primary' },
        { value: 'discard', label: 'יציאה בלי לשמור', tone: 'danger' },
        { value: 'stay', label: 'חזרה לעריכה', tone: 'plain' },
      ],
      { title: 'לשמור לפני היציאה?' },
    );
    if (choice === 'save') return doSave();
    return choice === 'discard';
  };

  const close = async () => {
    if (await askBeforeLeaving()) onClose();
  };

  // Ctrl+S (גם במקלדת עברית: לפי המקש, לא לפי האות)
  const saveNowRef = useRef(saveNow);
  saveNowRef.current = saveNow;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.code !== 'KeyS' && e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      if (!e.repeat) void saveNowRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // סגירת התוכנה (Ctrl+Q, סגירת החלון) עם שינויים שלא נשמרו: בתוכנה החלון לא
  // נסגר, ובמקום זה נשאלת אותה שאלה כמו ב«✕ סגירה». בדפדפן — חלון האזהרה שלו.
  const askRef = useRef(askBeforeLeaving);
  askRef.current = askBeforeLeaving;
  useEffect(() => {
    let asking = false;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowUnloadRef.current || !dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
      if (!canQuit() || asking) return;
      asking = true;
      window.setTimeout(() => {
        void askRef.current().then((leave) => {
          asking = false;
          if (!leave) return;
          allowUnloadRef.current = true;
          desktopQuit();
        });
      }, 0);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  /** השאלות מהאקסל נכנסות לטיוטה, והשאלה הראשונה שנוספה נבחרת. */
  const importQuestions = (questions: ImportedQuestion[], after: number | null) => {
    const res = insertImportedQuestions(draft, questions, after);
    edit(res.game);
    setSave({ kind: 'imported', count: res.count });
    setSelected(res.firstIndex);
    setSearch(''); // שחיפוש פתוח לא יסתיר את מה שנוסף
    setImportOpen(false);
    setScrollTick((t) => t + 1);
  };

  /** מעבר מ«בדיקת המשחק» לשקופית שיש בה בעיה. */
  const goToIssue = (index: number | null) => {
    if (index === null) return;
    setSelected(index);
    setSearch('');
    setScrollTick((t) => t + 1);
  };

  /** הוספת שקופית מסוג נבחר מיד אחרי הנוכחית, ומעבר אליה. */
  const addOfType = (type: (typeof SLIDE_TYPES)[number]['value']) => {
    edit(addSlideOfType(draft, selected, type));
    setSelected(Math.min(selected + 1, draft.questions.length));
  };

  return (
    <div
      className="screen settings-screen editor-screen"
      // הקלדה בשדה מסמנת «שינויים לא שמורים» מיד, ולא רק כשיוצאים מהשדה. חיפוש,
      // «כלים» וחלון היבוא אינם משנים את המשחק עד שלוחצים בהם על פעולה.
      onInput={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('[data-nodirty]') !== null) return;
        if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
        if (target.type === 'file') return;
        revRef.current += 1;
        if (!dirtyRef.current) markDirty(true);
        setSave((prev) => (prev.kind === 'saved' || prev.kind === 'nothing' ? { kind: 'idle' } : prev));
      }}
    >
      <header className="ge-topbar">
        <span className="ge-mark">◎</span>
        <label className="ge-name">
          <span>שם המשחק</span>
          <input
            type="text"
            defaultValue={draft.name}
            key={`name-${game.id}`}
            onBlur={(e) => edit({ ...draft, name: e.target.value })}
          />
        </label>
        <span className="ge-state">
          {save.kind === 'saving' && 'שומר…'}
          {save.kind === 'saved' && (
            <span className="editor-saved">
              ✅ נשמר{save.media > 0 ? ` · ${save.media} קובצי מדיה הוטמעו` : ''}
              {save.errors === 1 ? ' · עוד דבר אחד לתקן' : save.errors > 1 ? ` · עוד ${save.errors} דברים לתקן` : ''}
            </span>
          )}
          {save.kind === 'nothing' && <span className="editor-saved">✅ הכול כבר שמור</span>}
          {save.kind === 'error' && <span className="editor-error">{save.message}</span>}
          {save.kind === 'imported' && (
            <span className="editor-saved">
              {save.count === 1
                ? '✅ שאלה אחת יובאה בהצלחה · עוד לא נשמרה בקובץ המשחק'
                : `✅ ${save.count} שאלות יובאו בהצלחה · עוד לא נשמרו בקובץ המשחק`}
            </span>
          )}
          {save.kind === 'idle' && dirty && <span className="ge-dirty">● שינויים לא שמורים</span>}
        </span>
        <span className="ge-spacer" />
        <GameCheckButton check={check} onGo={goToIssue} />
        <button
          type="button"
          className="editor-save"
          title="שמירה (Ctrl+S)"
          onClick={() => void doSave()}
          disabled={save.kind === 'saving' || !dirty}
        >
          {save.kind === 'saving' ? 'שומר…' : '💾 שמור לקובץ המשחק'}
        </button>
        <button type="button" className="editor-close" onClick={() => void close()}>
          ✕ סגירה
        </button>
      </header>

      <div className="ge-main">
        <aside className="ge-sidebar">
          <div className="ge-sidebar-scroll">
            {/* הקבוצות מוצהרות (editorLayout.ts) ולא נגזרות ממבנה ה-JSON, כדי
                שהעמודה תיראה כמו במערכת יצירת המשחקים ולא כמו הסכימה. */}
            {SETTINGS_SECTIONS.map((section, i) => (
              <Section
                key={section.id}
                title={section.title}
                icon={section.icon}
                open={i === 0}
              >
                <SchemaFields
                  nodes={sectionNodes(SETTING_FIELDS, section).filter(
                    // הגדרות סוג המשחק רלוונטיות רק כשנבחר סוג שאינו הקלאסי;
                    // אחרת זו קבוצה שלמה שאי אפשר לעשות בה כלום.
                    (n) => n.key !== 'gameTypeSettings' || draft.setting.gameType !== 'classic',
                  )}
                  value={draft}
                  onChange={edit}
                  path={['setting']}
                />
              </Section>
            ))}

            {showLicense && license !== null && (
              <Section title="רישיון" icon="🔑">
                <LicenseFields
                  key={`license-${game.id}`}
                  value={license}
                  onChange={(next) => edit(applyLicense(draft, next))}
                />
                {licenseError !== null && <p className="editor-error">{licenseError}</p>}
              </Section>
            )}

            <Section title="כלים" icon="🔧">
              <div data-nodirty style={{ display: 'contents' }}>
                <GameTools game={draft} onChange={edit} />
              </div>
            </Section>

            {/* רשת ביטחון: שדה שנוסף לסכימה ולא שויך לאף קבוצה — עדיף שיופיע
                כאן מאשר שייעלם מהעורך בלי שאיש ישים לב. */}
            {EXTRA_SETTINGS.length > 0 && (
              <Section title="שדות נוספים" icon="🧩">
                <SchemaFields
                  nodes={EXTRA_SETTINGS}
                  value={draft}
                  onChange={edit}
                  path={['setting']}
                />
              </Section>
            )}
          </div>
        </aside>

        <section className="ge-slides">
          <button type="button" className="ge-import" onClick={() => setImportOpen(true)}>
            📊 יבוא מאקסל
          </button>
          <div className="ge-search" data-nodirty>
            <span className="ge-count">
              <b>{draft.questions.length}</b>
              <span>שקופיות</span>
            </span>
            <input
              type="search"
              placeholder="חיפוש שקופית…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <span className="ge-search-icon">🔍</span>
          </div>
          <div className="ge-cards" ref={cardsRef}>
            <SlideList
              game={draft}
              selected={selected}
              currentSlideId={-1}
              onSelect={setSelected}
              onChange={edit}
              filter={search}
              showAdd={false}
              showChecks
            />
          </div>
        </section>

        <section className="ge-editor">
          <div className="ge-typebar">
            {PICKABLE_SLIDE_TYPES.map((t) => (
              <button
                key={t.value}
                className="ge-type"
                title={`הוספת שקופית: ${t.label} — ${t.hint}`}
                onClick={() => addOfType(t.value)}
              >
                <span className="ge-type-plus">+</span>
                <span className="ge-type-icon">{t.icon}</span>
                <span className="ge-type-label">{t.label}</span>
              </button>
            ))}
          </div>
          <div className="ge-canvas">
            {/* currentSlideId=-1: אין שקופית "בהצבעה", ולכן שום שקופית אינה נעולה */}
            {/* הגדרות השקופית המתקדמות נפתחות בכפתור ⚙ שליד נוסח השאלה, כמו
                במערכת יצירת המשחקים — ולא כרשימת שדות שנגזרת מה-JSON. */}
            <SlideForm
              game={draft}
              selected={selected}
              currentSlideId={-1}
              onChange={edit}
              showAdvanced
              showChecks
            />
          </div>
        </section>
      </div>

      {importOpen && (
        <div data-nodirty style={{ display: 'contents' }}>
        <ImportExcelDialog
          game={draft}
          selected={selected}
          onImport={importQuestions}
          onClose={() => setImportOpen(false)}
        />
        </div>
      )}
    </div>
  );
}
