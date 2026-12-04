/**
 * שקופית «הגרלה» (function.action "draw", src/app/drawSlide.ts): קריאת ההגדרות
 * מהבונה, מי בהגרלה, ההגרלה עצמה, הרווח והצעד אחורה, הגלגל והגיבוי.
 */

import { describe, expect, it } from 'vitest';
import {
  DRAW_AUTO_FIRST_MS,
  DRAW_AUTO_GAP_MS,
  drawAutoDelayMs,
  drawBack,
  drawBackupMeta,
  drawConfigOf,
  drawForward,
  drawPending,
  drawPool,
  drawRound,
  drawTickets,
  topSize,
  pickDrawWinner,
  readDrawBackup,
  wheelSegments,
  wheelStopAngle,
  winnersElsewhere,
  type DrawConfig,
  type DrawPoolInput,
} from '../src/app/drawSlide.ts';
import { fourAnswers, makeGame, rawSlide } from './helpers.ts';
import { drawPrizeLine, drawSoundPlan } from '../src/render/DrawScreen.tsx';
import { mediaFields } from '../src/app/mediaFields.ts';

const drawSlide = (draw: unknown, id = 3) => ({
  ...rawSlide({ id, type: 'subject' }),
  type: 'function',
  function: { action: 'draw', ...(draw === undefined ? {} : { draw }) },
});

const game = makeGame([
  rawSlide({ id: 1, type: 'trivia', que: 'א', answers: fourAnswers(2), scoreForQue: 10, timeForQue: 15 }),
  rawSlide({ id: 2, type: 'trivia', que: 'ב', answers: fourAnswers(3), scoreForQue: 10, timeForQue: 15 }),
  drawSlide({ pool: 'all', winners: 2 }),
]);

const baseCfg: DrawConfig = drawConfigOf(game.questions[2]!)!;

const input = (over: Partial<DrawPoolInput> = {}): DrawPoolInput => ({
  config: baseCfg,
  known: ['d', 'a', 'c', 'b'],
  scores: { a: 30, b: 20, c: 10 },
  votesBySlide: { 1: { a: 2, b: 1 }, 2: { a: 3, c: 3, b: 1 } },
  game,
  slideIndex: 2,
  ranking: ['a', 'b', 'c', 'd'],
  groupNamesOf: (id) => (id === 'a' || id === 'd' ? ['אדומים'] : ['כחולים']),
  takenHere: [],
  takenElsewhere: new Set(),
  ...over,
});

describe('drawConfigOf — ההגדרות מהבונה', () => {
  it('שקופית הגרלה נטענת מהקובץ עם ההגדרות שלה', () => {
    const g = makeGame([
      drawSlide({
        pool: 'top',
        topCount: 5,
        winners: 3,
        excludePrevious: false,
        weighted: true,
        style: 'wheel',
        spinSeconds: 8,
        playSound: false,
        prize: '  שובר 100 ₪ ',
        bonusPoints: 50,
      }),
    ]);
    expect(drawConfigOf(g.questions[0]!)).toEqual({
      pool: 'top',
      topCount: 5,
      topMode: 'count',
      topPercent: 10,
      groups: [],
      winners: 3,
      perGroup: false,
      excludePrevious: false,
      weighted: true,
      style: 'wheel',
      spinSeconds: 8,
      playSound: false,
      musicSrc: '',
      prize: 'שובר 100 ₪',
      bonusPoints: 50,
      text: '',
      challenge: 'none',
      rule: 'each',
      task: '',
      mystery: false,
      prizeImage: '',
    });
  });

  it('בלי אובייקט draw — ברירות המחדל', () => {
    const g = makeGame([drawSlide(undefined)]);
    expect(drawConfigOf(g.questions[0]!)).toMatchObject({
      pool: 'all',
      winners: 1,
      excludePrevious: true,
      weighted: false,
      style: 'names',
      spinSeconds: 5,
      playSound: true,
      prize: '',
      bonusPoints: 0,
    });
  });

  it('ערכים מחוץ לטווח נחתכים, וערך לא מוכר הופך לברירת המחדל', () => {
    const g = makeGame([drawSlide({ pool: 'xyz', winners: 99, spinSeconds: 1, bonusPoints: 5000, style: 'other' })]);
    expect(drawConfigOf(g.questions[0]!)).toMatchObject({
      pool: 'all',
      winners: 20,
      spinSeconds: 2,
      bonusPoints: 1000,
      style: 'names',
    });
  });

  it('שקופית שאינה הגרלה — null', () => {
    expect(drawConfigOf(game.questions[0]!)).toBeNull();
  });
});

describe('drawPool — מי בהגרלה', () => {
  it('all — כולם, בסדר יציב לפי המזהה', () => {
    expect(drawPool(input())).toEqual(['a', 'b', 'c', 'd']);
  });

  it('active — רק מי שהצביע במשחק', () => {
    expect(drawPool(input({ config: { ...baseCfg, pool: 'active' } }))).toEqual(['a', 'b', 'c']);
  });

  it('correct_last — מי שענה נכון על השאלה המנוקדת האחרונה', () => {
    expect(drawPool(input({ config: { ...baseCfg, pool: 'correct_last' } }))).toEqual(['a', 'c']);
  });

  it('correct_last בלי שאלה שהצביעו בה — אף אחד', () => {
    expect(drawPool(input({ config: { ...baseCfg, pool: 'correct_last' }, votesBySlide: {} }))).toEqual([]);
  });

  it('top — N המובילים לפי הדירוג', () => {
    expect(drawPool(input({ config: { ...baseCfg, pool: 'top', topCount: 2 } }))).toEqual(['a', 'b']);
  });

  it('groups — חברי הקבוצות שנבחרו', () => {
    expect(drawPool(input({ config: { ...baseCfg, pool: 'groups', groups: ['אדומים'] } }))).toEqual(['a', 'd']);
  });

  it('bottom — N האחרונים בדירוג, רק מי שהצביע (d לא הצביע ולא נכנס)', () => {
    expect(drawPool(input({ config: { ...baseCfg, pool: 'bottom', topCount: 2 } }))).toEqual(['b', 'c']);
    expect(drawPool(input({ config: { ...baseCfg, pool: 'bottom', topCount: 1 } }))).toEqual(['c']);
    expect(drawPool(input({ config: { ...baseCfg, pool: 'bottom', topCount: 10 } }))).toEqual(['a', 'b', 'c']);
  });

  it('bottom באחוזים — מתוך מי שהצביע, מעוגל למעלה ולפחות אחד', () => {
    const half = { ...baseCfg, pool: 'bottom' as const, topMode: 'percent' as const, topPercent: 50 };
    expect(drawPool(input({ config: half }))).toEqual(['b', 'c']);
    expect(drawPool(input({ config: { ...half, topPercent: 10 } }))).toEqual(['c']);
  });

  it('bottom — זוכה של השקופית שעלה בטבלה בגלל הבונוס לא פותח את המאגר למי שלא היה בו', () => {
    // לפני ההגרלה: a, b, c (d לא הצביע); שני האחרונים b ו-c. c זכה, קיבל בונוס ועלה לראש.
    const cfg = { ...baseCfg, pool: 'bottom' as const, topCount: 2 };
    expect(drawPool(input({ config: cfg, takenHere: ['c'], ranking: ['c', 'a', 'b', 'd'] }))).toEqual(['b']);
    expect(drawPool(input({ config: cfg, takenHere: ['c', 'b'], ranking: ['b', 'c', 'a', 'd'] }))).toEqual([]);
  });

  it('bottom עם excludePrevious — מי שזכה בהגרלה אחרת נשאר בספירה ולא בהגרלה', () => {
    const cfg = { ...baseCfg, pool: 'bottom' as const, topCount: 2 };
    expect(drawPool(input({ config: cfg, takenElsewhere: new Set(['c']) }))).toEqual(['b']);
    expect(drawPool(input({ config: { ...cfg, excludePrevious: false }, takenElsewhere: new Set(['c']) }))).toEqual(['b', 'c']);
  });

  it('bottom בלי אף הצבעה במשחק — אף אחד', () => {
    expect(drawPool(input({ config: { ...baseCfg, pool: 'bottom', topCount: 3 }, votesBySlide: {} }))).toEqual([]);
  });

  it('מי שכבר זכה בשקופית לא משתתף שוב', () => {
    expect(drawPool(input({ takenHere: ['b'] }))).toEqual(['a', 'c', 'd']);
  });

  it('excludePrevious — מי שזכה בהגרלה אחרת לא משתתף; כבוי — משתתף', () => {
    expect(drawPool(input({ takenElsewhere: new Set(['a']) }))).toEqual(['b', 'c', 'd']);
    expect(drawPool(input({ config: { ...baseCfg, excludePrevious: false }, takenElsewhere: new Set(['a']) }))).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
  });

  it('winnersElsewhere — הזוכים בשקופיות האחרות בלבד', () => {
    const results = { 3: [{ id: 'a', bonus: 0 }], 7: [{ id: 'b', bonus: 5 }] };
    expect([...winnersElsewhere(results, 3)]).toEqual(['b']);
  });
});

describe('ההגרלה', () => {
  it('pickDrawWinner — מאגר ריק = null', () => {
    expect(pickDrawWinner([], () => 1)).toBeNull();
  });

  it('pickDrawWinner — לפי ה-rng, בלי משקל', () => {
    const pool = ['a', 'b', 'c', 'd'];
    expect(pickDrawWinner(pool, () => 1, () => 0)).toBe('a');
    expect(pickDrawWinner(pool, () => 1, () => 0.6)).toBe('c');
    expect(pickDrawWinner(pool, () => 1, () => 0.9999)).toBe('d');
  });

  it('pickDrawWinner — עם משקל, יותר כרטיסים = יותר סיכוי', () => {
    const tickets: Record<string, number> = { a: 1, b: 9 };
    expect(pickDrawWinner(['a', 'b'], (id) => tickets[id]!, () => 0.05)).toBe('a');
    expect(pickDrawWinner(['a', 'b'], (id) => tickets[id]!, () => 0.11)).toBe('b');
  });

  it('drawTickets — בלי משקל אחד; עם משקל כמספר הנקודות, לפחות אחד', () => {
    expect(drawTickets(false, 500)).toBe(1);
    expect(drawTickets(true, 40)).toBe(40);
    expect(drawTickets(true, 0)).toBe(1);
    expect(drawTickets(true, undefined)).toBe(1);
    expect(drawTickets(true, -20)).toBe(1);
  });
});

describe('הרווח, הצעד אחורה והמעבר האוטומטי', () => {
  it('drawForward', () => {
    expect(drawForward(0, 2, 4, false)).toBe('draw');
    expect(drawForward(1, 2, 3, true)).toBe('wait');
    expect(drawForward(2, 2, 2, false)).toBe('next');
    expect(drawForward(0, 2, 0, false)).toBe('next'); // אין אף אחד בהגרלה
  });

  it('drawBack', () => {
    expect(drawBack(1)).toBe('undo');
    expect(drawBack(0)).toBe('previous');
  });

  it('drawPending — המעבר האוטומטי ממתין לסיבוב ולזוכים שנשארו', () => {
    expect(drawPending(0, 1, 3, false)).toBe(true);
    expect(drawPending(1, 1, 3, true)).toBe(true);
    expect(drawPending(1, 1, 3, false)).toBe(false);
    expect(drawPending(0, 3, 0, false)).toBe(false);
  });

  it('drawAutoDelayMs', () => {
    expect(drawAutoDelayMs(0, 2, 4, false)).toBe(DRAW_AUTO_FIRST_MS);
    expect(drawAutoDelayMs(1, 2, 4, false)).toBe(DRAW_AUTO_GAP_MS);
    expect(drawAutoDelayMs(1, 2, 4, true)).toBeNull();
    expect(drawAutoDelayMs(2, 2, 4, false)).toBeNull();
    expect(drawAutoDelayMs(0, 2, 0, false)).toBeNull();
  });
});

describe('הגלגל', () => {
  it('wheelSegments — עד 12 פלחים, תמיד כולל הזוכה, והמיקום שלו נכון', () => {
    const pool = Array.from({ length: 30 }, (_, i) => `p${i}`);
    let seed = 0.37;
    const rng = () => {
      seed = (seed * 9301 + 49297) % 233280 / 233280;
      return seed;
    };
    const { ids, winnerIndex } = wheelSegments(pool, 'p17', rng);
    expect(ids).toHaveLength(12);
    expect(new Set(ids).size).toBe(12);
    expect(ids[winnerIndex]).toBe('p17');
  });

  it('wheelSegments — מאגר קטן: כולם בגלגל', () => {
    const { ids, winnerIndex } = wheelSegments(['a', 'b', 'c'], 'b', () => 0.5);
    expect([...ids].sort()).toEqual(['a', 'b', 'c']);
    expect(ids[winnerIndex]).toBe('b');
  });

  it('wheelStopAngle — מרכז הפלח של הזוכה נעצר בראש הגלגל', () => {
    for (const n of [1, 2, 5, 8, 12]) {
      for (let i = 0; i < n; i++) {
        const angle = wheelStopAngle(i, n);
        const center = i * (360 / n) + 360 / n / 2;
        expect(((center + angle) % 360 + 360) % 360).toBeCloseTo(0, 6);
        expect(angle).toBeGreaterThanOrEqual(6 * 360);
      }
    }
  });
});

describe('הגיבוי', () => {
  it('drawBackupMeta / readDrawBackup — הלוך ושוב', () => {
    const results = { 3: [{ id: 'a', bonus: 10 }, { id: 'b', bonus: 10 }], 5: [] };
    const meta = drawBackupMeta(results);
    expect(meta).toEqual({ 3: [{ id: 'a', bonus: 10 }, { id: 'b', bonus: 10 }] });
    expect(readDrawBackup(JSON.parse(JSON.stringify(meta)))).toEqual({ 3: [{ id: 'a', bonus: 10 }, { id: 'b', bonus: 10 }] });
  });

  it('readDrawBackup — ערך פגום נזרק', () => {
    expect(readDrawBackup(undefined)).toEqual({});
    expect(readDrawBackup('x')).toEqual({});
    expect(readDrawBackup({ x: [{ id: 'a' }], 4: 'no', 6: [{ id: '' }, { bonus: 3 }, { id: 'c', bonus: 'z' }] })).toEqual({
      6: [{ id: 'c', bonus: 0 }],
    });
  });
});

describe('הגיבוי וההסוואה במסך הצפייה', () => {
  it('buildBackupPayload נושא את הזוכים ב-meta.drawWinners רק כשיש', async () => {
    const { buildBackupPayload } = await import('../src/app/backupState.ts');
    const { GameEngine } = await import('../src/engine/index.ts');
    const engine = new GameEngine(game);
    const roster = { categories: [], players: [], memberships: {} } as never;
    const without = buildBackupPayload(game, engine.getState(), roster, (id) => id, 1);
    expect(without.meta.drawWinners).toBeUndefined();
    const withDraw = buildBackupPayload(game, engine.getState(), roster, (id) => id, 1, [], {}, {}, {
      3: [{ id: 'a', bonus: 5 }],
    });
    expect(readDrawBackup(withDraw.meta.drawWinners)).toEqual({ 3: [{ id: 'a', bonus: 5 }] });
  });

  it('maskDrawView מסווה מספרי טלפון בשמות', async () => {
    const { maskDrawView } = await import('../src/live/snapshot.ts');
    const masked = maskDrawView({
      style: 'names',
      playSound: true,
      prize: '',
      total: 1,
      poolSize: 2,
      bonusPoints: 0,
      winners: [{ name: '0521234567', idLabel: '' }],
      spin: {
        run: 1,
        entries: [{ name: 'דני', idLabel: '0527654321' }],
        winner: { name: 'דני', idLabel: '0527654321' },
        winnerIndex: 0,
        durationMs: 1000,
      },
    });
    expect(masked.winners[0]!.name).not.toContain('1234');
    expect(masked.spin!.winner.idLabel).not.toContain('7654');
    expect(masked.spin!.winner.name).toBe('דני');
  });
});

describe('המובילים לפי אחוז', () => {
  it('topSize: אחוז מעוגל למעלה, לפחות אחד; מספר קבוע כמו שהוא', () => {
    expect(topSize({ topMode: 'percent', topPercent: 10, topCount: 3 }, 25)).toBe(3);
    expect(topSize({ topMode: 'percent', topPercent: 10, topCount: 3 }, 4)).toBe(1);
    expect(topSize({ topMode: 'percent', topPercent: 50, topCount: 3 }, 0)).toBe(0);
    expect(topSize({ topMode: 'count', topPercent: 50, topCount: 3 }, 100)).toBe(3);
  });

  it('pool top עם 50% — חצי המדורגים הראשונים', () => {
    const config = { ...baseCfg, pool: 'top' as const, topMode: 'percent' as const, topPercent: 50 };
    expect(drawPool(input({ config }))).toEqual(['a', 'b']);
  });

  it('נקרא מהקובץ: pool bottom עם topMode ו-topCount', () => {
    const g = makeGame([drawSlide({ pool: 'bottom', topMode: 'percent', topPercent: 20, topCount: 5 })]);
    expect(drawConfigOf(g.questions[0]!)).toMatchObject({ pool: 'bottom', topMode: 'percent', topPercent: 20, topCount: 5 });
  });

  it('נקרא מהקובץ: topMode ו-topPercent, עם חיתוך לטווח', () => {
    const g = makeGame([drawSlide({ pool: 'top', topMode: 'percent', topPercent: 250 })]);
    expect(drawConfigOf(g.questions[0]!)).toMatchObject({ topMode: 'percent', topPercent: 100 });
    const g2 = makeGame([drawSlide({ pool: 'top', topMode: 'xyz' })]);
    expect(drawConfigOf(g2.questions[0]!)).toMatchObject({ topMode: 'count', topPercent: 10 });
  });
});

describe('זוכים מכל קבוצה (perGroup)', () => {
  const cfg = { ...baseCfg, perGroup: true, winners: 1 };

  it('בלי בחירת קבוצות — כל הקבוצות, לפי האלף-בית; סך הזוכים = זוכים × קבוצות', () => {
    const r = drawRound(input({ config: cfg }));
    expect(r.groups).toEqual(['אדומים', 'כחולים']);
    expect(r.total).toBe(2);
    expect(r.group).toBe('אדומים');
    expect(r.pool).toEqual(['a', 'd']);
  });

  it('אחרי זוכה באדומים — ההגרלה הבאה בכחולים', () => {
    const r = drawRound(input({ config: cfg, takenHere: ['a'], takenHereGroups: ['אדומים'] }));
    expect(r.group).toBe('כחולים');
    expect(r.pool).toEqual(['b', 'c']);
  });

  it('כל הקבוצות קיבלו את שלהן — אין עוד מי להגריל', () => {
    const r = drawRound(input({ config: cfg, takenHere: ['a', 'b'], takenHereGroups: ['אדומים', 'כחולים'] }));
    expect(r.pool).toEqual([]);
    expect(r.group).toBeNull();
    expect(drawForward(2, r.total, r.pool.length, false)).toBe('next');
  });

  it('שני זוכים לקבוצה מתחלפים בין הקבוצות', () => {
    const c2 = { ...cfg, winners: 2 };
    expect(drawRound(input({ config: c2, takenHere: ['a'], takenHereGroups: ['אדומים'] })).group).toBe('כחולים');
    expect(
      drawRound(input({ config: c2, takenHere: ['a', 'b'], takenHereGroups: ['אדומים', 'כחולים'] })).group,
    ).toBe('אדומים');
  });

  it('בבחירת קבוצות — רק הנבחרות, לפי הסדר שנבחר', () => {
    const r = drawRound(input({ config: { ...cfg, pool: 'groups', groups: ['כחולים', 'אדומים'] } }));
    expect(r.groups).toEqual(['כחולים', 'אדומים']);
    expect(r.group).toBe('כחולים');
  });

  it('קבוצה בלי מי שעומד בתנאי ההגרלה מדולגת', () => {
    // correct_last: רק a ו-c צדקו; כש-a כבר זכה בהגרלה אחרת, לאדומים אין מי להגריל
    const r = drawRound(
      input({ config: { ...cfg, pool: 'correct_last' }, takenElsewhere: new Set(['a']) }),
    );
    expect(r.group).toBe('כחולים');
    expect(r.pool).toEqual(['c']);
  });

  it('בלי קבוצות במשחק — הגרלה רגילה', () => {
    const r = drawRound(input({ config: cfg, groupNamesOf: () => [] }));
    expect(r.groups).toEqual([]);
    expect(r.total).toBe(1);
    expect(r.pool).toEqual(['a', 'b', 'c', 'd']);
  });

  it('הקבוצה של כל זוכה נשמרת בגיבוי ונקראת בחזרה', () => {
    const meta = drawBackupMeta({ 3: [{ id: 'a', bonus: 0, group: 'אדומים' }, { id: 'b', bonus: 5 }] });
    expect(meta).toEqual({ '3': [{ id: 'a', bonus: 0, group: 'אדומים' }, { id: 'b', bonus: 5 }] });
    expect(readDrawBackup(meta)).toEqual({ 3: [{ id: 'a', bonus: 0, group: 'אדומים' }, { id: 'b', bonus: 5 }] });
  });
});

describe('מנגינה משלך ותיפוף לאורך הסיבוב', () => {
  it('music.src נקרא מהקובץ, וחסר או פגום = בלי מנגינה', () => {
    const g = makeGame([
      drawSlide({ music: { src: ' https://x/song.mp3 ' } }, 1),
      drawSlide({ music: 'oops' }, 2),
      drawSlide({}, 3),
    ]);
    expect(drawConfigOf(g.questions[0]!)!.musicSrc).toBe('https://x/song.mp3');
    expect(drawConfigOf(g.questions[1]!)!.musicSrc).toBe('');
    expect(drawConfigOf(g.questions[2]!)!.musicSrc).toBe('');
  });

  it('בלי מנגינה פסקול המתח נמשך מתחילת הסיבוב עד החשיפה, והתיפוף בסוף', () => {
    const plan = drawSoundPlan(12000);
    const sus = plan.cues.find((c) => c.name === 'suspense')!;
    expect(sus.at).toBe(0);
    expect(sus.opts?.dur).toBe(12);
    const drum = plan.cues.find((c) => c.name === 'drumroll')!;
    expect(drum.at + (drum.opts?.dur ?? 0)).toBeCloseTo(12);
    expect(plan.cues.find((c) => c.name === 'rise')!.at).toBe(8);
    expect(plan.cues.find((c) => c.name === 'impact')!.at).toBe(12);
    expect(plan.cues.find((c) => c.name === 'crash')!.at).toBe(12);
  });

  it('סיבוב קצר: התיפוף לבדו לאורך הסיבוב', () => {
    const plan = drawSoundPlan(2000);
    expect(plan.cues.some((c) => c.name === 'suspense')).toBe(false);
    expect(plan.cues.find((c) => c.name === 'drumroll')!.opts?.dur).toBe(2);
  });

  it('עם מנגינה רק צלילי החשיפה', () => {
    const plan = drawSoundPlan(8000, { music: true });
    expect(plan.cues.map((c) => c.name)).toEqual(['crash', 'fanfare', 'applause']);
    expect(plan.cues[0]!.at).toBe(8);
  });

  it('המנגינה נכנסת לשדות המדיה (טעינה מוקדמת וחבילת אופליין)', () => {
    const g = makeGame([drawSlide({ music: { src: 'Assets/draw.mp3' } }, 1)]);
    const f = mediaFields(g).find((m) => m.label.includes('מנגינת ההגרלה'))!;
    expect(f.get()).toBe('Assets/draw.mp3');
    f.set('blob:1');
    expect(drawConfigOf(g.questions[0]!)!.musicSrc).toBe('blob:1');
  });
});

describe('טקסט לפני ההגרלה ונקודות במשחק', () => {
  it('text נקרא מהקובץ, נחתך ל-160, וחסר = ריק', () => {
    const g = makeGame([
      drawSlide({ text: '  ועכשיו נראה מה תוצאות ההגרלה ' }, 1),
      drawSlide({ text: 'א'.repeat(300) }, 2),
      drawSlide({ text: 7 }, 3),
      drawSlide({}, 4),
    ]);
    expect(drawConfigOf(g.questions[0]!)!.text).toBe('ועכשיו נראה מה תוצאות ההגרלה');
    expect(drawConfigOf(g.questions[1]!)!.text.length).toBe(160);
    expect(drawConfigOf(g.questions[2]!)!.text).toBe('');
    expect(drawConfigOf(g.questions[3]!)!.text).toBe('');
  });

  it('שורת הפרס: פרס, פרס ונקודות, או נקודות במשחק בלבד', () => {
    expect(drawPrizeLine('שובר', 0)).toBe('שובר');
    expect(drawPrizeLine('שובר', 20)).toBe('שובר + 20 נקודות');
    expect(drawPrizeLine('', 30)).toBe('30 נקודות במשחק');
    expect(drawPrizeLine('', 0)).toBe('');
  });
});

describe('תמונת הפרס (prizeImage)', () => {
  it('נקראת מ-{ src }, וערך פגום = בלי', async () => {
    const { drawConfigOf } = await import('../src/app/drawSlide.ts');
    const slide = (draw: unknown) =>
      ({ type: 'function', function: { action: 'draw', draw } }) as unknown as Parameters<typeof drawConfigOf>[0];
    expect(drawConfigOf(slide({ mystery: true, prizeImage: { src: ' https://x/p.png ' } }))!.prizeImage).toBe('https://x/p.png');
    expect(drawConfigOf(slide({ prizeImage: 'nope' }))!.prizeImage).toBe('');
    expect(drawConfigOf(slide({}))!.prizeImage).toBe('');
  });
});
