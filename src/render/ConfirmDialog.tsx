/**
 * חלון "להמשיך?" של התוכנה, במקום window.confirm.
 *
 * למה לא window.confirm: ב-Electron ב-Windows, אחרי שחלון האישור המובנה נסגר,
 * המקלדת כבר לא מגיעה לשדות הטקסט של החלון עד שהתוכנה נפתחת מחדש (או עד
 * Alt+Tab). כך, אחרי מחיקת משחק אחד מהרשימה, אי אפשר היה להקליד את קוד הגישה
 * למחיקה הבאה. חלון שמצויר בתוך הדף לא מוציא את המיקוד מהחלון, ולכן אין
 * לו את הבעיה. tests/noNativeConfirm.test.ts שומר שלא יחזור לקוד.
 *
 * askConfirm מחזירה Promise: true באישור, false בביטול, ב-Esc או בלחיצה על הרקע.
 */

import { useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { Overlay } from './GateDialog.tsx';

export interface ConfirmOptions {
  /** כותרת מודגשת מעל ההודעה. בלעדיה מוצגת ההודעה לבדה. */
  title?: string;
  /** הטקסט של כפתור האישור. ברירת מחדל: "אישור". */
  confirmLabel?: string;
  /** פעולה שאי אפשר לבטל (מחיקה): כפתור האישור אדום. */
  danger?: boolean;
}

/** כפתור בחלון בחירה (askChoice). */
export interface Choice<T extends string> {
  value: T;
  label: string;
  /** primary = ירוק (ברירת המחדל לראשון), danger = אדום, plain = לבן. */
  tone?: 'primary' | 'danger' | 'plain';
}

let open: Promise<unknown> | null = null;

/**
 * חלון עם כמה כפתורים (למשל «שמירה ויציאה» / «יציאה בלי שמירה» / «חזרה»).
 * מחזיר את הערך של הכפתור שנלחץ, או null ב-Esc, בלחיצה על הרקע, או כשכבר
 * פתוח חלון אחר. המיקוד מתחיל בכפתור הראשון.
 */
export function askChoice<T extends string>(
  message: string,
  choices: readonly Choice<T>[],
  options: { title?: string } = {},
): Promise<T | null> {
  // חלון אחד בכל פעם. בקשה שנייה בזמן שחלון פתוח (מקש שנלחץ שוב) נענית "לא".
  if (open !== null || typeof document === 'undefined' || choices.length === 0)
    return Promise.resolve(null);
  const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const pending = new Promise<T | null>((resolve) => {
    let done = false;
    const finish = (value: T | null) => {
      if (done) return;
      done = true;
      root.unmount();
      host.remove();
      open = null;
      if (before?.isConnected) before.focus();
      resolve(value);
    };
    root.render(
      <ChoiceBox
        message={message}
        title={options.title}
        choices={choices}
        onDone={(value) => finish(value as T | null)}
      />,
    );
  });
  open = pending;
  return pending;
}

export async function askConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  const choice = await askChoice(
    message,
    [
      {
        value: 'yes',
        label: options.confirmLabel ?? 'אישור',
        tone: options.danger ? 'danger' : 'primary',
      },
      { value: 'no', label: 'ביטול', tone: 'plain' },
    ],
    options.title === undefined ? {} : { title: options.title },
  );
  return choice === 'yes';
}

/** הודעה עם כפתור אחד («סגירה»), בלי «ביטול» שעושה אותו דבר. */
export async function showNotice(message: string, options: { title?: string } = {}): Promise<void> {
  await askChoice(
    message,
    [{ value: 'ok', label: 'סגירה' }],
    options.title === undefined ? {} : { title: options.title },
  );
}

const TONE_CLASS = {
  primary: 'gate-primary',
  danger: 'gate-primary confirm-danger',
  plain: 'gate-plain',
} as const;

function ChoiceBox({
  message,
  title,
  choices,
  onDone,
}: {
  message: string;
  title: string | undefined;
  choices: readonly Choice<string>[];
  onDone: (value: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('button')?.focus();
    // בשלב ה-capture על window, לפני כל מאזין אחר: בזמן שהחלון פתוח, Enter או רווח
    // לא יקדמו את המשחק שמאחור ו-Esc לא יסגור את העורך. Tab נשאר, למעבר בין הכפתורים.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        onDone(null);
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (e.repeat) return;
        const focused = document.activeElement;
        const value =
          focused instanceof HTMLButtonElement && box.current?.contains(focused)
            ? (focused.dataset['value'] ?? null)
            : null;
        onDone(value);
      } else {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onDone]);

  return (
    <Overlay onClose={() => onDone(null)}>
      <div
        ref={box}
        className="gate-box confirm-box"
        role="alertdialog"
        aria-modal="true"
        aria-label={title ?? 'אישור'}
        onClick={(e) => e.stopPropagation()}
      >
        {title !== undefined && <h2 className="gate-title">{title}</h2>}
        <p className="gate-lead confirm-message">{message}</p>
        <div className="gate-actions">
          {choices.map((choice, i) => (
            <button
              key={choice.value}
              type="button"
              data-value={choice.value}
              className={TONE_CLASS[choice.tone ?? (i === 0 ? 'primary' : 'plain')]}
              onClick={() => onDone(choice.value)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      </div>
    </Overlay>
  );
}
