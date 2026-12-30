/**
 * לשונית "שמות וקבוצות" — ניהול מרשם השחקנים תוך כדי משחק (חלונית בצד המסך).
 *
 *   • שמות   — רשימת מספר (קליקר/טלפון) → שם, עם הוספה/עריכה/מחיקה.
 *   • קבוצות — הגדרת קטגוריות והקבוצות שבכל אחת (ממוספרות 1..N). לכל קטגוריה
 *              אפשר לפתוח "מסך התחברות" (השחקנים מקישים את מספר הקבוצה כדי
 *              להצטרף) ולאפס את המחוברים.
 *
 * עריכת שדות טקסט מתבצעת ב-onBlur (uncontrolled) כדי לא לבנות מחדש את המבנה
 * בכל הקשה. כל שינוי עולה כלפי מעלה דרך onChange.
 */

import { useRef, useState } from 'react';
import {
  addCategory,
  addGroup,
  addPendingNames,
  bindPendingToNumber,
  categoryMemberTotal,
  clearPendingNames,
  groupCounts,
  groupOf,
  pendingIndexByName,
  reassignRoster,
  removeCategory,
  removeGroup,
  removePendingName,
  removePlayer,
  renameCategory,
  renameGroup,
  renumberPlayer,
  resetCategoryMemberships,
  setPlayerGroup,
  upsertPlayer,
  type RosterData,
} from '../app/roster.ts';
import { groupBonusOf, normalizeDelta } from '../engine/scoreAdjust.ts';
import { importSheet, summaryText, type ImportMode } from '../app/rosterImport.ts';
import { readSheetRows } from '../app/xlsxRead.ts';
import { clickerSaveLines, type ClickerSaveView } from '../app/clickerSave.ts';
import { askConfirm } from './ConfirmDialog.tsx';

interface RosterPanelProps {
  roster: RosterData;
  onChange: (next: RosterData) => void;
  onClose: () => void;
  /** פתיחת מסך ההתחברות לקטגוריה (השחקנים מצטרפים לפי מספר הקבוצה). */
  onOpenConnect: (categoryId: string) => void;
  /** מצב "קליטה חכמה" פעיל — כל לחיצת שלט נקלטת לרשימה. */
  captureOn?: boolean;
  onToggleCapture?: (on: boolean) => void;
  /**
   * «שיוך מחדש» — מחזיר לתור את השמות שקיבלו שלט בתוכנה (reassignRoster). מי
   * שמעביר אותו גם מוחק בבונה את השיוכים הישנים ומדליק את הקליטה.
   */
  onReassign?: () => void;
  /**
   * «כל השמות לתור»: כל השמות ברשימה חוזרים לתור (גם מספרים שהוקלדו), כדי לשייך
   * אותם מההתחלה בלחיצות. מי שמעביר אותו מוחק בבונה גם את המספרים שהוקלדו.
   */
  onReassignAll?: () => void;
  /**
   * החלפת מספר של משתתף (שלט חלופי באמצע משחק): מי שמעביר אותו מעביר גם את
   * הניקוד וההצבעות (GameHost.renumberVoter) ושומר בבונה. `swap` = המספר החדש
   * תפוס בשם אחר, והמפעיל אישר להחליף ביניהם. בלעדיו משתנה רק המרשם.
   */
  onRenumber?: (from: string, to: string, swap: boolean) => void;
  /** שמירת מספרי השלטים בבונה (לשמות שהגיעו מהבונה) — שורת מצב מתחת לקליטה. */
  saveStatus?: ClickerSaveView | null;
  /**
   * תיקון ניקוד ידני. ארבעת השדות האלה מגיעים יחד, ורק כשיש משחק פעיל —
   * לפני תחילת משחק אין ניקוד לתקן, ואז הפקדים כלל אינם מוצגים.
   *
   * אותו פאנל משמש גם בתצוגה (הפאנל הצידי) וגם במסך הניהול; ההבדל היחיד הוא
   * מה הקריאה עושה — בתצוגה היא פונה למנוע, ובמסך הניהול היא נשלחת אליו
   * בערוץ השליטה.
   */
  scores?: Record<string, number>;
  groupBonus?: Record<string, number>;
  onAdjustPlayer?: (voterId: string, delta: number) => void;
  onAdjustGroup?: (groupId: string, delta: number) => void;
}

/**
 * פקד תיקון ניקוד: ‎−‎ / ‎+‎ מהירים וקלט לסכום חופשי. מוצג ליד שם משתתף וליד
 * שם קבוצה, ומחזיר תמיד *הפרש* (ולא ערך מוחלט) — כך שתי פעולות מקבילות משתי
 * העמדות מצטברות במקום לדרוס זו את זו.
 */
function ScoreAdjuster({
  value,
  label,
  onAdjust,
}: {
  value: number;
  /** הכותרת בתחילת השורה (למשל «ניקוד» או «בונוס לקבוצה»). */
  label: string;
  onAdjust: (delta: number) => void;
}) {
  const [draft, setDraft] = useState('');

  const applyDraft = (sign: 1 | -1) => {
    const n = normalizeDelta(draft);
    if (n === 0) return;
    onAdjust(sign * Math.abs(n));
    setDraft('');
  };

  return (
    <div className="rs-adjust" title="תיקון ניקוד ידני">
      <span className="rs-caption">{label}</span>
      <button className="rs-step" dir="ltr" onClick={() => onAdjust(-1)} title="הורדת נקודה אחת">
        −1
      </button>
      <b className="rs-value" title={label}>
        {Math.round(value)}
      </b>
      <button className="rs-step" dir="ltr" onClick={() => onAdjust(1)} title="הוספת נקודה אחת">
        +1
      </button>
      <span className="rs-custom">
        <input
          className="rs-amount"
          type="number"
          dir="ltr"
          placeholder="סכום"
          title="כמה נקודות להוסיף או להוריד"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') applyDraft(1);
          }}
        />
        <button
          className="rs-apply"
          onClick={() => applyDraft(1)}
          disabled={draft.trim() === ''}
          title="הוספת הסכום שהוקלד"
        >
          הוסף
        </button>
        <button
          className="rs-apply"
          onClick={() => applyDraft(-1)}
          disabled={draft.trim() === ''}
          title="הורדת הסכום שהוקלד"
        >
          הורד
        </button>
      </span>
    </div>
  );
}

/** «קבוצה אחת» / «3 קבוצות» (0 נכתב כמספר). */
function countText(n: number, one: string, many: string): string {
  return n === 1 ? one : `${n} ${many}`;
}

export function RosterPanel({
  roster,
  onChange,
  onClose,
  onOpenConnect,
  captureOn = false,
  onToggleCapture,
  onReassign,
  onReassignAll,
  onRenumber,
  saveStatus = null,
  scores,
  groupBonus,
  onAdjustPlayer,
  onAdjustGroup,
}: RosterPanelProps) {
  const [tab, setTab] = useState<'players' | 'groups'>('players');
  const [newNum, setNewNum] = useState('');
  const [newName, setNewName] = useState('');
  const [newCat, setNewCat] = useState('');
  const [newGroup, setNewGroup] = useState<Record<string, string>>({});
  /** הקבוצה שנבחרה לשחקן שמוסיפים ידנית: categoryId → groupId. */
  const [newPlayerGroups, setNewPlayerGroups] = useState<Record<string, string>>({});
  /** הודעה על שיוך מספר לשם מהתור (מספר תפוס / לא תקין). */
  const [bindMsg, setBindMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** הודעה על החלפת מספר או שיוך שם בשורה ברשימת השחקנים. */
  const [rowMsg, setRowMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** שמות שמוקלדים ידנית לתור ההמתנה (שורה לכל שם). */
  const [namesDraft, setNamesDraft] = useState('');
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /**
   * קלט קובץ נפרד לכל מצב ייבוא. שדה אחד עם "זכירת המצב" היה שביר: כל מסלול
   * שמגיע לקלט בלי לעבור בכפתור (כולל בדיקות) היה מייבא במצב הלא נכון.
   */
  const fullRef = useRef<HTMLInputElement | null>(null);
  const namesRef = useRef<HTMLInputElement | null>(null);

  const onFile = async (file: File | undefined, mode: ImportMode) => {
    if (file === undefined) return;
    try {
      const rows = await readSheetRows(new Uint8Array(await file.arrayBuffer()));
      const summary = importSheet(roster, rows, mode);
      onChange(summary.roster);
      setImportMsg({ ok: true, text: summaryText(summary, mode) });
    } catch {
      setImportMsg({ ok: false, text: 'לא הצלחנו לקרוא את הקובץ — נסו XLSX או CSV' });
    }
  };

  /** קלט קובץ מוסתר — נפתח מהכפתור שמעליו. */
  const fileInput = (mode: ImportMode, ref: typeof fullRef) => (
    <input
      ref={ref}
      className={mode === 'full' ? 'roster-file-full' : 'roster-file-names'}
      type="file"
      accept=".xlsx,.csv,.tsv,text/csv"
      style={{ display: 'none' }}
      onChange={(e) => {
        void onFile(e.target.files?.[0], mode);
        e.target.value = ''; // כדי שבחירת אותו קובץ שוב תפעיל שוב
      }}
    />
  );

  /** הוספת השמות שהוקלדו לתור (שורה = שם, אפשר "שם, קבוצה"). */
  const addTypedNames = () => {
    const names = namesDraft
      .split(/\r?\n/)
      .map((line) => {
        const [name = '', group = ''] = line.split(/[,\t]/);
        return { name: name.trim(), group: group.trim() };
      })
      .filter((n) => n.name !== '');
    if (names.length === 0) return;
    onChange(addPendingNames(roster, names));
    setNamesDraft('');
  };

  const waitingRemotes = roster.players.filter((p) => p.name.trim() === '').length;
  /** שמות בתור שהגיעו מרשימת המשתתפים בבונה (בלי מספר שלט). */
  const queuedFromBuilder = roster.pendingNames.filter((p) => p.participantId !== undefined).length;
  /** יש שיוכים שנעשו כאן — «שיוך מחדש» יחזיר אותם לתור. */
  const canReassign =
    onReassign !== undefined &&
    roster.players.some((p) => p.pressed !== undefined || p.name.trim() === '');

  const confirmReassign = async () => {
    const preview = reassignRoster(roster);
    if (preview.cleared === 0 || onReassign === undefined) return;
    const unnamed = preview.cleared - preview.returned;
    const lines = [
      preview.returned === 0
        ? 'השלטים שנלחצו יירדו מהרשימה, והלחיצה הבאה תקבל את השם הראשון בתור.'
        : `${preview.returned === 1 ? 'שם אחד יחזור' : `${preview.returned} שמות יחזרו`} לתור לפי הסדר, והשלטים שכבר נלחצו יתנתקו מהם. הלחיצה הבאה תקבל את השם הראשון בתור.`,
    ];
    if (preview.returned > 0 && unnamed > 0) {
      lines.push(
        `גם ${unnamed === 1 ? 'שלט אחד שנלחץ' : `${unnamed} שלטים שנלחצו`} בלי שם ${unnamed === 1 ? 'יירד' : 'יירדו'} מהרשימה.`,
      );
    }
    if (preview.released.length > 0) {
      lines.push('מספרים שנשמרו במערכת מהלחיצות יימחקו גם שם. מספרים שהוקלדו במערכת לא ישתנו.');
    }
    if (!(await askConfirm(`${lines.join('\n')}\n\nלהמשיך?`, { title: 'שיוך מחדש' }))) return;
    onReassign();
    setImportMsg({
      ok: true,
      text:
        preview.returned === 0
          ? '🔄 הרשימה נוקתה. לחצו על השלטים לפי הסדר.'
          : `🔄 ${preview.returned === 1 ? 'שם אחד חזר' : `${preview.returned} שמות חזרו`} לתור. לחצו על השלטים לפי הסדר.`,
    });
  };

  /** כמה שמות ברשימה — «כל השמות לתור» מחזיר את כולם. */
  const namedPlayers = roster.players.filter((p) => p.name.trim() !== '').length;

  const confirmReassignAll = async () => {
    if (onReassignAll === undefined || namedPlayers === 0) return;
    // «במערכת» רק כשיש ברשימה שמות שהגיעו מרשימת המשתתפים באתר: משחק שנבנה במחשב
    // (וכל משחק במהדורה החינמית) אינו מחובר לשום מערכת, והמספרים נמחקים רק כאן.
    const fromBuilder = roster.players.some((p) => (p.participantId ?? '') !== '');
    const lines = [
      `${namedPlayers === 1 ? 'השם שברשימה יחזור' : `כל ${namedPlayers} השמות שברשימה יחזרו`} לתור לפי הסדר, והשלטים יתנתקו מהם. הלחיצה הבאה על שלט תקבל את השם הראשון בתור.`,
      fromBuilder
        ? 'גם מספרים שהוקלדו (כאן או במערכת) יימחקו, ובמערכת הם יימחקו כשיש חיבור לאינטרנט.'
        : 'גם מספרים שהוקלדו יימחקו.',
    ];
    if (onAdjustPlayer !== undefined) lines.push('ניקוד שכבר נצבר נשאר על מספרי השלטים.');
    if (!(await askConfirm(`${lines.join('\n')}\n\nלהמשיך?`, { title: 'כל השמות לתור' }))) return;
    onReassignAll();
    setImportMsg({ ok: true, text: '↩️ כל השמות חזרו לתור. לחצו על השלטים לפי הסדר.' });
  };

  /** השם להודעות: השם שברשימה, או «שלט N» למי שאין לו. */
  const labelOf = (id: string): string => {
    const name = roster.players.find((p) => p.id === id)?.name.trim() ?? '';
    return name !== '' ? name : `שלט ${id}`;
  };

  /**
   * החלפת המספר בשורה: מספר פנוי — השם (והניקוד) עוברים אליו. מספר של שם אחר —
   * רק אחרי אישור, ואז השניים מתחלפים. השדה חוזר למספר הקודם אם לא נעשה כלום.
   */
  const renumber = async (from: string, input: HTMLInputElement) => {
    const to = input.value.trim();
    if (to === '' || to === from) {
      input.value = from;
      return;
    }
    const label = labelOf(from);
    const preview = renumberPlayer(roster, from, to);
    let swap = false;
    if (preview.error === 'taken') {
      if (!roster.players.some((p) => p.id === from)) {
        input.value = from;
        setRowMsg({ ok: false, text: `מספר ${to} כבר של ${preview.takenBy ?? 'שחקן אחר'}. בחרו מספר אחר.` });
        return;
      }
      const ok = await askConfirm(
        `מספר ${to} כבר של ${preview.takenBy ?? 'שחקן אחר'}.\n\nלהחליף ביניהם? ${label} יקבל את ${to}, ו${preview.takenBy ?? 'השני'} את ${from}. כל אחד שומר את השם, הקבוצה${onAdjustPlayer !== undefined ? ', הניקוד וההצבעות' : ''} שלו.`,
        { title: 'החלפת מספרים' },
      );
      if (!ok) {
        input.value = from;
        return;
      }
      swap = true;
    } else if (preview.error !== undefined) {
      input.value = from;
      return;
    }
    if (onRenumber !== undefined) onRenumber(from, to, swap);
    else onChange(renumberPlayer(roster, from, to, swap).roster);
    setRowMsg({
      ok: true,
      text: swap
        ? `✓ ${label} ו${preview.takenBy ?? 'השני'} החליפו מספרים`
        : `✓ ${label} עבר למספר ${to}${onAdjustPlayer !== undefined ? ', עם כל הניקוד וההצבעות' : ''}`,
    });
  };

  /** שם מהתור לשלט שאין לו שם (שורה בלי שם, או מי שצבר ניקוד בלי להיקלט). */
  const pickQueuedName = (id: string, index: number) => {
    if (index < 0) return;
    const name = roster.pendingNames[index]?.name ?? '';
    const res = bindPendingToNumber(roster, index, id);
    if (res.error === 'invalid') {
      setRowMsg({ ok: false, text: `«${id}» אינו מספר שלט (1–9999), ולכן אי אפשר לשייך לו שם מהתור.` });
      return;
    }
    if (res.error !== undefined) return;
    onChange(res.roster);
    setRowMsg({ ok: true, text: `✓ ${name} שויך לשלט ${id}` });
  };

  /** בחירת שם מהתור לשורה בלי שם. מוצג רק כשיש שמות בתור. */
  const queuedNameSelect = (id: string) =>
    roster.pendingNames.length > 0 && (
      <select
        className="roster-group-select roster-queue-select"
        title="שם מהתור לשלט הזה"
        value=""
        onChange={(e) => pickQueuedName(id, Number(e.target.value))}
      >
        <option value="">בחירת שם מהתור…</option>
        {roster.pendingNames.map((n, i) => (
          <option key={`${n.participantId ?? n.name}-${i}`} value={i}>
            {n.name}
          </option>
        ))}
      </select>
    );

  /** קטגוריות שיש בהן קבוצות — לבחירת קבוצה ליד כל שחקן. */
  const groupedCategories = roster.categories.filter((c) => c.groups.length > 0);

  /** שיוך מספר שלט לשם מהתור. מחזיר true כשהשיוך נעשה. */
  const bindPending = (index: number, rawId: string): boolean => {
    const name = roster.pendingNames[index]?.name ?? '';
    const res = bindPendingToNumber(roster, index, rawId);
    if (res.error === 'invalid') {
      setBindMsg({ ok: false, text: `«${rawId.trim()}» אינו מספר שלט (1–9999).` });
      return false;
    }
    if (res.error === 'taken') {
      setBindMsg({
        ok: false,
        text: `שלט ${rawId.trim()} כבר שייך ל${res.takenBy ?? 'שחקן אחר'}. בחרו מספר אחר.`,
      });
      return false;
    }
    if (res.error !== undefined) return false;
    onChange(res.roster);
    setBindMsg({ ok: true, text: `✓ ${name} שויך לשלט ${rawId.trim()}` });
    return true;
  };

  const addPlayer = () => {
    if (newNum.trim() === '') return;
    // שם שממתין בתור (למשל מרשימת המשתתפים בבונה) נקשר מהתור, עם הקבוצה
    // והמשתתף שלו, במקום שחקן חדש שהשם שלו נשאר גם בתור.
    const queued = pendingIndexByName(roster, newName);
    let next: RosterData;
    if (queued >= 0) {
      const res = bindPendingToNumber(roster, queued, newNum);
      if (res.error === 'taken') {
        setBindMsg({
          ok: false,
          text: `שלט ${newNum.trim()} כבר שייך ל${res.takenBy ?? 'שחקן אחר'}. בחרו מספר אחר.`,
        });
        return;
      }
      next = res.error === undefined ? res.roster : upsertPlayer(roster, newNum, newName);
    } else {
      next = upsertPlayer(roster, newNum, newName);
    }
    const id = newNum.trim();
    for (const [categoryId, groupId] of Object.entries(newPlayerGroups)) {
      if (groupId !== '') next = setPlayerGroup(next, id, categoryId, groupId);
    }
    onChange(next);
    setBindMsg(null);
    setNewNum('');
    setNewName('');
  };

  /** בחירת קבוצה לשחקן מתוך הקבוצות הקיימות, לכל קטגוריה שיש בה קבוצות. */
  const groupSelects = (
    value: (categoryId: string) => string,
    onPick: (categoryId: string, groupId: string) => void,
  ) =>
    groupedCategories.map((c) => (
      <select
        key={c.id}
        className="roster-group-select"
        title={`קבוצה · ${c.name}`}
        value={value(c.id)}
        onChange={(e) => onPick(c.id, e.target.value)}
      >
        <option value="">
          {groupedCategories.length > 1 ? `${c.name}: בלי קבוצה` : 'בלי קבוצה'}
        </option>
        {c.groups.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name}
          </option>
        ))}
      </select>
    ));

  const addCat = () => {
    if (newCat.trim() === '') return;
    onChange(addCategory(roster, newCat.trim()));
    setNewCat('');
  };

  return (
    <div className="roster-panel" dir="rtl">
      <div className="roster-panel-box">
        <header className="roster-panel-header">
          <div className="roster-tabs">
            <button className={tab === 'players' ? 'active' : ''} onClick={() => setTab('players')}>
              🧑 שמות ({roster.players.length})
            </button>
            <button className={tab === 'groups' ? 'active' : ''} onClick={() => setTab('groups')}>
              👥 קבוצות ({roster.categories.length})
            </button>
          </div>
          <button className="roster-close" onClick={onClose} title="סגירה (ESC)">
            ✕
          </button>
        </header>

        {tab === 'players' && (
          <div className="roster-scroll">
            <h3 className="roster-heading">ניהול משתתפים</h3>

            {/* קלט חכם: אקסל מלא, או קליטת שלטים בלחיצה + השלמת שמות */}
            <div className="roster-import">
              <div className="roster-import-row">
                <button
                  className="roster-import-btn"
                  onClick={() => {
                    setImportMsg(null);
                    fullRef.current?.click();
                  }}
                >
                  📄 ייבוא מאקסל
                </button>
                {fileInput('full', fullRef)}
                <button
                  className={captureOn ? 'roster-capture-btn on' : 'roster-capture-btn'}
                  /* מסירים מיקוד: אחרת רווח (המקש שמקדם את המשחק) היה מפעיל
                     מחדש את הכפתור הממוקד ומכבה את הקליטה בטעות. */
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onToggleCapture?.(!captureOn);
                  }}
                  disabled={onToggleCapture === undefined}
                  title="כל לחיצה על שלט תוסיף אותו לרשימה"
                >
                  {captureOn ? '⏹ סיום קליטה' : '🎯 קליטת שלטים בלחיצה'}
                </button>
                {canReassign && (
                  <button
                    className="roster-reassign-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      void confirmReassign();
                    }}
                    title="מחזיר לתור את השמות שקיבלו שלט בלחיצה, כדי לשייך מההתחלה"
                  >
                    🔄 שיוך מחדש
                  </button>
                )}
                {onReassignAll !== undefined && namedPlayers > 0 && (
                  <button
                    className="roster-reassign-btn roster-reassign-all-btn"
                    onClick={(e) => {
                      e.currentTarget.blur();
                      void confirmReassignAll();
                    }}
                    title="מחזיר לתור את כל השמות שברשימה, גם עם מספרים שהוקלדו, כדי לשייך אותם לשלטים בלחיצה"
                  >
                    ↩️ כל השמות לתור
                  </button>
                )}
              </div>
              <p className="roster-import-hint">
                אקסל: מספר שלט · שם · קבוצה (אופציונלי). השורה הראשונה היא כותרת ואינה מיובאת — שם
                עמודת הקבוצה הופך לשם הקטגוריה.
              </p>

              {captureOn && (
                <div className="roster-capture-live">
                  🎯 הקליטה פעילה — לחצו על השלטים לפי הסדר. נקלטו {roster.players.length}
                  {waitingRemotes > 0 ? ` · ${waitingRemotes} ממתינים לשם` : ''}
                </div>
              )}
              {clickerSaveLines(saveStatus).map((line, i) => (
                <p
                  key={`${i}-${line.tone}`}
                  className={`roster-save-status roster-save-status--${line.tone}`}
                >
                  {line.text}
                </p>
              ))}

              {(captureOn || roster.pendingNames.length > 0) && (
                <div className="roster-pending">
                  <div className="roster-import-row">
                    <button
                      className="roster-import-btn"
                      onClick={() => {
                        setImportMsg(null);
                        namesRef.current?.click();
                      }}
                    >
                      📄 השלמת שמות מאקסל
                    </button>
                    {fileInput('names', namesRef)}
                    {roster.pendingNames.length > 0 && (
                      <button
                        className="roster-clear-btn"
                        onClick={() => onChange(clearPendingNames(roster))}
                      >
                        ניקוי התור
                      </button>
                    )}
                  </div>
                  <p className="roster-import-hint">
                    אקסל של שם · קבוצה בלבד (בלי מספרי שלטים). השורה הראשונה כותרת. השמות משתבצים
                    לשלטים שכבר נלחצו לפי הסדר, והעודף ממתין ללחיצות הבאות.
                  </p>
                  {queuedFromBuilder > 0 && (
                    <p className="roster-import-hint roster-pending-source">
                      📋 {queuedFromBuilder} מהשמות בתור הגיעו מרשימת המשתתפים במערכת
                    </p>
                  )}
                  <textarea
                    className="roster-names-draft"
                    placeholder={'או הקלדה — שם בכל שורה\nאפשר גם: שם, קבוצה'}
                    value={namesDraft}
                    onChange={(e) => setNamesDraft(e.target.value)}
                  />
                  <button className="roster-names-add" onClick={addTypedNames}>
                    ＋ הוספה לתור
                  </button>
                  {roster.pendingNames.length > 0 && (
                    <ol className="roster-pending-list">
                      {roster.pendingNames.map((p, i) => (
                        <li key={`${p.participantId ?? p.name}-${i}`}>
                          <span>{p.name}</span>
                          {p.group !== '' && <em className="roster-pending-group">{p.group}</em>}
                          <input
                            className="roster-num roster-pending-num"
                            inputMode="numeric"
                            dir="ltr"
                            placeholder="מס׳ שלט"
                            title="הקלדת מספר השלט של השם הזה (במקום ללחוץ על השלט)"
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter') return;
                              const el = e.currentTarget;
                              if (el.value.trim() !== '' && bindPending(i, el.value)) el.value = '';
                            }}
                            onBlur={(e) => {
                              const el = e.currentTarget;
                              if (el.value.trim() !== '' && bindPending(i, el.value)) el.value = '';
                            }}
                          />
                          <button
                            className="roster-del"
                            title="הסרה מהתור"
                            onClick={() => onChange(removePendingName(roster, i))}
                          >
                            🗑
                          </button>
                        </li>
                      ))}
                    </ol>
                  )}
                  {roster.pendingNames.length > 0 && (
                    <p className="roster-import-hint">
                      אפשר גם להקליד ליד שם את מספר השלט שלו, בלי ללחוץ על השלט.
                    </p>
                  )}
                  {bindMsg !== null && (
                    <p className={bindMsg.ok ? 'roster-import-ok' : 'roster-import-err'}>
                      {bindMsg.text}
                    </p>
                  )}
                </div>
              )}

              {importMsg !== null && (
                <p className={importMsg.ok ? 'roster-import-ok' : 'roster-import-err'}>
                  {importMsg.text}
                </p>
              )}
            </div>

            {rowMsg !== null && (
              <p className={rowMsg.ok ? 'roster-import-ok' : 'roster-import-err'}>{rowMsg.text}</p>
            )}
            <ul className="roster-names">
              {roster.players.map((player) => (
                <li
                  key={player.id}
                  className={
                    player.name.trim() === ''
                      ? 'roster-name-row roster-name-row--waiting'
                      : 'roster-name-row'
                  }
                >
                  <button
                    className="roster-del"
                    title="מחיקת שחקן"
                    onClick={() => onChange(removePlayer(roster, player.id))}
                  >
                    🗑
                  </button>
                  <input
                    className="roster-name-input"
                    defaultValue={player.name}
                    key={`${player.id}:${player.name}`}
                    placeholder={player.name.trim() === '' ? 'ממתין לשיוך' : 'שם השחקן'}
                    onBlur={(e) => onChange(upsertPlayer(roster, player.id, e.target.value))}
                  />
                  {player.name.trim() === '' && queuedNameSelect(player.id)}
                  <input
                    className="roster-num"
                    defaultValue={player.id}
                    key={`n:${player.id}`}
                    dir="ltr"
                    title="מספר השלט או הטלפון. אפשר להחליף למספר אחר (למשל שלט חלופי), והניקוד עובר איתו"
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                    onBlur={(e) => void renumber(player.id, e.currentTarget)}
                  />
                  {groupSelects(
                    (categoryId) => groupOf(roster, player.id, categoryId),
                    (categoryId, groupId) =>
                      onChange(setPlayerGroup(roster, player.id, categoryId, groupId)),
                  )}
                  {onAdjustPlayer && (
                    <ScoreAdjuster
                      value={scores?.[player.id] ?? 0}
                      label="ניקוד"
                      onAdjust={(d) => onAdjustPlayer(player.id, d)}
                    />
                  )}
                </li>
              ))}
              {/*
                משתתפים שצברו ניקוד אך אינם ברשימת השמות — מי שלחץ על שלט בלי
                שקלטו אותו לרשימה. בלי השורות האלה אי אפשר היה לתקן להם ניקוד,
                אף שהם משתתפים לכל דבר ומופיעים בטבלת המובילים.
              */}
              {onAdjustPlayer &&
                Object.keys(scores ?? {})
                  .filter((id) => !roster.players.some((p) => p.id === id))
                  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
                  .map((id) => (
                    <li key={`x:${id}`} className="roster-name-row roster-name-row--unnamed">
                      <span className="roster-unnamed">ללא שם</span>
                      {queuedNameSelect(id)}
                      <input
                        className="roster-num"
                        defaultValue={id}
                        key={`n:${id}`}
                        dir="ltr"
                        title="מספר השלט או הטלפון. אפשר להחליף למספר אחר, והניקוד עובר איתו"
                        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                        onBlur={(e) => void renumber(id, e.currentTarget)}
                      />
                      <ScoreAdjuster
                        value={scores?.[id] ?? 0}
                        label="ניקוד"
                        onAdjust={(d) => onAdjustPlayer(id, d)}
                      />
                    </li>
                  ))}
              {roster.players.length === 0 && Object.keys(scores ?? {}).length === 0 && (
                <li className="roster-empty">אין שחקנים עדיין — הוסיפו מספר ושם למטה</li>
              )}
            </ul>

            <div className="roster-add roster-add--sticky">
              <input
                className="roster-num"
                placeholder="מספר"
                value={newNum}
                onChange={(e) => setNewNum(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addPlayer()}
              />
              <input
                placeholder="שם חדש"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addPlayer()}
              />
              {groupSelects(
                (categoryId) => newPlayerGroups[categoryId] ?? '',
                (categoryId, groupId) =>
                  setNewPlayerGroups((m) => ({ ...m, [categoryId]: groupId })),
              )}
              <button className="roster-add-btn" onClick={addPlayer} title="הוספת שם">
                ＋
              </button>
            </div>
          </div>
        )}

        {tab === 'groups' && (
          <div className="roster-scroll">
            <h3 className="roster-heading">עריכת קבוצות</h3>
            <div className="roster-add">
              <input
                placeholder="שם קטגוריה חדשה (עיר, משקפיים…)"
                value={newCat}
                onChange={(e) => setNewCat(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && addCat()}
              />
              <button className="roster-add-btn" onClick={addCat} title="רישום קטגוריה חדשה">
                ＋
              </button>
            </div>

            {roster.categories.length === 0 && (
              <p className="roster-empty">אין קטגוריות — הוסיפו קטגוריה, ובתוכה קבוצות</p>
            )}

            {roster.categories.map((c) => {
              const counts = groupCounts(roster, c.id);
              return (
                <section key={c.id} className="roster-category">
                  <header className="roster-category-head">
                    <div className="roster-cat-row">
                      <input
                        className="roster-cat-name"
                        defaultValue={c.name}
                        title={c.name}
                        placeholder="שם הקטגוריה"
                        onBlur={(e) => onChange(renameCategory(roster, c.id, e.target.value))}
                      />
                      <button
                        className="roster-del"
                        title="מחיקת קטגוריה"
                        onClick={() => onChange(removeCategory(roster, c.id))}
                      >
                        🗑
                      </button>
                    </div>
                    <p className="roster-cat-count">
                      {countText(c.groups.length, 'קבוצה אחת', 'קבוצות')} ·{' '}
                      {countText(categoryMemberTotal(roster, c.id), 'משתתף אחד', 'משתתפים')} בקבוצות
                    </p>
                  </header>
                  <ul className="roster-groups">
                    {c.groups.map((g, i) => (
                      <li key={g.id} className="roster-group-row">
                        <div className="roster-group-main">
                          <span
                            className="roster-group-num"
                            title="המספר שמקישים כדי להצטרף לקבוצה"
                          >
                            {i + 1}
                          </span>
                          <input
                            defaultValue={g.name}
                            title={g.name}
                            placeholder="שם הקבוצה"
                            onBlur={(e) =>
                              onChange(renameGroup(roster, c.id, g.id, e.target.value))
                            }
                          />
                          <span className="roster-group-count" title="כמה משתתפים בקבוצה">
                            {countText(counts[g.id] ?? 0, 'משתתף אחד', 'משתתפים')}
                          </span>
                          <button
                            className="roster-del"
                            title="מחיקת קבוצה"
                            onClick={() => onChange(removeGroup(roster, c.id, g.id))}
                          >
                            🗑
                          </button>
                        </div>
                        {onAdjustGroup && (
                          <ScoreAdjuster
                            value={groupBonusOf(groupBonus, g.id)}
                            label="בונוס לקבוצה"
                            onAdjust={(d) => onAdjustGroup(g.id, d)}
                          />
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="roster-add roster-add--group">
                    <input
                      placeholder="רישום קבוצה חדשה"
                      value={newGroup[c.id] ?? ''}
                      onChange={(e) => setNewGroup((m) => ({ ...m, [c.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key !== 'Enter') return;
                        const name = (newGroup[c.id] ?? '').trim();
                        if (name === '') return;
                        onChange(addGroup(roster, c.id, name));
                        setNewGroup((m) => ({ ...m, [c.id]: '' }));
                      }}
                    />
                    <button
                      className="roster-add-btn"
                      onClick={() => {
                        const name = (newGroup[c.id] ?? '').trim();
                        if (name === '') return;
                        onChange(addGroup(roster, c.id, name));
                        setNewGroup((m) => ({ ...m, [c.id]: '' }));
                      }}
                    >
                      ＋
                    </button>
                  </div>
                  <div className="roster-cat-actions">
                    <button
                      className="roster-connect-btn"
                      disabled={c.groups.length === 0}
                      onClick={() => onOpenConnect(c.id)}
                    >
                      📲 מסך התחברות
                    </button>
                    <button
                      className="roster-reset-btn"
                      onClick={() => onChange(resetCategoryMemberships(roster, c.id))}
                    >
                      ♻ איפוס מחוברים
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
