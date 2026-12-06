import { describe, expect, it } from 'vitest';
import {
  EMPTY_ROSTER,
  addCategory,
  addGroup,
  assignGroup,
  groupOf,
  isTypedNameVoter,
  joinByTypedName,
  mergePendingUsers,
  reassignRoster,
  type RosterData,
} from '../src/app/roster.ts';
import { assignmentsToSend } from '../src/app/clickerSave.ts';

function withGroups(): RosterData {
  let r = addCategory(EMPTY_ROSTER, 'קבוצות', 'c1');
  r = addGroup(r, 'c1', 'צהובים', 'g1');
  r = addGroup(r, 'c1', 'ירוקים', 'g2');
  return r;
}

describe('isTypedNameVoter', () => {
  it('a name has a letter; phone and clicker numbers do not', () => {
    expect(isTypedNameVoter('דנה כהן')).toBe(true);
    expect(isTypedNameVoter('0501234567')).toBe(false);
    expect(isTypedNameVoter('17')).toBe(false);
  });
});

describe('joinByTypedName', () => {
  it('binds a queued name (from the builder) to the QR voter with its group', () => {
    const pending = [{ id: 'p-1', name: 'דנה כהן', groupName: 'ירוקים' }];
    const r0 = mergePendingUsers(withGroups(), pending, 'קבוצות');
    const r = joinByTypedName(r0, ['  דנה   כהן ']);
    const player = r.players.find((p) => p.id === '  דנה   כהן ');
    expect(player?.name).toBe('דנה כהן');
    expect(player?.participantId).toBe('p-1');
    expect(player?.pressed).toBeUndefined();
    expect(groupOf(r, '  דנה   כהן ', 'c1')).toBe('g2');
    expect(r.pendingNames).toHaveLength(0);
    // not a clicker number: never saved back to the builder as a number
    expect(assignmentsToSend(r, pending, {})).toEqual([]);
    // «שיוך מחדש» does not touch it
    expect(reassignRoster(r).roster.players.some((p) => p.id === '  דנה   כהן ')).toBe(true);
    // a reload of the same file does not queue the name again
    expect(mergePendingUsers(r, pending, 'קבוצות').pendingNames).toHaveLength(0);
  });

  it('copies the groups of a listed participant with the same name', () => {
    let r0: RosterData = { ...withGroups(), players: [{ id: '0501234567', name: 'Moshe Levi' }] };
    r0 = assignGroup(r0, '0501234567', 'c1', 'g1');
    const r = joinByTypedName(r0, ['moshe levi']);
    expect(groupOf(r, 'moshe levi', 'c1')).toBe('g1');
    expect(r.players).toHaveLength(1);
  });

  it('keeps a group the voter already has, and ignores numbers and unknown names', () => {
    let r0: RosterData = { ...withGroups(), players: [{ id: '0501234567', name: 'דנה' }] };
    r0 = assignGroup(r0, '0501234567', 'c1', 'g1');
    r0 = assignGroup(r0, 'דנה', 'c1', 'g2');
    expect(joinByTypedName(r0, ['דנה', '0507654321', 'מישהו אחר'])).toBe(r0);
  });

  it('does nothing when the name matches two people', () => {
    let r0: RosterData = {
      ...withGroups(),
      players: [
        { id: '0501111111', name: 'דנה' },
        { id: '0502222222', name: 'דנה' },
      ],
    };
    r0 = assignGroup(r0, '0501111111', 'c1', 'g1');
    r0 = assignGroup(r0, '0502222222', 'c1', 'g2');
    expect(joinByTypedName(r0, ['דנה'])).toBe(r0);
  });
});
