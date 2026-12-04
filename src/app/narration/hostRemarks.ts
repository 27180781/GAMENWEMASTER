/**
 * «המנחה האינטראקטיבי» — הערות ביניים לפי מה שקורה במשחק (ENGINE-narration.md §4).
 *
 * הכול מוקלט מראש בבונה; כאן רק **בוחרים** מה לומר ומתי. טהור לגמרי (בלי React,
 * בלי שעון), כמו הבמאי שקורא לו.
 *
 * שני סוגי הערות:
 *   1. **הערה אישית** (`remarks[]` עם `who`): משפט שלם שה-AI כתב בבונה על משתתף מסוים
 *      לפי מה שהבעלים סיפרו עליו, והבעלים אישרו. השם כבר בתוך ההקלטה.
 *   2. **שם + משפט כללי**: קטע השם של המשתתף (`names`) ואחריו משפט מהבנק בלי שם
 *      (`host_lead_*`, `host_streak_*`, `host_fast_*`). המשפטים בבנק ניטרליים במין
 *      («[שם], במקום הראשון!»), כי המנוע לא יודע אם השם של בן או של בת.
 *   הערה כללית בלי `who` (`remarks[]` בלי `who`) נאמרת במקום קריאת האווירה הרגילה.
 *
 * 3. **הערה על קבוצה** (`groupRemarks[]`, בקשת נסים 2026-12-03): משפט שלם על קבוצה, עם השם
 *    שלה בתוך ההקלטה. נאמר אחרי השורה על הקבוצה המובילה בטבלת הקבוצות: קודם הערת `lead`
 *    שלה, אחר כך `general`; כל אחת פעם אחת. בתיקו בראש הטבלה לא נאמרת הערה. מערך נפרד
 *    מ-`remarks` כדי שמנוע ישן לא יאמר אותה כהערה כללית.
 *
 * מתי: אחרי חשיפת התשובה הנכונה (רצף, המהיר ביותר), בלוח המובילים (הובלה חדשה),
 * ובמסך ההתחברות (הערת היכרות למשתתף שכבר התחבר). התדירות מגבילה כמה שאלות
 * עוברות בין הערה להערה; משפט אישי לעולם לא נאמר פעמיים.
 */

/** המצבים שהמנוע מזהה. */
export type HostSituation = 'lead' | 'streak' | 'fast' | 'intro' | 'general';

export const HOST_SITUATIONS: readonly HostSituation[] = ['lead', 'streak', 'fast', 'intro', 'general'];

export type HostFrequency = 'low' | 'normal' | 'high';

export interface HostRemark {
  situation: HostSituation;
  /** שם המשתתף בדיוק כפי שהוא במרשם; חסר = הערה כללית. */
  who?: string;
  url: string;
}

/** מצבי הערה על קבוצה. */
export type HostGroupSituation = 'lead' | 'general';

export const HOST_GROUP_SITUATIONS: readonly HostGroupSituation[] = ['lead', 'general'];

export interface HostGroupRemark {
  situation: HostGroupSituation;
  /** שם הקבוצה בדיוק כמו במרשם (המפתח של `setting.narration.groups`). */
  group: string;
  url: string;
}

export interface HostSetting {
  frequency: HostFrequency;
  /** שם המשתתף בדיוק כמו במרשם → קטע השם. */
  names: Record<string, string>;
  remarks: HostRemark[];
  /** הערות על קבוצות; חסר = אין. */
  groupRemarks?: HostGroupRemark[];
}

/** משפטי הבנק בלי שם (נאמרים אחרי קטע השם). */
export const HOST_BANK: Record<'lead' | 'streak' | 'fast', readonly string[]> = {
  lead: ['host_lead_1', 'host_lead_2', 'host_lead_3', 'host_lead_4'],
  streak: ['host_streak_1', 'host_streak_2', 'host_streak_3', 'host_streak_4'],
  fast: ['host_fast_1', 'host_fast_2', 'host_fast_3', 'host_fast_4'],
};

/** רצף של לפחות כך תשובות נכונות ברצף נחשב «רצף» (ונאמר שוב ב-5, 7, 9…). */
export const STREAK_MIN = 3;

/** כמה שאלות לפחות בין הערה להערה, לפי התדירות. */
export const HOST_GAP: Record<HostFrequency, number> = { low: 4, normal: 2, high: 1 };

/** רצף שראוי להערה: 3, ואחר כך כל רצף אי-זוגי (5, 7…), כדי לא לומר אותו כל שאלה. */
export function streakWorthy(count: number): boolean {
  return count >= STREAK_MIN && (count === STREAK_MIN || (count > STREAK_MIN && count % 2 === 1));
}

export interface HostMemory {
  /** כתובות של הערות אישיות/כלליות שכבר נאמרו (לעולם לא שוב). */
  used: ReadonlySet<string>;
  /** מספר השאלה (questionOrdinal) של ההערה האחרונה; null = עוד לא הייתה. */
  lastOrdinal: number | null;
  /** כמה פעמים נאמר כל משפט בנק — לסיבוב בלי חזרה צמודה. */
  bankUse: Readonly<Record<string, number>>;
  /** משפט הבנק האחרון שנאמר. */
  lastBank: string | null;
  /**
   * כמה הערות שהבעלים כתבו נאמרו אחרי חשיפה מאז שורת השם האוטומטית האחרונה
   * («[שם], הכי מהיר!»). חסר = 0. ראו revealRemark.
   */
  ownSinceAuto?: number;
}

export function emptyHostMemory(): HostMemory {
  return { used: new Set<string>(), lastOrdinal: null, bankUse: {}, lastBank: null };
}

export interface HostPick {
  /** כתובות לניגון, לפי הסדר. */
  urls: string[];
  memory: HostMemory;
  /** לדיבוג: מה נבחר. */
  label: string;
}

/**
 * אחרי כמה הערות שהבעלים כתבו נאמרת שורת שם אוטומטית אחת (שם + משפט מהבנק על הרצף או המהיר
 * ביותר). בקשת לקוחה 2026-12-04: עד אז שורת «המהיר ביותר» נאמרה בכל חשיפה שהיה בה מישהו שצדק,
 * כלומר כמעט תמיד, וההערות שהבעלים כתבו (כלליות, בלי `who`) נאמרו רק כשאף אחד לא צדק, כך שלא
 * נשמעו. עכשיו הערות הבעלים קודמות, ושורת שם אוטומטית משתלבת ביניהן פעם ב-AUTO_EVERY הערות,
 * ותמיד כשההערות שלהם נגמרו.
 */
export const AUTO_EVERY = 3;

/** האם עבר מספיק זמן מאז ההערה הקודמת. */
export function hostGateOpen(host: HostSetting, memory: HostMemory, ordinal: number): boolean {
  if (memory.lastOrdinal === null) return true;
  return ordinal - memory.lastOrdinal >= HOST_GAP[host.frequency];
}

function pickBank(
  situation: 'lead' | 'streak' | 'fast',
  bank: Record<string, string>,
  memory: HostMemory,
  seed: number,
): string | null {
  const keys = HOST_BANK[situation].filter((k) => (bank[k] ?? '') !== '');
  if (keys.length === 0) return null;
  // הפחות שומש, ובשוויון לפי סדר מסובב ב-seed; לא אותו משפט פעמיים ברצף.
  const rotated = keys.map((k, i) => ({ k, order: (i + seed) % keys.length }));
  rotated.sort((a, b) => (memory.bankUse[a.k] ?? 0) - (memory.bankUse[b.k] ?? 0) || a.order - b.order);
  const choice = rotated.find((r) => r.k !== memory.lastBank) ?? rotated[0]!;
  return choice.k;
}

function remember(memory: HostMemory, ordinal: number | null, used?: string, bankKey?: string): HostMemory {
  const next: HostMemory = {
    used: used !== undefined ? new Set([...memory.used, used]) : memory.used,
    lastOrdinal: ordinal ?? memory.lastOrdinal,
    bankUse: bankKey !== undefined ? { ...memory.bankUse, [bankKey]: (memory.bankUse[bankKey] ?? 0) + 1 } : memory.bankUse,
    lastBank: bankKey ?? memory.lastBank,
    ownSinceAuto: memory.ownSinceAuto ?? 0,
  };
  return next;
}

/**
 * הערה על משתתף מסוים במצב מסוים: קודם הערה אישית למצב הזה, אחר כך הערה אישית
 * כללית שלו (`general`), ובסוף שם + משפט מהבנק. null כשאין מה לומר עליו.
 */
export function remarkAbout(
  host: HostSetting,
  bank: Record<string, string>,
  memory: HostMemory,
  who: string,
  situation: 'lead' | 'streak' | 'fast',
  ordinal: number,
  seed: number,
): HostPick | null {
  return personalRemark(host, memory, who, situation, ordinal) ?? autoNameLine(host, bank, memory, who, situation, ordinal, seed);
}

/** הערה אישית שהבעלים אישרו על המשתתף: קודם למצב הזה, אחר כך הכללית שלו. */
export function personalRemark(
  host: HostSetting,
  memory: HostMemory,
  who: string,
  situation: 'lead' | 'streak' | 'fast',
  ordinal: number,
): HostPick | null {
  const name = who.trim();
  if (name === '') return null;
  const mine = host.remarks.filter((r) => r.who !== undefined && r.who.trim() === name && !memory.used.has(r.url));
  const personal = mine.find((r) => r.situation === situation) ?? mine.find((r) => r.situation === 'general');
  if (personal === undefined) return null;
  return { urls: [personal.url], memory: remember(memory, ordinal, personal.url), label: `host:${personal.situation}:personal` };
}

/** שורת שם אוטומטית: קטע השם של המשתתף ואחריו משפט מהבנק. */
export function autoNameLine(
  host: HostSetting,
  bank: Record<string, string>,
  memory: HostMemory,
  who: string,
  situation: 'lead' | 'streak' | 'fast',
  ordinal: number,
  seed: number,
): HostPick | null {
  const name = who.trim();
  if (name === '') return null;
  const nameClip = host.names[name];
  if (nameClip === undefined || nameClip === '') return null;
  const key = pickBank(situation, bank, memory, seed);
  if (key === null) return null;
  return { urls: [nameClip, bank[key]!], memory: remember(memory, ordinal, undefined, key), label: `host:${situation}:${key}` };
}

/** הערה כללית (בלי `who`) למצב, שעוד לא נאמרה. */
export function generalRemark(host: HostSetting, memory: HostMemory, situation: HostSituation, ordinal: number | null): HostPick | null {
  const r = host.remarks.find((x) => (x.who === undefined || x.who.trim() === '') && x.situation === situation && !memory.used.has(x.url));
  if (r === undefined) return null;
  return { urls: [r.url], memory: remember(memory, ordinal, r.url), label: `host:${situation}:general` };
}

/**
 * הערת היכרות במסך ההתחברות: למשתתף שכבר התחבר ויש לו הערת `intro` שלא נאמרה.
 * אינה כפופה לתדירות (היא נאמרת במקום פטפוט הלובי, לא בנוסף לו).
 */
export function introRemark(host: HostSetting, memory: HostMemory, connectedNames: readonly string[]): HostPick | null {
  const connected = new Set(connectedNames.map((n) => n.trim()).filter(Boolean));
  const r = host.remarks.find(
    (x) => x.situation === 'intro' && x.who !== undefined && connected.has(x.who.trim()) && !memory.used.has(x.url),
  );
  if (r === undefined) return null;
  return { urls: [r.url], memory: remember(memory, null, r.url), label: 'host:intro' };
}

/**
 * הערה על הקבוצה המובילה בטבלת הקבוצות: קודם `lead` שלה שלא נאמרה, אחר כך `general`.
 * אינה כפופה לתדירות: טבלת הקבוצות נפתחת רק כשהמפעיל פותח אותה.
 */
export function groupRemark(host: HostSetting, memory: HostMemory, group: string): HostPick | null {
  const name = group.trim();
  if (name === '') return null;
  const mine = (host.groupRemarks ?? []).filter((r) => r.group.trim() === name && !memory.used.has(r.url));
  const r = mine.find((x) => x.situation === 'lead') ?? mine.find((x) => x.situation === 'general');
  if (r === undefined) return null;
  return { urls: [r.url], memory: remember(memory, null, r.url), label: `host:group:${r.situation}` };
}

/** מה שה-host יודע ברגע חשיפת התשובה הנכונה. */
export interface HostRevealFacts {
  /** שם המהיר ביותר שענה נכון (null = אין / לא ידוע). */
  fastest: string | null;
  /** המשתתף עם הרצף הארוך ביותר שנמשך גם בשאלה הזאת. */
  streak: { name: string; count: number } | null;
}

/**
 * ההערה שאחרי חשיפת התשובה הנכונה. הסדר (בקשת לקוחה 2026-12-04, «ההערות שכתבתי חשובות יותר»):
 *   1. הערה אישית שהבעלים כתבו על מי שברצף ראוי או על המהיר ביותר;
 *   2. הערה כללית שהבעלים כתבו ועוד לא נאמרה, כל עוד לא הגיע תור שורת שם אוטומטית;
 *   3. שורת שם אוטומטית (רצף ראוי קודם, אחר כך המהיר ביותר), פעם ב-AUTO_EVERY הערות של הבעלים;
 *   4. הערה כללית של הבעלים כשאין שורת שם לומר.
 */
export function revealRemark(
  host: HostSetting,
  bank: Record<string, string>,
  memory: HostMemory,
  facts: HostRevealFacts,
  ordinal: number,
  seed: number,
): HostPick | null {
  if (!hostGateOpen(host, memory, ordinal)) return null;
  const streakName = facts.streak !== null && streakWorthy(facts.streak.count) ? facts.streak.name : null;
  const own = (pick: HostPick): HostPick => ({
    ...pick,
    memory: { ...pick.memory, ownSinceAuto: (memory.ownSinceAuto ?? 0) + 1 },
  });
  const personal =
    (streakName !== null ? personalRemark(host, memory, streakName, 'streak', ordinal) : null) ??
    (facts.fastest !== null ? personalRemark(host, memory, facts.fastest, 'fast', ordinal) : null);
  if (personal !== null) return own(personal);
  const general = generalRemark(host, memory, 'general', ordinal);
  if (general !== null && (memory.ownSinceAuto ?? 0) < AUTO_EVERY) return own(general);
  const auto =
    (streakName !== null ? autoNameLine(host, bank, memory, streakName, 'streak', ordinal, seed) : null) ??
    (facts.fastest !== null ? autoNameLine(host, bank, memory, facts.fastest, 'fast', ordinal, seed) : null);
  if (auto !== null) return { ...auto, memory: { ...auto.memory, ownSinceAuto: 0 } };
  return general !== null ? own(general) : null;
}

/**
 * קורא את `setting.narration.host` מהקובץ לצורה בטוחה. כל דבר פגום נזרק בשקט:
 * קובץ בלי השדה, או עם ערכים לא מוכרים, מתנהג כמו היום.
 */
export function readHostSetting(raw: unknown): HostSetting | null {
  if (raw === null || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const frequency: HostFrequency = o.frequency === 'low' || o.frequency === 'high' ? o.frequency : 'normal';
  const names = new Map<string, string>();
  if (o.names !== null && typeof o.names === 'object') {
    for (const [k, v] of Object.entries(o.names as Record<string, unknown>)) {
      if (typeof v === 'string' && v !== '' && k.trim() !== '') names.set(k.trim(), v);
    }
  }
  const remarks: HostRemark[] = [];
  if (Array.isArray(o.remarks)) {
    for (const r of o.remarks as unknown[]) {
      if (r === null || typeof r !== 'object') continue;
      const x = r as Record<string, unknown>;
      if (typeof x.url !== 'string' || x.url === '') continue;
      if (!HOST_SITUATIONS.includes(x.situation as HostSituation)) continue;
      const who = typeof x.who === 'string' && x.who.trim() !== '' ? x.who.trim() : undefined;
      remarks.push({ situation: x.situation as HostSituation, url: x.url, ...(who ? { who } : {}) });
    }
  }
  const groupRemarks: HostGroupRemark[] = [];
  if (Array.isArray(o.groupRemarks)) {
    for (const r of o.groupRemarks as unknown[]) {
      if (r === null || typeof r !== 'object') continue;
      const x = r as Record<string, unknown>;
      if (typeof x.url !== 'string' || x.url === '') continue;
      if (!HOST_GROUP_SITUATIONS.includes(x.situation as HostGroupSituation)) continue;
      const group = typeof x.group === 'string' ? x.group.trim() : '';
      if (group === '') continue;
      groupRemarks.push({ situation: x.situation as HostGroupSituation, group, url: x.url });
    }
  }
  const extra = groupRemarks.length > 0 ? { groupRemarks } : {};
  if (names.size === 0 && remarks.length === 0) return { frequency, names: {}, remarks: [], ...extra };
  return { frequency, names: Object.fromEntries(names), remarks, ...extra };
}

/**
 * הרצף הנוכחי של כל משתתף: כמה שאלות מנוקדות ברצף, עד השאלה הזאת (כולל), הוא ענה
 * נכון. `slides` = השאלות המנוקדות לפי הסדר עד הנוכחית, כל אחת עם ההצבעות שלה ומזהי
 * התשובות הנכונות. שאלה שהמשתתף לא ענה בה שוברת את הרצף.
 */
export function longestLiveStreak(
  slides: ReadonlyArray<{ votes: Readonly<Record<string, number>>; correct: ReadonlySet<number> }>,
): { voterId: string; count: number } | null {
  if (slides.length === 0) return null;
  const last = slides[slides.length - 1]!;
  let best: { voterId: string; count: number } | null = null;
  for (const [voter, answer] of Object.entries(last.votes)) {
    if (!last.correct.has(answer)) continue;
    let count = 0;
    for (let i = slides.length - 1; i >= 0; i -= 1) {
      const s = slides[i]!;
      const a = s.votes[voter];
      if (a === undefined || !s.correct.has(a)) break;
      count += 1;
    }
    if (best === null || count > best.count) best = { voterId: voter, count };
  }
  return best;
}
