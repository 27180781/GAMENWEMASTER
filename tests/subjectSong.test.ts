/**
 * שיר ברקע של שקופית טקסט: קובץ שמע ב-question.src של שקופית subject מתנגן כל
 * עוד השקופית על המסך (בלולאה, בלי אייקון על המסך). תמונה או ריק לא מנגנים כלום,
 * ושקופית שנוסחה הוא תמונה (queMode "image") נשארת כמו שהייתה.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { parseGameFile, type Slide } from '../src/engine/index.ts';
import { SubjectSlide, subjectSongSrc } from '../src/render/SubjectSlide.tsx';
import { rawGame, rawSlide } from './helpers.ts';

const SONG = 'https://media.example/questions/x/song.mp3';

function subject(src: string, settings?: Record<string, unknown>): Slide {
  const raw = rawGame([
    rawSlide({ id: 1, type: 'subject', que: 'מזל טוב!', questionSrc: src }),
  ]) as {
    questions: { question: Record<string, unknown> }[];
  };
  if (settings) Object.assign(raw.questions[0]!.question, settings);
  return parseGameFile(raw).questions[0]!;
}

describe('subject slide song', () => {
  it('plays an audio file from question.src under the text', () => {
    const slide = subject(SONG);
    expect(subjectSongSrc(slide)).toBe(SONG);
    const html = renderToStaticMarkup(createElement(SubjectSlide, { slide, command: null }));
    expect(html).toContain('<audio');
    expect(html).toContain('loop');
    expect(html).toContain('subject-song');
    expect(html).toContain('מזל טוב!');
  });

  it('plays nothing for an image, an empty slot or an image prompt', () => {
    expect(subjectSongSrc(subject(''))).toBe('');
    expect(subjectSongSrc(subject('https://media.example/a.jpg'))).toBe('');
    expect(subjectSongSrc(subject(SONG, { queMode: 'image' }))).toBe('');
    const html = renderToStaticMarkup(
      createElement(SubjectSlide, { slide: subject('https://media.example/a.jpg'), command: null }),
    );
    expect(html).not.toContain('<audio');
  });
});

describe('subject slide image', () => {
  it('shows an image from question.src next to the text, in the same slide', () => {
    const slide = subject('https://media.example/a.jpg');
    const html = renderToStaticMarkup(createElement(SubjectSlide, { slide, command: null }));
    expect(html).toContain('subject-slide--with-image');
    expect(html).toContain('subject-side-image');
    expect(html).toContain('src="https://media.example/a.jpg"');
    expect(html).toContain('מזל טוב!');
  });

  it('keeps a text-only slide and an image prompt as they were', () => {
    for (const slide of [subject(''), subject(SONG)]) {
      const html = renderToStaticMarkup(createElement(SubjectSlide, { slide, command: null }));
      expect(html).not.toContain('subject-side-image');
      expect(html).not.toContain('subject-slide--with-image');
    }
    const prompt = renderToStaticMarkup(
      createElement(SubjectSlide, {
        slide: subject('https://media.example/a.jpg', { queMode: 'image' }),
        command: null,
      }),
    );
    expect(prompt).toContain('subject-slide--image');
    expect(prompt).not.toContain('subject-side-image');
  });
});
