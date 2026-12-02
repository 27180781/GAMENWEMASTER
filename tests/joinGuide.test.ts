/**
 * «איך עונים» (setting.showJoinGuide, src/app/joinGuide.ts): הצעדים לפי מקור
 * ההצבעות, מתי הרווח בלובי פותח את ההדרכה, וקריאת השדה מהקובץ.
 */

import { describe, expect, it } from 'vitest';
import { parseGameFile } from '../src/engine/index.ts';
import { joinGuideAutoOpens, joinGuideMode, joinGuideSteps } from '../src/app/joinGuide.ts';
import { fourAnswers, rawGame, rawSlide } from './helpers.ts';

const SLIDE = rawSlide({ id: 1, type: 'trivia', que: 'ש', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 15 });

function parsed(value: unknown) {
  const raw = rawGame([SLIDE]);
  if (value !== undefined) (raw.setting as Record<string, unknown>).showJoinGuide = value;
  return parseGameFile(raw).setting.showJoinGuide;
}

describe('showJoinGuide בקובץ', () => {
  it('רק true מדליק', () => {
    expect(parsed(true)).toBe(true);
    expect(parsed(undefined)).toBe(false);
    expect(parsed('true')).toBe(false);
    expect(parsed(1)).toBe(false);
    expect(parsed(false)).toBe(false);
  });
});

describe('joinGuideMode', () => {
  it('לפי מקור ההצבעות', () => {
    expect(joinGuideMode({ useSocket: true, useClicker: false })).toBe('phones');
    expect(joinGuideMode({ useSocket: false, useClicker: true })).toBe('clickers');
    expect(joinGuideMode({ useSocket: true, useClicker: true })).toBe('both');
    expect(joinGuideMode({ useSocket: false, useClicker: false })).toBeNull();
  });
});

describe('joinGuideAutoOpens', () => {
  const base = { showJoinGuide: true, mode: 'phones' as const, shownThisRun: false, syntheticCrowd: false };
  it('פעם אחת, רק כשדלוק ויש מקור הצבעות אמיתי', () => {
    expect(joinGuideAutoOpens(base)).toBe(true);
    expect(joinGuideAutoOpens({ ...base, showJoinGuide: false })).toBe(false);
    expect(joinGuideAutoOpens({ ...base, shownThisRun: true })).toBe(false);
    expect(joinGuideAutoOpens({ ...base, syntheticCrowd: true })).toBe(false);
    expect(joinGuideAutoOpens({ ...base, mode: null })).toBe(false);
  });
});

describe('joinGuideSteps', () => {
  const input = { dial: '1700-111-948', code: '2047', hasQr: false, ansIsNumber: false };
  it('טלפונים: חיוג, קוד, הקשה, שם', () => {
    const steps = joinGuideSteps({ ...input, mode: 'phones' });
    expect(steps.map((s) => s.id)).toEqual(['dial', 'code', 'press-phone', 'names']);
    expect(steps[0]!.visual).toEqual({ kind: 'big', value: '1700-111-948', ltr: true });
    expect(steps[1]!.visual).toEqual({ kind: 'big', value: '2047', ltr: true });
    expect(steps[2]!.text).toContain('A = מקש 1');
  });
  it('תשובות ממוספרות', () => {
    const steps = joinGuideSteps({ ...input, mode: 'phones', ansIsNumber: true });
    expect(steps[2]!.text).toContain('תשובה 1 = מקש 1');
  });
  it('שלטים: רק השלט והשם', () => {
    expect(joinGuideSteps({ ...input, mode: 'clickers' }).map((s) => s.id)).toEqual(['press-clicker', 'names']);
  });
  it('שניהם: הטלפון ואחריו השלט', () => {
    expect(joinGuideSteps({ ...input, mode: 'both' }).map((s) => s.id)).toEqual([
      'dial',
      'code',
      'press-phone',
      'press-clicker',
      'names',
    ]);
  });
  it('בלי קוד ידוע ועם QR', () => {
    const steps = joinGuideSteps({ ...input, mode: 'phones', code: '', hasQr: true });
    expect(steps[0]!.text).toContain('לסרוק');
    expect(steps[1]!.visual).toEqual({ kind: 'big', value: '····', ltr: true });
  });
});
