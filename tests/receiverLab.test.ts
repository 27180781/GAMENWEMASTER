/** הכללים של מסך «בדיקת ריסיברים» (src/app/receiverLab.ts). */
import { describe, expect, it } from 'vitest';
import {
  createDuplicateTracker,
  describeMessage,
  isValidSn,
  matchReconnect,
  nameCode,
  outOfRange,
  overlappingRanges,
  sharedSerials,
  type LabMessage,
  CONTROL,
  READ_REPLY_MTYPE,
  describeRx,
} from '../src/app/receiverLab.ts';

const msg = (over: Partial<LabMessage>): LabMessage => ({
  ev: 'msg',
  rid: 'r1',
  t: 0,
  mtype: 2,
  keypad: 5,
  data: 'A',
  quizType: 2,
  quizNumber: 0,
  stamp: 0,
  raw: '',
  ...over,
});

describe('חזרה אחרי ניתוק', () => {
  it('1. אותה כניסה קודמת לכל השאר', () => {
    expect(
      matchReconnect(
        [{ id: 'r1', path: 'A', sn: '111', mode: 'auto' }],
        [
          { path: 'B', sn: '111' },
          { path: 'A', sn: '999' },
        ],
      ),
    ).toEqual([{ slotId: 'r1', path: 'A', via: 'port' }]);
  });

  it('2. כניסה אחרת עם אותו SN — לפי SN', () => {
    expect(
      matchReconnect(
        [{ id: 'r1', path: 'A', sn: '111', mode: 'auto' }],
        [{ path: 'B', sn: '111' }],
      ),
    ).toEqual([{ slotId: 'r1', path: 'B', via: 'sn' }]);
  });

  it('3. אחד נותק ואחד חובר, SN לא ידוע — ניחוש (רק במצב אוטומטי)', () => {
    const lost = [{ id: 'r1', path: 'A', sn: null, mode: 'auto' as const }];
    expect(matchReconnect(lost, [{ path: 'B', sn: null }])).toEqual([
      { slotId: 'r1', path: 'B', via: 'guess' },
    ]);
    expect(matchReconnect([{ ...lost[0]!, mode: 'sn' }], [{ path: 'B', sn: null }])).toEqual([]);
    expect(matchReconnect([{ ...lost[0]!, mode: 'port' }], [{ path: 'B', sn: null }])).toEqual([]);
  });

  it('אין ניחוש כששני ריסיברים חדשים או שני חריצים אבדו', () => {
    expect(
      matchReconnect(
        [{ id: 'r1', path: 'A', sn: null, mode: 'auto' }],
        [
          { path: 'B', sn: null },
          { path: 'C', sn: null },
        ],
      ),
    ).toEqual([]);
    expect(
      matchReconnect(
        [
          { id: 'r1', path: 'A', sn: null, mode: 'auto' },
          { id: 'r2', path: 'D', sn: null, mode: 'auto' },
        ],
        [{ path: 'B', sn: null }],
      ),
    ).toEqual([]);
  });

  it('אין ניחוש כשה-SN של שניהם ידוע ושונה — זה ריסיבר אחר', () => {
    expect(
      matchReconnect(
        [{ id: 'r1', path: 'A', sn: '111', mode: 'auto' }],
        [{ path: 'B', sn: '222' }],
      ),
    ).toEqual([]);
  });

  it('מצב "לפי SN בלבד" אינו חוזר לאותה כניסה כשה-SN אחר', () => {
    expect(
      matchReconnect([{ id: 'r1', path: 'A', sn: '111', mode: 'sn' }], [{ path: 'A', sn: '222' }]),
    ).toEqual([]);
  });

  it('מצב "לפי כניסה בלבד" אינו עובר לכניסה אחרת גם עם אותו SN', () => {
    expect(
      matchReconnect(
        [{ id: 'r1', path: 'A', sn: '111', mode: 'port' }],
        [{ path: 'B', sn: '111' }],
      ),
    ).toEqual([]);
  });

  it('שני ריסיברים עם אותו SN נותקו והוחלפו כניסות — כל חריץ מקבל אחד (מתחלפים)', () => {
    const out = matchReconnect(
      [
        { id: 'r1', path: 'A', sn: '111', mode: 'auto' },
        { id: 'r2', path: 'B', sn: '111', mode: 'auto' },
      ],
      [
        { path: 'C', sn: '111' },
        { path: 'D', sn: '111' },
      ],
    );
    expect(out).toHaveLength(2);
    expect(new Set(out.map((m) => m.path))).toEqual(new Set(['C', 'D']));
    expect(out.every((m) => m.via === 'sn')).toBe(true);
  });

  it('שניים אבדו, אחד חזר לאותה כניסה והשני בכניסה חדשה עם SN אחר — השני בניחוש', () => {
    const out = matchReconnect(
      [
        { id: 'r1', path: 'A', sn: '111', mode: 'auto' },
        { id: 'r2', path: 'B', sn: '222', mode: 'auto' },
      ],
      [
        { path: 'A', sn: '111' },
        { path: 'C', sn: null },
      ],
    );
    expect(out).toEqual([
      { slotId: 'r1', path: 'A', via: 'port' },
      { slotId: 'r2', path: 'C', via: 'guess' },
    ]);
  });

  it('אותו ריסיבר לא נמסר לשני חריצים', () => {
    const out = matchReconnect(
      [
        { id: 'r1', path: 'A', sn: '111', mode: 'auto' },
        { id: 'r2', path: 'B', sn: '111', mode: 'auto' },
      ],
      [{ path: 'C', sn: '111' }],
    );
    expect(out).toEqual([{ slotId: 'r1', path: 'C', via: 'sn' }]);
  });
});

describe('אותו SN וטווחים', () => {
  it('SN משותף', () => {
    expect(
      sharedSerials([{ sn: '1' }, { sn: '1' }, { sn: '2' }, { sn: null }, { sn: null }]),
    ).toEqual(new Set(['1']));
  });
  it('טווחים חופפים רק עם אותו SN', () => {
    expect(
      overlappingRanges([
        { id: 'r1', sn: '1', min: 1, max: 40 },
        { id: 'r2', sn: '1', min: 40, max: 80 },
        { id: 'r3', sn: '1', min: 81, max: 120 },
        { id: 'r4', sn: '2', min: 1, max: 40 },
      ]),
    ).toEqual([['r1', 'r2']]);
  });
  it('מחוץ לטווח', () => {
    expect(outOfRange(41, 1, 40)).toBe(true);
    expect(outOfRange(40, 1, 40)).toBe(false);
  });
});

describe('לחיצה כפולה', () => {
  it('אותו שלט ותשובה מריסיבר אחר בתוך החלון — כפולה בין ריסיברים', () => {
    const d = createDuplicateTracker(400);
    expect(d.check({ rid: 'r1', keypad: 5, data: 'A', t: 1000 }).of).toBeNull();
    expect(d.check({ rid: 'r2', keypad: 5, data: 'A', t: 1100 })).toEqual({
      of: { rid: 'r1', t: 1000 },
      crossReceiver: true,
    });
  });
  it('אחרי החלון, או תשובה אחרת — לא כפולה', () => {
    const d = createDuplicateTracker(400);
    d.check({ rid: 'r1', keypad: 5, data: 'A', t: 1000 });
    expect(d.check({ rid: 'r1', keypad: 5, data: 'B', t: 1100 }).of).toBeNull();
    expect(d.check({ rid: 'r1', keypad: 5, data: 'A', t: 2000 }).of).toBeNull();
  });
});

describe('תיאור הודעות', () => {
  it('לחיצה, סוללה במצב 209, ערוץ ועוצמה', () => {
    expect(describeMessage(msg({})).kind).toBe('press');
    expect(describeMessage(msg({ quizType: 13, quizNumber: 104, data: '3' }))).toEqual({
      kind: 'battery',
      text: 'סוללה בשלט 5: רמה 3',
    });
    expect(describeMessage(msg({ mtype: 8, data: '0' })).text).toContain('אוטומטי');
    expect(describeMessage(msg({ mtype: 9, data: '3' })).text).toContain('גבוה');
    expect(describeMessage(msg({ mtype: 3, data: 'Fail' })).text).toContain('נכשל');
  });
});

describe('SN ושם', () => {
  it('SN חוקי = 8 ספרות', () => {
    expect(isValidSn('01234567')).toBe(true);
    expect(isValidSn('1234567')).toBe(false);
    expect(isValidSn('1234567a')).toBe(false);
  });
  it('שם ריסיבר: קוד 6 ועוד 20 תווים, עברית הופכת לרווח', () => {
    const c = nameCode('AB שלום');
    expect(c).toHaveLength(21);
    expect(c.slice(0, 4)).toEqual([6, 65, 66, 32]);
    expect(c[4]).toBe(32);
  });
});

describe('read replies and unrecognised bytes', () => {
  it('every read command waits for the message type its reply arrives in', () => {
    expect(READ_REPLY_MTYPE[CONTROL.readSn]).toBe(5);
    expect(READ_REPLY_MTYPE[CONTROL.readVersion]).toBe(6);
    expect(READ_REPLY_MTYPE[CONTROL.readName]).toBe(7);
    expect(READ_REPLY_MTYPE[CONTROL.readChannel]).toBe(8);
    expect(READ_REPLY_MTYPE[CONTROL.readPower]).toBe(9);
    expect(READ_REPLY_MTYPE[CONTROL.setPower]).toBeUndefined();
  });
  it('describes why bytes were not a message', () => {
    expect(describeRx('unknown')).toContain('לא מזהה');
    expect(describeRx('skipped')).toContain('נזרקו');
    expect(describeRx('weird')).toContain('weird');
  });
});
