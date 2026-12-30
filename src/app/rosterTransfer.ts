/**
 * השמות והקבוצות מ«שמות וקבוצות» עוברים עם «ייצוא המשחק לקובץ» למחשב אחר.
 *
 * למה: המרשם (השמות, מספרי השלטים, הקבוצות והתור של «קליטת שלטים בלחיצה») שמור
 * רק בתוכנה (localStorage, לפי מזהה המשחק), והייצוא העתיק רק את חבילת המשחק.
 * מי שהקליד שמות במחשב אחד ופתח את הקובץ במחשב אחר קיבל שם משחק בלי שמות.
 * עכשיו הייצוא מצרף לחבילה את trivia-roster.json (electron/zipAppend.cjs),
 * ופתיחת הקובץ ב«📦 פתיחת קובץ משחק» מחזירה אותו: במחשב שאין בו רשימה למשחק
 * הזה היא נכנסת כמו שהיא, ובמחשב שכבר יש בו רשימה אחרת שואלים איזו להשאיר.
 * משחק שנפתח מ«המשחקים במחשב» אינו נוגע ברשימה: זה העותק של המחשב הזה, והרשימה
 * שבתוכו עלולה להיות ישנה מזו שבתוכנה.
 *
 * הקובץ יושב ליד data.json ולא בתוכו בכוונה: החתימה של חבילת אופליין מכסה את
 * data.json (חוץ מ-users ו-pendingUsers), ושדה חדש שם היה שובר אותה.
 */
import {
  clearRosterSource,
  loadRoster,
  loadRosterSource,
  normalizeRoster,
  saveRoster,
  saveRosterSource,
  type RosterData,
  type RosterSource,
} from './roster.ts';

/** שם הקובץ בחבילה. זהה ל-ROSTER_ENTRY ב-electron/gameZip.cjs. */
export const ROSTER_FILE_NAME = 'trivia-roster.json';

const KIND = 'trivia-roster';
const VERSION = 1;

/** מה שהקובץ מעביר: הרשימה, וממה היא נבנתה (ראו syncRosterWithFile). */
export interface RosterTransfer {
  roster: RosterData;
  source: RosterSource | null;
}

/** האם יש ברשימה משהו לשמור: שלט, שם בתור או קבוצה. */
export function rosterHasContent(r: RosterData): boolean {
  return r.players.length > 0 || r.pendingNames.length > 0 || r.categories.some((c) => c.groups.length > 0);
}

/** כמה שמות ברשימה: משתתפים עם שם ושמות שממתינים לשלט. */
export function rosterNameCount(r: RosterData): number {
  const named = r.players.filter((p) => p.name.trim() !== '').length;
  return named + r.pendingNames.filter((n) => n.name.trim() !== '').length;
}

/** JSON עם מפתחות ממוינים, כדי שסדר שונה של אותם נתונים לא ייחשב שינוי. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj)
      .filter((k) => obj[k] !== undefined)
      .sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** האם שתי הרשימות זהות בתוכן. */
export function sameRoster(a: RosterData, b: RosterData): boolean {
  return stable(normalizeRoster(a)) === stable(normalizeRoster(b));
}

/**
 * הטקסט של trivia-roster.json למשחק, או null כשאין מה לצרף. משחק בלי מזהה לא
 * מצרף כלום: כל המשחקים בלי מזהה חולקים במחשב רשימה אחת (rosterStorageKey),
 * ושמות של משחק אחר היו נכנסים לקובץ.
 */
export function rosterExportText(gameId: string): string | null {
  if (gameId.trim() === '') return null;
  const roster = loadRoster(gameId);
  if (!rosterHasContent(roster)) return null;
  return JSON.stringify({ kind: KIND, version: VERSION, gameId, roster, source: loadRosterSource(gameId) });
}

function stringList(v: unknown): string[] | null {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
}

function parseSource(v: unknown): RosterSource | null {
  if (v === null || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const fingerprint = typeof o.fingerprint === 'string' ? o.fingerprint : null;
  const remoteIds = stringList(o.remoteIds);
  if (fingerprint === null && remoteIds === null) return null;
  const groupNames = stringList(o.groupNames);
  return groupNames === null ? { fingerprint, remoteIds } : { fingerprint, remoteIds, groupNames };
}

/**
 * קריאת trivia-roster.json. null = לא שלנו, גרסה אחרת, משחק אחר (מזהה אחר),
 * או רשימה ריקה.
 */
export function parseRosterTransfer(text: string, gameId: string): RosterTransfer | null {
  if (gameId.trim() === '') return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (raw === null || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.kind !== KIND || obj.version !== VERSION || obj.gameId !== gameId) return null;
  const roster = normalizeRoster(obj.roster);
  if (!rosterHasContent(roster)) return null;
  return { roster, source: parseSource(obj.source) };
}

/** מה לעשות עם הרשימה שבקובץ: כלום, להכניס, או לשאול איזו להשאיר. */
export function rosterImportPlan(local: RosterData, incoming: RosterData): 'none' | 'apply' | 'ask' {
  if (!rosterHasContent(incoming)) return 'none';
  if (!rosterHasContent(local)) return 'apply';
  return sameRoster(local, incoming) ? 'none' : 'ask';
}

/** הרשימה מהקובץ במקום זו שבמחשב, יחד עם מה שממנו היא נבנתה. */
export function applyRosterTransfer(gameId: string, t: RosterTransfer): void {
  saveRoster(gameId, t.roster);
  clearRosterSource(gameId);
  if (t.source !== null) saveRosterSource(gameId, t.source);
}

function countText(r: RosterData): string {
  const n = rosterNameCount(r);
  if (n === 0) return 'בלי שמות';
  return n === 1 ? 'שם אחד' : `${n} שמות`;
}

/** השאלה כשבמחשב כבר יש למשחק רשימה אחרת. */
export function rosterConflictText(local: RosterData, incoming: RosterData): string {
  return (
    `בקובץ שנפתח שמורה רשימת שמות (${countText(incoming)}), ` +
    `ובמחשב הזה כבר יש למשחק הזה רשימה אחרת (${countText(local)}).\n\nאיזו רשימה להשאיר?`
  );
}

/** השורה בהודעה «הקובץ מוכן» כשהשמות נכנסו לקובץ. */
export function rosterExportLine(r: RosterData): string {
  const n = rosterNameCount(r);
  if (n === 0) return 'גם הקבוצות מ«שמות וקבוצות» נשמרו בקובץ.';
  return n === 1 ? 'גם השם מ«שמות וקבוצות» נשמר בקובץ.' : `גם ${n} השמות מ«שמות וקבוצות» נשמרו בקובץ.`;
}
