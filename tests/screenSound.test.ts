/**
 * המנגינה של שקופית «מסך» (src/app/screenSound.ts, בקשת לקוחה 2026-12-04): טבלת מובילים
 * מנגנת את צליל טבלת המובילים, ומנגינה שנבחרה לשקופית גוברת.
 */

import { describe, expect, it } from 'vitest';
import { parseGameFile } from '../src/engine/index.ts';
import { screenSlideSoundSrc } from '../src/app/screenSound.ts';
import { mediaFields } from '../src/app/mediaFields.ts';
import { rawGame, rawSlide } from './helpers.ts';

function screen(id: number, screenCfg: Record<string, unknown>) {
  return { ...rawSlide({ id, type: 'subject' }), type: 'function', function: { action: 'screen', screen: screenCfg } };
}

const game = parseGameFile(
  rawGame([
    screen(1, { type: 'leaderboard' }),
    screen(2, { type: 'leaderboard', music: { src: 'own-leaders.mp3' } }),
    screen(3, { type: 'winners' }),
    screen(4, { type: 'winners', music: { src: ' drama.mp3 ' } }),
    rawSlide({ id: 5, type: 'subject' }),
  ]),
);
const [lb, lbOwn, win, winOwn, subject] = game.questions;

describe('המנגינה של שקופית «מסך»', () => {
  it('★ כל טבלת מובילים מנגנת את צליל טבלת המובילים', () => {
    expect(screenSlideSoundSrc(lb, 'list.mp3')).toBe('list.mp3');
    expect(screenSlideSoundSrc(lb, null)).toBe('');
  });

  it('★ מנגינה שנבחרה לשקופית גוברת, בשני סוגי המסכים', () => {
    expect(screenSlideSoundSrc(lbOwn, 'list.mp3')).toBe('own-leaders.mp3');
    expect(screenSlideSoundSrc(winOwn, 'list.mp3')).toBe('drama.mp3');
  });

  it('★ מסך מנצחים בלי מנגינה שנבחרה — שקט כמו קודם; שקופית אחרת — כלום', () => {
    expect(screenSlideSoundSrc(win, 'list.mp3')).toBe('');
    expect(screenSlideSoundSrc(subject, 'list.mp3')).toBe('');
  });

  it('★ המנגינה נטענת מראש וממופה בחבילת האופליין', () => {
    const labels = mediaFields(game).map((f) => f.get());
    expect(labels).toContain('own-leaders.mp3');
  });
});
