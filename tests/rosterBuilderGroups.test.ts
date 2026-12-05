/**
 * קבוצות שהבונה כבר לא שולח נמחקות מהמרשם כשהן ריקות (משפחת פוקס, 2026-12-05:
 * החלפת קבוצות המשפחה ב«אלופים» ו«אלופות» השאירה את קבוצות המשפחה, ריקות,
 * בדירוג הקבוצתי בהרצה).
 */

import { describe, expect, it } from 'vitest';
import {
  EMPTY_ROSTER,
  addGroup,
  groupCounts,
  syncRosterWithFile,
  type RosterData,
  type RosterSource,
} from '../src/app/roster.ts';

const NAME = 'טריוויה חנוכה';

const users = (list: Array<[string, string, string]>) =>
  JSON.stringify(
    Object.fromEntries(
      list.map(([phone, name, groupName], i) => [
        phone,
        { remoteId: phone, name, groupName, participantId: `p-${i}` },
      ]),
    ),
  );

const families = users([
  ['0501', 'מאיר', 'פוקס רמות א'],
  ['0502', 'מיכל', 'פוקס רמות ב'],
  ['0503', 'אלי', 'פינקל'],
]);
const champions = users([
  ['0501', 'מאיר', 'אלופים'],
  ['0502', 'מיכל', 'אלופות'],
  ['0503', 'אלי', 'אלופים'],
]);

const groupNames = (r: RosterData) => r.categories.flatMap((c) => c.groups.map((g) => g.name));

function run(local: RosterData, raw: string, previous: RosterSource | null) {
  return syncRosterWithFile(local, { name: NAME, users: raw, pendingUsers: [] }, previous, false)!;
}

describe('pruneBuilderGroups (דרך syncRosterWithFile)', () => {
  it('החלפת החלוקה בבונה משאירה רק את הקבוצות החדשות', () => {
    const first = run({ ...EMPTY_ROSTER }, families, null);
    expect(groupNames(first.roster)).toEqual(['פוקס רמות א', 'פוקס רמות ב', 'פינקל']);
    expect(first.source.groupNames).toEqual(['פוקס רמות א', 'פוקס רמות ב', 'פינקל']);

    const second = run(first.roster, champions, first.source);
    expect(groupNames(second.roster)).toEqual(['אלופים', 'אלופות']);
    const cat = second.roster.categories[0]!;
    const counts = groupCounts(second.roster, cat.id);
    expect(Object.values(counts).sort()).toEqual([1, 2]);
  });

  it('מרשם שנשמר לפני הגרסה הזאת (בלי שמות קבוצות) מתנקה בפעם הראשונה', () => {
    const first = run({ ...EMPTY_ROSTER }, families, null);
    const oldSource: RosterSource = { fingerprint: first.source.fingerprint, remoteIds: first.source.remoteIds };
    const second = run(first.roster, champions, oldSource);
    expect(groupNames(second.roster)).toEqual(['אלופים', 'אלופות']);
  });

  it('קבוצה ריקה שהמפעיל יצר כאן נשארת', () => {
    const first = run({ ...EMPTY_ROSTER }, families, null);
    const catId = first.roster.categories[0]!.id;
    const withLocal = addGroup(first.roster, catId, 'קבוצה מקומית', 'grp-local');
    const again = run(withLocal, families, first.source);
    expect(groupNames(again.roster)).toContain('קבוצה מקומית');
    const changed = run(withLocal, champions, first.source);
    expect(groupNames(changed.roster)).toContain('קבוצה מקומית');
    expect(groupNames(changed.roster)).not.toContain('פינקל');
  });

  it('קבוצה שעדיין יש בה שחקן (מספר שלא בקובץ) לא נמחקת', () => {
    const first = run({ ...EMPTY_ROSTER }, families, null);
    const catId = first.roster.categories[0]!.id;
    const finkel = first.roster.categories[0]!.groups.find((g) => g.name === 'פינקל')!.id;
    const local: RosterData = {
      ...first.roster,
      players: [...first.roster.players, { id: '9', name: 'שלט 9' }],
      memberships: { ...first.roster.memberships, '9': { [catId]: finkel } },
    };
    const second = run(local, champions, first.source);
    expect(groupNames(second.roster)).toContain('פינקל');
    expect(groupNames(second.roster)).not.toContain('פוקס רמות א');
  });

  it('קובץ בלי קבוצות ובלי רשימה קודמת לא נוגע בכלום', () => {
    const local = addGroup({ ...EMPTY_ROSTER, categories: [{ id: 'c', name: NAME, groups: [] }] }, 'c', 'מקומית', 'g');
    const res = run(local, users([['0501', 'מאיר', '']]), null);
    expect(groupNames(res.roster)).toEqual(['מקומית']);
  });
});
