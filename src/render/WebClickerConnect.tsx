/**
 * שלטים בדפדפן (webClickers.ts): מה חסר כדי שהלחיצות יגיעו, ובכפתור אחד מה
 * עושים. מוצג במקום אזהרת שרשרת הקליקרים של ה-EXE, רק כל עוד אין ריסיבר מחובר.
 *
 * הדרך המומלצת היא «עוזר השלטים» (מותקן פעם אחת ועולה לבד עם המחשב). בלעדיו,
 * ב-Chrome וב-Edge הדפדפן פותח את הריסיבר בעצמו, אחרי בחירה אחת בחלון שלו.
 */

import { useEffect, useState } from 'react';
import { HELPER_DOWNLOAD_URL, webClickerHub, type WebClickerState } from '../app/webClickers.ts';

/** ההודעה לפי המצב. null = הכול מחובר. טהורה — לבדיקות. */
export function webClickerMessage(s: WebClickerState): string | null {
  if (!s.running || s.status === 'connected') return null;
  if (s.source === 'helper') {
    return s.status === 'not_connected' || s.status === 'disconnected'
      ? 'עוזר השלטים פועל, אבל לא נמצא ריסיבר — חברו את הריסיבר ל-USB, והוא יתחבר לבד'
      : 'עוזר השלטים מתחבר לריסיבר…';
  }
  if (s.source === 'webhid') {
    if (s.needsPick) return 'כדי לקלוט שלטים, לחצו «חיבור ריסיבר» ובחרו את הריסיבר (פעם אחת בלבד במחשב הזה)';
    if (s.busy) {
      return 'הריסיבר תפוס בתוכנה אחרת (תוכנת ההפעלה או RF317SocketForm) — סגרו אותה, והוא יתחבר לבד';
    }
    if (s.status === 'connecting') return 'מתחבר לריסיבר…';
    return 'לא נמצא ריסיבר — חברו את הריסיבר ל-USB, והוא יתחבר לבד';
  }
  if (!s.webHid) {
    return 'הדפדפן הזה לא יודע לקלוט ריסיבר — התקינו את «עוזר השלטים», או פתחו את המשחק ב-Chrome או ב-Edge במחשב';
  }
  return 'מחפש את עוזר השלטים…';
}

export function useWebClickerState(): WebClickerState {
  const [state, setState] = useState<WebClickerState>(() => webClickerHub().state());
  useEffect(() => webClickerHub().onState(setState), []);
  return state;
}

export function WebClickerConnect() {
  const state = useWebClickerState();
  const message = webClickerMessage(state);
  if (message === null) return null;
  const working = message.endsWith('…');
  const canPick = state.source === 'webhid' && state.webHid;
  return (
    <div className="conn-warnings">
      <div className={`conn-warning conn-warning--${working ? 'warn' : 'error'} web-clicker-connect`} dir="rtl">
        <span>
          {working ? '⏳' : '📡'} {message}
        </span>
        {canPick && (
          <button type="button" className="web-clicker-pick" onClick={() => void webClickerHub().pick()}>
            🔌 חיבור ריסיבר
          </button>
        )}
        {state.source !== 'helper' && (
          <a className="web-clicker-helper" href={HELPER_DOWNLOAD_URL} download>
            ⬇ הורדת «עוזר השלטים» (התקנה חד-פעמית)
          </a>
        )}
      </div>
    </div>
  );
}
