/**
 * איזו חוליה בשרשרת הקליקרים שבורה — ומה לעשות בדיוק.
 *
 * הרקע: בין הדונגל למשחק יש **שתי** חוליות נפרדות, ולשתיהן חיווי משלהן.
 *
 *   דונגל USB  ──(1)──►  RF317SocketForm  ──(2)──►  תוכנת המשחק
 *
 * (1) הדונגל מחובר לתוכנת הקליטה — זה מה שחלון הקליטה עצמו מציג.
 * (2) תוכנת הקליטה מחוברת לשקע המקומי שלנו (127.0.0.1:8090).
 *
 * ולפני שתיהן — השקע עצמו: אם תהליך אחר תפס את הפורט, *אנחנו* לא מאזינים,
 * ואז שום חוליה אחרת לא יכולה להיסגר. לכן זה נבדק ראשון.
 *
 * המנחה רואה בחלון הקליטה "מחובר", מסיק שהכול תקין, ולא מבין למה המשחק
 * מתריע — כי החיווי שם מדבר על חוליה (1) בלבד. ההודעה כאן אומרת איזו מהשתיים
 * נפלה, במקום הודעה כללית שמכסה את שתיהן ולכן לא עוזרת לאף אחת.
 *
 * טהור — כדי שיהיה ניתן לבדיקת יחידה.
 */

/** מצב שרת הקליקרים שלנו. null = טרם ידוע (גרסה ישנה / עוד לא דיווח). */
export interface ClickerServerState {
  listening: boolean;
  port: number;
  /** הפורט תפוס בידי תהליך אחר. */
  busy?: boolean;
}

/**
 * המחשב קולט דרך הרכיב החדש (rf-receiver, מסך «בדיקת ריסיברים»): אין חלון קליטה,
 * אין Connect ואין פורט 8090. הרכיב מתחבר לבד, ולכן ההודעות רק אומרות מה קורה.
 */
export function newReceiverMessage(software: boolean | null, dongle: string | null): string | null {
  if (software === true && dongle === 'connected') return null;
  if (software !== true) return 'מפעיל את רכיב הקליטה…';
  if (dongle === 'disconnected' || dongle === 'not_connected') {
    return 'לא נמצא ריסיבר — חברו את הריסיבר ל-USB, והוא יתחבר לבד';
  }
  return 'מתחבר לריסיבר…';
}

/**
 * האם אירוע סטטוס הגיע מהרכיב החדש (rf-receiver): רק הוא מצרף את מספר הריסיברים
 * הפתוחים (rfGameBridge.cjs); RF317SocketForm שולח קוד וסטטוס בלבד. הרכיב שולח
 * 'connecting' מיד כשהוא מתחיל, לפני שהוא מדווח שעלה — ובלי הסימן הזה הפס בראש
 * המסך אמר בשניות האלה «ודאו ש-RF317SocketForm פועל (פורט 8090)».
 */
export function isNewReceiverStatus(ev: { type: string; receivers?: unknown }): boolean {
  return ev.type === 'status' && typeof ev.receivers === 'number';
}

/**
 * הטקסט של התג הקטן בפינה (ClickerDiagnostic), שמוצג רק כשהשרשרת עוד לא שלמה.
 * עד עכשיו הוא הציג את הסטטוס הגולמי של הדונגל, באנגלית («ריסיבר: connecting»).
 */
export function clickerBadgeText(software: boolean | null, dongle: string | null, newReceiver = false): string {
  // הרכיב החדש מדווח «מנותק» רק כשהוא עולה מחדש אחרי שלא עלה או נפל — והוא מנסה שוב לבד.
  if (software === false) return newReceiver ? 'מפעיל את רכיב הקליטה…' : 'תוכנת הריסיבר מנותקת';
  if (software === true) return 'תוכנת הריסיבר מחוברת';
  if (dongle === 'connected') return 'הריסיבר מחובר';
  if (dongle === 'connecting') return 'מתחבר לריסיבר…';
  if (dongle === 'disconnected' || dongle === 'not_connected') return 'הריסיבר לא מחובר';
  if (dongle !== null) return `ריסיבר: ${dongle}`;
  return 'ממתין לריסיבר…';
}

/** null = השרשרת שלמה, אין מה להתריע. */
export function clickerLinkMessage(
  software: boolean | null,
  dongle: string | null,
  server: ClickerServerState | null = null,
  newReceiver = false,
): string | null {
  if (newReceiver) return newReceiverMessage(software, dongle);
  // החוליה שלפני כולן: אם איננו מאזינים, תוכנת הקליטה לא תוכל להתחבר לעולם —
  // וכל הודעה על "לחצו Connect" רק תשלח את המנחה לרדוף אחרי הדבר הלא נכון.
  if (server !== null && !server.listening) {
    return server.busy === true
      ? `הפורט ${server.port} תפוס בידי תוכנה אחרת במחשב — סגרו אותה, או הפעילו מחדש את המחשב. התוכנה תתחבר לבד ברגע שהפורט יתפנה`
      : `לא הצלחנו לפתוח את הפורט ${server.port} לקליטת השלטים — הפעילו מחדש את התוכנה`;
  }

  // חוליה (2) נפלה: תוכנת הקליטה אינה מחוברת אלינו. זה המצב שבו חלון הקליטה
  // יכול להיראות תקין לגמרי — ולכן ההודעה מציינת זאת במפורש.
  if (software === false) {
    return 'תוכנת הקליטה פועלת אך אינה מחוברת לתוכנת המשחק — פתחו «חלון קליטת שלטים» ולחצו Connect';
  }

  // חוליה (2) תקינה. עכשיו לפי מה שהדונגל מדווח:
  if (software === true) {
    if (dongle === 'connected') return null; // הכול תקין
    if (dongle === 'connecting') return 'תוכנת הקליטה מחוברת — הדונגל מתחבר, רגע…';
    if (dongle === null) {
      return 'תוכנת הקליטה מחוברת, אך טרם דיווחה על הדונגל — לחצו Connect בחלון הקליטה';
    }
    return 'תוכנת הקליטה מחוברת, אבל הדונגל אינו מחובר — הכניסו את הדונגל ולחצו Connect בחלון הקליטה';
  }

  // עדיין לא שמענו מתוכנת הקליטה בכלל.
  if (dongle === 'connected') return null; // גרסה ישנה שלא מדווחת חיבור סוקט
  return 'ממתין לתוכנת הקליטה — ודאו ש-RF317SocketForm פועל (פורט 8090)';
}

/**
 * האם השרשרת שלמה. מקביל ל-clickerLinkMessage(...) === null, ומופרד לקריאוּת
 * במקומות שרק שואלים "מחובר?".
 */
export function clickerLinkOk(
  software: boolean | null,
  dongle: string | null,
  server: ClickerServerState | null = null,
  newReceiver = false,
): boolean {
  return clickerLinkMessage(software, dongle, server, newReceiver) === null;
}
