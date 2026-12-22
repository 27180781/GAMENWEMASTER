/**
 * חיווי קליקרי RF317 (מוצג רק ב-EXE, כשגשר הקליקרים זמין). מציג בפינה את סטטוס
 * הריסיבר (מחובר/מנותק) ו-"toast" קצר לכל לחיצה שמתקבלת — כדי לאמת בקלות שהזרם
 * מהדונגל מגיע, כולל ערכי הכפתור והמזהה בפועל. גם כל אירוע נרשם ללוג הדיבאג.
 */

import { useEffect, useState } from 'react';
import { debugLog } from '../app/debugLog.ts';
import {
  clickersSupported,
  onClickerEvent,
  onReceiverClient,
  type ClickerEvent,
} from '../app/clickerBridge.ts';

interface LastPress {
  button: number;
  remoteId: number;
  at: number;
}

/**
 * `showPresses` — הודעת "קליקר N · כפתור M" לכל לחיצה. במסכים שלפני המשחק
 * (הגדרות, לובי) היא עוזרת לבדוק שהריסיבר קולט; בזמן השאלות היא רק מוקרנת
 * מול הקהל, ולכן GameHost מכבה אותה אחרי הלובי (בקשת נסים 2026-11-05).
 */
export function ClickerDiagnostic({ showPresses = true }: { showPresses?: boolean } = {}) {
  // שני מקורות נפרדים במכוון: סטטוס הדונגל (rf317:event) וחיבור תוכנת הקליטה
  // לסוקט (rf317:client). הם מגיעים בזרמים נפרדים ובסדר לא מובטח — במיוחד
  // בשידור החוזר למנוי חדש — ולכן כל אחד נשמר בנפרד והטקסט נגזר משניהם, במקום
  // מחרוזת אחת שכל אירוע דורס.
  const [dongle, setDongle] = useState<string | null>(null);
  const [software, setSoftware] = useState<boolean | null>(null);
  const [last, setLast] = useState<LastPress | null>(null);

  useEffect(() => {
    if (!clickersSupported()) return undefined;
    const offEvent = onClickerEvent((ev: ClickerEvent) => {
      if (ev.type === 'key') {
        debugLog('clicker', `כפתור ${ev.button} · קליקר ${ev.remoteId}`, {
          button: ev.button,
          remoteId: ev.remoteId,
        });
        setLast({ button: ev.button, remoteId: ev.remoteId, at: Date.now() });
      } else {
        debugLog('clicker', `סטטוס ריסיבר: ${ev.status}`, { code: ev.code });
        setDongle(ev.status);
      }
    });
    const offClient = onReceiverClient((info) => {
      debugLog(
        'clicker',
        info.connected ? `תוכנת הריסיבר התחברה לסוקט${info.who ? ` (${info.who})` : ''}` : 'תוכנת הריסיבר התנתקה מהסוקט',
      );
      setSoftware(info.connected);
    });
    return () => {
      offEvent();
      offClient();
    };
  }, []);

  // מחוברים רק כששני הצדדים בסדר; די בצד אחד שלילי כדי להתריע.
  const connected = software === true || (software === null && dongle === 'connected');
  const status =
    software === false
      ? 'תוכנת הריסיבר מנותקת'
      : software === true
        ? 'תוכנת הריסיבר מחוברת'
        : dongle !== null
          ? `ריסיבר: ${dongle}`
          : 'ממתין לריסיבר…';

  useEffect(() => {
    if (last === null) return undefined;
    const t = window.setTimeout(() => setLast(null), 1600);
    return () => window.clearTimeout(t);
  }, [last]);

  if (!clickersSupported()) return null;
  // "מחוברת" אינה מוצגת: כשהשרשרת שבורה יש אזהרה אדומה, ולכן התג מופיע רק
  // כשמשהו עדיין לא בסדר (ממתין / מנותקת). בקשת נסים 2026-11-05.
  return (
    <>
      {!connected && (
        <div className="clicker-badge" dir="rtl">
          🎯 {status}
        </div>
      )}
      {showPresses && last !== null && (
        <div className="clicker-toast" dir="rtl">
          קליקר <b>{last.remoteId}</b> · כפתור <b>{last.button}</b>
        </div>
      )}
    </>
  );
}
