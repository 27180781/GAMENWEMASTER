/**
 * החלפת מספר של משתתף באמצע משחק (שלט שנגמרה לו הסוללה, טלפון אחר): כלים
 * טהורים שהמארח (GameHost) מפעיל על כל מה שהוא מחזיק לפי מספר המשתתף, מעבר
 * למרשם (roster.renumberPlayer) ולמנוע (GameEngine.renameVoter).
 *
 * המיפוי (`IdMap`) הוא ישן → חדש. בהחלפה בין שני שמות הוא דו-כיווני
 * ({ 1: 2, 2: 1 }), ולכן כל פונקציה כאן מחליפה בבת אחת ולא אחד אחרי השני.
 */
import type { VoteSnapshot } from '../engine/types.ts';
import type { DrawWinner } from './drawSlide.ts';

export type IdMap = Readonly<Record<string, string>>;

/** המיפוי של החלפה אחת: העברה (from → to), או החלפה בין שניים. */
export function renumberMap(from: string, to: string, swap: boolean): Record<string, string> {
  return swap ? { [from]: to, [to]: from } : { [from]: to };
}

const mapId = (map: IdMap, id: string): string => map[id] ?? id;

/**
 * הרכבה של מיפוי חדש על מיפוי קיים (כמה החלפות באותה שקופית): כל מה שהצביע
 * על מספר שעבר עכשיו ממשיך למספר החדש. מספר שחוזר לעצמו יוצא מהמיפוי.
 */
export function composeMap(prev: IdMap, next: IdMap): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(prev)) out[k] = mapId(next, v);
  for (const [k, v] of Object.entries(next)) if (!(k in prev)) out[k] = v;
  for (const [k, v] of Object.entries(out)) if (k === v) delete out[k];
  return out;
}

/**
 * הצבעות של השקופית הנוכחית: מקור ההצבעות צובר אותן לפי המספר הפיזי, ולכן
 * snapshot שמגיע אחרי ההחלפה עדיין נושא את המספר הישן. הוא עובר כאן למספר החדש.
 * כשגם המספר החדש כבר הצביע בעצמו (שלט חלופי שלחץ לפני ההחלפה), ההצבעה שלו
 * נשארת — כמו במנוע.
 */
export function aliasSnapshot(snapshot: VoteSnapshot, map: IdMap): VoteSnapshot {
  const voters = snapshot.voters;
  if (voters === undefined || Object.keys(map).length === 0) return snapshot;
  if (!Object.keys(voters).some((id) => id in map)) return snapshot;
  const out: Record<string, number> = {};
  // קודם מי שלא עבר (או שהמספר שלו הוא יעד של מישהו אחר והוא עצמו לא עבר)
  for (const [id, answer] of Object.entries(voters)) if (!(id in map)) out[id] = answer;
  for (const [id, answer] of Object.entries(voters)) {
    if (!(id in map)) continue;
    const to = map[id]!;
    if (to in out) continue;
    out[to] = answer;
  }
  return { ...snapshot, voters: out };
}

export function mapList(ids: readonly string[], map: IdMap): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const to = mapId(map, id);
    if (seen.has(to)) continue;
    seen.add(to);
    out.push(to);
  }
  return out;
}

export function mapSet(ids: ReadonlySet<string>, map: IdMap): Set<string> {
  return new Set(mapList([...ids], map));
}

/** זוכי ההגרלות (וגם רשומות הדו־קרב, שנשמרות באותו מבנה). */
export function mapDrawResults(
  results: Readonly<Record<number, readonly DrawWinner[]>>,
  map: IdMap,
): Record<number, DrawWinner[]> {
  const out: Record<number, DrawWinner[]> = {};
  for (const [slide, list] of Object.entries(results)) {
    out[Number(slide)] = list.map((w) => (w.id in map ? { ...w, id: map[w.id]! } : w));
  }
  return out;
}

export function mapIdLists(lists: Readonly<Record<number, readonly string[]>>, map: IdMap): Record<number, string[]> {
  const out: Record<number, string[]> = {};
  for (const [k, list] of Object.entries(lists)) out[Number(k)] = mapList(list, map);
  return out;
}
