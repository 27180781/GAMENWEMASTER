/**
 * מצב המסך שיוצא למסך הצפייה (src/live/snapshot.ts) — מה מוסתר ומה עובר.
 *
 * הצופים הם גם המשתתפים, והקישור עובר הלאה בקלות. לכן: שום מספר טלפון, שום
 * מזהה משחק, שום תשובה נכונה לפני החשיפה ושום שקופית שעוד לא הגיעה — גם לא
 * בתעבורת הרשת (מי שפותח כלי מפתחים רואה בדיוק את ה-JSON הזה).
 */

import { describe, expect, it } from 'vitest';
import { GameEngine, type GameFile } from '../src/engine/index.ts';
import { addCategory, addGroup, assignGroupByNumber, EMPTY_ROSTER } from '../src/app/roster.ts';
import { mirrorEngine } from '../src/live/mirrorEngine.ts';
import {
  BLANK_IMAGE,
  LiveSnapshotBuilder,
  maskPhoneLike,
  type LiveHostInput,
} from '../src/live/snapshot.ts';
import { SILENCE } from '../src/live/soundTrack.ts';
import type { LiveVideo } from '../src/live/video/api.ts';
import type { GroupRailData, GroupRailMode } from '../src/app/groupRail.ts';
import type { RailPlayer } from '../src/render/QuestionSlide.tsx';
import { fourAnswers, makeGame, makeSnapshot, rawSlide } from './helpers.ts';

const GAME_ID = '6b1f3c2e-7a4d-4e1b-9c8f-0a1b2c3d4e5f';
const PHONES = ['0541234567', '0529876543', '0501112233'];
const T0 = 1_000_000;

function liveGame(): GameFile {
  const imageQuestion = rawSlide({
    id: 2,
    type: 'trivia',
    que: 'שם פנימי של התמונה',
    answers: fourAnswers(2),
    scoreForQue: 10,
    timeForQue: 20,
    questionSrc: 'https://cdn.example/q2-sharp.jpg',
    settings: { imageReveal: { active: true, blur: 48 } },
  });
  (imageQuestion.question as Record<string, unknown>).queMode = 'image';
  imageQuestion.backgroundMedia = { src: 'https://cdn.example/q2-sharp.jpg' };
  return makeGame(
    [
      rawSlide({
        id: 1,
        type: 'trivia',
        que: 'ש1',
        answers: fourAnswers(3),
        scoreForQue: 10,
        timeForQue: 15,
      }),
      imageQuestion,
      {
        ...rawSlide({ id: 3, type: 'media' }),
        type: 'function',
        function: {
          action: 'api',
          api: { url: 'https://secret.example/hook?key=abc', method: 'POST' },
        },
      },
      rawSlide({
        id: 4,
        type: 'trivia',
        que: 'שאלה סודית שעוד לא הגיעה',
        answers: fourAnswers(1),
        scoreForQue: 10,
        timeForQue: 15,
      }),
    ],
    { id: GAME_ID, room: 2047 },
  );
}

function rail(ids: string[]): RailPlayer[] {
  return ids.map((id) => ({ id, name: id, initial: id[0]!, color: '#FF6B6B' }));
}

function input(engine: GameEngine, over: Partial<LiveHostInput> = {}): LiveHostInput {
  return {
    stage: 'playing',
    game: engine.getGame(),
    state: engine.getState(),
    reveal: { questionShown: true, answersShown: 4, revealCorrect: false },
    timer: null,
    players: rail(PHONES),
    leaders: rail([PHONES[0]!, PHONES[2]!]),
    lobby: rail(PHONES),
    // המקרה הגרוע: אין שמות, המסך הראשי מציג את המספרים עצמם
    nameOf: (id) => id,
    roster: EMPTY_ROSTER,
    groupBonus: {},
    join: { show: true, code: '2047', qrUrl: 'https://join.example/?room=2047' },
    overlays: {
      leaders: false,
      votes: false,
      lobby: false,
      bet: false,
      groups: null,
      board: null,
      connect: null,
      raffle: null,
    },
    winnersRevealed: 0,
    scoresPage: 0,
    functionStatus: 'idle',
    functionDetail: '',
    paused: false,
    mediaStartedAt: null,
    sound: SILENCE,
    cues: [],
    applause: null,
    revealThumb: null,
    video: null,
    groupRail: null,
    ...over,
  };
}

function expectNoSecrets(json: string): void {
  for (const phone of PHONES) expect(json).not.toContain(phone);
  expect(json).not.toContain(GAME_ID);
  expect(json).not.toContain('secret.example');
  expect(json).not.toContain('שאלה סודית');
}

/** שקופית 1: פתיחת הצבעה ושלוש הצבעות (שתיים נכונות). */
function votingOnFirst(): GameEngine {
  const engine = new GameEngine(liveGame());
  engine.dispatch({ type: 'OPEN_VOTING', at: T0 });
  engine.dispatch({
    type: 'VOTE_SNAPSHOT',
    snapshot: makeSnapshot(1, 1, { [PHONES[0]!]: 3, [PHONES[1]!]: 1, [PHONES[2]!]: 3 }),
    at: T0 + 1000,
  });
  return engine;
}

describe('מצב המסך למסך הצפייה', () => {
  it('«כל מי שענה נכון» עובר לצופים רק אחרי החשיפה, בכינויים ובלי מספרי טלפון', () => {
    const engine = votingOnFirst();
    engine.dispatch({ type: 'ADVANCE', at: T0 + 2000 });
    const builder = new LiveSnapshotBuilder();
    const correct = [PHONES[2]!, PHONES[0]!];
    const open = { ...input(engine).overlays, correct };
    const before = builder.build(input(engine, { overlays: open }));
    expect(before.overlays.correct).toBeNull();
    const after = builder.build(
      input(engine, {
        overlays: open,
        reveal: { questionShown: true, answersShown: 4, revealCorrect: true },
      }),
    );
    expect(after.overlays.correct).toHaveLength(2);
    expect(after.overlays.correct!.map((a) => after.names[a])).toEqual(['050••••233', '054••••567']);
    expectNoSecrets(JSON.stringify(after));
    const closed = builder.build(
      input(engine, { reveal: { questionShown: true, answersShown: 4, revealCorrect: true } }),
    );
    expect(closed.overlays.correct).toBeNull();
  });

  it('הסתרת מספר טלפון: 3 ראשונות ו-3 אחרונות', () => {
    expect(maskPhoneLike('0541234567')).toBe('054••••567');
    expect(maskPhoneLike('+972-54-123-4567')).toBe('972••••••567');
    expect(maskPhoneLike('17')).toBe('17');
    expect(maskPhoneLike('ישראל ישראלי')).toBe('ישראל ישראלי');
  });

  it('בלי מספרי טלפון, בלי מזהה המשחק ובלי שקופיות שעוד לא הגיעו', () => {
    const engine = votingOnFirst();
    const builder = new LiveSnapshotBuilder();
    const raffle = {
      entries: PHONES.map((id) => ({ id, name: id })),
      winner: { id: PHONES[1]!, name: PHONES[1]! },
      run: 1,
    };
    for (const stage of ['opening', 'playing', 'winners', 'scoreboard'] as const) {
      const snap = builder.build(
        input(engine, {
          stage,
          overlays: { ...input(engine).overlays, votes: true, leaders: true, raffle },
        }),
      );
      const json = JSON.stringify(snap);
      expectNoSecrets(json);
      expect(Object.keys(snap.game.slides)).toEqual(['0']);
      expect(snap.game.slideCount).toBe(4);
    }
    const snap = builder.build(input(engine));
    expect(snap.players.map((p) => p.name)).toEqual(['054••••567', '052••••543', '050••••233']);
    expect(snap.join).toEqual({ show: true, code: '2047', qr: 'https://join.example/?room=2047' });
    // מספר החיוג של המסך הראשי עובר לקישור הצפייה, רק כשהבאנר מוצג
    const withDial = builder.build(
      input(engine, { join: { show: true, code: '2047', qrUrl: null, dial: '1700-111-948' } }),
    );
    expect(withDial.join).toEqual({ show: true, code: '2047', qr: '', dial: '1700-111-948' });
    const hidden = builder.build(
      input(engine, { join: { show: false, code: '2047', qrUrl: null, dial: '1700-111-948' } }),
    );
    expect(hidden.join).toEqual({ show: false, code: '', qr: '' });
  });

  it('בזמן ההצבעה: התשובה הנכונה, המונים ומי צדק — מוסתרים', () => {
    const engine = votingOnFirst();
    const snap = new LiveSnapshotBuilder().build(input(engine));
    const slide = snap.game.slides['0']!;
    expect(slide.question.answers.map((a) => a.correct)).toEqual([false, false, false, false]);
    expect(snap.state.liveVotes).toEqual({ counts: {}, total: 3 });
    // הפס "צדקו/טעו" עדיין מקבל את המספר — בלי לדעת איזו תשובה
    expect(snap.liveCorrectCount).toBe(2);
    expect(snap.leaders).toEqual([]);
    expect(snap.state.scores).toEqual({});
  });

  it('תשובה כתמונה עם נכונה מסומנת: «צדקו» עובר לפס, הנכונה עצמה לא', () => {
    const images = [1, 2, 3, 4].map((id) => ({
      ans: `https://cdn.example/a${id}.jpg`,
      correct: id === 3,
      id,
    }));
    const engine = new GameEngine(
      makeGame([rawSlide({ id: 1, type: 'ans_images', que: 'איזו?', answers: images, timeForQue: 15 })], {
        id: GAME_ID,
        room: 2047,
      }),
    );
    engine.dispatch({ type: 'OPEN_VOTING', at: T0 });
    engine.dispatch({
      type: 'VOTE_SNAPSHOT',
      snapshot: makeSnapshot(1, 1, { [PHONES[0]!]: 3, [PHONES[1]!]: 1, [PHONES[2]!]: 3 }),
      at: T0 + 1000,
    });
    const snap = new LiveSnapshotBuilder().build(input(engine));
    expect(snap.liveCorrectCount).toBe(2);
    // הצורה נשמרת (יש נכונה וגם שגויה), אבל הסימון מטעה: לא התמונה האמיתית
    const correct = snap.game.slides['0']!.question.answers.map((a) => a.correct);
    expect(correct).toEqual([true, false, false, false]);
    expect(snap.leaders).toEqual([]);
  });

  it('מונה הצבעות חי שהמנחה הדליק — המונים עוברים, הנכונה עדיין לא', () => {
    const game = liveGame();
    game.questions[0]!.setting.liveVoteCounts = true;
    const engine = new GameEngine(game);
    engine.dispatch({ type: 'OPEN_VOTING', at: T0 });
    engine.dispatch({
      type: 'VOTE_SNAPSHOT',
      snapshot: makeSnapshot(1, 1, { [PHONES[0]!]: 3 }),
      at: T0 + 500,
    });
    const snap = new LiveSnapshotBuilder().build(input(engine));
    expect(snap.state.liveVotes?.counts).toEqual({ '3': 1 });
    expect(snap.game.slides['0']!.question.answers.some((a) => a.correct)).toBe(false);
  });

  it('אחרי החשיפה: התשובה הנכונה, המונים ומי צדק — כמו במסך הראשי', () => {
    const engine = votingOnFirst();
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 15_000 });
    const snap = new LiveSnapshotBuilder().build(
      input(engine, { reveal: { questionShown: true, answersShown: 4, revealCorrect: true } }),
    );
    expect(snap.game.slides['0']!.question.answers.map((a) => a.correct)).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(snap.state.liveVotes?.counts).toEqual({ '3': 2, '1': 1 });
    expect(snap.leaders.map((p) => p.name)).toEqual(['054••••567', '050••••233']);
  });

  it('«הראשון שעונה מנצח»: הנקודות של הזוכה עוברות למסך הצפייה, בלי הטלפון', () => {
    const engine = votingOnFirst();
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 15_000 });
    const snap = new LiveSnapshotBuilder().build(
      input(engine, {
        reveal: { questionShown: true, answersShown: 4, revealCorrect: true },
        leaders: [{ ...rail([PHONES[0]!])[0]!, points: 640 }],
      }),
    );
    expect(snap.leaders).toEqual([{ id: snap.leaders[0]!.id, name: '054••••567', initial: PHONES[0]![0], color: '#FF6B6B', points: 640 }]);
    expect(JSON.stringify(snap.leaders)).not.toContain(PHONES[0]!);
  });

  it('שאלה ותשובות שעוד לא נחשפו — ריקות', () => {
    const engine = new GameEngine(liveGame());
    const snap = new LiveSnapshotBuilder().build(
      input(engine, { reveal: { questionShown: false, answersShown: 1, revealCorrect: false } }),
    );
    const q = snap.game.slides['0']!.question;
    expect(q.que).toBe('');
    expect(q.answers.map((a) => a.ans)).toEqual(['תשובה 1', '', '', '']);
  });

  it('"התמונה מתבהרת": בלי התמונה החדה עד שההצבעה נסגרת', () => {
    const engine = votingOnFirst();
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 15_000 });
    engine.dispatch({ type: 'ADVANCE', at: T0 + 16_000 });
    expect(engine.getState().currentSlideIndex).toBe(1);
    const builder = new LiveSnapshotBuilder();

    const before = builder.build(input(engine));
    const slide = before.game.slides['1']!;
    expect(slide.question.que).toBe(''); // שם פנימי של שאלת תמונה
    expect(slide.question.src).toBe(BLANK_IMAGE);
    expect(slide.backgroundMedia.src).toBe('');
    expect(JSON.stringify(before)).not.toContain('q2-sharp');

    const thumb = 'data:image/webp;base64,AAAA';
    expect(
      builder.build(input(engine, { revealThumb: thumb })).game.slides['1']!.question.src,
    ).toBe(thumb);

    engine.dispatch({ type: 'OPEN_VOTING', at: T0 + 17_000 });
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 37_000 });
    const after = builder.build(
      input(engine, { reveal: { questionShown: true, answersShown: 4, revealCorrect: true } }),
    );
    expect(after.game.slides['1']!.question.src).toBe('https://cdn.example/q2-sharp.jpg');
  });

  it('שקופית פונקציה: בלי כתובת ה-API', () => {
    const engine = new GameEngine(liveGame());
    engine.dispatch({ type: 'GOTO', slideId: 3, at: T0 });
    const snap = new LiveSnapshotBuilder().build(input(engine));
    expect(snap.game.slides['2']!.function).toEqual({ action: 'api' });
    expectNoSecrets(JSON.stringify(snap));
  });

  it('«מסך מנצחים» בשקופית פונקציה: כמה מקומות נחשפו עובר לצופים; בלי השדה — כולם יחד', () => {
    const engine = votingOnFirst();
    const builder = new LiveSnapshotBuilder();
    const revealing = builder.build(input(engine, { screenRevealed: 2 }));
    expect(revealing.screenRevealed).toBe(2);
    expect(builder.build(input(engine, { screenRevealed: 0 })).screenRevealed).toBe(0);
    // שקופית אחרת, או מסך ראשי מגרסה קודמת: השדה לא נשלח בכלל
    expect('screenRevealed' in builder.build(input(engine))).toBe(false);
  });

  it('תמונה דינמית שהכתובת שלה מכילה את מזהה המשחק — לא נשלחת', () => {
    const engine = new GameEngine(liveGame());
    const state = {
      ...engine.getState(),
      subjectCommand: {
        kind: 'dynamic-image' as const,
        url: `https://api.example/${GAME_ID}/chart.png`,
      },
    };
    const snap = new LiveSnapshotBuilder().build(input(engine, { state }));
    expect(snap.state.subjectCommand).toBeNull();
    expectNoSecrets(JSON.stringify(snap));
  });

  it('הגדרות המשחק: רק שדות מוכרים, בלי הקריינות', () => {
    const engine = new GameEngine(liveGame());
    const snap = new LiveSnapshotBuilder().build(input(engine));
    expect('narration' in snap.game.setting).toBe(false);
    expect(snap.game.setting.mainColor).toBe(engine.getGame().setting.mainColor);
  });

  it('תווית סוג השאלה: משחק שכיבה אותה — גם מסך הצפייה בלעדיה', () => {
    const game = liveGame();
    game.setting.showQuestionTypeLabel = false;
    const snap = new LiveSnapshotBuilder().build(input(new GameEngine(game)));
    expect(snap.game.setting.showQuestionTypeLabel).toBe(false);
  });

  it('וידאו המנחה: הדגל ברישיון לא יוצא לצופים; השידור — רק מזהה ומצב', () => {
    const game = liveGame();
    game.setting.hostVideo = true;
    const engine = new GameEngine(game);
    const builder = new LiveSnapshotBuilder();
    const off = builder.build(input(engine));
    expect('hostVideo' in off.game.setting).toBe(false);
    expect(off.video).toBeNull();
    const video = { gen: 'g1', cam: true, mic: false, extra: 'x' } as unknown as LiveVideo;
    const on = builder.build(input(engine, { video }));
    expect(on.video).toEqual({ gen: 'g1', cam: true, mic: false });
  });

  it('במה: גם הדגל שלה לא יוצא; מי שעל הבמה — רק מזהה ושם, ושם שנראה כמו טלפון מוסווה', () => {
    const game = liveGame();
    game.setting.hostVideo = true;
    game.setting.hostVideoStage = true;
    const engine = new GameEngine(game);
    const video = {
      gen: 'g1',
      cam: true,
      mic: true,
      stage: {
        v: 3,
        extra: 'x',
        ids: [
          { id: 'a'.repeat(16), name: 'רותי', cid: 'secret' },
          { id: 'b'.repeat(16), name: '050-1234567' },
        ],
      },
    } as unknown as LiveVideo;
    const snap = new LiveSnapshotBuilder().build(input(engine, { video }));
    expect('hostVideoStage' in snap.game.setting).toBe(false);
    expect(snap.video).toEqual({
      gen: 'g1',
      cam: true,
      mic: true,
      stage: {
        v: 3,
        ids: [
          { id: 'a'.repeat(16), name: 'רותי' },
          { id: 'b'.repeat(16), name: '050••••567' },
        ],
      },
    });
  });

  it('טיימר: עוגן חדש רק כשהספירה של הצופה הייתה סוטה', () => {
    const engine = votingOnFirst();
    const builder = new LiveSnapshotBuilder();
    const first = builder.build(
      input(engine, {
        timer: { remaining: 10, total: 15, paused: false, elapsedMs: 5000, sampledAt: 50_000 },
      }),
    ).timer;
    expect(first).toMatchObject({ remaining: 10, at: 50_000 });
    const same = builder.build(
      input(engine, {
        timer: { remaining: 9.8, total: 15, paused: false, elapsedMs: 5200, sampledAt: 50_200 },
      }),
    ).timer;
    expect(same).toEqual(first);
    const moved = builder.build(
      input(engine, {
        timer: { remaining: 9.8, total: 15, paused: true, elapsedMs: 5200, sampledAt: 50_300 },
      }),
    ).timer;
    expect(moved).toMatchObject({ paused: true, remaining: 9.8, at: 50_300 });
  });

  it('מסכי הניקוד במסך הצפייה מדורגים בדיוק כמו במסך הראשי', () => {
    const engine = votingOnFirst();
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 15_000 });
    const snap = new LiveSnapshotBuilder().build(input(engine, { stage: 'scoreboard' }));
    const mirror = mirrorEngine(snap);
    const shown = mirror.getWinners(10).map((w) => [snap.names[w.voterId], w.score]);
    const real = engine.getWinners(10).map((w) => [maskPhoneLike(w.voterId), w.score]);
    expect(shown).toEqual(real);
    // מי שהצביע ולא צבר ניקוד מופיע גם הוא ב"הניקוד של כל המשתתפים"
    const voters = Object.values(mirror.getState().votesBySlide).flatMap((v) => Object.keys(v));
    expect(voters.map((a) => snap.names[a]).sort()).toEqual(PHONES.map(maskPhoneLike).sort());
    expect(mirror.getGame().questions).toHaveLength(4);
    expect(mirror.getCurrentSlide().question.que).toBe('ש1');
  });

  it('פס הקבוצות: עובר כמו במסך הראשי, מסוכם לקבוצות — בלי מי בכל קבוצה', () => {
    const engine = votingOnFirst();
    const groupRail = railData('answered');
    const snap = new LiveSnapshotBuilder().build(input(engine, { groupRail }));
    // בזמן ההצבעה הנתונים עוברים (כדי לשמור להן מקום), אבל הלשוניות מוסתרות
    expect(snap.groupRail).toEqual({ ...groupRail, visible: false });
    expect(snap.groupRail).not.toBe(groupRail);
    const json = JSON.stringify(snap.groupRail);
    for (const phone of PHONES) expect(json).not.toContain(phone);
    // מחוץ למשחק עצמו — אין פס
    expect(new LiveSnapshotBuilder().build(input(engine, { stage: 'winners', groupRail })).groupRail).toBeNull();
  });

  it('פס הקבוצות: כמה צדקו — רק אחרי החשיפה; איך הצביעו — רק כשהמונים גלויים', () => {
    const engine = votingOnFirst();
    const build = (mode: GroupRailMode, over: Partial<LiveHostInput> = {}) =>
      new LiveSnapshotBuilder().build(input(engine, { groupRail: railData(mode), ...over })).groupRail;
    expect(build('correct')).toBeNull();
    expect(build('split')).toBeNull();
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 15_000 });
    const revealed = { reveal: { questionShown: true, answersShown: 4, revealCorrect: true } };
    expect(build('correct', revealed)?.mode).toBe('correct');
    expect(build('split', revealed)?.mode).toBe('split');
    expect(build('correct', revealed)?.visible).toBe(true);
  });

  it('דירוג הקבוצות (מקש 4) עובר גם מעל מסכי הסיום, עם הקבוצות והבונוס', () => {
    const engine = votingOnFirst();
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 15_000 });
    let roster = addCategory(EMPTY_ROSTER, 'צבעים', 'cat1');
    roster = addGroup(roster, 'cat1', 'אדומים', 'red');
    roster = addGroup(roster, 'cat1', 'כחולים', 'blue');
    roster = assignGroupByNumber(roster, PHONES[0]!, 'cat1', 1);
    roster = assignGroupByNumber(roster, PHONES[1]!, 'cat1', 2);
    const base = { roster, groupBonus: { blue: 5 } };
    const open = { ...base, overlays: { ...input(engine).overlays, groups: { categoryIndex: 0 } } };
    for (const stage of ['winners', 'scoreboard'] as const) {
      const snap = new LiveSnapshotBuilder().build(input(engine, { ...open, stage }));
      expect(snap.overlays.groups).toEqual({ categoryIndex: 0 });
      expect(snap.roster.categories.map((c) => c.groups.length)).toEqual([2]);
      expect(Object.keys(snap.roster.memberships)).toHaveLength(2);
      expect(snap.groupBonus).toEqual({ blue: 5 });
      expectNoSecrets(JSON.stringify(snap));
    }
    // סגור — מסך הסיום לבדו, בלי הקבוצות
    const closed = new LiveSnapshotBuilder().build(input(engine, { ...base, stage: 'winners' }));
    expect(closed.overlays.groups).toBeNull();
    expect(closed.roster.categories).toEqual([]);
    expect(closed.groupBonus).toEqual({});
    // לא במסך הפתיחה
    expect(new LiveSnapshotBuilder().build(input(engine, { ...open, stage: 'opening' })).overlays.groups).toBeNull();
  });
});

/** פס קבוצות כמו ש-GameHost בונה (buildGroupRail) — שתי קבוצות. */
function railData(mode: GroupRailMode): GroupRailData {
  const row = (groupId: string, name: string, rank: number) => ({
    groupId,
    name,
    rank,
    score: 30 - rank * 10,
    members: 3,
    voted: 2,
    pct: mode === 'answered' || mode === 'correct' ? 67 : null,
    split: mode === 'split' ? [1, 1, 0, 0] : null,
    out: false,
  });
  return {
    mode,
    categoryName: 'צבעים',
    categoryCount: 1,
    rows: [row('red', 'אדומים', 1), row('blue', 'כחולים', 2)],
    more: 0,
  };
}
