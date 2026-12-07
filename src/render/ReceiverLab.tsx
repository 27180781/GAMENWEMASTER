/**
 * מסך «בדיקת ריסיברים» — בדיקה של רכיב הקליטה החדש (ספריית היצרן librf21x, בלי
 * החלון של RF317SocketForm). כמה ריסיברים במקביל, לכל אחד סוג וטווח משלו, יומן חי
 * של כל לחיצה (מאיזה ריסיבר, מתי, הבתים הגולמיים), זיהוי לחיצה כפולה בין
 * ריסיברים, וכלי הריסיבר: SN, מתן מספר לשלט, ערוץ, עוצמה, שם, כיבוי שלטים.
 *
 * המסך הוא כלי בדיקה למחשבים שהמנהל אישר (App.tsx). המשחק עצמו עדיין קולט דרך
 * RF317SocketForm, שנעצרת בזמן שהמסך פתוח וחוזרת כשהוא נסגר.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { askConfirm } from './ConfirmDialog.tsx';
import {
  CONTROL,
  DEVICE_TYPES,
  QT_CONTROL,
  QUIZ_TYPES,
  READ_REPLY_MTYPE,
  createDuplicateTracker,
  describeMessage,
  describeRx,
  isValidSn,
  matchReconnect,
  nameCode,
  outOfRange,
  overlappingRanges,
  receiverLab,
  sharedSerials,
  type LabDevice,
  type LabEvent,
  type LabReply,
  type ReconnectMode,
  type RfGameConfig,
} from '../app/receiverLab.ts';

type SlotStatus = 'closed' | 'opening' | 'open' | 'lost';

interface Slot {
  id: string;
  type: number;
  min: number;
  max: number;
  mode: ReconnectMode;
  quiz: number;
  /** 317 בלבד: הפתיחה מדלגת על הבדיקה של 303S/305V. כבוי = הפתיחה כמו קודם. */
  skip305: boolean;
  /** הריסיבר שנבחר / שהיה פתוח (נתיב USB). */
  path: string | null;
  /** ה-SN של הריסיבר (שהשלטים מקושרים אליו), כפי שנקרא ממנו. */
  sn: string | null;
  status: SlotStatus;
  note: string | null;
  /** תשובות לקריאות (ערוץ, עוצמה, שם, גרסה). */
  info: Record<string, string>;
  presses: number;
  dupes: number;
  bad: number;
  out: number;
}

interface LogRow {
  id: number;
  at: number;
  rid: string;
  kind: string;
  text: string;
  raw: string;
  stamp: number;
  flags: string[];
}

const MODE_TEXT: Record<ReconnectMode, string> = {
  auto: 'אוטומטי (כניסה ← SN ← ניחוש)',
  sn: 'לפי SN בלבד',
  port: 'לפי כניסת USB בלבד',
};
const POLL_MS = 2000;
const MAX_LOG = 400;

let slotCounter = 0;
/** ברירת המחדל: טווח 1–650 (בקשת נסים 11-28). */
function newSlot(min = 1, max = 650): Slot {
  slotCounter += 1;
  return {
    id: `r${slotCounter}`,
    type: 3,
    min,
    max,
    mode: 'auto',
    quiz: 2,
    skip305: false,
    path: null,
    sn: null,
    status: 'closed',
    note: null,
    info: {},
    presses: 0,
    dupes: 0,
    bad: 0,
    out: 0,
  };
}

function quizCmd(slot: Slot) {
  // Single: עד 10 אפשרויות (כל הכפתורים). מצב 209: 100 שאלות.
  return slot.quiz === 13
    ? { cmd: 'start', rid: slot.id, quiz: 13, p1: -1, p2: 100, newQuiz: 1 }
    : { cmd: 'start', rid: slot.id, quiz: slot.quiz, p1: 10, p2: -1, newQuiz: 1 };
}

function shortPath(path: string): string {
  // נתיב HID של Windows ארוך מאוד; החלק שמבדיל בין כניסות הוא באמצע.
  const m = /#([^#]*&[^#]*)#/.exec(path);
  return m?.[1] ?? (path.length > 40 ? `…${path.slice(-40)}` : path);
}

export function ReceiverLab({ onClose }: { onClose: () => void }) {
  const [helper, setHelper] = useState<{
    running: boolean;
    version: string | null;
    error: string | null;
  }>({
    running: false,
    version: null,
    error: null,
  });
  const [paused, setPaused] = useState(false);
  const [devices, setDevices] = useState<LabDevice[]>([]);
  const [snByPath, setSnByPath] = useState<Record<string, string | null>>({});
  const [slots, setSlots] = useState<Slot[]>(() => [newSlot()]);
  /** «הרכיב החדש במשחק» במחשב הזה (null = עוד לא נקרא / לא נתמך). */
  const [gameMode, setGameMode] = useState<RfGameConfig | null>(null);
  const [gameModeNote, setGameModeNote] = useState<string | null>(null);
  useEffect(() => {
    void receiverLab.getGameMode().then(setGameMode);
  }, []);
  const [log, setLog] = useState<LogRow[]>([]);
  const [keypadCount, setKeypadCount] = useState<Record<string, number>>({});
  const [activate, setActivate] = useState<{
    slotId: string;
    next: number;
    active: boolean;
  } | null>(null);
  const [snInput, setSnInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [channelInput, setChannelInput] = useState('1');
  const [toolSlot, setToolSlot] = useState<string | null>(null);

  const slotsRef = useRef(slots);
  slotsRef.current = slots;
  const snRef = useRef(snByPath);
  snRef.current = snByPath;
  const activateRef = useRef(activate);
  activateRef.current = activate;
  const keypadsRef = useRef(new Map<string, Set<number>>());
  const dupRef = useRef(createDuplicateTracker());
  /** פקודת קריאה שמחכה לתשובה מהריסיבר, לכל חריץ. */
  const awaitRef = useRef(new Map<string, { mtype: number; label: string; timer: ReturnType<typeof setTimeout> }>());
  const logId = useRef(0);
  const pollBusy = useRef(false);
  const snReading = useRef(new Set<string>());

  const addLog = useCallback((row: Omit<LogRow, 'id' | 'at'>) => {
    logId.current += 1;
    const full = { ...row, id: logId.current, at: Date.now() };
    setLog((prev) => [full, ...prev].slice(0, MAX_LOG));
  }, []);

  const patchSlot = useCallback(
    (id: string, patch: Partial<Slot> | ((s: Slot) => Partial<Slot>)) => {
      setSlots((prev) =>
        prev.map((s) =>
          s.id === id ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s,
        ),
      );
    },
    [],
  );

  const send = useCallback(
    async (cmd: Record<string, unknown>, label?: string): Promise<LabReply> => {
      const reply = await receiverLab.send(cmd);
      if (!reply.ok && label) {
        addLog({
          rid: String(cmd.rid ?? ''),
          kind: 'error',
          text: `${label} נכשל: ${reply.error ?? 'אין תשובה'}`,
          // בקריאת SN שנכשלה: מה שהריסיבר החזיר בפועל (לאבחון).
          raw: typeof reply.raw === 'string' ? reply.raw : '',
          stamp: 0,
          flags: [],
        });
      }
      return reply;
    },
    [addLog],
  );

  /** קורא SN של ריסיבר שאינו פתוח (לפי נתיב). */
  const readSnByPath = useCallback(
    async (path: string, type = 3) => {
      if (snReading.current.has(path)) return;
      snReading.current.add(path);
      const r = await send({ cmd: 'readSn', path, type });
      snReading.current.delete(path);
      setSnByPath((prev) => ({ ...prev, [path]: r.ok && typeof r.sn === 'string' ? r.sn : null }));
      return r.ok && typeof r.sn === 'string' ? r.sn : null;
    },
    [send],
  );

  const refresh = useCallback(async (): Promise<LabDevice[]> => {
    const r = await send({ cmd: 'list' });
    const list = r.ok && Array.isArray(r.devices) ? (r.devices as LabDevice[]) : [];
    setDevices(list);
    // ריסיבר שנעלם — שוכחים את ה-SN שנקרא לנתיב שלו.
    setSnByPath((prev) => {
      const next: Record<string, string | null> = {};
      for (const d of list) if (d.path in prev) next[d.path] = prev[d.path] ?? null;
      return next;
    });
    return list;
  }, [send]);

  const openSlot = useCallback(
    async (slot: Slot, path: string, via?: 'port' | 'sn' | 'guess') => {
      patchSlot(slot.id, { status: 'opening', path, note: null });
      const r = await send(
        {
          cmd: 'open',
          rid: slot.id,
          path,
          type: slot.type,
          min: slot.min,
          max: slot.max,
          skip305: slot.type === 3 && slot.skip305 ? 1 : 0,
        },
        'פתיחת הריסיבר',
      );
      if (!r.ok) {
        patchSlot(slot.id, {
          status: slot.status === 'lost' ? 'lost' : 'closed',
          note: `הפתיחה נכשלה: ${r.error ?? ''}`,
        });
        return false;
      }
      let sn = snRef.current[path] ?? null;
      let snRaw = '';
      // קוראים SN אוטומטית רק בריסיבר שעוד לא ניסו לקרוא ממנו. ריסיבר שלא ענה (317)
      // לא מעכב שוב כל פתיחה בשנייה; הכפתור «קריאה» בשורת ה-SN קורא תמיד.
      if (sn === null && !(path in snRef.current)) {
        const s = await send({ cmd: 'readSn', rid: slot.id });
        sn = s.ok && typeof s.sn === 'string' ? s.sn : null;
        if (sn === null && typeof s.raw === 'string') snRaw = `SN: ${s.raw}`;
        setSnByPath((prev) => ({ ...prev, [path]: sn }));
      }
      const started = await send(quizCmd(slot), 'התחלת קליטה');
      const shared = sharedSerials([...slotsRef.current.filter((x) => x.id !== slot.id), { sn }]);
      let note: string | null = `נפתח תוך ${String(r.ms ?? '?')} מ"ש`;
      if (via === 'port') note = 'חזר לבד — אותה כניסת USB';
      if (via === 'sn') note = 'חזר לבד — לפי ה-SN (בכניסה אחרת)';
      if (via === 'guess') note = '⚠️ חזר לבד בניחוש — ריסיבר אחד נותק ואחד חובר, ה-SN לא אומת';
      if (sn !== null && shared.has(sn)) note += ' · ⚠️ יש עוד ריסיבר עם אותו SN';
      if (!started.ok) note += ' · הקליטה לא התחילה';
      patchSlot(slot.id, { status: 'open', path, sn, note });
      addLog({
        rid: slot.id,
        kind: 'info',
        text: `נפתח${via ? ` (חזרה: ${via})` : ''} · SN ${sn ?? 'לא נקרא'} · טווח ${slot.min}–${slot.max}`,
        raw: snRaw,
        stamp: 0,
        flags: [],
      });
      return true;
    },
    [addLog, patchSlot, send],
  );

  const closeSlot = useCallback(
    async (slot: Slot) => {
      if (slot.status === 'open') await send({ cmd: 'close', rid: slot.id });
      patchSlot(slot.id, { status: 'closed', note: null });
      if (activateRef.current?.slotId === slot.id) setActivate(null);
    },
    [patchSlot, send],
  );

  // הפעלת הרכיב בפתיחה, וסגירתו ביציאה.
  useEffect(() => {
    let alive = true;
    const offState = receiverLab.onState((s) => {
      setHelper({ running: s.running, version: s.version ?? null, error: s.error ?? null });
      if (!s.running)
        setSlots((prev) =>
          prev.map((x) =>
            x.status === 'open' || x.status === 'opening'
              ? { ...x, status: 'closed', note: 'רכיב הקליטה נסגר' }
              : x,
          ),
        );
    });
    void receiverLab.start().then((r) => {
      if (!alive) return;
      setPaused(r.paused);
      setHelper({
        running: r.ok,
        version: r.version,
        error: r.ok ? null : (r.error ?? 'רכיב הקליטה לא עלה'),
      });
      if (r.ok) void refresh();
    });
    return () => {
      alive = false;
      offState();
      void receiverLab.stop();
    };
  }, [refresh]);

  // אירועים: לחיצות, תשובות, ריסיבר שנותק.
  useEffect(() => {
    return receiverLab.onEvent((ev: LabEvent) => {
      if (ev.ev === 'gone') {
        const slot = slotsRef.current.find((s) => s.id === ev.rid);
        if (slot) patchSlot(slot.id, { status: 'lost', note: 'הריסיבר נותק — מחכה שיחזור' });
        addLog({
          rid: ev.rid,
          kind: 'error',
          text:
            typeof ev.seen === 'number'
              ? `הריסיבר נותק מה-USB (בסריקה נראו ${ev.seen} התקנים)`
              : 'הריסיבר נותק מה-USB',
          raw: '',
          stamp: 0,
          flags: [],
        });
        return;
      }
      const waiting = awaitRef.current.get(ev.rid);
      if (ev.ev === 'rx') {
        // כל דבר שהריסיבר שלח אחרי פקודת קריאה נחשב תשובה, גם אם לא זוהתה.
        if (waiting) {
          clearTimeout(waiting.timer);
          awaitRef.current.delete(ev.rid);
        }
        addLog({ rid: ev.rid, kind: 'info', text: describeRx(ev.why), raw: ev.raw, stamp: 0, flags: [] });
        return;
      }
      if (ev.ev !== 'msg') return;
      if (waiting && waiting.mtype === ev.mtype) {
        clearTimeout(waiting.timer);
        awaitRef.current.delete(ev.rid);
      }
      const slot = slotsRef.current.find((s) => s.id === ev.rid);
      const d = describeMessage(ev);
      const flags: string[] = [];
      if (d.kind === 'press') {
        if (ev.bad) flags.push('מספר בלתי-אפשרי');
        if (slot && !ev.bad && outOfRange(ev.keypad, slot.min, slot.max)) flags.push('מחוץ לטווח');
        const dup = dupRef.current.check(ev);
        if (dup.of) flags.push(dup.crossReceiver ? `כפול (גם ב-${dup.of.rid})` : 'כפול');
        if (slot) {
          const set = keypadsRef.current.get(slot.id) ?? new Set<number>();
          if (!ev.bad) set.add(ev.keypad);
          keypadsRef.current.set(slot.id, set);
          setKeypadCount((prev) => ({ ...prev, [slot.id]: set.size }));
          patchSlot(slot.id, (s) => ({
            presses: s.presses + (ev.bad ? 0 : 1),
            dupes: s.dupes + (dup.of ? 1 : 0),
            bad: s.bad + (ev.bad ? 1 : 0),
            out: s.out + (flags.includes('מחוץ לטווח') ? 1 : 0),
          }));
        }
      }
      if (slot && ev.mtype >= 5 && ev.mtype <= 9) {
        const key =
          { 5: 'sn', 6: 'version', 7: 'name', 8: 'channel', 9: 'power' }[ev.mtype] ?? 'other';
        patchSlot(slot.id, (s) => ({
          info: { ...s.info, [key]: d.text },
          ...(ev.mtype === 5 ? { sn: ev.data } : {}),
        }));
      }
      if (d.kind === 'battery' && slot)
        patchSlot(slot.id, (s) => ({ info: { ...s.info, [`bat${ev.keypad}`]: ev.data } }));
      // מתן מספרים ברצף: כל הצלחה עוברת לשלט הבא.
      const act = activateRef.current;
      if (ev.mtype === 3 && act !== null && act.slotId === ev.rid) {
        if (ev.data === 'Success') {
          const next = act.next + 1;
          setActivate({ ...act, next });
          if (act.active) void send({ cmd: 'setId', rid: act.slotId, keypad: next }, 'מתן מספר');
          d.text = `שלט קיבל את המספר ${act.next}`;
        } else if (act.active) {
          void send({ cmd: 'setId', rid: act.slotId, keypad: act.next }, 'מתן מספר');
        }
      }
      addLog({ rid: ev.rid, kind: d.kind, text: d.text, raw: ev.raw, stamp: ev.stamp, flags });
    });
  }, [addLog, patchSlot, send]);

  // סריקת USB קבועה: SN לריסיברים חדשים, וחזרה של חריצים שאבדו.
  useEffect(() => {
    if (!helper.running) return undefined;
    const timer = setInterval(() => {
      if (pollBusy.current) return;
      pollBusy.current = true;
      void (async () => {
        try {
          const list = await refresh();
          const free = list.filter((d) => d.receiver && d.rid === undefined);
          for (const d of free) if (!(d.path in snRef.current)) await readSnByPath(d.path);
          const lost = slotsRef.current.filter((s) => s.status === 'lost' && s.path !== null);
          if (lost.length === 0 || free.length === 0) return;
          const matches = matchReconnect(
            lost.map((s) => ({ id: s.id, path: s.path!, sn: s.sn, mode: s.mode })),
            free.map((d) => ({ path: d.path, sn: snRef.current[d.path] ?? null })),
          );
          for (const m of matches) {
            const slot = slotsRef.current.find((s) => s.id === m.slotId);
            if (slot) await openSlot(slot, m.path, m.via);
          }
        } finally {
          pollBusy.current = false;
        }
      })();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [helper.running, openSlot, readSnByPath, refresh]);

  /**
   * auto = חיבור אוטומטי לכל ריסיבר שמחובר (סוג 219/317, טווח 1–650), בלי שום הכנה.
   * open = הגדרה מתקדמת: הריסיברים שפתוחים עכשיו, עם הסוג, הטווח, הכניסה וה-SN.
   * off = כבוי, המשחק חוזר ל-RF317SocketForm (ההגדרה המתקדמת נשמרת בצד).
   */
  /** «התחבר לרסיברים מרובים»: דולק = כל הרסיברים שמחוברים נפתחים יחד; כבוי = רסיבר אחד. */
  const saveMulti = async (multi: boolean) => {
    if (!gameMode) return;
    const r = await receiverLab.setGameMode({ ...gameMode, multi });
    if (!r.ok || !r.config) {
      setGameModeNote(`השמירה נכשלה: ${r.error ?? ''}`);
      return;
    }
    setGameMode(r.config);
    setGameModeNote(
      multi
        ? 'נשמר. במשחק התוכנה תתחבר לבד לכל הרסיברים שמחוברים למחשב ותפעיל את כולם יחד.'
        : 'נשמר. במשחק התוכנה תתחבר לרסיבר אחד בלבד.',
    );
  };

  const saveGameMode = async (mode: 'auto' | 'open' | 'off') => {
    const open = slotsRef.current.filter((s) => s.status === 'open');
    if (mode === 'open' && open.length === 0) {
      setGameModeNote('קודם פתח את הריסיברים עם הטווחים הרצויים, ואז שמור.');
      return;
    }
    const multi = gameMode?.multi !== false;
    const cfg: RfGameConfig =
      mode === 'open'
        ? {
            enabled: true,
            multi,
            slots: open.map((s) => ({
              type: s.type,
              min: s.min,
              max: s.max,
              path: s.path,
              sn: s.sn,
              ...(s.type === 3 && s.skip305 ? { skip305: true } : {}),
            })),
          }
        : mode === 'auto'
          ? { enabled: true, multi, slots: [] }
          : { enabled: false, multi, slots: gameMode?.slots ?? [] };
    const r = await receiverLab.setGameMode(cfg);
    if (!r.ok || !r.config) {
      setGameModeNote(`השמירה נכשלה: ${r.error ?? ''}`);
      return;
    }
    setGameMode(r.config);
    setGameModeNote(
      mode === 'open'
        ? `נשמר. ${open.length === 1 ? 'הריסיבר הזה ייקלט' : `${open.length} הריסיברים האלה ייקלטו`} במשחק דרך הרכיב החדש.`
        : mode === 'auto'
          ? 'נשמר. במשחק הרכיב החדש יתחבר לבד לכל ריסיבר שמחובר למחשב, בטווח 1–650.'
          : 'כבוי. המשחק חוזר לקלוט דרך RF317SocketForm.',
    );
  };

  const tool = slots.find((s) => s.id === toolSlot && s.status === 'open') ?? null;
  const openSlots = slots.filter((s) => s.status === 'open');
  const shared = sharedSerials(openSlots);
  const overlaps = overlappingRanges(openSlots);
  const receivers = devices.filter((d) => d.receiver);
  const others = devices.filter((d) => !d.receiver);

  const runDirect = async (slot: Slot, code: number[], label: string) => {
    const r = await send({ cmd: 'direct', rid: slot.id, quiz: QT_CONTROL, code }, label);
    if (!r.ok) return;
    const mtype = code.length === 1 && code[0] !== undefined ? READ_REPLY_MTYPE[code[0]] : undefined;
    const log = (kind: string, text: string) =>
      addLog({ rid: slot.id, kind, text, raw: '', stamp: 0, flags: [] });
    if (mtype === undefined) {
      log('info', `${label}: הפקודה נשלחה לריסיבר.`);
      return;
    }
    log('info', `${label}: הבקשה נשלחה. התשובה תופיע כאן כשהריסיבר יענה.`);
    const prev = awaitRef.current.get(slot.id);
    if (prev) clearTimeout(prev.timer);
    const timer = setTimeout(() => {
      if (awaitRef.current.get(slot.id)?.timer !== timer) return;
      awaitRef.current.delete(slot.id);
      log('error', `${label}: לא הגיעה תשובה מהריסיבר תוך 3 שניות. כנראה הדגם הזה לא עונה על הפקודה.`);
    }, 3000);
    awaitRef.current.set(slot.id, { mtype, label, timer });
  };
  const direct = (slot: Slot, code: number[], label: string) => void runDirect(slot, code, label);

  const writeSn = async (slot: Slot) => {
    if (!isValidSn(snInput)) return;
    const ok = await askConfirm(
      `לכתוב לריסיבר ${slot.id} את ה-SN ${snInput}?\n\nהשלטים מקושרים ל-SN. שלטים שקושרו ל-SN הקודם (${slot.sn ?? 'לא ידוע'}) לא ייקלטו בריסיבר הזה עד שיקושרו מחדש, ושלטים שקושרו ל-${snInput} ייקלטו בו.`,
      { title: 'שינוי SN של ריסיבר', confirmLabel: 'לכתוב', danger: true },
    );
    if (!ok) return;
    const r = await send({ cmd: 'writeSn', rid: slot.id, sn: snInput }, 'כתיבת SN');
    if (r.ok) {
      patchSlot(slot.id, { sn: snInput });
      addLog({
        rid: slot.id,
        kind: 'info',
        text: `ה-SN נכתב: ${snInput}`,
        raw: '',
        stamp: 0,
        flags: [],
      });
    }
  };

  const resetSn = async (slot: Slot) => {
    const ok = await askConfirm(
      `לאפס את ה-SN של ריסיבר ${slot.id} לברירת המחדל של היצרן?\n\nשלטים שקושרו ל-SN הנוכחי (${slot.sn ?? 'לא ידוע'}) לא ייקלטו בו עד שיקושרו מחדש.`,
      { title: 'איפוס SN', confirmLabel: 'לאפס', danger: true },
    );
    if (!ok) return;
    const r = await send({ cmd: 'resetSn', rid: slot.id }, 'איפוס SN');
    if (r.ok) {
      const s = await send({ cmd: 'readSn', rid: slot.id });
      const sn = s.ok && typeof s.sn === 'string' ? s.sn : null;
      patchSlot(slot.id, { sn });
      addLog({
        rid: slot.id,
        kind: 'info',
        text: `ה-SN אופס${sn ? `: ${sn}` : ''}`,
        raw: '',
        stamp: 0,
        flags: [],
      });
    }
  };

  const readSnOpen = async (slot: Slot) => {
    const r = await send({ cmd: 'readSn', rid: slot.id }, 'קריאת SN');
    if (r.ok && typeof r.sn === 'string') {
      patchSlot(slot.id, { sn: r.sn as string });
      addLog({
        rid: slot.id,
        kind: 'info',
        text: `SN: ${String(r.sn)}`,
        raw: '',
        stamp: 0,
        flags: [],
      });
    }
  };

  const startActivation = async (slot: Slot, from: number) => {
    setActivate({ slotId: slot.id, next: from, active: true });
    addLog({
      rid: slot.id,
      kind: 'info',
      text: `מתן מספרים: לחצו על שלט אחרי שלט. הבא יקבל ${from}`,
      raw: '',
      stamp: 0,
      flags: [],
    });
    await send({ cmd: 'setId', rid: slot.id, keypad: from }, 'מתן מספר');
  };
  const stopActivation = async () => {
    const act = activateRef.current;
    setActivate(null);
    const slot = act ? slotsRef.current.find((s) => s.id === act.slotId) : undefined;
    if (slot && slot.status === 'open') await send(quizCmd(slot), 'חזרה לקליטה');
  };

  return (
    <div className="screen settings-screen guide-screen rlab" dir="rtl">
      <header className="guide-bar">
        <h1 className="guide-title">🔧 בדיקת ריסיברים</h1>
        <span className="rlab-sub">
          {helper.running
            ? `רכיב קליטה ${helper.version ?? ''}`
            : helper.error
              ? `⚠️ ${helper.error}`
              : 'מפעיל…'}
          {paused && ' · תוכנת הקליטה הרגילה עצורה עד שהמסך ייסגר'}
        </span>
        <span className="guide-spacer" />
        <button type="button" className="guide-close" onClick={onClose}>
          סגירה
        </button>
      </header>

      <div className="rlab-body">
        <section className="rlab-col">
          <h2>ריסיברים מחוברים</h2>
          <button
            type="button"
            className="rlab-btn"
            onClick={() => void refresh()}
            disabled={!helper.running}
          >
            🔄 רענון
          </button>
          {receivers.length === 0 && (
            <p className="rlab-muted">לא נמצא ריסיבר. חברו ריסיבר ל-USB.</p>
          )}
          <ul className="rlab-devices">
            {receivers.map((d) => (
              <li key={d.path} className={d.rid ? 'rlab-dev rlab-dev--open' : 'rlab-dev'}>
                <b>{d.product || 'ריסיבר'}</b> <span dir="ltr">{d.usb}</span>
                <div>
                  SN: <b dir="ltr">{snByPath[d.path] ?? (d.path in snByPath ? 'לא נקרא' : '…')}</b>
                  {d.rid && <> · פתוח בתור {d.rid}</>}
                </div>
                <div className="rlab-muted" dir="ltr" title={d.path}>
                  USB {shortPath(d.path)}
                  {d.serial ? ` · chip ${d.serial}` : ''}
                </div>
                {!d.rid && (
                  <button
                    type="button"
                    className="rlab-link"
                    onClick={() => void readSnByPath(d.path)}
                  >
                    קריאת SN שוב
                  </button>
                )}
              </li>
            ))}
          </ul>
          {others.length > 0 && (
            <p className="rlab-muted">
              עוד {others.length} מכשירי USB של אותו יצרן שאינם ריסיבר (
              {others.map((o) => o.product || o.usb).join(', ')})
            </p>
          )}
        </section>

        <section className="rlab-col rlab-col--wide">
          <h2>חריצי קליטה</h2>
          <p className="rlab-muted">
            לכל ריסיבר טווח משלו. טווח קטן קולט מהר יותר. ריסיברים עם אותו SN קולטים את אותם שלטים,
            ולכן כדאי לתת להם טווחים שלא חופפים.
          </p>
          {shared.size > 0 && (
            <p className="rlab-warn">
              ⚠️ כמה ריסיברים עם אותו SN ({[...shared].join(', ')}). הם מתחלפים זה בזה, והטווח שייך
              לחריץ. מומלץ לא להחליף כניסות USB באמצע משחק.
            </p>
          )}
          {overlaps.map(([a, b]) => (
            <p key={`${a}-${b}`} className="rlab-warn">
              ⚠️ {a} ו-{b} עם אותו SN וטווחים חופפים — אותה לחיצה תיקלט פעמיים.
            </p>
          ))}
          {slots.map((slot) => {
            const busy = slot.status === 'open' || slot.status === 'opening';
            const choices = receivers.filter((d) => !d.rid || d.rid === slot.id);
            return (
              <div key={slot.id} className={`rlab-slot rlab-slot--${slot.status}`}>
                <div className="rlab-row">
                  <b>{slot.id}</b>
                  <select
                    value={slot.path ?? ''}
                    disabled={busy}
                    onChange={(e) =>
                      patchSlot(slot.id, {
                        path: e.target.value || null,
                        sn: snByPath[e.target.value] ?? null,
                      })
                    }
                  >
                    <option value="">בחירת ריסיבר…</option>
                    {choices.map((d) => (
                      <option key={d.path} value={d.path}>
                        SN {snByPath[d.path] ?? '?'} · {shortPath(d.path)}
                      </option>
                    ))}
                    {slot.path !== null && !choices.some((d) => d.path === slot.path) && (
                      <option value={slot.path}>(מנותק) {shortPath(slot.path)}</option>
                    )}
                  </select>
                  <select
                    value={slot.type}
                    disabled={busy}
                    onChange={(e) => patchSlot(slot.id, { type: Number(e.target.value) })}
                  >
                    {DEVICE_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                {slot.type === 3 && (
                  <label className="rlab-row">
                    <input
                      type="checkbox"
                      checked={slot.skip305}
                      disabled={busy}
                      onChange={(e) => patchSlot(slot.id, { skip305: e.target.checked })}
                    />{' '}
                    317 בלבד: פתיחה מהירה (בלי בדיקת 303S / 305V)
                  </label>
                )}
                <div className="rlab-row">
                  <label>
                    טווח{' '}
                    <input
                      type="number"
                      min={1}
                      max={9999}
                      value={slot.min}
                      disabled={busy}
                      onChange={(e) => patchSlot(slot.id, { min: Number(e.target.value) })}
                    />
                  </label>
                  <label>
                    עד{' '}
                    <input
                      type="number"
                      min={1}
                      max={9999}
                      value={slot.max}
                      disabled={busy}
                      onChange={(e) => patchSlot(slot.id, { max: Number(e.target.value) })}
                    />
                  </label>
                  <select
                    value={slot.quiz}
                    disabled={busy}
                    onChange={(e) => patchSlot(slot.id, { quiz: Number(e.target.value) })}
                  >
                    {QUIZ_TYPES.map((q) => (
                      <option key={q.value} value={q.value}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={slot.mode}
                    onChange={(e) => patchSlot(slot.id, { mode: e.target.value as ReconnectMode })}
                    title="איך החריץ חוזר אחרי ניתוק"
                  >
                    {(Object.keys(MODE_TEXT) as ReconnectMode[]).map((m) => (
                      <option key={m} value={m}>
                        חזרה: {MODE_TEXT[m]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="rlab-row">
                  {slot.status === 'closed' && (
                    <button
                      type="button"
                      className="rlab-btn rlab-btn--go"
                      disabled={
                        !helper.running ||
                        slot.path === null ||
                        slot.min < 1 ||
                        slot.max < slot.min ||
                        slot.max > 9999
                      }
                      onClick={() => void openSlot(slot, slot.path!)}
                    >
                      ▶ פתיחה וקליטה
                    </button>
                  )}
                  {slot.status === 'opening' && <span>פותח…</span>}
                  {(slot.status === 'open' || slot.status === 'lost') && (
                    <button type="button" className="rlab-btn" onClick={() => void closeSlot(slot)}>
                      ■ סגירה
                    </button>
                  )}
                  {slot.status === 'open' && (
                    <>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => void send(quizCmd(slot), 'התחלת קליטה')}
                      >
                        שאלה חדשה
                      </button>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => setToolSlot(toolSlot === slot.id ? null : slot.id)}
                      >
                        🛠 כלים
                      </button>
                    </>
                  )}
                  {slot.status === 'closed' && slots.length > 1 && (
                    <button
                      type="button"
                      className="rlab-link"
                      onClick={() => setSlots((p) => p.filter((s) => s.id !== slot.id))}
                    >
                      הסרת החריץ
                    </button>
                  )}
                </div>
                <div className="rlab-stats">
                  SN {slot.sn ?? '—'} · לחיצות {slot.presses} · שלטים שונים{' '}
                  {keypadCount[slot.id] ?? 0} · כפולות {slot.dupes}
                  {slot.out > 0 && ` · מחוץ לטווח ${slot.out}`}
                  {slot.bad > 0 && ` · מספר בלתי-אפשרי ${slot.bad}`}
                </div>
                {Object.entries(slot.info)
                  .filter(([k]) => !k.startsWith('bat'))
                  .map(([k, v]) => (
                    <div key={k} className="rlab-muted">
                      {v}
                    </div>
                  ))}
                {Object.keys(slot.info).some((k) => k.startsWith('bat')) && (
                  <div className="rlab-muted">
                    סוללות:{' '}
                    {Object.entries(slot.info)
                      .filter(([k]) => k.startsWith('bat'))
                      .map(([k, v]) => `${k.slice(3)}=${v}`)
                      .join(' · ')}
                  </div>
                )}
                {slot.note && (
                  <div
                    className={
                      slot.note.includes('⚠️') || slot.status === 'lost'
                        ? 'rlab-warn'
                        : 'rlab-muted'
                    }
                  >
                    {slot.note}
                  </div>
                )}

                {tool?.id === slot.id && (
                  <div className="rlab-tools">
                    <div className="rlab-row">
                      <b>SN</b>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => void readSnOpen(slot)}
                      >
                        קריאה
                      </button>
                      <input
                        dir="ltr"
                        placeholder="8 ספרות"
                        value={snInput}
                        maxLength={8}
                        onChange={(e) => setSnInput(e.target.value.replace(/\D/g, ''))}
                      />
                      <button
                        type="button"
                        className="rlab-btn"
                        disabled={!isValidSn(snInput)}
                        onClick={() => void writeSn(slot)}
                      >
                        כתיבה
                      </button>
                      <button type="button" className="rlab-btn" onClick={() => void resetSn(slot)}>
                        איפוס
                      </button>
                    </div>
                    <div className="rlab-row">
                      <b>מתן מספר לשלט</b>
                      {activate?.slotId === slot.id ? (
                        <>
                          <span>לחצו על השלט הבא: הוא יקבל {activate.next}</span>
                          <button
                            type="button"
                            className="rlab-btn"
                            onClick={() => void stopActivation()}
                          >
                            סיום
                          </button>
                        </>
                      ) : (
                        <>
                          <span>מ-</span>
                          <input
                            id={`act-${slot.id}`}
                            type="number"
                            min={1}
                            max={9999}
                            defaultValue={slot.min}
                          />
                          <button
                            type="button"
                            className="rlab-btn"
                            onClick={() => {
                              const el = document.getElementById(
                                `act-${slot.id}`,
                              ) as HTMLInputElement | null;
                              const from = Number(el?.value ?? slot.min);
                              if (from >= 1 && from <= 9999) void startActivation(slot, from);
                            }}
                          >
                            התחלה
                          </button>
                        </>
                      )}
                    </div>
                    <div className="rlab-row">
                      <b>ערוץ</b>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => direct(slot, [CONTROL.readChannel], 'קריאת ערוץ')}
                      >
                        קריאה
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={32}
                        value={channelInput}
                        onChange={(e) => setChannelInput(e.target.value)}
                        title="1–32, 0 = אוטומטי"
                      />
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() =>
                          direct(slot, [CONTROL.setChannel, Number(channelInput)], 'קביעת ערוץ')
                        }
                      >
                        לריסיבר
                      </button>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() =>
                          direct(
                            slot,
                            [CONTROL.keypadsChannel, Number(channelInput)],
                            'ערוץ לשלטים',
                          )
                        }
                      >
                        לשלטים הדולקים
                      </button>
                    </div>
                    <div className="rlab-row">
                      <b>עוצמת שידור</b>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => direct(slot, [CONTROL.readPower], 'קריאת עוצמה')}
                      >
                        קריאה
                      </button>
                      {[1, 2, 3].map((p) => (
                        <button
                          key={p}
                          type="button"
                          className="rlab-btn"
                          onClick={() => direct(slot, [CONTROL.setPower, p], 'קביעת עוצמה')}
                        >
                          {['', 'נמוכה', 'בינונית', 'גבוהה'][p]}
                        </button>
                      ))}
                    </div>
                    <div className="rlab-row">
                      <b>שם</b>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => direct(slot, [CONTROL.readName], 'קריאת שם')}
                      >
                        קריאה
                      </button>
                      <input
                        dir="ltr"
                        maxLength={20}
                        placeholder="אנגלית וספרות"
                        value={nameInput}
                        onChange={(e) => setNameInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => direct(slot, nameCode(nameInput), 'כתיבת שם')}
                      >
                        כתיבה
                      </button>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => direct(slot, [CONTROL.readVersion], 'קריאת גרסה')}
                      >
                        גרסה
                      </button>
                    </div>
                    <div className="rlab-row">
                      <b>שלטים</b>
                      <button
                        type="button"
                        className="rlab-btn"
                        onClick={() => direct(slot, [CONTROL.ping], 'פינג')}
                      >
                        פינג
                      </button>
                      <button
                        type="button"
                        className="rlab-btn rlab-btn--danger"
                        onClick={() =>
                          void askConfirm('לכבות את כל השלטים הדולקים של הריסיבר הזה?', {
                            title: 'כיבוי שלטים',
                            confirmLabel: 'לכבות',
                          }).then(
                            (ok) => ok && direct(slot, [CONTROL.powerOffKeypads], 'כיבוי שלטים'),
                          )
                        }
                      >
                        כיבוי כל השלטים
                      </button>
                    </div>
                    <p className="rlab-muted">
                      סוללה: במצב 209 השלטים מדווחים רמת סוללה, והיא מופיעה ביומן ובשורת «סוללות».
                    </p>
                  </div>
                )}
              </div>
            );
          })}
          {gameMode !== null && (
            <div className="rlab-slot">
              <label className="rlab-row">
                <input
                  type="checkbox"
                  checked={gameMode.enabled}
                  onChange={(e) => void saveGameMode(e.target.checked ? 'auto' : 'off')}
                />
                <b>במחשב הזה המשחק יקלוט דרך הרכיב החדש</b>
              </label>
              <p className="rlab-muted">
                בלי החלון של RF317SocketForm, ובלי שום הכנה: כשהמשחק מתחבר לשלטים, הרכיב החדש מתחבר לבד לכל ריסיבר
                שמחובר למחשב (טווח 1–650), ובזמן החיבור המשחק מציג «מתחבר לריסיבר…». ריסיבר שחובר או נותק באמצע
                מתחבר שוב לבד. הקליטה תמיד במצב «שאלה רגילה», כך שכל הכפתורים נקלטים, כולל F. הבחירה חלה רק על
                המחשב הזה.
              </p>
              <p className="rlab-muted">
                זו ברירת המחדל בכל מחשב. כיבוי מחזיר את RF317SocketForm. אם הרכיב החדש לא מצליח (לא עולה, הריסיבר
                לא נפתח, או שהוא קורס שוב ושוב), התוכנה עוברת לבד ל-RF317SocketForm עד שהיא נסגרת.
              </p>
              {gameMode.enabled && (
                <>
                  <label className="rlab-row">
                    <input
                      type="checkbox"
                      checked={gameMode.multi !== false}
                      onChange={(e) => void saveMulti(e.target.checked)}
                    />
                    <b>התחבר לרסיברים מרובים</b>
                  </label>
                  <p className="rlab-muted">
                    דולק: כשהמשחק נפתח בשלטים, התוכנה מתחברת לבד לכל הרסיברים שמחוברים למחשב (עד 8) ומפעילה את כולם
                    יחד, גם מסוגים שונים (317 ו-237). כבוי: רסיבר אחד בלבד. מנהל יכול לקבוע את זה גם מ«מנוע ההרצה»
                    בניהול, והשינוי האחרון קובע.
                  </p>
                </>
              )}
              {gameMode.enabled && (
                <p className="rlab-muted">
                  {gameMode.slots.length === 0
                    ? 'עכשיו: חיבור אוטומטי לכל ריסיבר שמחובר, טווח 1–650.'
                    : `עכשיו: הגדרה מתקדמת · ${gameMode.slots
                        .map((s) => `טווח ${s.min}–${s.max}${s.sn ? ` (SN ${s.sn})` : ''}`)
                        .join(' · ')}`}
                </p>
              )}
              {gameMode.enabled && (
                <div className="rlab-row">
                  <button type="button" className="rlab-btn" onClick={() => void saveGameMode('open')}>
                    הגדרה מתקדמת: לשמור את הריסיברים הפתוחים עכשיו (טווחים, כמה ריסיברים)
                  </button>
                  {gameMode.slots.length > 0 && (
                    <button type="button" className="rlab-btn" onClick={() => void saveGameMode('auto')}>
                      חזרה לחיבור אוטומטי
                    </button>
                  )}
                </div>
              )}
              {gameModeNote && <p className="rlab-muted">{gameModeNote}</p>}
            </div>
          )}
          <button
            type="button"
            className="rlab-btn"
            onClick={() => {
              const last = slots[slots.length - 1];
              const min = last ? last.max + 1 : 1;
              setSlots((p) => [...p, newSlot(min, Math.min(9999, min + 649))]);
            }}
          >
            ➕ עוד ריסיבר
          </button>
        </section>

        <section className="rlab-col rlab-col--log">
          <div className="rlab-row">
            <h2>יומן</h2>
            <span className="guide-spacer" />
            <button
              type="button"
              className="rlab-link"
              onClick={() => {
                setLog([]);
                dupRef.current.reset();
                keypadsRef.current.clear();
                setKeypadCount({});
                setSlots((p) => p.map((s) => ({ ...s, presses: 0, dupes: 0, bad: 0, out: 0 })));
              }}
            >
              איפוס יומן ומונים
            </button>
          </div>
          <ol className="rlab-log">
            {log.map((row) => (
              <li
                key={row.id}
                className={`rlab-log-${row.kind}${row.flags.length ? ' rlab-log-flag' : ''}`}
              >
                <span className="rlab-time" dir="ltr">
                  {new Date(row.at).toLocaleTimeString('he-IL', { hour12: false })}.
                  {String(row.at % 1000).padStart(3, '0')}
                </span>{' '}
                <b>{row.rid}</b> {row.text}
                {row.flags.length > 0 && (
                  <span className="rlab-flags"> · {row.flags.join(' · ')}</span>
                )}
                {row.stamp > 0 && <span className="rlab-muted"> · זמן בשלט {row.stamp}</span>}
                {row.raw && (
                  <div className="rlab-raw" dir="ltr">
                    {row.raw}
                  </div>
                )}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
