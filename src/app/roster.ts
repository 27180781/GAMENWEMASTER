/**
 * מרשם השחקנים (Roster) — מיפוי מספר קליקר/טלפון לשם, וכן קבוצות.
 *
 * המנחה מנהל את המרשם מהלשונית שבצד המשחק. שני חלקים:
 *   • שמות   — מספר (voterId, כפי שמגיע מהקליקר/הטלפון) → שם השחקן.
 *   • קבוצות — קטגוריות קבוצה (למשל "עיר מגורים", "משקפיים"), לכל קטגוריה
 *              קבוצות משלה (ירושלים / ת״א …). שחקן יכול להשתייך לקבוצה אחת
 *              בכל קטגוריה (למשל גם "ירושלים" וגם "מרכיב משקפיים").
 *
 * המבנה נשמר ב-localStorage לפי id המשחק, כדי לשרוד רענון/טעינה מחדש.
 * הפעולות כאן טהורות ואימיוטביליות (מחזירות אובייקט חדש) — קלות לבדיקה.
 */

export interface Player {
  /** המספר של הקליקר/הטלפון — זהה ל-voterId שמגיע בהצבעות. */
  id: string;
  name: string;
  /**
   * מזהה המשתתף בבונה, כשהשם הגיע מרשימת המשתתפים בלי מספר שלט (pendingUsers)
   * ונקשר לשלט בלחיצה. כך יודעים שהשיוך הזה עדיין לא ידוע לבונה.
   */
  participantId?: string;
  /**
   * השיוך נעשה בתוכנה: השלט נקלט בלחיצה, או שהשם הגיע אליו מהתור. «שיוך מחדש»
   * מחזיר לתור בדיוק את השמות האלה, עם הקבוצה שהגיעה איתם מהתור. גם מספר שנשמר
   * בבונה מלחיצה מגיע מסומן (`pressed` ב-`users`). מספר שהוקלד כאן או בבונה,
   * או שיובא מאקסל עם מספרים, אינו מסומן ואינו מתאפס.
   */
  pressed?: PressedFrom;
}

/** הקבוצה שהגיעה עם השם מהתור (group ריק = בלי קבוצה). */
export interface PressedFrom {
  group: string;
  category?: string;
}

function samePressed(a: PressedFrom | undefined, b: PressedFrom | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.group === b.group && a.category === b.category;
}

export interface Group {
  id: string;
  name: string;
}

export interface Category {
  id: string;
  name: string;
  groups: Group[];
}

/**
 * שם (ואופציונלית קבוצה) שממתין לשלט — הצד השני של "קליטה חכמה": במקום
 * להקליד מספרי שלטים, מזינים שמות, ולוחצים על השלטים. כל לחיצה תופסת את השם
 * הבא בתור. הסדר הוא המשמעות, ולכן זו רשימה ולא מפה.
 */
export interface PendingName {
  name: string;
  /** שם הקבוצה מהקובץ; '' = בלי קבוצה. */
  group: string;
  /**
   * שם הקטגוריה שאליה שייכת הקבוצה — נקבע בזמן ההוספה (כותרת עמודת הקבוצה
   * באקסל). בלעדיו, שם שנתפס בלחיצה *מאוחרת* היה יוצר את הקבוצה מחדש תחת
   * קטגוריית ברירת המחדל במקום תחת הקטגוריה שממנה הגיע.
   */
  category?: string;
  /**
   * מזהה המשתתף בבונה — לשם שהגיע מקובץ המשחק (pendingUsers) ולא הוקלד כאן.
   * שמות כאלה מסונכרנים מול הקובץ בכל טעינה (ראו mergePendingUsers).
   */
  participantId?: string;
}

export interface RosterData {
  players: Player[];
  categories: Category[];
  /** playerId → categoryId → groupId (שיוך שחקן לקבוצה בכל קטגוריה). */
  memberships: Record<string, Record<string, string>>;
  /** שמות שטרם נקשרו לשלט (קליטה חכמה), לפי סדר. */
  pendingNames: PendingName[];
}

export const EMPTY_ROSTER: RosterData = {
  players: [],
  categories: [],
  memberships: {},
  pendingNames: [],
};

/** שם ברירת המחדל לקטגוריה שנוצרת בייבוא (כמו הקטגוריה שמגיעה מה-JSON). */
export const DEFAULT_IMPORT_CATEGORY = 'קבוצות';

/** מזהה קצר וייחודי לקטגוריה/קבוצה (לא ל-voterId — הוא המספר האמיתי). */
export function uid(prefix = 'x'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

// ---------------------------------------------------------------------------
// שמות
// ---------------------------------------------------------------------------

/** השם להצגה עבור voterId — שם השחקן אם הוגדר, אחרת המספר עצמו. */
export function displayName(roster: RosterData, voterId: string): string {
  const player = roster.players.find((p) => p.id === voterId || p.id === voterId.trim());
  const name = player?.name.trim();
  return name !== undefined && name !== '' ? name : voterId;
}

/** הוספה/עדכון שחקן לפי מספר. אם המספר כבר קיים — מעדכן את שמו. */
export function upsertPlayer(roster: RosterData, id: string, name: string): RosterData {
  const key = id.trim();
  if (key === '') return roster;
  const exists = roster.players.some((p) => p.id === key);
  const players = exists
    ? roster.players.map((p) => (p.id === key ? { ...p, name } : p))
    : [...roster.players, { id: key, name }];
  return { ...roster, players };
}

/** שינוי המספר של שחקן — כולל מיפוי מחדש של השיוכים לקבוצות. */
export function changePlayerId(roster: RosterData, oldId: string, rawNewId: string): RosterData {
  const newId = rawNewId.trim();
  if (newId === '' || newId === oldId) return roster;
  // אם המספר החדש כבר תפוס — לא משנים (מונע התנגשות)
  if (roster.players.some((p) => p.id === newId)) return roster;
  const players = roster.players.map((p) => (p.id === oldId ? { ...p, id: newId } : p));
  const memberships = { ...roster.memberships };
  if (oldId in memberships) {
    memberships[newId] = memberships[oldId]!;
    delete memberships[oldId];
  }
  return { ...roster, players, memberships };
}

/** למה החלפת מספר לא נעשתה. */
export type RenumberError = 'empty' | 'same' | 'missing' | 'taken';

export interface RenumberResult {
  roster: RosterData;
  error?: RenumberError;
  /** כשהמספר תפוס: השם שכבר יושב עליו. */
  takenBy?: string;
  /** מה קרה בפועל: העברה רגילה, איחוד עם שלט חדש בלי שם, או החלפה בין שני שמות. */
  kind?: 'move' | 'merge' | 'swap';
  /**
   * השחקנים שהמספר שלהם השתנה: המשתתף בבונה ('' לשם שלא הגיע מהבונה), המספר
   * הקודם והחדש. בהחלפה יש שניים. מי שקורא לכאן שולח אותם לבונה ושומר אותם
   * במחשב (clickerRelease.ts), כדי שקובץ חדש של המשחק לא יחזיר את המספר הישן.
   */
  moved: { participantId: string; from: string; to: string }[];
}

function hasName(p: Player | undefined): boolean {
  return p !== undefined && p.name.trim() !== '';
}

/** מספר ששונה ביד אינו «שיוך בלחיצה» יותר: «שיוך מחדש» לא יחזיר אותו לתור. */
function typedAt(p: Player, id: string): Player {
  const next: Player = { ...p, id };
  delete next.pressed;
  return next;
}

/**
 * החלפת מספר של שחקן (שלט שנגמרה לו הסוללה, טלפון אחר): השם, הקבוצות והמשתתף
 * בבונה עוברים למספר החדש. מספר שתפוס בשם אחר נדחה, אלא אם `swap` (שני השמות
 * מתחלפים במספרים). שלט בלי שם במספר החדש (מי שכבר לחץ עליו) יורד, והשם תופס
 * את מקומו. מספר שאינו ברשימה (משתתף בלי שם שצבר ניקוד) הופך לשורה בלי שם במספר
 * החדש. הניקוד וההצבעות עוברים במנוע (GameEngine.renameVoter), לא כאן.
 */
export function renumberPlayer(
  roster: RosterData,
  rawOld: string,
  rawNew: string,
  swap = false,
): RenumberResult {
  const oldId = rawOld.trim();
  const newId = rawNew.trim();
  if (newId === '') return { roster, error: 'empty', moved: [] };
  if (newId === oldId) return { roster, error: 'same', moved: [] };
  const from = roster.players.find((p) => p.id === oldId);
  const at = roster.players.find((p) => p.id === newId);
  if (hasName(at)) {
    if (!swap || from === undefined) return { roster, error: 'taken', takenBy: at!.name.trim(), moved: [] };
    const players = roster.players.map((p) =>
      p.id === oldId ? typedAt(p, newId) : p.id === newId ? typedAt(p, oldId) : p,
    );
    const memberships = { ...roster.memberships };
    const a = memberships[oldId];
    const b = memberships[newId];
    delete memberships[oldId];
    delete memberships[newId];
    if (a !== undefined) memberships[newId] = a;
    if (b !== undefined) memberships[oldId] = b;
    return {
      roster: { ...roster, players, memberships },
      kind: 'swap',
      moved: [
        { participantId: from.participantId ?? '', from: oldId, to: newId },
        { participantId: at!.participantId ?? '', from: newId, to: oldId },
      ],
    };
  }
  let r = roster;
  const merge = at !== undefined;
  const memberships = { ...r.memberships };
  if (merge) {
    // שלט בלי שם במספר החדש: יורד, והקבוצות שלו נשארות רק כשלשם אין.
    const keep = memberships[newId];
    delete memberships[newId];
    if (keep !== undefined && memberships[oldId] === undefined) memberships[oldId] = keep;
  }
  if (oldId in memberships) {
    memberships[newId] = memberships[oldId]!;
    delete memberships[oldId];
  }
  const rest = r.players.filter((p) => p.id !== newId);
  const players =
    from === undefined
      ? [...rest, { id: newId, name: '' }]
      : rest.map((p) => (p.id === oldId ? typedAt(p, newId) : p));
  r = { ...r, players, memberships };
  return {
    roster: r,
    kind: merge ? 'merge' : 'move',
    moved: [{ participantId: from?.participantId ?? '', from: oldId, to: newId }],
  };
}

export function removePlayer(roster: RosterData, id: string): RosterData {
  const memberships = { ...roster.memberships };
  delete memberships[id];
  return { ...roster, players: roster.players.filter((p) => p.id !== id), memberships };
}

/** הסרת כמה שחקנים בבת אחת (ושיוכיהם לקבוצות). מספר שאינו ברשימה — מתעלמים. */
export function removePlayers(roster: RosterData, ids: Iterable<string>): RosterData {
  const drop = new Set(ids);
  if (!roster.players.some((p) => drop.has(p.id))) return roster;
  const memberships = { ...roster.memberships };
  for (const id of drop) delete memberships[id];
  return { ...roster, players: roster.players.filter((p) => !drop.has(p.id)), memberships };
}

// ---------------------------------------------------------------------------
// קטגוריות וקבוצות
// ---------------------------------------------------------------------------

export function addCategory(roster: RosterData, name: string, id: string = uid('cat')): RosterData {
  return { ...roster, categories: [...roster.categories, { id, name, groups: [] }] };
}

export function renameCategory(roster: RosterData, categoryId: string, name: string): RosterData {
  return {
    ...roster,
    categories: roster.categories.map((c) => (c.id === categoryId ? { ...c, name } : c)),
  };
}

/** מחיקת קטגוריה — כולל ניקוי כל השיוכים אליה. */
export function removeCategory(roster: RosterData, categoryId: string): RosterData {
  const memberships: RosterData['memberships'] = {};
  for (const [playerId, byCat] of Object.entries(roster.memberships)) {
    const rest = { ...byCat };
    delete rest[categoryId];
    if (Object.keys(rest).length > 0) memberships[playerId] = rest;
  }
  return {
    ...roster,
    categories: roster.categories.filter((c) => c.id !== categoryId),
    memberships,
  };
}

export function addGroup(
  roster: RosterData,
  categoryId: string,
  name: string,
  id: string = uid('grp'),
): RosterData {
  return {
    ...roster,
    categories: roster.categories.map((c) =>
      c.id === categoryId ? { ...c, groups: [...c.groups, { id, name }] } : c,
    ),
  };
}

export function renameGroup(
  roster: RosterData,
  categoryId: string,
  groupId: string,
  name: string,
): RosterData {
  return {
    ...roster,
    categories: roster.categories.map((c) =>
      c.id === categoryId
        ? { ...c, groups: c.groups.map((g) => (g.id === groupId ? { ...g, name } : g)) }
        : c,
    ),
  };
}

/** מחיקת קבוצה — כולל ניקוי שיוכים שהצביעו עליה. */
export function removeGroup(roster: RosterData, categoryId: string, groupId: string): RosterData {
  const categories = roster.categories.map((c) =>
    c.id === categoryId ? { ...c, groups: c.groups.filter((g) => g.id !== groupId) } : c,
  );
  const memberships: RosterData['memberships'] = {};
  for (const [playerId, byCat] of Object.entries(roster.memberships)) {
    const next = { ...byCat };
    if (next[categoryId] === groupId) delete next[categoryId];
    if (Object.keys(next).length > 0) memberships[playerId] = next;
  }
  return { ...roster, categories, memberships };
}

/** שיוך שחקן לקבוצה בקטגוריה. groupId ריק = הסרת השיוך באותה קטגוריה. */
export function assignGroup(
  roster: RosterData,
  playerId: string,
  categoryId: string,
  groupId: string,
): RosterData {
  const current = roster.memberships[playerId] ?? {};
  const next = { ...current };
  if (groupId.trim() === '') delete next[categoryId];
  else next[categoryId] = groupId;
  const memberships = { ...roster.memberships };
  if (Object.keys(next).length > 0) memberships[playerId] = next;
  else delete memberships[playerId];
  return { ...roster, memberships };
}

/** הקבוצה הנוכחית של שחקן בקטגוריה נתונה (או '' אם אין). */
export function groupOf(roster: RosterData, playerId: string, categoryId: string): string {
  return roster.memberships[playerId]?.[categoryId] ?? '';
}

/** שמות כל הקבוצות שהשחקן משויך אליהן (על פני כל הקטגוריות) — לפי שם הקבוצה. */
export function playerGroupNames(roster: RosterData, playerId: string): string[] {
  const byCat = roster.memberships[playerId];
  if (byCat === undefined) return [];
  const names: string[] = [];
  for (const [categoryId, groupId] of Object.entries(byCat)) {
    const category = roster.categories.find((c) => c.id === categoryId);
    const group = category?.groups.find((g) => g.id === groupId);
    if (group !== undefined) names.push(group.name);
  }
  return names;
}

/**
 * שיוך שחקן לקבוצה לפי *מספר* הקבוצה (1-based, לפי הסדר בקטגוריה) — כך שחקן
 * שמקיש ספרה במסך ההתחברות מצטרף לקבוצה המתאימה. "לחיצה אחרונה קובעת": קריאה
 * חוזרת עם מספר אחר פשוט מחליפה. מספר מחוץ לטווח → אין שינוי. אם השחקן כבר
 * משויך לאותה קבוצה — מחזיר את אותו האובייקט (בלי רינדור/שמירה מיותרים).
 */
export function assignGroupByNumber(
  roster: RosterData,
  playerId: string,
  categoryId: string,
  number: number,
): RosterData {
  const category = roster.categories.find((c) => c.id === categoryId);
  if (!category) return roster;
  const group = category.groups[number - 1];
  if (!group) return roster; // מספר מחוץ לטווח הקבוצות
  if (groupOf(roster, playerId, categoryId) === group.id) return roster; // כבר משויך
  return assignGroup(roster, playerId, categoryId, group.id);
}

/** איפוס כל המחוברים לקטגוריה (מנקה שיוכים) — הקטגוריה והקבוצות נשמרות. */
export function resetCategoryMemberships(roster: RosterData, categoryId: string): RosterData {
  const memberships: RosterData['memberships'] = {};
  for (const [playerId, byCat] of Object.entries(roster.memberships)) {
    const rest = { ...byCat };
    delete rest[categoryId];
    if (Object.keys(rest).length > 0) memberships[playerId] = rest;
  }
  return { ...roster, memberships };
}

/** כמה שחקנים משויכים לכל קבוצה בקטגוריה: groupId → מספר. */
export function groupCounts(roster: RosterData, categoryId: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const byCat of Object.values(roster.memberships)) {
    const groupId = byCat[categoryId];
    if (groupId !== undefined) counts[groupId] = (counts[groupId] ?? 0) + 1;
  }
  return counts;
}

/** סך המשויכים בקטגוריה (מספר השחקנים שהצטרפו לאיזושהי קבוצה בה). */
export function categoryMemberTotal(roster: RosterData, categoryId: string): number {
  let total = 0;
  for (const byCat of Object.values(roster.memberships)) {
    if (byCat[categoryId] !== undefined) total += 1;
  }
  return total;
}

// ---------------------------------------------------------------------------
// קליטה חכמה: שלטים נקלטים בלחיצה, שמות נקשרים אליהם לפי הסדר
// ---------------------------------------------------------------------------

/**
 * מוודא שקיימת קטגוריה בשם הזה וקבוצה בשם הזה בתוכה, ומחזיר את המזהים.
 * ההשוואה לפי שם מנורמל (trim), כדי ש"ירושלים " ו"ירושלים" יהיו אותה קבוצה.
 */
export function ensureGroupByName(
  roster: RosterData,
  categoryName: string,
  groupName: string,
): { roster: RosterData; categoryId: string; groupId: string } {
  let r = roster;
  const catName = categoryName.trim();
  const grpName = groupName.trim();
  const existingCat = r.categories.find((c) => c.name.trim() === catName);
  const categoryId = existingCat?.id ?? uid('cat');
  if (existingCat === undefined) r = addCategory(r, catName, categoryId);

  const category = r.categories.find((c) => c.id === categoryId)!;
  const existingGroup = category.groups.find((g) => g.name.trim() === grpName);
  const groupId = existingGroup?.id ?? uid('grp');
  if (existingGroup === undefined) r = addGroup(r, categoryId, grpName, groupId);
  return { roster: r, categoryId, groupId };
}

/**
 * קושר שמות ממתינים לשלטים שנקלטו ועדיין בלי שם — לפי הסדר בשתי הרשימות.
 * זו הפעולה המרכזית של הקליטה החכמה, והיא רצה בשני הכיוונים: גם כשנקלט שלט
 * חדש וגם כשנוספים שמות, כך שלא משנה מה הגיע קודם.
 */
export function reconcilePending(roster: RosterData, categoryName: string): RosterData {
  if (roster.pendingNames.length === 0) return roster;
  const waiting = roster.players.filter((p) => p.name.trim() === '');
  if (waiting.length === 0) return roster;

  let r = roster;
  const pending = [...roster.pendingNames];
  const take = Math.min(waiting.length, pending.length);
  for (let i = 0; i < take; i += 1) r = bindNameToPlayer(r, waiting[i]!, pending[i]!, categoryName);
  return { ...r, pendingNames: pending.slice(take) };
}

/**
 * קושר שם מהתור לשחקן (שלט) קיים: השם, המשתתף מהבונה, סימון «שיוך בתוכנה»
 * והקבוצה שהגיעה עם השם. לא נוגע בתור עצמו.
 */
function bindNameToPlayer(r: RosterData, player: Player, next: PendingName, categoryName: string): RosterData {
  const grouped = next.group.trim() !== '';
  // הקטגוריה של השם עצמו קודמת — כך שם מקובץ "מחלקה" נשאר תחת "מחלקה"
  // גם כשהלחיצה שתופסת אותו מגיעה הרבה אחרי הייבוא.
  const category = next.category ?? categoryName;
  // השם הגיע מהבונה: השלט שתפס אותו נושא את המשתתף, כדי שטעינה הבאה של
  // הקובץ לא תחזיר את השם לתור, וכדי שאפשר יהיה לדווח את המספר לבונה. שם
  // שהוקלד כאן מנקה מזהה ששרד על השלט משם קודם.
  const bound: Player = {
    ...player,
    name: next.name,
    pressed: { group: next.group, ...(grouped ? { category } : {}) },
  };
  if (next.participantId !== undefined) bound.participantId = next.participantId;
  else delete bound.participantId;
  let out: RosterData = { ...r, players: r.players.map((p) => (p.id === player.id ? bound : p)) };
  if (grouped) {
    const ensured = ensureGroupByName(out, category, next.group);
    out = assignGroup(ensured.roster, player.id, ensured.categoryId, ensured.groupId);
  }
  return out;
}

/** למה שיוך ידני של שם מהתור למספר לא נעשה. */
export type BindPendingError = 'missing' | 'invalid' | 'taken';

export interface BindPendingResult {
  roster: RosterData;
  error?: BindPendingError;
  /** כשהמספר תפוס: השם שכבר יושב עליו. */
  takenBy?: string;
}

/**
 * שיוך ידני של שם מהתור למספר שלט, בלי ללחוץ על השלט: בדיוק כאילו השלט הזה
 * נלחץ כשהשם היה הבא בתור. השם עובר לרשימת השחקנים עם הקבוצה שלו, ושם שהגיע
 * מהבונה נשמר שם עם המספר (clickerSave.ts), ו«שיוך מחדש» מחזיר אותו לתור.
 * מספר שכבר יש עליו שם אינו נדרס (`taken`). שלט שנלחץ ועוד ממתין לשם מקבל את
 * השם הזה.
 */
export function bindPendingToNumber(
  roster: RosterData,
  index: number,
  rawId: string,
  categoryName: string = DEFAULT_IMPORT_CATEGORY,
): BindPendingResult {
  const next = roster.pendingNames[index];
  if (next === undefined) return { roster, error: 'missing' };
  const id = rawId.trim();
  if (!CLICKER_ID.test(id)) return { roster, error: 'invalid' };
  const existing = roster.players.find((p) => p.id === id);
  if (existing !== undefined && existing.name.trim() !== '') {
    return { roster, error: 'taken', takenBy: existing.name.trim() };
  }
  const base: RosterData =
    existing !== undefined
      ? roster
      : { ...roster, players: [...roster.players, { id, name: '', pressed: { group: '' } }] };
  const player = base.players.find((p) => p.id === id)!;
  const bound = bindNameToPlayer(base, player, next, categoryName);
  return { roster: { ...bound, pendingNames: bound.pendingNames.filter((_, i) => i !== index) } };
}

/** מיקום השם בתור לפי השם המדויק (אחרי trim), או ‎-1. */
export function pendingIndexByName(roster: RosterData, name: string): number {
  const key = name.trim();
  if (key === '') return -1;
  return roster.pendingNames.findIndex((n) => n.name.trim() === key);
}

/**
 * הקבוצות של השמות שבתור קיימות כבר לפני שהשמות קיבלו שלט — כך הקבוצות
 * מהבונה (או מקובץ «שם · קבוצה») מוצגות מיד בלשונית הקבוצות, ואפשר לשייך
 * אליהן ידנית. השיוך עצמו נעשה כשהשם מקבל שלט.
 */
export function ensurePendingGroups(roster: RosterData, categoryName: string): RosterData {
  let r = roster;
  for (const n of roster.pendingNames) {
    if (n.group.trim() === '') continue;
    r = ensureGroupByName(r, n.category ?? categoryName, n.group).roster;
  }
  return r;
}

/**
 * שיוך ידני של שחקן לקבוצה בקטגוריה (groupId ריק = בלי קבוצה). לשחקן שקיבל
 * את השם מהתור, גם הקבוצה ש«שיוך מחדש» יחזיר איתו לתור מתעדכנת, כדי שהבחירה
 * הידנית לא תאבד.
 */
export function setPlayerGroup(
  roster: RosterData,
  playerId: string,
  categoryId: string,
  groupId: string,
): RosterData {
  let r = assignGroup(roster, playerId, categoryId, groupId);
  const player = r.players.find((p) => p.id === playerId);
  const cat = r.categories.find((c) => c.id === categoryId);
  if (player?.pressed === undefined || cat === undefined) return r;
  const was = player.pressed;
  const sameCategory = was.group.trim() === '' || was.category === undefined || was.category.trim() === cat.name.trim();
  if (!sameCategory) return r;
  const group = cat.groups.find((g) => g.id === groupId);
  const pressed: PressedFrom = group !== undefined ? { group: group.name, category: cat.name } : { group: '' };
  if (samePressed(was, pressed)) return r;
  r = { ...r, players: r.players.map((p) => (p.id === playerId ? { ...p, pressed } : p)) };
  return r;
}

/** תוצאת קליטת לחיצה — למה שמוצג במסך הגדול. */
export interface CaptureResult {
  roster: RosterData;
  /** מספר השלט שנקלט. */
  id: string;
  /** השם שנקשר לו, או '' אם אין שם פנוי ("ממתין לשיוך"). */
  name: string;
  /** false = השלט כבר היה ברשימה (לחיצה חוזרת). */
  isNew: boolean;
}

/**
 * קליטת לחיצת שלט: מוסיף את המספר לסוף רשימת השלטים אם הוא חדש, ומיד קושר לו
 * את השם הממתין הבא. לחיצה חוזרת על שלט שכבר נקלט אינה משנה דבר — היא רק
 * מציגה שוב מי הוא, כדי שאפשר יהיה לוודא שיוך.
 */
export function captureRemote(
  roster: RosterData,
  rawId: string,
  categoryName: string = DEFAULT_IMPORT_CATEGORY,
): CaptureResult {
  const id = rawId.trim();
  if (id === '') return { roster, id, name: '', isNew: false };
  const existing = roster.players.find((p) => p.id === id);
  if (existing !== undefined) {
    return { roster, id, name: existing.name, isNew: false };
  }
  const withPlayer: RosterData = {
    ...roster,
    players: [...roster.players, { id, name: '', pressed: { group: '' } }],
  };
  const next = reconcilePending(withPlayer, categoryName);
  const player = next.players.find((p) => p.id === id);
  return { roster: next, id, name: player?.name ?? '', isNew: true };
}

/**
 * הוספת שמות ממתינים (הקלדה ידנית או קובץ "שם + קבוצה") — ומיד קשירה לשלטים
 * שכבר נקלטו ועדיין בלי שם. שמות שנשארו ימתינו ללחיצות הבאות.
 */
export function addPendingNames(
  roster: RosterData,
  names: PendingName[],
  categoryName: string = DEFAULT_IMPORT_CATEGORY,
): RosterData {
  const clean = names
    .map((n) => ({
      name: n.name.trim(),
      group: n.group.trim(),
      ...(n.category !== undefined && n.category.trim() !== '' ? { category: n.category.trim() } : {}),
      ...(n.participantId !== undefined && n.participantId !== '' ? { participantId: n.participantId } : {}),
    }))
    .filter((n) => n.name !== '');
  if (clean.length === 0) return roster;
  return ensurePendingGroups(
    reconcilePending({ ...roster, pendingNames: [...roster.pendingNames, ...clean] }, categoryName),
    categoryName,
  );
}

/** מחיקת שם ממתין לפי מיקום (טעות הקלדה / שורה מיותרת בקובץ). */
export function removePendingName(roster: RosterData, index: number): RosterData {
  if (index < 0 || index >= roster.pendingNames.length) return roster;
  return { ...roster, pendingNames: roster.pendingNames.filter((_, i) => i !== index) };
}

/** ניקוי כל השמות הממתינים. */
export function clearPendingNames(roster: RosterData): RosterData {
  return roster.pendingNames.length === 0 ? roster : { ...roster, pendingNames: [] };
}

/** מספר שלט אמיתי (הריסיבר מדווח 1–9999) — רק מספר כזה נשמר בבונה מלחיצה. */
const CLICKER_ID = /^[1-9][0-9]{0,3}$/;

/** שיוך של משתתף מהבונה שבוטל ב«שיוך מחדש»: המשתתף, והשלט שהיה לו. */
export interface ReleasedClicker {
  participantId: string;
  clickerId: string;
}

export interface ReassignResult {
  roster: RosterData;
  /** כמה שמות חזרו לתור. */
  returned: number;
  /** כמה שלטים ירדו מהרשימה (כולל שלטים שנלחצו ועוד לא קיבלו שם). */
  cleared: number;
  /** שיוכים של משתתפים מהבונה, כדי למחוק שם מספר שנשמר מלחיצה. */
  released: ReleasedClicker[];
  /**
   * רק ב«כל השמות לתור»: שמות שהמספר שלהם הוקלד (בבונה או בקובץ) ולא נלחץ כאן.
   * המספר שלהם נמחק גם בבונה (`to: ''`, החלפה בלי מספר חדש), כדי שהקובץ הבא לא
   * יחזיר אותו. participantId ריק = שם בלי משתתף בבונה, נשמר רק במחשב.
   */
  moved: { participantId: string; from: string; to: string }[];
}

/**
 * «שיוך מחדש»: מבטל את השיוכים שנעשו בתוכנה ומתחיל מההתחלה. כל שם שקיבל שלט
 * בלחיצה או מהתור (`pressed`) חוזר לראש התור, לפי הסדר שבו נקשר, ולפני השמות
 * שעוד חיכו. השלטים יורדים מהרשימה, וגם שלטים שנלחצו ועוד לא קיבלו שם, ולכן
 * הלחיצה הבאה תופסת שוב את השם הראשון. שמות עם מספר שהוקלד (כאן או בבונה) או
 * שיובא מאקסל עם מספרים נשארים כמו שהם.
 *
 * מה שנשמר בבונה מהשיוך הישן חוזר ב-`released`: מי שקורא לכאן שולח אותם לבונה
 * (clickerSave.ts) ומסתיר אותם מהקובץ עד שהבונה יאשר (clickerRelease.ts), אחרת
 * הטעינה הבאה של המשחק הייתה מחזירה את המספרים הישנים.
 */
export function reassignRoster(roster: RosterData, all = false): ReassignResult {
  const reset = roster.players.filter((p) => all || p.pressed !== undefined || p.name.trim() === '');
  if (reset.length === 0) return { roster, returned: 0, cleared: 0, released: [], moved: [] };

  const back: PendingName[] = [];
  const backIds = new Set<string>();
  const released: ReleasedClicker[] = [];
  const moved: ReassignResult['moved'] = [];
  for (const p of reset) {
    const participantId = p.participantId;
    if (p.pressed === undefined && p.name.trim() !== '') {
      // «כל השמות לתור»: מספר שהוקלד — נמחק גם בבונה ובקובץ הבא.
      moved.push({ participantId: participantId ?? '', from: p.id, to: '' });
    } else if (participantId !== undefined && CLICKER_ID.test(p.id)) {
      released.push({ participantId, clickerId: p.id });
    }
    const name = p.name.trim();
    if (name === '' || (participantId !== undefined && backIds.has(participantId))) continue;
    const group = p.pressed?.group.trim() ?? '';
    const category = p.pressed?.category;
    back.push({
      name,
      group,
      ...(group !== '' && category !== undefined ? { category } : {}),
      ...(participantId !== undefined ? { participantId } : {}),
    });
    if (participantId !== undefined) backIds.add(participantId);
  }

  const waiting = roster.pendingNames.filter((n) => n.participantId === undefined || !backIds.has(n.participantId));
  const without = removePlayers(roster, reset.map((p) => p.id));
  return {
    roster: { ...without, pendingNames: [...back, ...waiting] },
    returned: back.length,
    cleared: reset.length,
    released,
    moved,
  };
}

// ---------------------------------------------------------------------------
// ייבוא שמות/קבוצות מקובץ המשחק (שדה users ב-JSON)
// ---------------------------------------------------------------------------

/** משתמש שמגיע מקובץ המשחק: מספר (remoteId) → שם, ואופציונלית שם קבוצה. */
export interface GameUser {
  remoteId: string;
  name: string;
  groupName: string;
  /** מזהה המשתתף בבונה. חסר בקבצים ישנים ובמשחקים שלא נבנו בבונה. */
  participantId?: string;
  /** המספר נשמר בבונה מלחיצה בתוכנה ולא שונה שם מאז («שיוך מחדש» מאפס אותו). */
  pressed?: true;
}

/**
 * פענוח שדה users מקובץ המשחק (מחרוזת JSON או אובייקט) לרשימת משתמשים.
 * מבנה: { "<remoteId>": { remoteId, name, groupName?, participantId?, pressed? }, ... }.
 */
export function parseGameUsers(raw: unknown): GameUser[] {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '{}') return [];
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (obj === null || typeof obj !== 'object') return [];
  const users: GameUser[] = [];
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object') continue;
    const v = value as Record<string, unknown>;
    const remoteId = String(v.remoteId ?? key).trim();
    if (remoteId === '') continue;
    const participantId = typeof v.participantId === 'string' ? v.participantId.trim() : '';
    users.push({
      remoteId,
      name: String(v.name ?? '').trim(),
      groupName: String(v.groupName ?? '').trim(),
      ...(participantId !== '' ? { participantId } : {}),
      ...(v.pressed === true ? { pressed: true as const } : {}),
    });
  }
  return users;
}

/**
 * מיזוג משתמשי קובץ המשחק למרשם: השמות נכנסים ללשונית השמות, והשיוך לקבוצות
 * (שמגיע בלי קטגוריה) נכנס תחת קטגוריה אחת בשם categoryName — הקבוצות נוצרות
 * לפי groupName הייחודיים. אימיוטבילי ואידמפוטנטי (ריצה חוזרת = אותה תוצאה).
 *
 * מספר שמופיע בקובץ הוא של הבונה: השחקן במספר הזה מקבל את המשתתף שבקובץ, ואם
 * נקשר כאן בלחיצה לשם אחר מהבונה, הקשר הזה נמחק (והשם חוזר לתור, ראו
 * mergePendingUsers).
 */
export function mergeGameUsers(roster: RosterData, users: GameUser[], categoryName: string): RosterData {
  let r = roster;
  for (const u of users) r = upsertPlayer(r, u.remoteId, u.name);

  // המשתתף שבקובץ, וסימון «שיוך בלחיצה»: הסימון המקומי נשאר רק כל עוד המספר
  // שייך באותו משתתף; אחרת קובע הקובץ (pressed = נשמר בבונה מלחיצה).
  const userAt = new Map(users.map((u) => [u.remoteId, u]));
  const players = r.players.map((p) => {
    const u = userAt.get(p.id);
    if (u === undefined) return p;
    const participantId = u.participantId;
    const sameBinding = participantId !== undefined && p.participantId === participantId;
    const fromFile: PressedFrom | undefined =
      u.pressed === true
        ? { group: u.groupName, ...(u.groupName !== '' ? { category: categoryName } : {}) }
        : undefined;
    const pressed =
      sameBinding && p.pressed !== undefined
        ? p.pressed
        : samePressed(p.pressed, fromFile)
          ? p.pressed
          : fromFile;
    if (p.participantId === participantId && p.pressed === pressed) return p;
    const next: Player = { ...p };
    if (participantId === undefined) delete next.participantId;
    else next.participantId = participantId;
    if (pressed === undefined) delete next.pressed;
    else next.pressed = pressed;
    return next;
  });
  if (players.some((p, i) => p !== r.players[i])) r = { ...r, players };

  const grouped = users.filter((u) => u.groupName !== '');
  if (grouped.length === 0) return r;

  // קטגוריה אחת (לפי השם) — נוצרת אם אינה קיימת
  const existingCat = r.categories.find((c) => c.name === categoryName);
  const catId = existingCat?.id ?? uid('cat');
  if (existingCat === undefined) r = addCategory(r, categoryName, catId);

  // קבוצות לפי groupName ייחודי (נוצרות אם אינן קיימות)
  const category = r.categories.find((c) => c.id === catId)!;
  const nameToGroupId = new Map<string, string>(category.groups.map((g) => [g.name, g.id]));
  for (const groupName of new Set(grouped.map((u) => u.groupName))) {
    if (!nameToGroupId.has(groupName)) {
      const groupId = uid('grp');
      r = addGroup(r, catId, groupName, groupId);
      nameToGroupId.set(groupName, groupId);
    }
  }

  for (const u of grouped) {
    const groupId = nameToGroupId.get(u.groupName);
    if (groupId !== undefined) r = assignGroup(r, u.remoteId, catId, groupId);
  }
  return r;
}

// ---------------------------------------------------------------------------
// שמות שממתינים לשלט מקובץ המשחק (pendingUsers)
// ---------------------------------------------------------------------------

/**
 * משתתף שהגיע מהבונה בלי מספר שלט (המבנה של `pendingUsers` אחרי נרמול). מוגדר
 * כאן מבנית, כדי שהמרשם לא יהיה תלוי במנוע.
 */
export interface GamePendingUser {
  /** מזהה המשתתף בבונה ('' אם חסר — אז השם מתנהג כמו שם שהוקלד כאן). */
  id: string;
  name: string;
  groupName: string;
}

/**
 * סנכרון השמות שממתינים לשלט בקובץ המשחק אל התור של הקליטה החכמה. הקובץ הוא
 * מקור האמת לשמות האלה, והפעולה אידמפוטנטית (טעינה חוזרת = אותה תוצאה):
 *
 *   • שם שכבר נקשר לשלט במחשב הזה (שחקן עם אותו participantId) אינו חוזר לתור;
 *     אם שמו שונה בבונה, השם של השחקן מתעדכן.
 *   • שם שכבר בתור נשאר במקומו, והשם והקבוצה שלו מתעדכנים מהקובץ.
 *   • שם שנמחק מהבונה יוצא מהתור, ושם חדש נוסף לסוף התור לפי סדר הקובץ.
 *   • שמות שהוקלדו כאן (בלי participantId) נשארים כמו שהם.
 *
 * בסוף נקשרים שמות לשלטים שכבר נלחצו ועדיין בלי שם, כמו בכל הוספה לתור.
 */
export function mergePendingUsers(
  roster: RosterData,
  users: readonly GamePendingUser[],
  categoryName: string,
): RosterData {
  const fromFile = new Map<string, GamePendingUser>();
  for (const u of users) if (u.id !== '' && !fromFile.has(u.id)) fromFile.set(u.id, u);

  const bound = new Set<string>();
  const players = roster.players.map((p) => {
    if (p.participantId === undefined) return p;
    bound.add(p.participantId);
    const u = fromFile.get(p.participantId);
    return u !== undefined && u.name !== p.name ? { ...p, name: u.name } : p;
  });

  const entryOf = (u: GamePendingUser): PendingName => ({
    name: u.name,
    group: u.groupName,
    ...(u.groupName !== '' ? { category: categoryName } : {}),
    ...(u.id !== '' ? { participantId: u.id } : {}),
  });

  const queued = new Set<string>();
  const kept: PendingName[] = [];
  for (const n of roster.pendingNames) {
    if (n.participantId === undefined) {
      kept.push(n);
      continue;
    }
    const u = fromFile.get(n.participantId);
    if (u === undefined || bound.has(n.participantId) || queued.has(n.participantId)) continue;
    queued.add(n.participantId);
    kept.push(n.name === u.name && n.group === u.groupName ? n : entryOf(u));
  }

  const added: PendingName[] = [];
  for (const u of users) {
    if (u.id === '') {
      // בלי מזהה אי אפשר לעקוב אחרי השם; מוסיפים אותו רק אם הוא לא כבר בתור
      // או ברשימת השלטים, כדי שטעינה חוזרת לא תכפיל אותו.
      const taken =
        kept.some((n) => n.name === u.name) ||
        added.some((n) => n.name === u.name) ||
        players.some((p) => p.name.trim() === u.name);
      if (!taken) added.push(entryOf(u));
      continue;
    }
    if (bound.has(u.id) || queued.has(u.id)) continue;
    queued.add(u.id);
    added.push(entryOf(u));
  }

  return ensurePendingGroups(
    reconcilePending({ ...roster, players, pendingNames: [...kept, ...added] }, categoryName),
    categoryName,
  );
}

/**
 * הבסיס לבנייה מחדש של המרשם כשרשימת `users` בקובץ השתנתה (rosterIsStale):
 * מרשם ריק, חוץ משלטים שנקשרו כאן לשם מהבונה שעדיין ממתין בקובץ. השיוך שלהם
 * ידוע רק למחשב הזה (הבונה עוד לא יודע את המספר), ובלעדיהם השם היה חוזר לתור,
 * והשלט שכבר נמסר למישהו היה מקבל בלחיצה הבאה שם של מישהו אחר.
 */
export function carryPendingBindings(
  roster: RosterData,
  users: readonly GamePendingUser[],
): RosterData {
  const waiting = new Set(users.map((u) => u.id).filter((id) => id !== ''));
  const players = roster.players.filter(
    (p) => p.participantId !== undefined && waiting.has(p.participantId),
  );
  if (players.length === 0) return { ...EMPTY_ROSTER };
  const ids = new Set(players.map((p) => p.id));
  const memberships: RosterData['memberships'] = {};
  for (const [playerId, byCat] of Object.entries(roster.memberships)) {
    if (ids.has(playerId)) memberships[playerId] = { ...byCat };
  }
  const usedGroups = new Set<string>();
  for (const byCat of Object.values(memberships)) {
    for (const [catId, groupId] of Object.entries(byCat)) usedGroups.add(`${catId}/${groupId}`);
  }
  const categories = roster.categories
    .map((c) => ({ ...c, groups: c.groups.filter((g) => usedGroups.has(`${c.id}/${g.id}`)) }))
    .filter((c) => c.groups.length > 0);
  return { players, categories, memberships, pendingNames: [] };
}

/**
 * שחקנים שנקשרו כאן לשם מהבונה, והבונה כבר לא מחכה לשלט בשבילו: המשתתף קיבל
 * בבונה מספר אחר, או נמחק. נבדק רק כשהקובץ נושא מזהי משתתפים (בקובץ ישן כל
 * המשתתפים היו נראים "לא ממתינים"). מספר שמופיע בקובץ אינו מוסר כאן:
 * mergeGameUsers נותן לו את המשתתף שבקובץ.
 */
export function dropStaleBindings(
  roster: RosterData,
  users: readonly GameUser[],
  pending: readonly GamePendingUser[],
): RosterData {
  const waiting = new Set(pending.map((u) => u.id).filter((id) => id !== ''));
  const known = new Set(users.map((u) => u.participantId).filter((id) => id !== undefined));
  if (waiting.size === 0 && known.size === 0) return roster;
  const inFile = new Set(users.map((u) => u.remoteId));
  const stale = roster.players
    .filter((p) => p.participantId !== undefined && !waiting.has(p.participantId) && !inFile.has(p.id))
    .map((p) => p.id);
  return stale.length === 0 ? roster : removePlayers(roster, stale);
}

/** מה שהמרשם צריך מקובץ המשחק. */
export interface RosterSourceFile {
  name: string;
  users?: string;
  pendingUsers: readonly GamePendingUser[];
}

/**
 * ממה נבנה המרשם השמור בפעם הקודמת: המספרים שהגיעו אז ב-`users`, וטביעת האצבע
 * של המחרוזת (המפתח הישן, כשהמספרים עוד לא נשמרו).
 */
export interface RosterSource {
  /** null = לא ידוע (נשמר לפני שהמספרים נשמרו). */
  fingerprint: string | null;
  /** המספרים (remoteId) שהיו ב-`users`; null = לא ידוע (גרסה ישנה). */
  remoteIds: string[] | null;
  /**
   * שמות הקבוצות שהגיעו מהבונה (`groupName` ב-`users` וב-`pendingUsers`).
   * חסר או null = לא ידוע (נשמר לפני שהשמות נשמרו). ראו pruneBuilderGroups.
   */
  groupNames?: string[] | null;
}

/**
 * `users` בלי השדות participantId ו-pressed, כפי שהבונה שלח אותו לפני שהוסיף
 * אותם. בזכותו קובץ שהשתנה רק בתוספת השדות לא נחשב לרשימה חדשה. null = אין
 * מה להסיר.
 */
export function usersWithoutParticipantIds(raw: string): string | null {
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return null;
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return null;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (value !== null && typeof value === 'object' && ('participantId' in value || 'pressed' in value)) {
      const rest = { ...(value as Record<string, unknown>) };
      delete rest.participantId;
      delete rest.pressed;
      out[key] = rest;
      changed = true;
    } else {
      out[key] = value;
    }
  }
  return changed ? JSON.stringify(out) : null;
}

/**
 * מיזוג השמות והקבוצות מקובץ המשחק (`users` ו-`pendingUsers`) אל המרשם השמור.
 * טהור: מקבל את המרשם המקומי ואת מה שנשמר על הקובץ הקודם, ומחזיר את המרשם החדש
 * ואת מה לשמור. מחזיר null כשאין בקובץ שמות, אין במרשם שמות מהבונה, ואין מספרים
 * מהקובץ הקודם — אז המרשם המקומי נשאר כמו שהוא.
 *
 * המרשם ממוזג ולעולם אינו מוחק סתם: שמות שהוקלדו כאן, קטגוריות ושיוכים לקבוצות
 * נשמרים. נמחקים רק מספרים שהבונה הסיר (היו ב-`users` הקודם ואינם עכשיו),
 * ושלטים שנקשרו כאן לשם שהבונה כבר נתן לו מספר אחר או מחק (dropStaleBindings).
 * כך מספר שנשמר בבונה מהמחשב הזה (המשתתף עובר מ-`pendingUsers` ל-`users`) לא
 * מוחק דבר.
 *
 * @param sealed משחק סגור (EXE חתום) — ראו rosterIsStale.
 */
export function syncRosterWithFile(
  local: RosterData,
  file: RosterSourceFile,
  previous: RosterSource | null,
  sealed: boolean,
): { roster: RosterData; source: RosterSource } | null {
  const users = parseGameUsers(file.users);
  const pending = file.pendingUsers;
  const fromBuilder =
    local.pendingNames.some((n) => n.participantId !== undefined) ||
    local.players.some((p) => p.participantId !== undefined);
  const previousIds = previous?.remoteIds ?? null;
  if (users.length === 0 && pending.length === 0 && !fromBuilder && (previousIds === null || previousIds.length === 0)) {
    return null;
  }

  const categoryName = file.name.trim() !== '' ? file.name.trim() : 'קבוצות המשחק';
  const rawUsers = String(file.users ?? '');
  const fingerprint = fingerprintUsers(rawUsers);
  const remoteIds = users.map((u) => u.remoteId);
  let base = local;
  if (previousIds !== null) {
    const now = new Set(remoteIds);
    base = removePlayers(base, previousIds.filter((id) => !now.has(id)));
  } else if (users.length > 0) {
    // נשמר רק טביעת אצבע (גרסה קודמת של התוכנה): מהדורה חדשה של אותו משחק
    // (למשל EXE שנחתם מחדש עם מספרי שלטים אחרים) נבנית מחדש, כמו שהיה. קובץ
    // שרק נוספו בו מזהי המשתתפים הוא אותה רשימה.
    const previousFingerprint = previous?.fingerprint ?? null;
    const stripped = usersWithoutParticipantIds(rawUsers);
    const same = previousFingerprint !== null && stripped !== null && previousFingerprint === fingerprintUsers(stripped);
    if (!same && rosterIsStale(previousFingerprint, fingerprint, sealed)) {
      base = carryPendingBindings(local, pending);
    }
  }
  base = mergeGameUsers(dropStaleBindings(base, users, pending), users, categoryName);
  const groupNames = fileGroupNames(users, pending);
  const roster = pruneBuilderGroups(
    mergePendingUsers(base, pending, categoryName),
    categoryName,
    groupNames,
    previous?.groupNames ?? null,
  );
  return { roster, source: { fingerprint, remoteIds, groupNames } };
}

/** שמות הקבוצות שהבונה שלח בקובץ, בלי כפילויות ובסדר הופעתם. */
export function fileGroupNames(users: readonly GameUser[], pending: readonly GamePendingUser[]): string[] {
  const names = new Set<string>();
  for (const u of users) if (u.groupName.trim() !== '') names.add(u.groupName.trim());
  for (const u of pending) if (u.groupName.trim() !== '') names.add(u.groupName.trim());
  return [...names];
}

/**
 * קבוצה שהבונה כבר לא שולח נמחקת מהמרשם, כשאין בה אף אחד. המיזוג רק מוסיף
 * קבוצות ומעביר אליהן משתתפים, ולכן לקוח שהחליף בבונה את החלוקה לקבוצות (למשל
 * מקבוצות משפחה ל«אלופים» ו«אלופות») אחרי שכבר הריץ את המשחק באותו מחשב ראה את
 * הקבוצות הישנות, ריקות, ברשימה ובדירוג הקבוצתי.
 *
 * רק בקטגוריה של המשחק (זו שהקבוצות מהבונה נכנסות אליה), ורק קבוצה ריקה: אין
 * לה חברים ואין שם בתור שמחכה לה. קבוצה ריקה שהמפעיל יצר כאן במסך «שמות
 * וקבוצות», או קבוצת לוח של «סולמות וחבלים», לא הגיעה מהבונה ולכן נשארת:
 * נמחקת רק קבוצה ששמה היה ברשימת הבונה בפעם הקודמת (`previous`). כשהרשימה
 * הקודמת לא ידועה (נשמרה לפני הגרסה הזאת), פעם אחת, נמחקת כל קבוצה ריקה בקטגוריה
 * שאינה בקובץ, ורק כשהקובץ נושא קבוצות בכלל.
 */
export function pruneBuilderGroups(
  roster: RosterData,
  categoryName: string,
  current: readonly string[],
  previous: readonly string[] | null,
): RosterData {
  if (previous === null && current.length === 0) return roster;
  const cat = roster.categories.find((c) => c.name.trim() === categoryName.trim());
  if (cat === undefined) return roster;
  const now = new Set(current);
  const before = previous === null ? null : new Set(previous);
  const counts = groupCounts(roster, cat.id);
  const waiting = new Set(
    roster.pendingNames
      .filter((n) => n.group.trim() !== '' && (n.category ?? categoryName).trim() === categoryName.trim())
      .map((n) => n.group.trim()),
  );
  const drop = cat.groups.filter((g) => {
    const name = g.name.trim();
    if (now.has(name) || (counts[g.id] ?? 0) > 0 || waiting.has(name)) return false;
    return before === null || before.has(name);
  });
  let r = roster;
  for (const g of drop) r = removeGroup(r, cat.id, g.id);
  return r;
}

/**
 * טביעת אצבע של *מי* המשתתפים שהבונה שלח, לפי מזהה המשתתף: לא משתנה כשמספר
 * שלט נשמר בבונה (המשתתף עובר מ-`pendingUsers` ל-`users`) או כששם מתוקן. null
 * כשהקובץ לא נושא מזהי משתתפים (קובץ ישן, משחק שנבנה כאן).
 */
export function participantsFingerprint(file: {
  users?: string;
  pendingUsers: readonly GamePendingUser[];
}): string | null {
  const keys: string[] = [];
  let identified = false;
  for (const u of parseGameUsers(file.users)) {
    if (u.participantId !== undefined) {
      identified = true;
      keys.push(`p:${u.participantId}`);
    } else {
      keys.push(`u:${u.remoteId}\u0001${u.name}`);
    }
  }
  for (const u of file.pendingUsers) {
    if (u.id !== '') {
      identified = true;
      keys.push(`p:${u.id}`);
    } else {
      keys.push(`q:${u.name}`);
    }
  }
  if (!identified) return null;
  keys.sort();
  return fingerprintUsers(keys.join('\u0002'));
}

// ---------------------------------------------------------------------------
// ולידציה + persistence
// ---------------------------------------------------------------------------

/** ניקוי JSON שנטען לכדי RosterData תקין (זורק ערכים פגומים). */
export function normalizeRoster(raw: unknown): RosterData {
  if (raw === null || typeof raw !== 'object') return { ...EMPTY_ROSTER };
  const obj = raw as Record<string, unknown>;

  const participantOf = (v: Record<string, unknown>) =>
    typeof v.participantId === 'string' && v.participantId.trim() !== ''
      ? { participantId: v.participantId.trim() }
      : {};

  const pressedOf = (v: Record<string, unknown>): { pressed?: PressedFrom } => {
    const raw = v.pressed;
    if (raw === null || typeof raw !== 'object') return {};
    const from = raw as Record<string, unknown>;
    const group = typeof from.group === 'string' ? from.group.trim() : '';
    const category = typeof from.category === 'string' ? from.category.trim() : '';
    return { pressed: { group, ...(group !== '' && category !== '' ? { category } : {}) } };
  };

  const players: Player[] = Array.isArray(obj.players)
    ? obj.players
        .filter((p): p is Record<string, unknown> => p !== null && typeof p === 'object')
        .map((p) => ({
          id: String(p.id ?? '').trim(),
          name: String(p.name ?? ''),
          ...participantOf(p),
          ...pressedOf(p),
        }))
        .filter((p) => p.id !== '')
    : [];

  const categories: Category[] = Array.isArray(obj.categories)
    ? obj.categories
        .filter((c): c is Record<string, unknown> => c !== null && typeof c === 'object')
        .map((c) => ({
          id: String(c.id ?? uid('cat')),
          name: String(c.name ?? ''),
          groups: Array.isArray(c.groups)
            ? c.groups
                .filter((g): g is Record<string, unknown> => g !== null && typeof g === 'object')
                .map((g) => ({ id: String(g.id ?? uid('grp')), name: String(g.name ?? '') }))
            : [],
        }))
    : [];

  const memberships: RosterData['memberships'] = {};
  if (obj.memberships !== null && typeof obj.memberships === 'object') {
    for (const [playerId, byCat] of Object.entries(obj.memberships as Record<string, unknown>)) {
      if (byCat === null || typeof byCat !== 'object') continue;
      const clean: Record<string, string> = {};
      for (const [catId, groupId] of Object.entries(byCat as Record<string, unknown>)) {
        if (typeof groupId === 'string' && groupId !== '') clean[catId] = groupId;
      }
      if (Object.keys(clean).length > 0) memberships[playerId] = clean;
    }
  }

  const pendingNames: PendingName[] = Array.isArray(obj.pendingNames)
    ? obj.pendingNames
        .filter((p): p is Record<string, unknown> => p !== null && typeof p === 'object')
        .map((p) => ({
          name: String(p.name ?? '').trim(),
          group: String(p.group ?? '').trim(),
          ...(typeof p.category === 'string' && p.category.trim() !== ''
            ? { category: p.category.trim() }
            : {}),
          ...participantOf(p),
        }))
        .filter((p) => p.name !== '')
    : [];

  return { players, categories, memberships, pendingNames };
}

const STORAGE_PREFIX = 'trivia-roster:';

/**
 * מפתח נלווה: טביעת האצבע של רשימת המשתתפים (`users`) שממנה נבנה המרשם השמור.
 * המרשם ממוזג (upsert) ולעולם אינו מוחק — וזה נכון כשמפעילים שוב את *אותו*
 * משחק. אבל מהדורה חדשה של אותו משחק (אותו id, מספרי שלטים אחרים) הייתה
 * מוסיפה את המספרים החדשים לצד הישנים. טביעת האצבע מזהה בדיוק את המצב הזה.
 */
const SOURCE_PREFIX = 'trivia-roster-src:';

/**
 * המספרים שהגיעו ב-`users` בפעם הקודמת. מפתח נפרד, כדי שגרסה קודמת של התוכנה
 * תמשיך לקרוא מהמפתח הישן טביעת אצבע בלבד, כמו שהיא מכירה.
 */
const SOURCE_IDS_PREFIX = 'trivia-roster-ids:';

/** שמות הקבוצות שהגיעו מהבונה בפעם הקודמת (pruneBuilderGroups). */
const SOURCE_GROUPS_PREFIX = 'trivia-roster-groups:';

export function rosterStorageKey(gameId: string): string {
  return STORAGE_PREFIX + (gameId.trim() === '' ? 'default' : gameId);
}

export function rosterSourceKey(gameId: string): string {
  return SOURCE_PREFIX + (gameId.trim() === '' ? 'default' : gameId);
}

export function rosterSourceIdsKey(gameId: string): string {
  return SOURCE_IDS_PREFIX + (gameId.trim() === '' ? 'default' : gameId);
}

export function rosterSourceGroupsKey(gameId: string): string {
  return SOURCE_GROUPS_PREFIX + (gameId.trim() === '' ? 'default' : gameId);
}

/**
 * טביעת אצבע קצרה ויציבה למחרוזת (FNV-1a). לא קריפטוגרפית — היא משמשת רק
 * לזיהוי *שינוי*, ואורך המחרוזת מצורף כדי להקטין עוד התנגשויות אקראיות.
 */
export function fingerprintUsers(raw: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${raw.length.toString(36)}.${h.toString(36)}`;
}

/** ממה נבנה המרשם השמור של המשחק, או null אם אין (משחק חדש). */
export function loadRosterSource(gameId: string): RosterSource | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const fingerprint = localStorage.getItem(rosterSourceKey(gameId));
    let remoteIds: string[] | null = null;
    const rawIds = localStorage.getItem(rosterSourceIdsKey(gameId));
    if (rawIds !== null) {
      const parsed: unknown = JSON.parse(rawIds);
      if (Array.isArray(parsed)) remoteIds = parsed.filter((id): id is string => typeof id === 'string');
    }
    let groupNames: string[] | null = null;
    const rawGroups = localStorage.getItem(rosterSourceGroupsKey(gameId));
    if (rawGroups !== null) {
      const parsed: unknown = JSON.parse(rawGroups);
      if (Array.isArray(parsed)) groupNames = parsed.filter((g): g is string => typeof g === 'string');
    }
    if (fingerprint === null && remoteIds === null) return null;
    return groupNames === null ? { fingerprint, remoteIds } : { fingerprint, remoteIds, groupNames };
  } catch {
    return null;
  }
}

/**
 * האם המרשם השמור נבנה מרשימת משתתפים *אחרת* מזו שבקובץ שנטען עכשיו — ולכן יש
 * לבנות אותו מחדש במקום למזג לתוכו.
 *
 * @param previous טביעת האצבע השמורה, או null אם אין (משחק חדש / גרסה ישנה)
 * @param fingerprint טביעת האצבע של הקובץ שנטען עכשיו
 * @param sealed משחק סגור (EXE חתום) — שם רשימת המשתתפים היא מקור האמת, ולכן
 *   גם היעדר טביעת אצבע נחשב "ישן" ומנקה שאריות ממהדורה קודמת של אותו משחק.
 */
export function rosterIsStale(
  previous: string | null,
  fingerprint: string,
  sealed: boolean,
): boolean {
  return previous === null ? sealed : previous !== fingerprint;
}

/** שמירת מה שממנו נבנה המרשם הנוכחי. */
export function saveRosterSource(gameId: string, source: RosterSource): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (source.fingerprint !== null) localStorage.setItem(rosterSourceKey(gameId), source.fingerprint);
    if (source.remoteIds !== null) {
      localStorage.setItem(rosterSourceIdsKey(gameId), JSON.stringify(source.remoteIds));
    }
    if (source.groupNames !== undefined && source.groupNames !== null) {
      localStorage.setItem(rosterSourceGroupsKey(gameId), JSON.stringify(source.groupNames));
    }
  } catch {
    /* מכסת אחסון חריגה — מתעלמים */
  }
}

/** מחיקת מה שממנו נבנה המרשם (לפני שמחליפים אותו ברשימה מקובץ, rosterTransfer.ts). */
export function clearRosterSource(gameId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(rosterSourceKey(gameId));
    localStorage.removeItem(rosterSourceIdsKey(gameId));
    localStorage.removeItem(rosterSourceGroupsKey(gameId));
  } catch {
    /* אחסון לא זמין — מתעלמים */
  }
}

/**
 * «שיוך מחדש»: המספרים שבוטלו יוצאים מרשימת המספרים שהגיעו ב-`users` בפעם
 * הקודמת. אחרת, כשהבונה ימחק אותם (או כשהם יוסתרו מהקובץ, clickerRelease.ts),
 * המיזוג היה מוחק מהמרשם שלט שכבר נלחץ מחדש באותו מספר, לשם אחר.
 */
export function forgetRosterSourceIds(gameId: string, ids: readonly string[]): void {
  if (ids.length === 0) return;
  const source = loadRosterSource(gameId);
  if (source === null || source.remoteIds === null) return;
  const drop = new Set(ids);
  const remoteIds = source.remoteIds.filter((id) => !drop.has(id));
  if (remoteIds.length !== source.remoteIds.length) saveRosterSource(gameId, { ...source, remoteIds });
}

export function loadRoster(gameId: string): RosterData {
  if (typeof localStorage === 'undefined') return { ...EMPTY_ROSTER };
  try {
    const raw = localStorage.getItem(rosterStorageKey(gameId));
    return raw === null ? { ...EMPTY_ROSTER } : normalizeRoster(JSON.parse(raw));
  } catch {
    return { ...EMPTY_ROSTER };
  }
}

export function saveRoster(gameId: string, roster: RosterData): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(rosterStorageKey(gameId), JSON.stringify(roster));
  } catch {
    /* מכסת אחסון חריגה — מתעלמים */
  }
}

/** השוואת שמות להצטרפות לפי שם: בלי רווחים מיותרים ובלי הבדל אותיות גדולות. */
export function nameKey(name: string): string {
  return name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/** מזהה של מצביע שנכנס בקישור / QR: השם שהקליד (יש בו אות), ולא מספר טלפון או שלט. */
export function isTypedNameVoter(voterId: string): boolean {
  return /\p{L}/u.test(voterId);
}

/**
 * הצטרפות לפי שם (בקשת נסים 2026-12-06): מי שנכנס בקישור ההצבעה או ב-QR מזוהה
 * לפי השם שהקליד, ולכן לא נקשר לרשימת המשתתפים מהבונה. כשהשם שהקליד זהה לשם
 * ברשימה, הוא מקבל את הקבוצה של אותו שם:
 *   • שם שממתין בתור (נשמר בבונה בלי מספר): השם נקשר למצביע הזה בדיוק כמו
 *     לשלט, עם הקבוצה שלו, ויוצא מהתור. המזהה אינו מספר שלט, ולכן הוא לא נשלח
 *     לבונה (assignmentsToSend) ו«שיוך מחדש» לא מחזיר אותו (אין `pressed`).
 *   • שם של משתתף עם מספר: המצביע מקבל את הקבוצות שלו, רק בקטגוריות שעוד אין
 *     לו בהן קבוצה. המשתתף עצמו לא משתנה.
 * מצביע שכבר ברשימה, או שם שמתאים ליותר משם אחד, לא משתנה. הקורא מעביר כל
 * מצביע פעם אחת, כדי ששינוי ידני של המפעיל לא יידרס בהצבעה הבאה.
 */
export function joinByTypedName(
  roster: RosterData,
  voterIds: Iterable<string>,
  categoryName: string = DEFAULT_IMPORT_CATEGORY,
): RosterData {
  let r = roster;
  for (const voterId of voterIds) {
    if (!isTypedNameVoter(voterId)) continue;
    if (r.players.some((p) => p.id === voterId)) continue;
    const key = nameKey(voterId);
    if (key === '') continue;

    const queued = r.pendingNames.flatMap((n, i) => (nameKey(n.name) === key ? [i] : []));
    if (queued.length === 1) {
      const index = queued[0]!;
      const next = r.pendingNames[index]!;
      const base: RosterData = { ...r, players: [...r.players, { id: voterId, name: '' }] };
      const bound = bindNameToPlayer(base, base.players[base.players.length - 1]!, next, categoryName);
      // bindNameToPlayer מסמן «שיוך בתוכנה» לשלט; כאן אין שלט להחזיר לתור.
      r = {
        ...bound,
        players: bound.players.map((p) => {
          if (p.id !== voterId) return p;
          const rest = { ...p };
          delete rest.pressed;
          return rest;
        }),
        pendingNames: bound.pendingNames.filter((_, i) => i !== index),
      };
      continue;
    }
    if (queued.length > 1) continue;

    const same = r.players.filter((p) => p.id !== voterId && nameKey(p.name) === key);
    if (same.length !== 1) continue;
    const from = r.memberships[same[0]!.id];
    if (from === undefined) continue;
    for (const [categoryId, groupId] of Object.entries(from)) {
      if (groupOf(r, voterId, categoryId) === '') r = assignGroup(r, voterId, categoryId, groupId);
    }
  }
  return r;
}
