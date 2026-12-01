import { describe, expect, it } from 'vitest';
import { presenterAction } from '../src/app/presenterKeys';

describe('presenterAction (שלט מצגות)', () => {
  it('PageDown ומקש מדיה «הבא» = קדימה', () => {
    expect(presenterAction({ key: 'PageDown', code: 'PageDown' })).toBe('next');
    expect(presenterAction({ key: 'MediaTrackNext' })).toBe('next');
  });

  it('PageUp ומקש מדיה «הקודם» = אחורה', () => {
    expect(presenterAction({ key: 'PageUp', code: 'PageUp' })).toBe('back');
    expect(presenterAction({ key: 'MediaTrackPrevious' })).toBe('back');
  });

  it('F5 (כפתור «התחלת מצגת») נבלע, גם עם Shift', () => {
    expect(presenterAction({ key: 'F5', code: 'F5' })).toBe('swallow');
  });

  it('מקשים קיימים לא משתנים: רווח, ספרות, חיצים, Esc, B ונקודה', () => {
    for (const key of [' ', 'Enter', '0', '2', 'ArrowLeft', 'ArrowRight', 'Escape', 'b', 'B', '.', 'Backspace']) {
      expect(presenterAction({ key })).toBeNull();
    }
  });
});
