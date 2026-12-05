/**
 * שיוך ידני במסך «שמות»: מספר שלט שמוקלד ליד שם בתור, קבוצות מהבונה שקיימות
 * לפני הלחיצות, ובחירת קבוצה לשחקן מתוך הקבוצות הקיימות.
 */

import { describe, expect, it } from 'vitest';
import {
  EMPTY_ROSTER,
  addPendingNames,
  bindPendingToNumber,
  captureRemote,
  groupOf,
  mergePendingUsers,
  pendingIndexByName,
  playerGroupNames,
  reassignRoster,
  setPlayerGroup,
  upsertPlayer,
  type GamePendingUser,
  type RosterData,
} from '../src/app/roster.ts';
import { assignmentsToSend } from '../src/app/clickerSave.ts';

const CAT = 'טורניר';

const PENDING: GamePendingUser[] = [
  { id: 'p-itamar', name: 'איתמר', groupName: 'צעירים' },
  { id: 'p-gilad', name: 'גלעד', groupName: 'צעירים' },
  { id: 'p-eliya', name: 'אליה', groupName: 'בוגרים' },
];

const loaded = (): RosterData => mergePendingUsers(EMPTY_ROSTER, PENDING, CAT);

const catOf = (r: RosterData) => r.categories.find((c) => c.name === CAT)!;
const groupId = (r: RosterData, name: string) => catOf(r).groups.find((g) => g.name === name)!.id;

describe('קבוצות מהבונה מוכנות לפני הלחיצות', () => {
  it('הקבוצות של השמות בתור נוצרות מיד בטעינה, בלי שיוכים', () => {
    const r = loaded();
    expect(r.players).toEqual([]);
    expect(r.pendingNames).toHaveLength(3);
    expect(
      catOf(r)
        .groups.map((g) => g.name)
        .sort(),
    ).toEqual(['בוגרים', 'צעירים']);
    expect(r.memberships).toEqual({});
  });

  it('טעינה חוזרת לא מכפילה קבוצות', () => {
    const once = loaded();
    const twice = mergePendingUsers(once, PENDING, CAT);
    expect(twice.categories).toEqual(once.categories);
    expect(twice.pendingNames).toEqual(once.pendingNames);
  });

  it('לחיצה משייכת לקבוצה שכבר קיימת', () => {
    const r = captureRemote(loaded(), '7').roster;
    expect(catOf(r).groups).toHaveLength(2);
    expect(groupOf(r, '7', catOf(r).id)).toBe(groupId(r, 'צעירים'));
  });

  it('שמות שהוקלדו לתור עם קבוצה יוצרים גם הם את הקבוצה מיד', () => {
    const r = addPendingNames(EMPTY_ROSTER, [{ name: 'רינה', group: 'אדומים' }], CAT);
    expect(r.categories.flatMap((c) => c.groups.map((g) => g.name))).toEqual(['אדומים']);
  });
});

describe('bindPendingToNumber', () => {
  it('השם עובר לרשימת השחקנים במספר שהוקלד, עם הקבוצה והמשתתף', () => {
    const res = bindPendingToNumber(loaded(), 2, ' 15 ');
    expect(res.error).toBeUndefined();
    const r = res.roster;
    expect(r.pendingNames.map((n) => n.name)).toEqual(['איתמר', 'גלעד']);
    const p = r.players.find((x) => x.id === '15')!;
    expect(p.name).toBe('אליה');
    expect(p.participantId).toBe('p-eliya');
    expect(p.pressed).toEqual({ group: 'בוגרים', category: CAT });
    expect(playerGroupNames(r, '15')).toEqual(['בוגרים']);
  });

  it('המספר נשלח לבונה כמו שיוך בלחיצה', () => {
    const r = bindPendingToNumber(loaded(), 0, '4').roster;
    expect(assignmentsToSend(r, PENDING, {})).toEqual([
      { participantId: 'p-itamar', clickerId: '4' },
    ]);
  });

  it('מספר שכבר יש עליו שם לא נדרס', () => {
    const base = upsertPlayer(loaded(), '9', 'משה');
    const res = bindPendingToNumber(base, 0, '9');
    expect(res.error).toBe('taken');
    expect(res.takenBy).toBe('משה');
    expect(res.roster).toBe(base);
  });

  it('שלט שנלחץ ועוד ממתין לשם מקבל את השם שנבחר', () => {
    // קודם נלחץ שלט 3 כשהתור ריק, ורק אחר כך הגיעו השמות
    const pressed = captureRemote(EMPTY_ROSTER, '3').roster;
    const withNames: RosterData = {
      ...pressed,
      pendingNames: loaded().pendingNames,
      categories: loaded().categories,
    };
    const res = bindPendingToNumber(withNames, 1, '3');
    expect(res.error).toBeUndefined();
    expect(res.roster.players).toHaveLength(1);
    expect(res.roster.players[0]!.name).toBe('גלעד');
  });

  it('מספר לא תקין נדחה', () => {
    const r = loaded();
    for (const bad of ['', 'אבג', '0', '12345', '-3']) {
      expect(bindPendingToNumber(r, 0, bad).error).toBe('invalid');
    }
    expect(bindPendingToNumber(r, 7, '5').error).toBe('missing');
  });

  it('«שיוך מחדש» מחזיר לתור גם שם ששויך במספר שהוקלד', () => {
    const r = bindPendingToNumber(loaded(), 0, '4').roster;
    const back = reassignRoster(r);
    expect(back.returned).toBe(1);
    expect(back.released).toEqual([{ participantId: 'p-itamar', clickerId: '4' }]);
    expect(back.roster.pendingNames[0]).toMatchObject({ name: 'איתמר', group: 'צעירים' });
  });

  it('pendingIndexByName מוצא את השם בתור', () => {
    expect(pendingIndexByName(loaded(), ' גלעד ')).toBe(1);
    expect(pendingIndexByName(loaded(), 'מישהו')).toBe(-1);
    expect(pendingIndexByName(loaded(), '')).toBe(-1);
  });
});

describe('setPlayerGroup', () => {
  it('שיוך שחקן שהוקלד ידנית לקבוצה קיימת, והסרה', () => {
    let r = upsertPlayer(loaded(), '20', 'דוד');
    const cat = catOf(r).id;
    r = setPlayerGroup(r, '20', cat, groupId(r, 'בוגרים'));
    expect(playerGroupNames(r, '20')).toEqual(['בוגרים']);
    expect(r.players.find((p) => p.id === '20')!.pressed).toBeUndefined();
    r = setPlayerGroup(r, '20', cat, '');
    expect(playerGroupNames(r, '20')).toEqual([]);
  });

  it('שחקן מהתור: «שיוך מחדש» זוכר את הקבוצה שנבחרה ידנית', () => {
    let r = bindPendingToNumber(loaded(), 0, '4').roster;
    r = setPlayerGroup(r, '4', catOf(r).id, groupId(r, 'בוגרים'));
    expect(playerGroupNames(r, '4')).toEqual(['בוגרים']);
    const back = reassignRoster(r);
    expect(back.roster.pendingNames[0]).toMatchObject({
      name: 'איתמר',
      group: 'בוגרים',
      category: CAT,
    });
  });
});
