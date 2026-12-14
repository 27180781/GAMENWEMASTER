/**
 * המהדורה החינמית (src/edition.ts, src/engine/freeEdition.ts): מה יורד מהמשחק
 * בטעינה, ומה העורך מציע.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepsSlideInFreeEdition, stripForFreeEdition } from '../src/engine/freeEdition.ts';
import { fourAnswers, rawGame, rawSlide } from './helpers.ts';

const slide = (type: string, extra: Record<string, unknown> = {}) => ({
  type,
  id: 1,
  question: { que: 'שאלה', answers: [{ ans: 'א', correct: true }], askedBy: 'דוד' },
  setting: { allowChangeVote: true, majorityDecides: false, descendingScore: { active: true }, liveVoteCounts: true },
  narration: { question: 'x' },
  ...extra,
});

const game = () => ({
  name: 'משחק',
  room: 2047,
  setting: {
    gameType: 'conquest_team',
    gameTypeSettings: { conquest: { board: 24 } },
    visualTheme: 'neon',
    winnersStyle: 'cards',
    narration: { bank: {} },
    hostVideo: true,
    secretPrize: 'פרס',
    showJoinGuide: true,
    showAllCorrect: true,
    joinDial: '1700',
    phonesUntil: '2027-01-01',
    limit: { type: 'phones', number: 50 },
    mainColor: '#fff',
  },
  questions: [
    slide('trivia'),
    slide('bet'),
    slide('function', { function: { action: 'draw', draw: {} } }),
    slide('function', { function: { action: 'api', api: { url: 'x' } } }),
    slide('function', { function: { action: 'screen', screen: { type: 'leaderboard' } } }),
    slide('trivia', { double: { n: 1 } }),
    slide('subject', { doubleIntro: { n: 1 } }),
    slide('trivia', { setting: { majorityDecides: true } }),
    slide('poll'),
  ],
});

describe('stripForFreeEdition', () => {
  it('drops full-edition game settings and forces clickers', () => {
    const out = stripForFreeEdition(game()) as ReturnType<typeof game>;
    expect(out.room).toBeUndefined();
    expect(out.setting).toEqual({
      gameType: 'classic',
      visualTheme: 'classic',
      winnersStyle: 'stage',
      limit: { type: 'clickers', number: 50 },
      mainColor: '#fff',
    });
  });

  it('keeps only free slide types and actions', () => {
    const out = stripForFreeEdition(game()) as { questions: { type: string; function?: { action: string } }[] };
    expect(out.questions.map((s) => s.type)).toEqual(['trivia', 'function', 'survey', 'poll']);
    expect(out.questions[1]?.function?.action).toBe('screen');
  });

  it('strips full-edition slide fields', () => {
    const out = stripForFreeEdition(game()) as {
      questions: { narration?: unknown; question: { askedBy?: unknown }; setting: unknown }[];
    };
    const first = out.questions[0]!;
    expect(first.narration).toBeUndefined();
    expect(first.question.askedBy).toBeUndefined();
    expect(first.setting).toEqual({ allowChangeVote: true });
  });

  it('«הרוב קובע» on an image-answers slide stays an image slide (not a survey)', () => {
    const input = { ...game(), questions: [slide('ans_images', { setting: { majorityDecides: true } }), slide('multiselect', { setting: { majorityDecides: true } })] };
    const out = stripForFreeEdition(input) as { questions: { type: string; setting: Record<string, unknown> }[] };
    expect(out.questions.map((q) => q.type)).toEqual(['ans_images', 'survey']);
    expect(out.questions[0]?.setting['majorityDecides']).toBeUndefined();
  });

  it('does not mutate its input', () => {
    const input = game();
    const before = JSON.stringify(input);
    stripForFreeEdition(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('passes non-objects through', () => {
    expect(stripForFreeEdition(null)).toBeNull();
    expect(stripForFreeEdition('x')).toBe('x');
    expect(keepsSlideInFreeEdition(null)).toBe(true);
  });
});

describe('edition switch', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('full edition (default) offers everything', async () => {
    vi.resetModules();
    const { IS_FREE_EDITION } = await import('../src/edition.ts');
    const { PICKABLE_SLIDE_TYPES, SLIDE_TYPES, pickableAction } = await import('../src/app/slideEdit.ts');
    const { advancedSettingsFor } = await import('../src/app/slideAdvanced.ts');
    const { HIDDEN_SETTINGS } = await import('../src/app/editorLayout.ts');
    expect(IS_FREE_EDITION).toBe(false);
    expect(PICKABLE_SLIDE_TYPES).toBe(SLIDE_TYPES);
    expect(pickableAction('draw')).toBe(true);
    expect(advancedSettingsFor('trivia')).toContain('descendingScore');
    expect(HIDDEN_SETTINGS).not.toContain('visualTheme');
  });

  it('free edition hides full-only choices in the editor', async () => {
    vi.stubEnv('VITE_EDITION', 'free');
    vi.resetModules();
    const { IS_FREE_EDITION } = await import('../src/edition.ts');
    const { PICKABLE_SLIDE_TYPES, pickableAction } = await import('../src/app/slideEdit.ts');
    const { advancedSettingsFor } = await import('../src/app/slideAdvanced.ts');
    const { HIDDEN_SETTINGS } = await import('../src/app/editorLayout.ts');
    expect(IS_FREE_EDITION).toBe(true);
    expect(PICKABLE_SLIDE_TYPES.map((t) => t.value)).not.toContain('bet');
    expect(PICKABLE_SLIDE_TYPES.map((t) => t.value)).toContain('trivia');
    expect(pickableAction('screen')).toBe(true);
    expect(pickableAction('draw')).toBe(false);
    expect(pickableAction('api')).toBe(false);
    expect(advancedSettingsFor('trivia')).not.toContain('descendingScore');
    expect(advancedSettingsFor('trivia')).toContain('firstClicker');
    expect(HIDDEN_SETTINGS).toEqual(expect.arrayContaining(['visualTheme', 'gameType', 'winnersStyle']));
  });

  it('free edition strips games on load', async () => {
    vi.stubEnv('VITE_EDITION', 'free');
    vi.resetModules();
    const { parseGameFileLenient } = await import('../src/engine/loader.ts');
    const trivia = rawSlide({ id: 1, type: 'trivia', que: 'ש', answers: fourAnswers(1), scoreForQue: 7, timeForQue: 15 });
    const bet = { ...rawSlide({ id: 2, type: 'trivia', que: 'ה', answers: fourAnswers(1) }), type: 'bet' };
    const raw = rawGame([trivia, bet], {});
    (raw['setting'] as Record<string, unknown>)['visualTheme'] = 'neon';
    const res = parseGameFileLenient(raw) as { game?: { questions: { type: string }[]; setting: { visualTheme?: string } } };
    expect(res.game?.questions.map((s) => s.type)).toEqual(['trivia']);
    expect(res.game?.setting.visualTheme).toBe('classic');
  });
});
