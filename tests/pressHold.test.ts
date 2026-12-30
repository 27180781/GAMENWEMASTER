import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPressHold, PRESS_HOLD_SAFETY_MS } from '../src/render/pressHold.ts';

const ev = (type: string, button = 0) => Object.assign(new Event(type), { button });

/**
 * EventTarget כמו בדפדפן: מאזין שנרשם עם capture יורד רק עם capture. ב-EventTarget
 * של Node ההסרה עם capture לא מסירה כלום, ולכן הבדיקה לא נשענת עליו.
 */
class BrowserLikeTarget {
  private readonly listeners = new Map<string, Set<(e: Event) => void>>();
  private key(type: string, options?: boolean | AddEventListenerOptions) {
    const capture = typeof options === 'boolean' ? options : options?.capture === true;
    return `${type}|${capture}`;
  }
  addEventListener(type: string, fn: (e: Event) => void, options?: boolean | AddEventListenerOptions) {
    const k = this.key(type, options);
    if (!this.listeners.has(k)) this.listeners.set(k, new Set());
    this.listeners.get(k)!.add(fn);
  }
  removeEventListener(type: string, fn: (e: Event) => void, options?: boolean | EventListenerOptions) {
    this.listeners.get(this.key(type, options))?.delete(fn);
  }
  dispatchEvent(e: Event) {
    for (const capture of [true, false]) {
      for (const fn of [...(this.listeners.get(`${e.type}|${capture}`) ?? [])]) fn(e);
    }
    return true;
  }
}
const newTarget = () => new BrowserLikeTarget() as unknown as EventTarget;

describe('createPressHold — «שלא יזוז מתחת לעכבר»', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('לוחץ בכפתור הראשי, ומשחרר רק אחרי שהלחיצה (click) כבר נשלחה', () => {
    const target = newTarget();
    const hold = createPressHold(target);
    const seen: boolean[] = [];
    hold.subscribe(() => seen.push(hold.isPressed()));

    expect(hold.isPressed()).toBe(false);
    target.dispatchEvent(ev('pointerdown'));
    expect(hold.isPressed()).toBe(true);
    target.dispatchEvent(ev('pointerup'));
    // ה-click מגיע באותו תור של העזיבה: עדיין לחוץ
    expect(hold.isPressed()).toBe(true);
    vi.advanceTimersByTime(0);
    expect(hold.isPressed()).toBe(false);
    expect(seen).toEqual([true, false]);
  });

  it('לחיצה ימנית לא מקפיאה כלום', () => {
    const target = newTarget();
    const hold = createPressHold(target);
    hold.subscribe(() => {});
    target.dispatchEvent(ev('pointerdown', 2));
    expect(hold.isPressed()).toBe(false);
  });

  it('לחיצה כפולה מהירה: העזיבה הראשונה לא משחררת את הלחיצה השנייה', () => {
    const target = newTarget();
    const hold = createPressHold(target);
    hold.subscribe(() => {});
    target.dispatchEvent(ev('pointerdown'));
    target.dispatchEvent(ev('pointerup'));
    target.dispatchEvent(ev('pointerdown'));
    vi.advanceTimersByTime(0);
    expect(hold.isPressed()).toBe(true);
    target.dispatchEvent(ev('pointerup'));
    vi.advanceTimersByTime(0);
    expect(hold.isPressed()).toBe(false);
  });

  it('בלי עזיבה (גרירה, חלון שאיבד מיקוד) לא נשאר תקוע', () => {
    const target = newTarget();
    const hold = createPressHold(target);
    hold.subscribe(() => {});

    target.dispatchEvent(ev('pointerdown'));
    target.dispatchEvent(ev('pointercancel'));
    vi.advanceTimersByTime(0);
    expect(hold.isPressed()).toBe(false);

    target.dispatchEvent(ev('pointerdown'));
    target.dispatchEvent(ev('blur'));
    expect(hold.isPressed()).toBe(false);

    target.dispatchEvent(ev('pointerdown'));
    vi.advanceTimersByTime(PRESS_HOLD_SAFETY_MS - 1);
    expect(hold.isPressed()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(hold.isPressed()).toBe(false);
  });

  it('מאזין לאירועים רק כל עוד מישהו מציג משהו מוקפא', () => {
    const target = newTarget();
    const hold = createPressHold(target);
    target.dispatchEvent(ev('pointerdown'));
    expect(hold.isPressed()).toBe(false);

    const off = hold.subscribe(() => {});
    target.dispatchEvent(ev('pointerdown'));
    expect(hold.isPressed()).toBe(true);
    off();
    expect(hold.isPressed()).toBe(false);
    target.dispatchEvent(ev('pointerdown'));
    expect(hold.isPressed()).toBe(false);
  });
});
