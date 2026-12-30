import { describe, expect, it } from 'vitest';
import { checkGame, checkSlide, fieldLevel, fixSlide } from '../src/app/slideCheck.ts';
import { importedSlide } from '../src/app/questionImport.ts';
import type { GameFile, Slide } from '../src/engine/index.ts';
import { newGameFile } from '../src/app/newGame.ts';
import { DEFAULT_LICENSE } from '../src/app/gameLicense.ts';

function trivia(question = 'מה בירת ישראל?', answers = ['ירושלים', 'חיפה', 'אילת', 'צפת']): Slide {
  return importedSlide({ row: 0, question, type: 'trivia', answers, correctIndex: 0 }, 1);
}

function withType(slide: Slide, type: Slide['type']): Slide {
  return { ...slide, type };
}

const texts = (slide: Slide) => checkSlide(slide).map((i) => `${i.level}:${i.field}`);

describe('checkSlide — votable slides', () => {
  it('a complete trivia question has no issues', () => {
    expect(checkSlide(trivia())).toEqual([]);
  });

  it('flags a missing question text, and the default text as a warning', () => {
    expect(texts(trivia(''))).toContain('error:que');
    expect(texts(trivia('שאלה חדשה'))).toContain('warn:que');
  });

  it('a slide with nothing written in it gets one message, not one per field', () => {
    expect(texts(trivia('', ['', '', '', '']))).toEqual(['error:que']);
    expect(texts(withType(trivia('', ['', '']), 'ans_images'))).toEqual(['error:que']);
    // משהו כבר נכתב: מכאן כל שדה חסר מסומן
    expect(texts(trivia('', ['ירושלים', '', '', '']))).toContain('error:ans:1');
  });

  it('empty answers share one message that marks all of their fields', () => {
    const issues = checkSlide(trivia('שאלה', ['ירושלים', '', '', '']));
    const empty = issues.filter((i) => i.text.includes('ריק'));
    expect(empty.map((i) => i.text)).toEqual(['תשובות 2, 3 ו-4 ריקות.']);
    expect(fieldLevel(issues, 'ans:1')).toBe('error');
    expect(fieldLevel(issues, 'ans:3')).toBe('error');
    expect(fieldLevel(issues, 'ans:0')).toBeNull();
    const one = checkSlide(trivia('שאלה', ['ירושלים', '', 'חיפה', 'צפת']));
    expect(one.map((i) => i.text)).toContain('תשובה 2 ריקה.');
  });

  it('flags image mode without an image', () => {
    const slide = trivia();
    const image = { ...slide, question: { ...slide.question, queMode: 'image', src: '' } };
    expect(texts(image)).toContain('error:questionImage');
    const ok = { ...slide, question: { ...slide.question, queMode: 'image', src: 'Assets/q.png' } };
    expect(texts(ok)).not.toContain('error:questionImage');
  });

  it('flags empty, placeholder and duplicate answers', () => {
    const issues = texts(trivia('שאלה', ['ירושלים', '', 'תשובה 3', 'ירושלים']));
    expect(issues).toContain('error:ans:1');
    expect(issues).toContain('warn:ans:2');
    expect(issues).toContain('warn:ans:3');
    expect(issues).not.toContain('error:ans:0');
  });

  it('flags trivia without a correct answer, and all answers correct', () => {
    const slide = trivia();
    const none = {
      ...slide,
      question: {
        ...slide.question,
        answers: slide.question.answers.map((a) => ({ ...a, correct: false })),
      },
    };
    expect(texts(none)).toContain('error:correct');
    const all = {
      ...slide,
      question: {
        ...slide.question,
        answers: slide.question.answers.map((a) => ({ ...a, correct: true })),
      },
    };
    expect(texts(all)).toContain('warn:correct');
    // «הרוב קובע» — אין תשובה נכונה מראש, וזה בסדר
    const majority = { ...none, setting: { ...none.setting, majorityDecides: true } };
    expect(texts(majority)).not.toContain('error:correct');
  });

  it('a survey needs no correct answer', () => {
    const slide = withType(trivia(), 'survey');
    const survey = {
      ...slide,
      question: {
        ...slide.question,
        answers: slide.question.answers.map((a) => ({ ...a, correct: false })),
      },
    };
    expect(checkSlide(survey)).toEqual([]);
  });

  it('flags a zero timer as an error and a zero score as a warning', () => {
    const slide = trivia();
    expect(texts({ ...slide, question: { ...slide.question, timeForQue: 0 } })).toContain(
      'error:time',
    );
    expect(texts({ ...slide, question: { ...slide.question, scoreForQue: 0 } })).toContain(
      'warn:score',
    );
    const survey = withType(slide, 'survey');
    expect(texts({ ...survey, question: { ...survey.question, scoreForQue: 0 } })).not.toContain(
      'warn:score',
    );
  });

  it('warns when the image beside the question is a video', () => {
    const slide = trivia();
    expect(texts({ ...slide, question: { ...slide.question, src: 'Assets/clip.mp4' } })).toContain(
      'warn:questionImage',
    );
    expect(texts({ ...slide, question: { ...slide.question, src: 'Assets/pic.jpg' } })).toEqual([]);
  });
});

describe('checkSlide — image answers', () => {
  const images = (answers: string[], correct = [true, false]): Slide => {
    const slide = withType(trivia('איזו תמונה?', answers), 'ans_images');
    return {
      ...slide,
      question: {
        ...slide.question,
        answers: slide.question.answers.map((a, i) => ({ ...a, correct: correct[i] ?? false })),
      },
    };
  };

  it('accepts image files and links', () => {
    expect(checkSlide(images(['Assets/a.png', 'trivia-media://k/_edits/b.jpg']))).toEqual([]);
    expect(checkSlide(images(['data:image/png;base64,AAAA', 'blob:abc']))).toEqual([]);
  });

  it('flags text, missing and non-image answers', () => {
    const issues = texts(images(['תשובה 1', '', 'Assets/clip.mp4'], [true, false, false]));
    expect(issues).toContain('error:ans:0');
    expect(issues).toContain('error:ans:1');
    expect(issues).toContain('error:ans:2');
  });

  it('warns that no correct image means survey-like scoring', () => {
    expect(texts(images(['Assets/a.png', 'Assets/b.png'], [false, false]))).toContain(
      'warn:correct',
    );
    expect(texts(images(['Assets/a.png', 'Assets/b.png'], [true, true]))).toContain('warn:correct');
  });
});

describe('checkSlide — media, subject and function slides', () => {
  const media = (patch: Partial<Slide>): Slide => ({ ...withType(trivia(), 'media'), ...patch });

  it('a media slide needs a file to show', () => {
    expect(texts(media({}))).toContain('error:openMedia');
    expect(checkSlide(media({ openMedia: { src: 'Assets/v.mp4' } }))).toEqual([]);
  });

  it('offers to move a file picked in the old field', () => {
    const base = media({});
    const slide = { ...base, question: { ...base.question, src: 'Assets/v.mp4' } };
    const issue = checkSlide(slide).find((i) => i.field === 'openMedia');
    expect(issue?.fix).toBe('srcToOpen');
    const fixed = fixSlide(slide, 'srcToOpen');
    expect(fixed.openMedia.src).toBe('Assets/v.mp4');
    expect(fixed.question.src).toBe('');
    expect(checkSlide(fixed)).toEqual([]);
  });

  it('a background image alone is fine, a background video is silent', () => {
    expect(checkSlide(media({ backgroundMedia: { src: 'Assets/bg.jpg' } }))).toEqual([]);
    const silent = media({ backgroundMedia: { src: 'Assets/bg.mp4' } });
    expect(checkSlide(silent).map((i) => i.fix)).toContain('bgToOpen');
    const fixed = fixSlide(silent, 'bgToOpen');
    expect(fixed.openMedia.src).toBe('Assets/bg.mp4');
    expect(fixed.backgroundMedia.src).toBe('');
  });

  it('warns about an empty subject slide', () => {
    const base = withType(trivia(''), 'subject');
    expect(texts(base)).toContain('warn:que');
    expect(checkSlide({ ...base, question: { ...base.question, que: 'פרק א' } })).toEqual([]);
  });

  it('a subject slide takes an image or a song, not a video', () => {
    const base = withType(trivia('פרק א'), 'subject');
    const withSrc = (src: string, queMode: 'text' | 'image' = 'text'): Slide => ({
      ...base,
      question: { ...base.question, src, queMode },
    });
    expect(checkSlide(withSrc('Assets/pic.jpg'))).toEqual([]);
    expect(checkSlide(withSrc('Assets/song.mp3'))).toEqual([]);
    expect(texts(withSrc('Assets/clip.mp4'))).toContain('warn:questionImage');
    expect(texts(withSrc('', 'image'))).toContain('error:questionImage');
    expect(texts(withSrc('Assets/song.mp3', 'image'))).toContain('error:questionImage');
    expect(checkSlide(withSrc('Assets/pic.jpg', 'image'))).toEqual([]);
  });

  it('a function slide needs an action', () => {
    const base = withType(trivia(), 'function');
    expect(texts(base)).toContain('error:function');
    expect(
      checkSlide({ ...base, function: { action: 'screen', screen: { type: 'winners' } } } as Slide),
    ).toEqual([]);
  });

  it('warns about files that come from the internet', () => {
    expect(texts(media({ openMedia: { src: 'https://example.com/v.mp4' } }))).toContain(
      'warn:media',
    );
    expect(texts(media({ openMedia: { src: 'https://youtu.be/dQw4w9WgXcQ' } }))).toContain(
      'warn:media',
    );
  });
});

describe('checkGame', () => {
  function game(questions: Slide[]): GameFile {
    return { ...newGameFile({ name: 'בדיקה', license: DEFAULT_LICENSE }), questions } as GameFile;
  }

  it('collects slide issues with their position', () => {
    const result = checkGame(game([trivia(), trivia('')]));
    expect(result.errors).toBe(1);
    expect(result.issues[0]).toMatchObject({ index: 1, field: 'que', level: 'error' });
  });

  it('flags a game without questions and without a name', () => {
    const result = checkGame({ ...game([withType(trivia('כותרת'), 'subject')]), name: ' ' });
    expect(result.issues.filter((i) => i.index === null).map((i) => i.field)).toEqual([
      'name',
      'answers',
    ]);
  });

  it('a bet needs a deciding question after it', () => {
    const bet = withType(trivia('כמה תהמרו?', ['בלי', 'חצי']), 'bet');
    const betSlide: Slide = {
      ...bet,
      question: {
        ...bet.question,
        answers: bet.question.answers.map((a) => ({ ...a, correct: false })),
      },
    };
    expect(checkGame(game([betSlide])).issues.some((i) => i.index === 0)).toBe(true);
    expect(checkGame(game([betSlide, trivia()])).issues.some((i) => i.index === 0)).toBe(false);
  });
});

describe('fieldLevel', () => {
  it('prefers errors over warnings', () => {
    const issues = checkSlide(trivia('שאלה', ['', 'תשובה 2']));
    expect(fieldLevel(issues, 'ans:0')).toBe('error');
    expect(fieldLevel(issues, 'ans:1')).toBe('warn');
    expect(fieldLevel(issues, 'que')).toBeNull();
  });
});
