import { useRef, useSyncExternalStore } from 'react';

/**
 * «שלא יזוז מתחת לעכבר»: בזמן שכפתור העכבר לחוץ, תוכן שמשנה את הגובה של
 * העורך (רשימת «מה עוד חסר בשקופית») מוצג כפי שהיה ברגע הלחיצה, ומתעדכן מיד
 * אחרי שהלחיצה הסתיימה.
 *
 * למה: שדות הטקסט נשמרים ביציאה מהשדה (blur), והיציאה קורית ברגע שהכפתור
 * נלחץ (mousedown). כשהשמירה שינתה את הרשימה שמעל התשובות, כל מה שמתחתיה זז
 * בזמן שהכפתור עוד היה לחוץ, העזיבה (mouseup) נפלה מחוץ לכפתור, והלחיצה הלכה
 * לאיבוד: «➕ הוסף תשובה» מיד אחרי הקלדת תשובה, או סימון התשובה הנכונה, לא
 * עשו כלום בלחיצה הראשונה.
 */

/** אם משהו השתבש ולא הגיעה עזיבה (חלון מערכת, גרירה), לא להקפיא יותר מזה. */
export const PRESS_HOLD_SAFETY_MS = 10_000;

export interface PressHold {
  isPressed(): boolean;
  subscribe(listener: () => void): () => void;
}

/** האירועים שמסיימים לחיצה. העזיבה עצמה מחכה שהלחיצה (click) תגיע קודם. */
const RELEASE_EVENTS = ['pointerup', 'pointercancel', 'contextmenu', 'dragstart'] as const;

/**
 * מצב הלחיצה על target (בתוכנה: window). נרשם לאירועים רק כל עוד יש מאזינים.
 * העזיבה נדחית לתור הבא (setTimeout 0): הלחיצה (click) נשלחת באותו תור של
 * העזיבה (mouseup), ולכן התוכן מתעדכן רק אחרי שהכפתור כבר קיבל אותה.
 */
export function createPressHold(target: EventTarget): PressHold {
  let pressed = false;
  let releaseTimer: ReturnType<typeof setTimeout> | null = null;
  let safetyTimer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const set = (value: boolean) => {
    if (pressed === value) return;
    pressed = value;
    for (const listener of [...listeners]) listener();
  };
  const clearTimers = () => {
    if (releaseTimer !== null) clearTimeout(releaseTimer);
    if (safetyTimer !== null) clearTimeout(safetyTimer);
    releaseTimer = null;
    safetyTimer = null;
  };
  const release = () => {
    clearTimers();
    set(false);
  };
  const onDown = (e: Event) => {
    // רק הכפתור הראשי: לחיצה ימנית פותחת תפריט, ואחריו לא תמיד מגיעה עזיבה.
    if ((e as { button?: number }).button !== 0) return;
    clearTimers();
    safetyTimer = setTimeout(release, PRESS_HOLD_SAFETY_MS);
    set(true);
  };
  const onUp = () => {
    if (!pressed || releaseTimer !== null) return;
    releaseTimer = setTimeout(release, 0);
  };

  const attach = () => {
    target.addEventListener('pointerdown', onDown, true);
    for (const type of RELEASE_EVENTS) target.addEventListener(type, onUp, true);
    // החלון איבד את המיקוד באמצע לחיצה: העזיבה כבר לא תגיע אליו.
    target.addEventListener('blur', release);
  };
  const detach = () => {
    target.removeEventListener('pointerdown', onDown, true);
    for (const type of RELEASE_EVENTS) target.removeEventListener(type, onUp, true);
    target.removeEventListener('blur', release);
    clearTimers();
    pressed = false;
  };

  return {
    isPressed: () => pressed,
    subscribe(listener) {
      if (listeners.size === 0) attach();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) detach();
      };
    },
  };
}

let windowHold: PressHold | null = null;
function pressHold(): PressHold {
  windowHold ??= createPressHold(window);
  return windowHold;
}
const subscribe = (listener: () => void) => pressHold().subscribe(listener);
const isPressed = () => pressHold().isPressed();
const notPressed = () => false;

/**
 * value כפי שהיה ברגע הלחיצה, כל עוד כפתור העכבר לחוץ; אחרת value עצמו.
 * key מזהה את מה שמוצג (למשל השקופית): כשהוא משתנה באמצע לחיצה, מוצג מיד
 * value החדש, כדי ששקופית אחרת לא תציג לרגע את הבעיות של הקודמת.
 */
export function useHeldWhilePressed<T>(value: T, key: unknown): T {
  const pressed = useSyncExternalStore(subscribe, isPressed, notPressed);
  const held = useRef({ key, value });
  if (!pressed || held.current.key !== key) held.current = { key, value };
  return held.current.value;
}
