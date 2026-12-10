/**
 * ערוץ שליטה בין המסך הגדול (התצוגה) ל"מסך המנחה" הנפרד — שניהם על אותו מחשב:
 *   • אונליין — טאב/חלון נוסף באותו דפדפן → BroadcastChannel (בלי שרת).
 *   • אופליין (EXE) — חלון Electron נוסף → ממסר דרך תהליך ה-main (IPC), כי
 *     BroadcastChannel אינו אמין בין חלונות file://.
 *
 * התצוגה היא מקור-האמת (מריצה את המנוע): היא מפרסמת תמונת-מצב (state), ומסך
 * המנחה שולח פקודות (cmd/host/goto/roster). ערוץ יחיד למכונה (משחק אחד חי בכל
 * רגע), כדי שלא יידרש לדעת את מזהה המשחק מראש. הפרוטוקול קטן ומפורש — קל
 * להרחיב אותו בהמשך (עריכת שקופיות וכו').
 */

import type { GameFile } from '../engine/index.ts';

/** תמצית שקופית לרשימה במסך המנחה. */
export interface SlideBrief {
  id: number;
  index: number;
  type: string;
  que: string;
  votable: boolean;
}

/** תמונת-מצב שהתצוגה מפרסמת למסך המנחה. */
export interface HostStateSnapshot {
  t: 'state';
  gameId: string;
  gameName: string;
  stage: string;
  phase: string;
  currentSlideId: number;
  currentSlideIndex: number;
  slides: SlideBrief[];
  /** הצבעות חיות על השקופית הנוכחית: כמה הצביעו מתוך כמה מחוברים. */
  votesTotal: number;
  connected: number;
  /** מובילים כלליים (שם + ניקוד), כבר עם שמות מהמרשם. */
  leaders: { name: string; score: number }[];
  /**
   * ניקוד **כל** המשתתפים לפי מזהה. `leaders` מספיק לתצוגה, אבל מסך הניהול
   * צריך להראות ניקוד לצד כל שם ברשימה כדי שאפשר יהיה לתקן אותו.
   */
  scores?: Record<string, number>;
  /** בונוסים ידניים לקבוצות (ראו scoreAdjust.ts). */
  groupBonus?: Record<string, number>;
  /** שם הקבוצה שהשקופית הנוכחית מוגבלת אליה (חסר = פתוחה לכולם). */
  restrictedGroup?: string;
  /**
   * פס הקבוצות בצד מסך השאלה (groupRail.ts): האם הוא מוצג. חסר = אין למשחק
   * קבוצות (או תצוגה ישנה), ואז מסך המנחה לא מציג את המתג.
   */
  groupRail?: boolean;
  /**
   * דירוג הקבוצות (מקש 4) פתוח על המסך. במסכי הסיום מסך המנחה מציג לפיו כפתור
   * לפתוח ולסגור אותו. חסר = אין למשחק קבוצות (או תצוגה ישנה).
   */
  groupStandings?: boolean;
  reveal: { questionShown: boolean; answersShown: number; revealCorrect: boolean };
  /**
   * עולה בכל שינוי מרשם שהתצוגה עשתה בעצמה (החלפת מספר, שיוך מחדש). מסך הניהול
   * טוען את המרשם מחדש כשהוא משתנה. חסר = תצוגה ישנה.
   */
  rosterRev?: number;
}

/** המשחק המלא (לעריכה במסך המנחה) — נשלח מהתצוגה בנפרד מ-state התכוף. */
export interface HostGameMessage {
  t: 'game';
  game: GameFile;
}

/**
 * קובץ התוצאות (אקסל) כמו שהוא עכשיו, תשובה ל-{ t: 'report' }. ההורדה קורית
 * בחלון של מסך המנחה, על מסך המחשב, ולא בחלון המשחק שעל המקרן.
 */
export interface HostReportMessage {
  t: 'reportFile';
  /** המזהה מהבקשה: רק מסך המנחה שביקש מוריד, גם כשפתוחים כמה. */
  id: string;
  name: string;
  bytes: Uint8Array;
}

/** פקודות שמסך המנחה שולח לתצוגה. */
export type HostCommand =
  | { t: 'hello' } // בקשה לתצוגה לפרסם מיד את מצבה הנוכחי
  | { t: 'cmd'; cmd: 'advance' | 'back' | 'nextSlide' }
  | { t: 'host'; n: number } // runHostCommand(n) — 0..6
  | { t: 'goto'; slideId: number }
  | { t: 'roster' } // המרשם (localStorage) עודכן במסך המנחה — לטעון מחדש
  | { t: 'setGame'; game: GameFile } // עריכה חיה — החלת משחק מעודכן (hot-swap)
  | { t: 'connect'; categoryId: string | null } // מסך התחברות לקבוצות בתצוגה (null = סגירה)
  /**
   * תיקון ניקוד ידני ממסך הניהול. התצוגה היא שמחזיקה את המנוע, ולכן היא
   * שמבצעת — מסך הניהול רק מבקש. `target` מפריד בין ניקוד אישי לבונוס קבוצתי,
   * שהם שני דברים שונים לגמרי (ראו scoreAdjust.ts).
   */
  | { t: 'score'; target: 'player' | 'group'; id: string; delta: number }
  | { t: 'report'; id: string } // בקשה לקובץ התוצאות — התצוגה עונה ב-HostReportMessage
  /**
   * החלפת מספר של משתתף ממסך הניהול (לשונית השמות). התצוגה מחזיקה את המנוע
   * ואת המרשם ולכן מבצעת הכול, ומסך הניהול טוען את המרשם מחדש לפי `rosterRev`.
   */
  | { t: 'renumber'; from: string; to: string; swap: boolean }
  | { t: 'reassign'; all: boolean } // «שיוך מחדש» / «כל השמות לתור» ממסך הניהול
  | { t: 'groupRail'; shown: boolean }; // הצגה/הסתרה של פס הקבוצות (כמו מקש G)

export type ControlMessage = HostStateSnapshot | HostGameMessage | HostReportMessage | HostCommand;

export interface ControlChannel {
  post: (msg: ControlMessage) => void;
  close: () => void;
}

const CHANNEL_NAME = 'trivia-control';

/** כל כמה זמן התצוגה מפרסמת פעימת-לב (מצב) גם בלי שינוי. */
export const HOST_HEARTBEAT_MS = 3000;
/** אחרי כמה שקט מסך המנחה מכריז על ניתוק (2.5 פעימות — סובלני לעיכוב). */
export const HOST_STALE_MS = 8000;

interface DesktopControlBridge {
  controlPost?: (msg: unknown) => void;
  onControl?: (cb: (msg: unknown) => void) => () => void;
}

function desktopControl(): DesktopControlBridge | undefined {
  if (typeof window === 'undefined') return undefined;
  const d = (window as unknown as { triviaDesktop?: DesktopControlBridge }).triviaDesktop;
  return typeof d?.onControl === 'function' && typeof d.controlPost === 'function' ? d : undefined;
}

/** האם ערוץ שליטה זמין (EXE עם ממסר, או דפדפן עם BroadcastChannel). */
export function canControlChannel(): boolean {
  return desktopControl() !== undefined || typeof BroadcastChannel !== 'undefined';
}

/**
 * פותח את ערוץ השליטה. `onMessage` מקבל כל הודעה מהצד השני. מחזיר `post`
 * לשליחה ו-`close` לניקוי. no-op בטוח אם אין תשתית.
 */
export function openControlChannel(onMessage: (msg: ControlMessage) => void): ControlChannel {
  const bridge = desktopControl();
  if (bridge !== undefined) {
    // EXE — ממסר דרך main (משדר רק לחלונות האחרים, בלי הד לעצמנו).
    const off = bridge.onControl!((raw) => onMessage(raw as ControlMessage));
    return { post: (msg) => bridge.controlPost!(msg), close: off };
  }
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = (ev: MessageEvent) => onMessage(ev.data as ControlMessage);
    return { post: (msg) => ch.postMessage(msg), close: () => ch.close() };
  }
  return { post: () => {}, close: () => {} };
}
