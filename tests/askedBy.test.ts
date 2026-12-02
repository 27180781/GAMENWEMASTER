/**
 * «שאלה של…» (question.askedBy): שם האורח שכתב את השאלה, כתווית בכותרת.
 */
import { describe, expect, it } from 'vitest';
import { ASKED_BY_MAX, askedByLabel, slideAskedBy } from '../src/app/askedBy.ts';
import { fourAnswers, makeGame, rawSlide } from './helpers.ts';

const slide = (type: string, askedBy?: unknown) =>
  ({ type, question: { que: 'שאלה', askedBy } }) as unknown as Parameters<typeof slideAskedBy>[0];

describe('slideAskedBy', () => {
  it('returns the cleaned name on question slides', () => {
    expect(slideAskedBy(slide('trivia', '  דוד   כהן '))).toBe('דוד כהן');
    expect(slideAskedBy(slide('survey', 'שרה'))).toBe('שרה');
    expect(slideAskedBy(slide('ans_images', 'רבקה'))).toBe('רבקה');
  });

  it('ignores missing, empty and non-string values', () => {
    expect(slideAskedBy(slide('trivia'))).toBeNull();
    expect(slideAskedBy(slide('trivia', '   '))).toBeNull();
    expect(slideAskedBy(slide('trivia', 42))).toBeNull();
  });

  it('shows nothing on slides without a question', () => {
    for (const t of ['media', 'subject', 'function', 'bet']) expect(slideAskedBy(slide(t, 'דוד'))).toBeNull();
  });

  it('cuts a long name and strips control characters', () => {
    expect(Array.from(slideAskedBy(slide('trivia', 'א'.repeat(90)))!)).toHaveLength(ASKED_BY_MAX);
    expect(slideAskedBy(slide('trivia', 'דוד\n\tכהן'))).toBe('דוד כהן');
  });

  it('labels it', () => {
    expect(askedByLabel('דוד')).toBe('✍️ שאלה של דוד');
  });
});

describe('schema', () => {
  it('keeps question.askedBy and drops a bad value without failing the slide', () => {
    const make = (id: number, askedBy: unknown) => {
      const raw = rawSlide({ id, type: 'trivia', que: 'שאלה', scoreForQue: 3, timeForQue: 15, answers: fourAnswers(1) });
      return { ...raw, question: { ...(raw.question as object), askedBy } };
    };
    const game = makeGame([make(1, 'דוד'), make(2, { x: 1 })]);
    expect(slideAskedBy(game.questions[0]!)).toBe('דוד');
    expect(slideAskedBy(game.questions[1]!)).toBeNull();
  });
});
