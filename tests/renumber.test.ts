/**
 * החלפת מספר של משתתף באמצע משחק (בקשת נסים 2026-12-10): שלט חלופי מקבל את כל
 * מה שהשלט הקודם צבר — ניקוד, הצבעות, מקום בטבלה — וכך בכל החלפה נוספת.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClickerSaver } from '../src/app/clickerSave.ts';
import { GameEngine } from '../src/engine/index.ts';
import { fourAnswers, makeGame, makeSnapshot, rawSlide } from './helpers.ts';
import { parseGameUsers, reassignRoster, renumberPlayer, type RosterData } from '../src/app/roster.ts';
import {
  aliasSnapshot,
  composeMap,
  mapDrawResults,
  mapList,
  renumberMap,
} from '../src/app/renumber.ts';
import {
  addMoves,
  applyReleases,
  movedParticipants,
  movesToSend,
  parseMoveResponse,
  pruneReleases,
  releaseKey,
  type ReleaseMap,
} from '../src/app/clickerRelease.ts';

const T0 = 1_000_000;

function twoQuestions() {
  return makeGame([
    rawSlide({ id: 1, type: 'trivia', que: 'א?', answers: fourAnswers(2), scoreForQue: 10, timeForQue: 15 }),
    rawSlide({ id: 2, type: 'trivia', que: 'ב?', answers: fourAnswers(1), scoreForQue: 10, timeForQue: 15 }),
    rawSlide({ id: 3, type: 'subject', que: 'סוף' }),
  ]);
}

/** שאלה 1: 100 ו-200 עונים נכון. */
function afterFirst(): GameEngine {
  const engine = new GameEngine(twoQuestions());
  engine.dispatch({ type: 'ADVANCE', at: T0 });
  engine.dispatch({ type: 'VOTE_SNAPSHOT', snapshot: makeSnapshot(1, 1, { '100': 2, '200': 2 }), at: T0 + 1000 });
  engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 15000 });
  return engine;
}

describe('GameEngine.renameVoter', () => {
  it('הניקוד וההצבעות עוברים למספר החדש, והישן נעלם', () => {
    const engine = afterFirst();
    expect(engine.getState().scores['100']).toBe(10);
    expect(engine.renameVoter('100', '555')).toBe(true);
    const st = engine.getState();
    expect(st.scores['555']).toBe(10);
    expect(st.scores['100']).toBeUndefined();
    expect(st.votesBySlide[1]).toEqual({ '555': 2, '200': 2 });
  });

  it('השלט החלופי ממשיך לצבור: שאלה נוספת מתווספת לניקוד שעבר', () => {
    const engine = afterFirst();
    engine.renameVoter('100', '555');
    engine.dispatch({ type: 'ADVANCE', at: T0 + 20000 }); // לשאלה 2
    engine.dispatch({ type: 'ADVANCE', at: T0 + 21000 }); // פתיחת ההצבעה
    engine.dispatch({ type: 'VOTE_SNAPSHOT', snapshot: makeSnapshot(1, 2, { '555': 1 }), at: T0 + 22000 });
    engine.dispatch({ type: 'VOTING_TIMEOUT', at: T0 + 40000 });
    expect(engine.getState().scores['555']).toBe(20);
  });

  it('איחוד עם מספר שכבר הצביע: בשקופית שבה לשניהם הצבעה נשאר החדש, בלי ניקוד כפול', () => {
    const engine = afterFirst();
    // 100 → 200: שניהם ענו נכון בשאלה 1. נשאר רק ה-10 של 200.
    engine.renameVoter('100', '200');
    expect(engine.getState().scores['200']).toBe(10);
    expect(engine.getState().votesBySlide[1]).toEqual({ '200': 2 });
  });

  it('מספר שלא קיים או זהה — לא משנה כלום', () => {
    const engine = afterFirst();
    expect(engine.renameVoter('100', '100')).toBe(false);
    expect(engine.renameVoter('', '5')).toBe(false);
  });
});

function rosterOf(players: RosterData['players'], memberships: RosterData['memberships'] = {}): RosterData {
  return { players, categories: [], memberships, pendingNames: [] };
}

describe('renumberPlayer', () => {
  it('מספר פנוי: השם, הקבוצה והמשתתף עוברים; לחיצה הופכת למספר שהוקלד', () => {
    const r = rosterOf(
      [{ id: '1', name: 'דנה', participantId: 'p1', pressed: { group: '' } }],
      { '1': { c: 'g' } },
    );
    const res = renumberPlayer(r, '1', '230');
    expect(res.error).toBeUndefined();
    expect(res.kind).toBe('move');
    expect(res.roster.players).toEqual([{ id: '230', name: 'דנה', participantId: 'p1' }]);
    expect(res.roster.memberships).toEqual({ '230': { c: 'g' } });
    expect(res.moved).toEqual([{ participantId: 'p1', from: '1', to: '230' }]);
  });

  it('מספר של שם אחר: נדחה, ועם swap השניים מתחלפים', () => {
    const r = rosterOf(
      [
        { id: '1', name: 'דנה', participantId: 'p1' },
        { id: '2', name: 'יוסי', participantId: 'p2' },
      ],
      { '1': { c: 'a' }, '2': { c: 'b' } },
    );
    expect(renumberPlayer(r, '1', '2')).toMatchObject({ error: 'taken', takenBy: 'יוסי' });
    const res = renumberPlayer(r, '1', '2', true);
    expect(res.kind).toBe('swap');
    expect(res.roster.players).toEqual([
      { id: '2', name: 'דנה', participantId: 'p1' },
      { id: '1', name: 'יוסי', participantId: 'p2' },
    ]);
    expect(res.roster.memberships).toEqual({ '2': { c: 'a' }, '1': { c: 'b' } });
    expect(res.moved).toHaveLength(2);
  });

  it('שלט בלי שם במספר החדש (השלט החלופי כבר נלחץ): יורד, והשם תופס את מקומו', () => {
    const r = rosterOf([
      { id: '1', name: 'דנה' },
      { id: '300', name: '', pressed: { group: '' } },
    ]);
    const res = renumberPlayer(r, '1', '300');
    expect(res.kind).toBe('merge');
    expect(res.roster.players).toEqual([{ id: '300', name: 'דנה' }]);
    expect(res.moved).toEqual([{ participantId: '', from: '1', to: '300' }]);
  });

  it('מספר שאינו ברשימה (משתתף בלי שם שצבר ניקוד) הופך לשורה בלי שם', () => {
    const res = renumberPlayer(rosterOf([]), '17', '18');
    expect(res.roster.players).toEqual([{ id: '18', name: '' }]);
  });

  it('ריק או אותו מספר — שגיאה', () => {
    const r = rosterOf([{ id: '1', name: 'דנה' }]);
    expect(renumberPlayer(r, '1', ' ').error).toBe('empty');
    expect(renumberPlayer(r, '1', '1').error).toBe('same');
  });
});

describe('reassignRoster — «כל השמות לתור»', () => {
  it('גם שמות עם מספר שהוקלד חוזרים לתור, והמספר שלהם נמחק בבונה', () => {
    const r = rosterOf([
      { id: '1', name: 'דנה', participantId: 'p1' },
      { id: '2', name: 'יוסי', participantId: 'p2', pressed: { group: '' } },
      { id: '3', name: 'מקומי' },
    ]);
    expect(reassignRoster(r).returned).toBe(1); // רק מי שנלחץ
    const all = reassignRoster(r, true);
    expect(all.returned).toBe(3);
    expect(all.roster.players).toEqual([]);
    expect(all.roster.pendingNames.map((n) => n.name)).toEqual(['דנה', 'יוסי', 'מקומי']);
    expect(all.released).toEqual([{ participantId: 'p2', clickerId: '2' }]);
    expect(all.moved).toEqual([
      { participantId: 'p1', from: '1', to: '' },
      { participantId: '', from: '3', to: '' },
    ]);
  });
});

describe('renumber.ts — מה שהמארח מחזיק לפי מספר', () => {
  it('aliasSnapshot: הצבעה שהמקור עוד מחזיר עם המספר הישן עוברת לחדש', () => {
    const snap = makeSnapshot(3, 1, { '100': 2, '200': 1 });
    expect(aliasSnapshot(snap, { '100': '555' }).voters).toEqual({ '200': 1, '555': 2 });
  });

  it('aliasSnapshot: החדש שכבר הצביע בעצמו שומר את ההצבעה שלו', () => {
    const snap = makeSnapshot(3, 1, { '100': 2, '555': 4 });
    expect(aliasSnapshot(snap, { '100': '555' }).voters).toEqual({ '555': 4 });
  });

  it('החלפה דו-כיוונית מחליפה בבת אחת', () => {
    const map = renumberMap('1', '2', true);
    expect(aliasSnapshot(makeSnapshot(1, 1, { '1': 3, '2': 4 }), map).voters).toEqual({ '2': 3, '1': 4 });
    expect(mapList(['1', '2', '9'], map)).toEqual(['2', '1', '9']);
  });

  it('composeMap: שתי החלפות באותה שקופית מצטרפות', () => {
    expect(composeMap({ '1': '2' }, { '2': '3' })).toEqual({ '1': '3', '2': '3' });
    expect(composeMap({ '1': '2' }, { '2': '1' })).toEqual({ '2': '1' });
  });

  it('זוכי הגרלה עוברים למספר החדש', () => {
    expect(mapDrawResults({ 4: [{ id: '1', bonus: 50 }] }, { '1': '7' })).toEqual({ 4: [{ id: '7', bonus: 50 }] });
  });
});

describe('clickerRelease — החלפות שנשמרות במחשב ונשלחות לבונה', () => {
  const fileUsers = JSON.stringify({
    '1': { remoteId: '1', name: 'דנה', participantId: 'p1' },
    '2': { remoteId: '2', name: 'יוסי', participantId: 'p2' },
  });

  it('קובץ חדש עם המספר הישן: השם יוצא ממנו (התוכנה מחזיקה אותו על המספר החדש)', () => {
    const map = addMoves({}, [{ participantId: 'p1', from: '1', to: '230' }]);
    expect(movesToSend(map)).toEqual([{ participantId: 'p1', from: '1', to: '230' }]);
    expect([...movedParticipants(map)]).toEqual(['p1']);
    const file = applyReleases({ users: fileUsers, pendingUsers: [] }, map);
    expect(Object.keys(JSON.parse(file.users!))).toEqual(['2']);
    expect(file.pendingUsers).toEqual([{ id: 'p1', name: 'דנה', groupName: '' }]);
  });

  it('החלפה חוזרת לאותו משתתף מצטרפת לאותה רשומה, וחזרה למספר המקורי מוחקת אותה', () => {
    let map: ReleaseMap = addMoves({}, [{ participantId: 'p1', from: '1', to: '230' }]);
    map = addMoves(map, [{ participantId: 'p1', from: '230', to: '231' }]);
    expect(Object.values(map)).toEqual([{ participantId: 'p1', clickerId: '1', to: '231', status: 'pending' }]);
    map = addMoves(map, [{ participantId: 'p1', from: '231', to: '1' }]);
    expect(map).toEqual({});
  });

  it('שם בלי משתתף בבונה: נשמר רק במחשב, ויוצא מהקובץ', () => {
    const map = addMoves({}, [{ participantId: '', from: '5', to: '6' }]);
    expect(Object.values(map)[0]!.status).toBe('local');
    expect(movesToSend(map)).toEqual([]);
    const users = JSON.stringify({ '5': { remoteId: '5', name: 'ישן' } });
    const file = applyReleases({ users, pendingUsers: [] }, map);
    expect(JSON.parse(file.users!)).toEqual({});
  });

  it('אחרי שהבונה אישר והקובץ נושא את המספר החדש — הרשומה נמחקת', () => {
    let map = addMoves({}, [{ participantId: 'p1', from: '1', to: '230' }]);
    map = { [releaseKey('p1', '1')]: { ...map[releaseKey('p1', '1')]!, status: 'moved' } };
    const users = parseGameUsers(JSON.stringify({ '230': { remoteId: '230', name: 'דנה', participantId: 'p1' } }));
    expect(pruneReleases(map, users)).toEqual({});
  });

  it('אין חיבור: התשובה היא «לנסות שוב», והשינוי ממשיך לעבוד במחשב', () => {
    const sent = [{ participantId: 'p1', from: '1', to: '230' }];
    expect(parseMoveResponse(0, null, sent).kind).toBe('retry');
    expect(parseMoveResponse(400, { error: 'assignments required' }, sent).kind).toBe('retry');
    expect(parseMoveResponse(403, { error: 'no_license' }, sent)).toMatchObject({ kind: 'answered' });
    const ok = parseMoveResponse(200, { ok: true, moved: [{ participantId: 'p1', from: '1', to: '230', status: 'moved' }] }, sent);
    expect(ok).toEqual({ kind: 'answered', answers: [{ participantId: 'p1', from: '1', status: 'moved' }] });
  });
});


describe('ClickerSaver — החלפות', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('שולח את ההחלפה כשיש חיבור, ובלי חיבור מנסה שוב אחר כך', async () => {
    let online = false;
    const state = { releases: addMoves({}, [{ participantId: 'p1', from: '1', to: '230' }]) };
    const sendMoves = vi.fn(async (moves: { participantId: string; from: string; to: string }[]) =>
      online
        ? { kind: 'answered' as const, answers: moves.map((m) => ({ participantId: m.participantId, from: m.from, status: 'moved' as const })) }
        : { kind: 'retry' as const, reason: 'offline' },
    );
    const saver = new ClickerSaver({
      readPending: () => [],
      readRoster: () => ({ players: [], categories: [], memberships: {}, pendingNames: [] }),
      readSettled: () => ({}),
      writeSettled: () => {},
      send: vi.fn(),
      readReleases: () => state.releases,
      writeReleases: (m) => {
        state.releases = m;
      },
      sendReleases: vi.fn(),
      sendMoves,
    });
    expect(saver.view().releases.moving).toBe(1);
    saver.nudge(0);
    await vi.advanceTimersByTimeAsync(10);
    expect(sendMoves).toHaveBeenCalledTimes(1);
    expect(state.releases[releaseKey('p1', '1')]?.status).toBe('pending');
    online = true;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(state.releases[releaseKey('p1', '1')]?.status).toBe('moved');
    expect(saver.view().releases.moving).toBe(0);
  });
});
