/**
 * איזו חוליה בשרשרת הקליקרים שבורה. המקרה שהוליד את זה: חלון הקליטה מציג
 * "מחובר" (הדונגל), המשחק מתריע (החיבור אלינו) — והמנחה לא מבין למה.
 */

import { describe, expect, it } from 'vitest';
import {
  clickerLinkMessage,
  clickerLinkOk,
  isNewReceiverStatus,
  clickerBadgeText,
} from '../src/app/clickerLink.ts';

describe('clickerLinkMessage', () => {
  it('שרשרת שלמה — אין אזהרה', () => {
    expect(clickerLinkMessage(true, 'connected')).toBeNull();
    expect(clickerLinkOk(true, 'connected')).toBe(true);
  });

  it('★ תוכנת הקליטה פועלת אך לא מחוברת אלינו — ההודעה אומרת בדיוק את זה', () => {
    const msg = clickerLinkMessage(false, 'connected');
    expect(msg).not.toBeNull();
    // ★ המקרה המבלבל: הדונגל מחובר, ולכן חלון הקליטה נראה תקין
    expect(msg).toContain('אינה מחוברת לתוכנת המשחק');
    expect(msg).toContain('Connect');
  });

  it('מחוברים אלינו, אבל הדונגל לא — הפוך, וההודעה הפוכה', () => {
    const msg = clickerLinkMessage(true, 'disconnected');
    expect(msg).toContain('הדונגל אינו מחובר');
    expect(msg).not.toContain('אינה מחוברת לתוכנת המשחק');
  });

  it('הדונגל בתהליך חיבור — הודעה מרגיעה, לא שגיאה', () => {
    expect(clickerLinkMessage(true, 'connecting')).toContain('מתחבר');
  });

  it('מחוברים אלינו אך אין עדיין דיווח על הדונגל', () => {
    expect(clickerLinkMessage(true, null)).toContain('טרם דיווחה');
  });

  it('עוד לא שמענו כלום — ממתינים לתוכנת הקליטה', () => {
    const msg = clickerLinkMessage(null, null);
    expect(msg).toContain('ממתין');
    expect(msg).toContain('8090');
  });

  it('גרסת ריסיבר ישנה שלא מדווחת חיבור סוקט — הדונגל לבדו מספיק', () => {
    // אחרת היינו מתריעים לנצח מול ריסיבר תקין לגמרי
    expect(clickerLinkMessage(null, 'connected')).toBeNull();
  });

  it('★ הפורט תפוס — זו החוליה הראשונה, וההודעה גוברת על השאר', () => {
    // גם כששני הצדדים האחרים "תקינים", אם איננו מאזינים שום דבר לא יעבוד —
    // והודעה על "לחצו Connect" רק תשלח את המנחה לרדוף אחרי הדבר הלא נכון.
    const msg = clickerLinkMessage(false, 'disconnected', { listening: false, port: 8090, busy: true });
    expect(msg).toContain('8090');
    expect(msg).toContain('תפוס');
    expect(msg).toContain('תתחבר לבד'); // ★ אומר שההתאוששות אוטומטית
    expect(msg).not.toContain('Connect');
  });

  it('השרת מאזין — לא מוסיף רעש, ההודעות הרגילות חלות', () => {
    const ok = { listening: true, port: 8090 };
    expect(clickerLinkMessage(true, 'connected', ok)).toBeNull();
    expect(clickerLinkMessage(false, 'connected', ok)).toContain('אינה מחוברת לתוכנת המשחק');
  });

  it('כשל פתיחת פורט שאינו "תפוס" — הודעה אחרת', () => {
    const msg = clickerLinkMessage(null, null, { listening: false, port: 8090 });
    expect(msg).toContain('לא הצלחנו לפתוח');
  });

  it('אין דיווח שרת (גרסה ישנה) — התנהגות כמו קודם', () => {
    expect(clickerLinkMessage(true, 'connected', null)).toBeNull();
    expect(clickerLinkMessage(true, 'connected')).toBeNull();
  });

  it('כל מצב שאינו תקין מחזיר הודעה — אף מצב לא נשאר שקט', () => {
    const states: [boolean | null, string | null][] = [
      [false, null],
      [false, 'connecting'],
      [false, 'disconnected'],
      [true, 'not_connected'],
      [null, 'disconnected'],
      [null, 'connecting'],
    ];
    for (const [sw, dg] of states) {
      expect(clickerLinkMessage(sw, dg), `software=${sw} dongle=${dg}`).not.toBeNull();
    }
  });
});

describe('הרכיב החדש (rf-receiver)', () => {
  it('לא מזכיר Connect, RF317SocketForm או את הפורט', () => {
    const busy = { listening: false, port: 8090, busy: true };
    for (const [sw, d] of [
      [false, null],
      [null, null],
      [true, null],
      [true, 'connecting'],
      [true, 'disconnected'],
    ] as const) {
      const m = clickerLinkMessage(sw, d, busy, true) ?? '';
      expect(m).not.toMatch(/Connect|RF317|8090/);
    }
  });
  it('מתחבר… עד שהריסיבר מחובר, ואז שקט', () => {
    expect(clickerLinkMessage(true, 'connecting', null, true)).toBe('מתחבר לריסיבר…');
    expect(clickerLinkMessage(false, null, null, true)).toBe('מפעיל את רכיב הקליטה…');
    expect(clickerLinkMessage(true, 'disconnected', null, true)).toContain('חברו את הריסיבר');
    expect(clickerLinkOk(true, 'connected', null, true)).toBe(true);
  });
});

describe('isNewReceiverStatus', () => {
  it('★ הרכיב החדש מתחיל ב-connecting עם מספר ריסיברים — מזוהה עוד לפני שדיווח שעלה', () => {
    const ev = { type: 'status', code: 11, status: 'connecting', receivers: 0 };
    expect(isNewReceiverStatus(ev)).toBe(true);
    // ולכן הפס אומר «מפעיל את רכיב הקליטה…», ולא «ודאו ש-RF317SocketForm פועל»
    expect(clickerLinkMessage(null, ev.status, null, true)).toBe('מפעיל את רכיב הקליטה…');
  });

  it('סטטוס של RF317SocketForm (בלי מספר ריסיברים) אינו הרכיב החדש', () => {
    const ev = { type: 'status', code: 9, status: 'connected' };
    expect(isNewReceiverStatus(ev)).toBe(false);
  });

  it('לחיצת מקש אינה סטטוס', () => {
    const ev = { type: 'key', button: 1, remoteId: 101, receivers: 2 };
    expect(isNewReceiverStatus(ev)).toBe(false);
  });
});

describe('clickerBadgeText', () => {
  it('★ אין סטטוס גולמי באנגלית בתג', () => {
    for (const d of ['connecting', 'connected', 'disconnected', 'not_connected']) {
      expect(clickerBadgeText(null, d)).not.toMatch(/[a-z]/);
    }
    expect(clickerBadgeText(null, 'connecting')).toBe('מתחבר לריסיבר…');
    expect(clickerBadgeText(null, 'not_connected')).toBe('הריסיבר לא מחובר');
  });

  it('הרכיב החדש שנפל עולה מחדש לבד, ולכן התג לא אומר «מנותקת»', () => {
    expect(clickerBadgeText(false, null, true)).toBe('מפעיל את רכיב הקליטה…');
    expect(clickerBadgeText(false, null, false)).toBe('תוכנת הריסיבר מנותקת');
  });

  it('לפני כל אות מהריסיבר', () => {
    expect(clickerBadgeText(null, null)).toBe('ממתין לריסיבר…');
  });
});
