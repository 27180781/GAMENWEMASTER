/**
 * מנוי לשני אותות שרשרת הקליקרים (חיבור תוכנת הקליטה · סטטוס הדונגל) והחזרת
 * הודעה ממוקדת לפי מה שבאמת שבור. ראו clickerLink.ts להסבר על שתי החוליות.
 *
 * שני האותות נשמרים בנפרד במכוון: הם מגיעים בזרמים נפרדים ובסדר לא מובטח,
 * ומחרוזת אחת שכל אירוע דורס הייתה מהבהבת בין המצבים.
 */

import { useEffect, useState } from 'react';
import {
  clickersSupported,
  isDesktopClicker,
  onClickerEvent,
  onClickerServer,
  onReceiverClient,
} from '../app/clickerBridge.ts';
import {
  clickerLinkMessage,
  isNewReceiverStatus,
  type ClickerServerState,
} from '../app/clickerLink.ts';

/**
 * הרכיב החדש (rf-receiver) קולט, ולא RF317SocketForm. הוא מזוהה לפי who של חיבור
 * הקליטה, או לפי מספר הריסיברים שרק הוא מצרף לסטטוס (כבר ב-'connecting' הראשון);
 * חיבור של RF317SocketForm (חזרה לרכיב הישן) מבטל את הסימן.
 */
export function useNewReceiver(): boolean {
  const [newReceiver, setNewReceiver] = useState(false);
  useEffect(() => {
    if (!clickersSupported()) return undefined;
    const desktop = isDesktopClicker();
    const offEvent = onClickerEvent((ev) => {
      if (desktop && isNewReceiverStatus(ev)) setNewReceiver(true);
    });
    const offClient = onReceiverClient((info) => {
      if (info.who === 'rf-receiver') setNewReceiver(true);
      else if (info.connected) setNewReceiver(false);
    });
    return () => {
      offEvent();
      offClient();
    };
  }, []);
  return newReceiver;
}

export function useClickerLink(): string | null {
  const [dongle, setDongle] = useState<string | null>(null);
  const [software, setSoftware] = useState<boolean | null>(null);
  const [server, setServer] = useState<ClickerServerState | null>(null);
  const newReceiver = useNewReceiver();

  useEffect(() => {
    if (!clickersSupported()) return undefined;
    const offEvent = onClickerEvent((ev) => {
      if (ev.type === 'status') setDongle(ev.status);
    });
    const offClient = onReceiverClient((info) => setSoftware(info.connected));
    const offServer = onClickerServer(setServer);
    return () => {
      offEvent();
      offClient();
      offServer();
    };
  }, []);

  return clickerLinkMessage(software, dongle, server, newReceiver);
}

/**
 * כמה רסיברים פתוחים עכשיו דרך הרכיב החדש (null = לא ידוע, למשל RF317SocketForm).
 * מוצג במשחק ליד חיווי השלטים כשיש יותר מאחד.
 */
export function useReceiverCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    if (!clickersSupported()) return undefined;
    const off = onClickerEvent((ev) => {
      if (ev.type === 'status' && typeof ev.receivers === 'number') setCount(ev.receivers);
    });
    const offClient = onReceiverClient((info) => {
      if (info.connected && info.who !== 'rf-receiver') setCount(null);
    });
    return () => {
      off();
      offClient();
    };
  }, []);
  return count;
}

/** «· 2 רסיברים» לחיווי השלטים, רק כשיותר מרסיבר אחד פתוח. */
export function receiversLabel(count: number | null): string {
  return count !== null && count > 1 ? ` · ${count} רסיברים` : '';
}
