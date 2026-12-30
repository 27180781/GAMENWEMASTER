/**
 * שורש האפליקציה.
 *
 * פרמטרים בכתובת:
 *   ?game=<URL של game.json>  — טעינת קובץ המשחק מהכתובת ופתיחתו ישירות.
 *   &demo=1                   — מדליק מראש את שחקני הדמה במסך ההגדרות.
 *
 * הזרימה: בחירת/טעינת משחק → מסך ההגדרות (תמיד ראשון) → המשחק.
 * ניתוב מינימלי לפי hash: ‎#debug פותח את מסך הדיבאג של M1.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { hasNarration, parseGameFileLenient, type DroppedSlide, type GameFile } from '../engine/index.ts';
import { DebugApp } from '../debug/DebugApp.tsx';
import { SettingsScreen } from '../render/SettingsScreen.tsx';
import { Stage } from '../render/Stage.tsx';
import { themeRootProps } from '../render/theme.ts';
import { GameHost } from './GameHost.tsx';
import { prefetchBackup, resolveBackupConfig } from './backup.ts';
import { useMediaPreload } from './useMediaPreload.ts';
import { useClickerSave } from './useClickerSave.ts';
import { useNarrationPrefs } from './useNarrationPrefs.ts';
import { MediaLoadBar, MediaLoadDot } from '../render/MediaLoadBar.tsx';
import { StartupOverlay } from '../render/StartupOverlay.tsx';
import { ErrorScreen } from '../render/ErrorScreen.tsx';
import { ClickerDiagnostic } from '../render/ClickerDiagnostic.tsx';
import { ReceiverLab } from '../render/ReceiverLab.tsx';
import { canUseReceiverLab } from './receiverLab.ts';
import { FloatingWindowControls } from '../render/WindowControls.tsx';
import { SealScreen } from '../render/SealScreen.tsx';
import { GameEditor } from '../render/GameEditor.tsx';
import { GuideButton, GuideScreen } from '../render/GuideScreen.tsx';
import { GateChange, GateSetup, GateUnlock } from '../render/GateDialog.tsx';
import { askChoice, askConfirm, showNotice } from '../render/ConfirmDialog.tsx';
import { IS_FREE_EDITION } from '../edition.ts';
import { NewGameDialog } from '../render/NewGameDialog.tsx';
import { DeviceNotices, DevicePanel, type DeviceNotice } from '../render/DevicePanel.tsx';
import { DeviceLockScreen } from '../render/DeviceLockScreen.tsx';
import { FreeEmailScreen } from '../render/FreeEmailScreen.tsx';
import { formatSealUntil, licenseSources, type GameLicense } from './gameLicense.ts';
import { newGameFile } from './newGame.ts';
import { ensureBoardTeams } from './snakesLadders.ts';
import {
  isDesktopClicker,
  isDesktopApp,
  rememberGame,
  getLastGame,
  forgetGame,
  getSealedGame,
  getSealedGameBytes,
  getSealMode,
  onUpdateStatus,
  getAppVersion,
  canSaveEdits,
  canCreateGame,
  canExportGame,
  desktopExportGame,
  desktopSetFreeEmail,
  desktopCreateGame,
  canDownloadByCode,
  canBrowseLibrary,
  canGate,
  gateStatus,
  gateSet,
  gateVerify,
  gateChange,
  gameLibrary,
  gameLibrarySelect,
  gameLibraryDelete,
  downloadGameByCode,
  onDownloadProgress,
  canSaveReport,
  canStreamMedia,
  desktopOpenReports,
  desktopMediaClear,
  desktopLoadSavedGame,
  desktopCheckGameSignature,
  canUseDevice,
  onDeviceState,
  deviceSyncNow,
  deviceRename,
  deviceDownload,
  deviceCancel,
  onDeviceDownloadProgress,
  canQuit,
  desktopQuit,
  type SealConfig,
  type UpdateStatus,
  type DownloadProgress,
  type LibraryGame,
  type GateStatus,
  type DeviceState,
  type DeviceDownloadProgress,
  type GameSignatureInfo,
} from './clickerBridge.ts';
import { applyReleases, loadReleases, pruneReleases, saveReleases } from './clickerRelease.ts';
import { loadSettled } from './clickerSave.ts';
import {
  MAX_ATTEMPTS,
  attemptKey,
  deviceLockShown,
  formatDeviceId,
  nextDeliveryAction,
  planDelivery,
  type DeliveryAction,
  type DeliveryItem,
} from './devicePlan.ts';
import { collectMediaRefs, probeMediaRefs, type MediaIssue } from './mediaCheck.ts';
import { decodeInitialMedia } from './mediaDecode.ts';
import { openPushChannel } from './pushChannel.ts';
import {
  loadRoster,
  loadRosterSource,
  parseGameUsers,
  saveRoster,
  saveRosterSource,
  syncRosterWithFile,
} from './roster.ts';
import {
  applyRosterTransfer,
  parseRosterTransfer,
  rosterConflictText,
  rosterExportLine,
  rosterExportText,
  rosterImportPlan,
} from './rosterTransfer.ts';
import { VOTE_SERVER_URL } from './socketAdapter.ts';
import {
  DEFAULT_GAME_SETTINGS,
  loadAutoTransition,
  MAIN_SITE_URL,
  parseAppParams,
  saveAutoTransition,
  shouldRedirectHome,
  type GameSettings,
} from './urlParams.ts';
import { loadGameFromExtracted, loadGameFromZip } from './zipLoader.ts';

import hadassah from '../../fixtures/hadassah-ozen.json';
import masaa from '../../fixtures/masaa-sync-manual-link.json';
import beficha from '../../fixtures/beficha-uvilvavcha.json';
import neuwirth from '../../fixtures/neuwirth.json';

/** פתיחה לבד של משחק שנשלח למחשב — רק בדקות הראשונות אחרי פתיחת התוכנה. */
const DEVICE_AUTO_WINDOW_MS = 10 * 60 * 1000;

const RAW_FIXTURES: Record<string, unknown> = {
  'hadassah-ozen': hadassah,
  'masaa-sync-manual-link': masaa,
  'beficha-uvilvavcha': beficha,
  neuwirth: neuwirth,
};

/**
 * מיזוג שמות/קבוצות מקובץ המשחק (`users`, ושמות שממתינים לשלט ב-`pendingUsers`)
 * אל המרשם השמור (לפי id המשחק). אידמפוטנטי — בטוח להריץ גם בטעינה וגם בכל
 * רענון חם באמצע משחק. הכללים עצמם ב-syncRosterWithFile (roster.ts).
 *
 * שיוכים ישנים שבוטלו ב«שיוך מחדש» מוסתרים מהקובץ עד שהוא עצמו מראה שהבונה
 * מחק אותם (clickerRelease.ts), אחרת הקובץ היה מחזיר אותם.
 */
function mergeUsersIntoRoster(file: GameFile, opts: { sealed?: boolean } = {}): void {
  const releases = loadReleases(file.id);
  const result = syncRosterWithFile(
    loadRoster(file.id),
    applyReleases(file, releases),
    loadRosterSource(file.id),
    opts.sealed === true,
  );
  if (result !== null) {
    saveRoster(file.id, result.roster);
    saveRosterSource(file.id, result.source);
  }
  // «סולמות וחבלים»: הקבוצות שהבונה הגדיר נכנסות למרשם גם בלי משתתפים, כדי
  // שמסך ההתחברות לקבוצות ייפתח עם קבוצות גם במשחק טלפונים (snakesLadders.ts).
  if (file.setting.gameType === 'snakes_ladders_team' || file.setting.gameType === 'conquest_team') {
    // «כיבוש שטחים» עובד על אותה חלוקה לקבוצות (conquest.ts).
    const teams =
      file.setting.gameType === 'conquest_team'
        ? file.setting.gameTypeSettings.conquest.teams
        : file.setting.gameTypeSettings.snakesLadders.teams;
    // אותו שם קטגוריה ש-syncRosterWithFile נותן לקבוצות שמגיעות מהמשתתפים.
    const categoryName = file.name.trim() !== '' ? file.name.trim() : 'קבוצות המשחק';
    const base = result?.roster ?? loadRoster(file.id);
    const withTeams = ensureBoardTeams(base, teams, categoryName);
    if (withTeams !== base) saveRoster(file.id, withTeams);
  }
  const settled = loadSettled(file.id);
  const pruned = pruneReleases(releases, parseGameUsers(file.users), (participantId, clickerId) => {
    const answer = settled[participantId];
    return answer?.clickerId === clickerId && (answer.status === 'saved' || answer.status === 'already');
  });
  if (pruned !== releases) saveReleases(file.id, pruned);
}

function useHash(): string {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const onChange = () => setHash(window.location.hash);
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

/** מעטפת במה 16:9 למסכים שמחוץ למשחק עצמו (בחירה, הגדרות, טעינה). */
function Shell({
  children,
  root,
  bare = false,
  fullWindow = false,
}: {
  children: ReactNode;
  /** משתני הצבע וערכת הנושא של המשחק (themeRootProps). */
  root?: ReturnType<typeof themeRootProps>;
  /** בלי חיווי הריסיבר — למסכים שאינם משחק (כלי "חתום EXE"), שם הוא רק רעש. */
  bare?: boolean;
  /**
   * בלי הבמה — למסך שאינו מוקרן. הבמה היא משטח 16:9 קבוע שמוקטן לגודל החלון,
   * וזה נכון למסכי המשחק; סביבת עבודה כמו העורך רק מפסידה ממנו: פסים שחורים
   * בכל חלון שאינו 16:9, וטקסט שמוקטן יחד עם הכול במקום לנצל את המסך.
   */
  fullWindow?: boolean;
}) {
  return (
    <div className={`game-root${fullWindow ? ' game-root--full' : ''}`} dir="rtl" {...root}>
      {fullWindow ? children : <Stage>{children}</Stage>}
      {!bare && <ClickerDiagnostic quietUntilHeard />}
      {/* מסכים שאינם המשחק (הגדרות/פתיחה/עורך) — גם מהם צריך לצאת ממסך מלא
          כדי לגרור את החלון למסך השני. במשחק עצמו הכפתורים כבר בפינה.
          bare = כלי החתימה, שרץ בחלון עם מסגרת רגילה — שם הכפתורים של Windows
          כבר קיימים, וכפילות רק מבלבלת. */}
      {!bare && <FloatingWindowControls />}
    </div>
  );
}

/**
 * חיווי עדכון — פס עדין בפינה. מוצג רק מחוץ למשחק חי: ההתקנה קורית בסגירת
 * התוכנה ואינה קוטעת דבר, ולכן אין שום סיבה להסיח את המנחה באמצע אירוע.
 */
function UpdateBadge({ status }: { status: UpdateStatus }) {
  if (status.state === 'ready') {
    return (
      <div className="update-badge update-badge--ready">
        ✅ גרסה {status.version ?? 'חדשה'} הורדה — תותקן בסגירת התוכנה
      </div>
    );
  }
  if (status.state === 'sealer') {
    return <div className="update-badge update-badge--ready">✅ הכלי עודכן — ייכנס לתוקף בפתיחה הבאה</div>;
  }
  if (status.state === 'manual') {
    return (
      <div className="update-badge update-badge--warn">
        ⚠ יש גרסה חדשה, אך אין הרשאת כתיבה לתיקייה — הורידו את הכלי מחדש
      </div>
    );
  }
  if (status.state === 'downloading') {
    const pct = status.percent ?? 0;
    return (
      <div className="update-badge">
        ⬇ מוריד עדכון… {pct}%{downloadSizeText(status)}
        {fullDownloadText(status)}
      </div>
    );
  }
  if (status.state === 'paused') {
    return (
      <div className="update-badge update-badge--warn">
        ⏸ הורדת העדכון נעצרה{downloadSizeText(status)} — תימשך מאותה נקודה כשהרשת תחזור
        {fullDownloadText(status)}
      </div>
    );
  }
  // checking / current / offline / unsupported — מידע בלבד, מוצג בשורת הגרסה
  // ולא כפס בפינה (ראו VersionLine).
  return null;
}

/**
 * " (6.2 מתוך 12MB)" — רק כשסך ההורדה ידוע. בעדכון הפרשי זה כמה MB במקום
 * המתקין המלא, וזו הדרך לראות מהמסך שההפרשיות באמת עובדת.
 */
export function downloadSizeText(status: UpdateStatus): string {
  if (status.total === undefined || !(status.total > 0)) return '';
  const mb = (n: number) => (n / 1048576).toFixed(status.total! < 10 * 1048576 ? 1 : 0);
  return ` (${mb(status.transferred ?? 0)} מתוך ${mb(status.total)}MB)`;
}

/** למה העדכון יורד במלואו — לפי הקודים של FULL_REASON ב-electron/updateDownload.cjs. */
const FULL_DOWNLOAD_REASONS: Record<string, string> = {
  'no-installer': 'המתקין של הגרסה המותקנת לא נמצא במחשב',
  'installer-mismatch': 'המתקין שנמצא במחשב אינו של הגרסה המותקנת',
  'no-old-map': 'אין בשרת פרטים על הגרסה המותקנת',
  'no-new-map': 'השרת לא מסר את פרטי הגרסה החדשה',
  'plan-invalid': 'חישוב השינויים נכשל',
  'bad-differential': 'העדכון החלקי לא נבנה נכון',
  'range-blocked': 'הרשת או האנטי-וירוס לא מאפשרים להוריד רק חלק מקובץ',
};

/**
 * " · הורדה מלאה: <למה>" — רק כשהעדכון יורד במלואו. הורדה מלאה של 110MB במקום
 * 1.5MB נראתה עד 7.10.2026 רק כמספר, בלי שום דרך לדעת מה גרם לה.
 */
export function fullDownloadText(status: UpdateStatus): string {
  if (status.differential !== false) return '';
  const why = status.fullReason ? FULL_DOWNLOAD_REASONS[status.fullReason] : undefined;
  return why ? ` · הורדה מלאה: ${why}` : ' · הורדה מלאה';
}

/** נוסח מצב העדכון לשורת הגרסה. מופרד כדי שיהיה ניתן לבדיקת יחידה. */
export function updateStatusText(status: UpdateStatus | null): string {
  if (status === null) return 'בודק עדכון…';
  switch (status.state) {
    case 'checking':
      return 'בודק עדכון…';
    case 'current':
      return '✅ מעודכן';
    case 'downloading':
      return `⬇ מוריד עדכון… ${status.percent ?? 0}%${downloadSizeText(status)}${fullDownloadText(status)}`;
    case 'paused':
      return `⏸ הורדת העדכון נעצרה${downloadSizeText(status)} — תימשך כשהרשת תחזור${fullDownloadText(status)}`;
    case 'ready':
      return `✅ גרסה ${status.version ?? 'חדשה'} תותקן בסגירת התוכנה`;
    case 'sealer':
      return '✅ עודכן — ייכנס לתוקף בפתיחה הבאה';
    case 'manual':
      return '⚠ יש גרסה חדשה — אין הרשאת כתיבה, הורידו מחדש';
    case 'offline':
      return '⚠ לא הצלחנו לבדוק עדכון (אין רשת?)';
    case 'unsupported':
      if (status.reason === 'sealed') return 'משחק סגור — אינו מתעדכן (במכוון)';
      if (status.reason === 'portable') return 'הקובץ הנייד אינו מתעדכן לבד';
      return 'עדכון אוטומטי כבוי בגרסת פיתוח';
    default:
      return '';
  }
}

/**
 * שורת גרסה קבועה במסכים שלפני המשחק. בלעדיה אין למנחה שום דרך לדעת איזו
 * גרסה רצה אצלו ואם מנגנון העדכון בכלל פועל — וזו בדיוק השאלה שנשאלת כשמשהו
 * שהתווסף לא מופיע.
 */
function VersionLine({ status, deviceId = null }: { status: UpdateStatus | null; deviceId?: string | null }) {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void getAppVersion().then((v) => {
      if (alive) setVersion(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  if (!isDesktopApp()) return null;
  // EXE ישן שאינו חושף לא גרסה ולא מצב עדכון — עדיף בלי שורה מאשר שורה
  // שתקועה על "בודק עדכון…" לנצח.
  if (version === null && status === null) return null;
  return (
    <div className="version-line" title="גרסת התוכנה ומצב העדכון האוטומטי">
      {/* תמיד הגרסה *הרצה*; גרסה חדשה שהורדה מופיעה בתוך נוסח המצב. */}
      חוויה בקליק{IS_FREE_EDITION ? ' · מהדורה חינמית' : ''}{version !== null ? ` · גרסה ${version}` : ''} · {updateStatusText(status)}
      {/* המספר שמוסרים למנהל כדי שישלח משחקים למחשב הזה או יאשר לו עריכה */}
      {deviceId !== null && ` · מחשב ${formatDeviceId(deviceId)}`}
    </div>
  );
}

/** חיווי הורדת משחק מהשרת — אחוזים כשידוע הגודל, אחרת MB שהתקבלו. */
function DownloadBar({ progress }: { progress: DownloadProgress }) {
  if (progress.phase === 'connect') {
    return <p className="offline-open-note">מתחבר לשרת…</p>;
  }
  if (progress.phase === 'pack') {
    return <p className="offline-open-note">אורז את המשחק במחשב…</p>;
  }
  const received = progress.received ?? 0;
  const total = progress.total ?? 0;
  const mb = (n: number) => (n / 1048576).toFixed(1);
  const pct = total > 0 ? Math.round((received / total) * 100) : null;
  // הורדה ישירה: כמה קבצים מתוך כמה כבר במחשב — נראה גם כשעוד אין אחוזים.
  const files = progress.files !== undefined ? ` · ${progress.filesDone ?? 0} מתוך ${progress.files} קבצים` : '';
  return (
    <div className="offline-open-dl">
      <p className="offline-open-note">
        {pct !== null
          ? `מוריד את המשחק… ${pct}% (${mb(received)}/${mb(total)}MB)${files}`
          : `מוריד את המשחק… ${mb(received)}MB${files}`}
      </p>
      <div className="offline-open-dl-bar">
        {/* בלי Content-Length אין אחוזים — מציגים פס בתנועה במקום 0% מטעה */}
        <div
          className={pct === null ? 'offline-open-dl-fill is-indeterminate' : 'offline-open-dl-fill'}
          style={pct === null ? undefined : { width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

/** התראת בעיות מדיה בטעינה — קישורים שבורים (אונליין) / נכסים חסרים (אופליין). */
function MediaIssuesAlert({ issues, onClose }: { issues: MediaIssue[]; onClose: () => void }) {
  const missing = issues.filter((i) => i.reason === 'missing').length;
  const broken = issues.length - missing;
  return (
    <div className="media-alert">
      <div className="media-alert-box">
        <div className="media-alert-icon">⚠️</div>
        <h2>נמצאו בעיות מדיה ({issues.length})</h2>
        <p className="media-alert-sub">
          {missing > 0 && `${missing} נכסים חסרים`}
          {missing > 0 && broken > 0 && ' · '}
          {broken > 0 && `${broken} קישורים שבורים`}
        </p>
        <ul className="media-alert-list">
          {issues.slice(0, 40).map((issue, idx) => (
            <li key={`${issue.reason}-${issue.src}-${idx}`}>
              <span className={`media-alert-tag media-alert-tag--${issue.reason}`}>
                {issue.reason === 'missing' ? 'חסר' : 'שבור'}
              </span>
              <span className="media-alert-ctx">{issue.context}</span>
              <span className="media-alert-src" dir="ltr">
                {issue.src}
              </span>
            </li>
          ))}
          {issues.length > 40 && <li className="media-alert-more">…ועוד {issues.length - 40}</li>}
        </ul>
        <button onClick={onClose}>המשך בכל זאת</button>
      </div>
    </div>
  );
}

export function App() {
  const hash = useHash();
  const params = useMemo(() => parseAppParams(window.location.search), []);
  /** האם רצים ב-EXE (אפליקציית שולחן עבודה) — משפיע על מסך הפתיחה וזכירת המשחק. */
  const desktopApp = isDesktopApp();
  /** הגדרות משחק מוטבע ("סגור") ב-EXE — או null אם ה-EXE גנרי. */
  const [sealConfig, setSealConfig] = useState<SealConfig | null>(null);
  /**
   * קובץ המשחק שעל המסך אינו כפי שהמערכת חתמה עליו (electron/gameSignature.cjs),
   * ולכן הוא רץ עם שחקני דמה בלבד: 'changed' — שונה אחרי שנחתם; 'unsigned' —
   * בלי חתימה והמתג «לחייב חתימה» דולק. null = כרגיל, גם בדפדפן ובכל תקלה בבדיקה.
   */
  const [signatureLock, setSignatureLock] = useState<'changed' | 'unsigned' | 'expired' | null>(null);
  /** עד מתי המשחק הסגור בתוקף (ISO), כשהוגדר לו תוקף בקישור ההורדה. */
  const [sealUntil, setSealUntil] = useState<string | null>(null);
  const applySignature = (signature: GameSignatureInfo | null | undefined) => {
    setSignatureLock(signature?.demoOnly === true ? (signature.why ?? 'changed') : null);
    setSealUntil(typeof signature?.until === 'string' ? signature.until : null);
  };
  /** עקיפת כתובת הגיבוי דרך ‎?backupUrl=‎ (לבדיקות מול שרת מקומי), או null. */
  const backupUrlOverride = useMemo(() => {
    const value = new URLSearchParams(window.location.search).get('backupUrl');
    return value !== null && value.trim() !== '' ? value.trim() : null;
  }, []);

  /** משחק שנטען וממתין למסך ההגדרות (המסך הראשון תמיד). */
  const [pendingGame, setPendingGame] = useState<GameFile | null>(null);
  const [game, setGame] = useState<GameFile | null>(null);
  /** מספרי שלטים שנקלטו בלחיצה לשמות מהבונה — נשמרים בבונה (clickerSave.ts). */
  const clickerSave = useClickerSave(game ?? pendingGame, backupUrlOverride);
  /**
   * הקריינות במסך ההגדרות שלפני המשחק — אותם מפתחות שהמשחק קורא (narrationPrefs.ts),
   * כך שהשתקה או עוצמה שנבחרו לפני «התחל» נשארות במשחק. בזמן המשחק המשחק הוא
   * שמחזיק אותן (המפתח null), וכשחוזרים למסך הזה הן נקראות שוב מהאחסון.
   */
  const pendingNarration = useMemo(() => pendingGame !== null && hasNarration(pendingGame), [pendingGame]);
  const narrationPrefs = useNarrationPrefs(game === null ? (pendingGame?.id ?? null) : null);
  /** האם המשחק נטען כמשחק אופליין (ZIP) — משפיע על באנר/רישיון במשחק. */
  const [offline, setOffline] = useState(false);
  /** בעיות מדיה שזוהו בטעינה (קישורים שבורים / נכסים חסרים). */
  const [mediaIssues, setMediaIssues] = useState<MediaIssue[]>([]);
  const [mediaAlertDismissed, setMediaAlertDismissed] = useState(false);
  const [settings, setSettings] = useState<GameSettings>({
    ...DEFAULT_GAME_SETTINGS,
    // שחקני דמה נדלקים רק כשהקישור כולל ‎?demo=1‎; אחרת משחק אונליין רגיל.
    crowdEnabled: params.demo,
  });
  const [remoteLoading, setRemoteLoading] = useState(params.gameUrl !== null);
  const [error, setError] = useState<string | null>(null);
  /** חיווי שהמדיה הזמנית נוקתה מהדיסק (EXE) — הגיבויים והתוצאות לא נגעו. */
  const [mediaCleared, setMediaCleared] = useState(false);
  /** מצב העדכון האוטומטי (גרסת ההתקנה) — מוצג רק מחוץ למשחק חי. */
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
  /** עורך המשחק המקומי פתוח (EXE, משחק שאינו סגור). */
  const [editorOpen, setEditorOpen] = useState(false);
  /** חלון "משחק חדש" פתוח (בנייה מאפס, EXE). */
  const [newGameOpen, setNewGameOpen] = useState(false);
  /**
   * המשחק הנוכחי נבנה במחשב ולא הורד מהשרת: הרישיון שלו נערך בעורך, והוא
   * קובע אילו מקורות הצבעה מוצעים במסך "איך משחקים?".
   */
  const [currentLocal, setCurrentLocal] = useState(false);
  /** מדריך הווידאו — אופליין בלבד, הסרטונים מצורפים לתוכנה. */
  const [guideOpen, setGuideOpen] = useState(false);
  /** מסך «בדיקת ריסיברים» (רכיב הקליטה החדש) — מחשבים שהמנהל אישר בלבד. */
  const [receiverLabOpen, setReceiverLabOpen] = useState(false);
  /** קוד המשחק שהוקלד, והתקדמות ההורדה מהשרת (null = לא מוריד כרגע). */
  const [gameCode, setGameCode] = useState('');
  const [downloading, setDownloading] = useState<DownloadProgress | null>(null);
  /**
   * שגיאת טעינה-מקוד. *לא* משתמשים ב-error הכללי: הוא מעביר למסך שגיאה מלא,
   * וקוד שגוי הוא טעות קלדה שממנה רוצים פשוט לתקן ולנסות שוב באותו מסך.
   */
  const [codeError, setCodeError] = useState<string | null>(null);
  /**
   * המשחקים שכבר הורדו למחשב. בלעדיהם הדרך היחידה לחזור למשחק שכבר הורד הייתה
   * להקליד שוב את הקוד ולהוריד מאות מגה-בייט מחדש — גם באולם בלי רשת.
   */
  const [library, setLibrary] = useState<LibraryGame[]>([]);
  const refreshLibrary = useCallback(() => {
    if (canBrowseLibrary()) void gameLibrary().then(setLibrary);
  }, []);

  /**
   * המחשב הזה מול מערכת יצירת המשחקים (electron/deviceSync.cjs): המספר שלו,
   * מה המנהל אישר לו, והמשחקים שנשלחו אליו. null = עוד לא ידוע, או דפדפן.
   */
  const [deviceState, setDeviceState] = useState<DeviceState | null>(null);
  const [deviceProgress, setDeviceProgress] = useState<DeviceDownloadProgress | null>(null);
  /** הורדה של משחק שנשלח למחשב. foreground = המשחק שעל המסך מתעדכן (נסגר עד שירד). */
  const [deviceTask, setDeviceTask] = useState<{
    code: string;
    name: string;
    mode: 'background' | 'foreground';
  } | null>(null);
  const [deviceNotice, setDeviceNotice] = useState<DeviceNotice | null>(null);
  /**
   * כמה פעמים נכשלה הורדה של כל גרסה בהפעלה הזו (attemptKey), ובאיזו בדיקה
   * נוסתה לאחרונה — ניסיון חוזר מחכה לבדיקה הבאה ולא רץ מיד שוב.
   */
  const deviceAttemptsRef = useRef<Record<string, number>>({});
  const deviceTriedRef = useRef(new Map<string, number>());
  const [deviceAttemptsTick, setDeviceAttemptsTick] = useState(0);
  /** הספרייה נקראה אחרי הבדיקה הזו (checkedAt) — בלי זה משחק שכבר כאן נראה "חדש". */
  const [libraryAt, setLibraryAt] = useState<number | null>(null);
  /** הקוד בספרייה של המשחק שעל המסך (null = קובץ ZIP מהדיסק / אין משחק). */
  const [currentCode, setCurrentCode] = useState<string | null>(null);
  /**
   * פתיחה לבד (כמו קוד שהוקלד) רק בפתיחת התוכנה, לפני שהמפעיל נגע במשהו,
   * ופעם אחת — אחרת משחק שנשלח באמצע היום היה מחליף את מה שעל המסך באירוע.
   */
  const operatorActedRef = useRef(false);
  const autoUsedRef = useRef(false);
  /** המשחק שההורדה שלו התחילה בפתיחת התוכנה — ייפתח לבד כשתסתיים. */
  const autoCandidateRef = useRef<string | null>(null);
  const launchedAtRef = useRef(Date.now());
  /** המפעיל לחץ "עצירה" — לא מנסים שוב בהפעלה הזו. */
  const deviceStopRef = useRef(false);

  /**
   * קוד גישה להחלפת/עריכת המשחק. null = עוד לא נבדק.
   * `configured: false` מפעיל את חלון ההגדרה — פעם אחת, גם בהתקנות קיימות
   * שמתעדכנות לגרסה הזו (אין להן עדיין קובץ הגדרות).
   */
  const [gate, setGate] = useState<GateStatus | null>(null);
  /** פעולה שממתינה לקוד. `run` מורץ רק אחרי אימות מוצלח. */
  const [locked, setLocked] = useState<{ what: string; run: () => void } | null>(null);
  const [changeGate, setChangeGate] = useState(false);
  const zipInputRef = useRef<HTMLInputElement>(null);

  /**
   * חלונות קוד הגישה. נשתלים בשני המסכים שלפני המשחק (פתיחה והגדרות) — שם
   * מתרחשות כל הפעולות החסומות. במשחק עצמו אין מה לחסום.
   */
  const gateLayer = (
    <>
      {desktopApp && canGate() && gate !== null && !gate.configured && (
        <GateSetup
          onDone={(code) => {
            void gateSet(code).then(() => setGate({ configured: true, enabled: code !== null }));
          }}
        />
      )}
      {locked !== null && (
        <GateUnlock
          what={locked.what}
          onVerify={async (code) => {
            const ok = await gateVerify(code);
            if (ok) {
              const { run } = locked;
              setLocked(null);
              run();
            }
            return ok;
          }}
          onClose={() => setLocked(null)}
        />
      )}
      {changeGate && (
        <GateChange
          onChange={async (current, next) => {
            const ok = await gateChange(current, next);
            if (ok) {
              setGate({ configured: true, enabled: next !== null });
              setChangeGate(false);
            }
            return ok;
          }}
          onClose={() => setChangeGate(false)}
        />
      )}
    </>
  );


  /**
   * עוטף פעולה חסומה: בלי קוד — רצה מיד; עם קוד — נפתח חלון, והפעולה מורצת
   * רק אחרי אימות. כל מסלולי החלפת המשחק עוברים כאן, כולל טעינת ZIP מהדיסק —
   * אחרת אפשר היה פשוט לפתוח מחדש את התוכנה ולעקוף.
   */
  const guard = useCallback(
    (what: string, run: () => void) => {
      if (gate?.enabled !== true) {
        run();
        return;
      }
      setLocked({ what, run });
    },
    [gate],
  );
  /** כלי "חתום EXE" — זמין רק בקובץ הנייד שאינו חתום בעצמו, ורק לפי בקשה. */
  const [sealCapable, setSealCapable] = useState(false);
  const [showSeal, setShowSeal] = useState(false);
  /**
   * הקובץ שרץ *הוא* כלי החתימה (‏SealEXE.exe). אז הוא לא נגן: אינו טוען שום
   * משחק שמור, ונפתח ישר על מסך החתימה. null = עוד לא ידוע (בודקים בעלייה),
   * וכל עוד לא ידוע — הטעינה האוטומטית ממתינה, כדי שלא תקדים את הבדיקה.
   */
  const [sealTool, setSealTool] = useState<boolean | null>(isDesktopApp() ? null : false);
  /**
   * טעינה עם שקופיות פגומות בודדות: המשחק תקין-למשחק אך יש שקופיות שנשמטו.
   * מוצג מסך אזהרה (מה לתקן) + "דלג והמשך" — ורק בלחיצה נכנסים למשחק.
   */
  const [loadNotice, setLoadNotice] = useState<{ game: GameFile; dropped: DroppedSlide[] } | null>(
    null,
  );

  // בטעינת משחק — טוענים את המעברים האוטומטיים מברירת המחדל שב-JSON, אלא אם
  // המפעיל שינה אותם במסך ההגדרות למשחק הזה (id) וההגדרה בקובץ לא השתנתה מאז.
  // כך ההעדפה נשמרת בין רענונים, ושינוי בבונה תמיד מגיע להפעלה.
  useEffect(() => {
    if (pendingGame === null) return;
    const at =
      loadAutoTransition(pendingGame.id, pendingGame.setting.autoTransition) ??
      pendingGame.setting.autoTransition;
    setSettings((prev) => ({ ...prev, autoTransition: at }));
  }, [pendingGame]);

  // ייבוא שמות/קבוצות מקובץ המשחק (שדה users) למרשם: השמות ללשונית השמות,
  // והשיוך לקבוצות תחת קטגוריה בשם המשחק (השיוך בגייסון מגיע בלי קטגוריה).
  useEffect(() => {
    if (pendingGame === null) return;
    mergeUsersIntoRoster(pendingGame, { sealed: sealConfig !== null });
  }, [pendingGame, sealConfig]);

  // פענוח-מקדים כבר מהמסך הראשון: רקע הלובי והשקופית הראשונה (כולל הסרטון-רקע
  // המשותף, שמפוענח פעם אחת) — כדי שההצגה הראשונה תהיה מיידית ולא "נטענת קצת-קצת".
  useEffect(() => {
    if (pendingGame === null) return;
    decodeInitialMedia(pendingGame);
  }, [pendingGame]);

  // Prefetch גיבוי: מתחילים לבדוק אם יש משחק שמור כבר במסך ההגדרות, במקביל
  // לזמן שהמנחה שוהה בו — כך חלון "להמשיך?" מופיע מיד עם הכניסה למשחק, במקום
  // להמתין ל-round-trip (וקר-סטארט של Supabase) רק אחרי הלחיצה על "התחל".
  useEffect(() => {
    if (pendingGame === null) return;
    const cfg = resolveBackupConfig({
      offline,
      gameId: pendingGame.id,
      hasRoom: (pendingGame.room ?? '') !== '',
      crowdEnabled: settings.crowdEnabled,
      backupUrlOverride,
    });
    if (cfg !== null) prefetchBackup(cfg, pendingGame.id);
  }, [pendingGame, offline, settings.crowdEnabled, backupUrlOverride]);

  // טעינת המדיה המוקדמת (מדיית לובי + שקופיות + סאונדים) מטופלת כולה ב-
  // useMediaPreload, שמתחיל כאן במסך ההגדרות וממשיך למשחק (ראה למטה).

  /** עדכון הגדרות + שמירת דריסת המעברים האוטומטיים ל-localStorage (פעולת מפעיל). */
  const persistAndSetSettings = useCallback(
    (next: GameSettings) => {
      const current = game ?? pendingGame;
      if (current !== null) {
        saveAutoTransition(current.id, next.autoTransition, current.setting.autoTransition);
      }
      setSettings(next);
    },
    [game, pendingGame],
  );

  // טעינת משחק מכתובת חיצונית (?game=URL)
  useEffect(() => {
    if (params.gameUrl === null) return;
    let cancelled = false;
    (async () => {
      try {
        // בלי מטמון: הקובץ נושא את רשימת המשתתפים, והיא משתנה בבונה גם ביום האירוע.
        const response = await fetch(params.gameUrl!, { cache: 'no-store' });
        if (!response.ok) {
          throw new Error(`השרת החזיר ${response.status} ${response.statusText}`);
        }
        const raw: unknown = await response.json();
        const { game: loaded, dropped } = parseGameFileLenient(raw);
        if (!cancelled) {
          setOffline(false); // ‏?game=URL — משחק אונליין
          setMediaIssues([]);
          setMediaAlertDismissed(false);
          // שקופיות פגומות → מסך אזהרה תחילה; אחרת ישר להגדרות.
          if (dropped.length > 0) setLoadNotice({ game: loaded, dropped });
          else setPendingGame(loaded);
          setRemoteLoading(false);
        }
      } catch (e) {
        if (!cancelled) {
          setError(`טעינת קובץ המשחק מ-${params.gameUrl} נכשלה:\n${(e as Error).message}`);
          setRemoteLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params]);

  // טעינה אוטומטית של המשחק האחרון (EXE בלבד): בפתיחה מחדש של התוכנה, אם נשמר
  // משחק אחרון — טוענים אותו ישר למסך ההגדרות, כך שאפשר מיד "התחל משחק".
  const autoLoadTriedRef = useRef(false);
  useEffect(() => {
    // ממתינים לתשובה על "האם זה כלי החתימה" — כלי החתימה חולק את תיקיית
    // ה-userData עם הנגן, ובלי ההמתנה הוא היה טוען משחק ישן שנשמר במחשב.
    if (sealTool === null) return;
    if (autoLoadTriedRef.current) return;
    autoLoadTriedRef.current = true;
    if (sealTool || !isDesktopApp() || params.gameUrl !== null) return;
    const toBuffer = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    /**
     * מסלול מהיר (EXE עם זרימת מדיה): ה-main קורא את ה-ZIP מהדיסק, מחלץ, ומחזיר
     * רק את data.json ורשימת השמות — בייטי הארכיון (שיכולים להיות גיגה-בייטים)
     * לא עוברים בצינור ולא מועתקים לזיכרון כאן. מחזיר true אם הצליח.
     */
    const loadSavedFast = async (source: 'last' | 'sealed'): Promise<boolean> => {
      const saved = await desktopLoadSavedGame(source);
      if (saved === null || saved.dataJson === '') return false;
      try {
        const res = loadGameFromExtracted(saved);
        if (saved.config !== undefined) {
          setSealConfig(saved.config);
          applySeal(res.game, saved.config);
        }
        applySignature(saved.signature);
        setCurrentLocal(saved.local === true);
        setCurrentCode(saved.code ?? null);
        applyLoadedZip(res);
        return true;
      } catch (e) {
        setError(`טעינת המשחק השמור נכשלה:\n${(e as Error).message}`);
        return true; // דווח — לא נופלים למסלול האיטי כדי לא להציג שגיאה כפולה
      }
    };

    void (async () => {
      // עדיפות ראשונה: משחק מוטבע ("סגור") ב-EXE — נטען אוטומטית, לא ניתן להחלפה.
      const sealed = await getSealedGame();
      if (sealed !== null && sealed.size > 0) {
        if (await loadSavedFast('sealed')) return;
        // נפילה אחורה: החילוץ בדיסק נכשל — רק עכשיו הבייטים עוברים לחלון.
        const bytes = await getSealedGameBytes();
        if (bytes !== null && bytes.byteLength > 0) {
          setSealConfig(sealed.config);
          await loadZipBuffer(toBuffer(bytes), sealed.config);
        }
        return;
      }
      // אחרת: המשחק האחרון שנשמר (זכירה).
      if (await loadSavedFast('last')) return;
      const last = await getLastGame();
      if (last !== null && last.bytes.byteLength > 0) await loadZipBuffer(toBuffer(last.bytes));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ריצה חד-פעמית בעליית התוכנה
  }, [sealTool]);

  // ספריית המשחקים שהורדו — נטענת בעלייה, כדי שמסך הפתיחה יציג אותם מיד.
  useEffect(refreshLibrary, [refreshLibrary]);

  // מצב קוד הגישה — נקרא פעם אחת בעלייה.
  useEffect(() => {
    if (canGate()) void gateStatus().then(setGate);
    else setGate({ configured: true, enabled: false });
  }, []);

  // «איפוס קוד הגישה» מהמערכת (בדיקת המחשב מחקה את הקוד): קוראים שוב את המצב,
  // ומסך הפתיחה שואל אם לקבוע קוד חדש. חלונות שחיכו לקוד הישן נסגרים.
  const gateResetAt = deviceState?.gateResetAt ?? null;
  useEffect(() => {
    if (gateResetAt === null || !canGate()) return;
    setLocked(null);
    setChangeGate(false);
    void gateStatus().then(setGate);
  }, [gateResetAt]);

  // מצב החתימה — נבדק פעם אחת בעלייה, *לפני* הטעינה האוטומטית. אם הקובץ שרץ
  // הוא כלי החתימה, נפתחים ישר על מסכו ולא טוענים שום משחק שמור.
  useEffect(() => {
    if (!desktopApp) return;
    let cancelled = false;
    void getSealMode().then((mode) => {
      if (cancelled) return;
      setSealCapable(mode.capable);
      setSealTool(mode.tool);
      if (mode.tool) setShowSeal(true);
    });
    return () => {
      cancelled = true;
    };
  }, [desktopApp]);

  // עדכון אוטומטי — מנוי למצב, וגם בדיקה מחדש בכל חזרה לרשת. ההתקנה עצמה
  // קורית בסגירת התוכנה, ולכן החיווי הוא מידע בלבד ואינו קוטע כלום.
  useEffect(() => onUpdateStatus(setUpdateStatus), []);

  // התקדמות הורדת משחק מהשרת (מגיעה מ-main בזמן ההורדה).
  useEffect(
    () => onDownloadProgress((p) => setDownloading((cur) => (cur === null ? cur : p))),
    [],
  );

  // בדיקת מדיה למשחק אונליין — מזהה קישורים שבורים (אופליין נבדק ב-zipLoader)
  useEffect(() => {
    if (pendingGame === null || offline) return;
    let cancelled = false;
    void probeMediaRefs(collectMediaRefs(pendingGame)).then((issues) => {
      if (!cancelled && issues.length > 0) {
        setMediaIssues(issues);
        setMediaAlertDismissed(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pendingGame, offline]);

  // -------------------------------------------------------------------------
  // רענון יזום ("פוש") למשחק אונליין — התוכן מתעדכן רק כשמגיע אות רענון,
  // בלי לאבד את מהלך המשחק (GameHost מריץ engine.updateGame, בלי remount).
  // -------------------------------------------------------------------------

  const gameStartedRef = useRef(false);
  gameStartedRef.current = game !== null;

  // שחרור ה-Blob URLs של משחק אופליין (ZIP) בעת החלפתו במשחק אחר או בעזיבה,
  // כדי לא לדלוף זיכרון. משחררים תמיד רק את הקודם — לעולם לא את הפעיל.
  const zipRevokeRef = useRef<(() => void) | null>(null);
  const revokeZip = useCallback(() => {
    zipRevokeRef.current?.();
    zipRevokeRef.current = null;
  }, []);
  useEffect(() => revokeZip, [revokeZip]);

  // --- טעינת קבצי משחק (מוגדרות מוקדם כדי שיהיו זמינות גם בענפי-החזרה למעלה) ---
  const loadRaw = (raw: unknown) => {
    try {
      revokeZip(); // עוזבים אופליין (אם היה) — משחררים את ה-Blob URLs שלו
      setOffline(false); // בחירת fixture / העלאת JSON — משחק אונליין
      setSignatureLock(null);
      setCurrentCode(null);
      setMediaIssues([]);
      setMediaAlertDismissed(false);
      const { game, dropped } = parseGameFileLenient(raw);
      if (dropped.length > 0) setLoadNotice({ game, dropped });
      else setPendingGame(game);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // החלת משחק אופליין שנטען מ-ZIP (משותף לבחירת קובץ ולטעינה-אוטומטית מהזיכרון).
  const applyLoadedZip = ({
    game,
    missing,
    revoke,
    dropped,
  }: Awaited<ReturnType<typeof loadGameFromZip>>) => {
    zipRevokeRef.current?.(); // שחרור משחק אופליין קודם (אם נטען אחד)
    zipRevokeRef.current = revoke;
    setOffline(true); // ZIP — משחק אופליין
    // אופליין: ב-EXE עם קליקרים (RF317) — הקליקרים הם מקור ההצבעות, לכן קהל
    // הדמה כבוי כברירת מחדל. בדפדפן רגיל (בלי קליקרים) — מדליקים קהל דמה.
    setSettings((prev) => ({ ...prev, crowdEnabled: !isDesktopClicker() }));
    setMediaIssues(missing); // נכסים חסרים בתיקיית ה-ZIP
    setMediaAlertDismissed(false);
    if (dropped.length > 0) setLoadNotice({ game, dropped });
    else setPendingGame(game);
    setError(null);
  };

  /** החלת הגדרות משחק מוטבע ("סגור") — קוד חדר ומגבלת משתתפים. */
  const applySeal = (loaded: GameFile, seal?: SealConfig) => {
    if (!seal) return;
    if (seal.room !== undefined && seal.room !== '') loaded.room = seal.room;
    if (seal.limit !== undefined && seal.limit !== null) loaded.setting.limit.number = seal.limit;
  };

  /**
   * השמות מ«שמות וקבוצות» שהגיעו בקובץ (trivia-roster.json, rosterTransfer.ts):
   * במחשב שאין בו רשימה למשחק הזה הם נכנסים כמו שהם, ובמחשב שכבר יש בו רשימה
   * אחרת שואלים איזו להשאיר (Esc = זו שבמחשב).
   */
  const importRosterFromFile = async (loaded: GameFile, text: string) => {
    const incoming = parseRosterTransfer(text, loaded.id);
    if (incoming === null) return;
    const local = loadRoster(loaded.id);
    const plan = rosterImportPlan(local, incoming.roster);
    if (plan === 'none') return;
    if (plan === 'ask') {
      const pick = await askChoice(
        rosterConflictText(local, incoming.roster),
        [
          { value: 'file', label: 'הרשימה מהקובץ' },
          { value: 'local', label: 'הרשימה שבמחשב', tone: 'plain' },
        ],
        { title: 'בקובץ יש רשימת שמות' },
      );
      if (pick !== 'file') return;
    }
    applyRosterTransfer(loaded.id, incoming);
  };

  /**
   * `code` — הקוד בספרייה כשהקובץ נשמר שם (rememberGame). `importRoster` — קובץ
   * שהמשתמש פתח עכשיו: השמות שבתוכו נכנסים לרשימה (importRosterFromFile).
   */
  const loadZipBuffer = (
    buffer: ArrayBuffer,
    seal?: SealConfig,
    code: string | null = null,
    importRoster = false,
  ) =>
    // ב-EXE — המדיה נזרמת מהדיסק (‏trivia-media://) במקום Blob בזיכרון, כדי
    // שהזיכרון יישאר נמוך גם למשחקים כבדי-וידאו. בדפדפן — נופל חזרה ל-Blob.
    loadGameFromZip(buffer, { stream: desktopApp })
      .then(async (res) => {
        // החתימה נבדקת ב-main על data.json כפי שהוא ב-ZIP. במשחק סגור חוזרת גם
        // התצורה, מצומצמת לתנאים החתומים.
        const signature = res.rawJson !== undefined ? await desktopCheckGameSignature(res.rawJson) : null;
        let bounded = seal;
        if (seal !== undefined && signature?.config !== undefined) {
          bounded = signature.config;
          setSealConfig(bounded);
        }
        applySeal(res.game, bounded);
        applySignature(signature);
        setCurrentLocal(false); // קובץ ZIP מהדיסק — הרישיון שלו מהמערכת
        setCurrentCode(code); // הקוד בספרייה כשהקובץ נשמר שם
        if (importRoster && res.rosterJson !== undefined) await importRosterFromFile(res.game, res.rosterJson);
        applyLoadedZip(res);
      })
      .catch((e: unknown) => setError(`טעינת ה-ZIP נכשלה:\n${(e as Error).message}`));

  const loadZipFile = (file: File) => {
    file
      .arrayBuffer()
      .then(async (buffer) => {
        // ב-EXE — המשחק נכנס ל«המשחקים במחשב» ונבחר כנוכחי, ולכן עריכה בו נשמרת
        // שם, והוא נטען לבד בפתיחה הבאה.
        const code = await rememberGame(file.name, new Uint8Array(buffer));
        await loadZipBuffer(buffer, undefined, code, true);
        if (code !== null) refreshLibrary();
      })
      .catch((e: unknown) => setError(`קריאת הקובץ נכשלה: ${(e as Error).message}`));
  };

  /**
   * טעינת משחק מהשרת לפי קוד — חלופה לטעינת ZIP מהדיסק. ההורדה נעשית ב-main
   * ישר לדיסק (חבילה עם וידאו שוקלת מאות MB), ומשם נטענת במסלול המהיר הרגיל
   * של "המשחק האחרון" — בלי להעביר בייטים דרך ה-renderer.
   */
  /** טעינת המשחק שנבחר כ"נוכחי" (אחרי הורדה או בחירה מהספרייה). true אם נטען. */
  const openCurrentGame = async (failMessage: string): Promise<boolean> => {
    const saved = await desktopLoadSavedGame('last');
    if (saved === null || saved.dataJson === '') {
      setCodeError(failMessage);
      return false;
    }
    try {
      const res = loadGameFromExtracted(saved);
      applySignature(saved.signature);
      setCurrentLocal(saved.local === true);
      setCurrentCode(saved.code ?? null);
      applyLoadedZip(res);
      return true;
    } catch (e) {
      setCodeError(`טעינת המשחק נכשלה: ${(e as Error).message}`);
      return false;
    }
  };

  /** פתיחת משחק שכבר הורד — מיידית, בלי רשת ובלי הורדה מחדש. */
  const openFromLibrary = async (code: string): Promise<boolean> => {
    setCodeError(null);
    if (!(await gameLibrarySelect(code))) {
      setCodeError('המשחק השמור לא נמצא — נסו להוריד אותו מחדש');
      refreshLibrary();
      return false;
    }
    setLoadNotice(null);
    if (await openCurrentGame('העותק השמור אינו תקין — נסו להוריד מחדש')) return true;
    // הבחירה בדיסק כבר עברה למשחק הזה. אם על המסך נשאר משחק אחר (פתיחה ממסך
    // ההגדרות), שמירה בעורך שלו הייתה נכתבת לקובץ של החדש — חוזרים למסך הפתיחה.
    closeLoadedGame();
    return false;
  };

  const removeFromLibrary = async (g: LibraryGame) => {
    const question = g.local
      ? IS_FREE_EDITION
        ? `למחוק את המשחק "${g.name || 'ללא שם'}"? הוא נבנה במחשב הזה, ואין לו עותק אחר. אחרי המחיקה אפשר לפתוח אותו רק מקובץ שייצאתם קודם («💾 ייצוא המשחק לקובץ»).`
        : `למחוק את המשחק "${g.name || 'ללא שם'}"? הוא נבנה במחשב הזה ואין לו עותק באתר, ולכן אי אפשר יהיה לשחזר אותו.`
      : g.fromFile
      ? `למחוק את המשחק "${g.name || 'ללא שם'}" מהמחשב? אפשר יהיה לפתוח אותו שוב מקובץ ה-ZIP, אבל שינויים שנעשו בו כאן יימחקו.`
      : `למחוק את המשחק ${g.code} מהמחשב? אפשר יהיה להוריד אותו שוב עם הקוד.`;
    if (!(await askConfirm(question, { title: 'מחיקת משחק', confirmLabel: 'מחיקה', danger: true }))) {
      return;
    }
    await gameLibraryDelete(g.code);
    refreshLibrary();
  };

  const loadFromCode = async (code: string, force = false) => {
    setCodeError(null);
    // המשחק כבר אצלנו? פותחים אותו מיד. זו כל הנקודה: אחרי שיוצאים לבחור משחק
    // אחר, חזרה אליו לא אמורה לדרוש הורדה של מאות מגה-בייט מחדש.
    const clean = code.trim();
    if (!force && library.some((g) => g.code === clean)) {
      await openFromLibrary(clean);
      return;
    }
    setDownloading({ phase: 'connect' });
    const res = await downloadGameByCode(clean);
    if (!res.ok) {
      setDownloading(null);
      setCodeError(res.error ?? 'הורדת המשחק נכשלה');
      return;
    }
    setDownloading(null);
    refreshLibrary();
    await openCurrentGame('החבילה שהתקבלה מהשרת אינה תקינה');
  };

  /** סגירת המשחק שעל המסך וחזרה למסך הפתיחה (בלי לגעת בבחירה שעל הדיסק). */
  const closeLoadedGame = () => {
    refreshLibrary(); // חוזרים למסך הפתיחה — שהרשימה תהיה מעודכנת
    zipRevokeRef.current?.();
    zipRevokeRef.current = null;
    setOffline(false);
    setSignatureLock(null);
    setCurrentLocal(false);
    setCurrentCode(null);
    setGame(null);
    setPendingGame(null);
    setLoadNotice(null);
    setError(null);
  };

  // "טען משחק אחר" (EXE) — שכחת המשחק השמור וחזרה לבורר קובץ ה-ZIP.
  const pickAnotherGame = () => {
    forgetGame();
    closeLoadedGame();
  };

  /**
   * בניית משחק חדש מאפס: הקובץ נשמר בספרייה ונבחר כנוכחי (ב-main), נטען
   * במסלול הרגיל של "המשחק הנוכחי", והעורך נפתח עליו מיד. מחזיר הודעת שגיאה
   * לחלון, או null בהצלחה.
   */
  const createNewGame = async (name: string, license: GameLicense): Promise<string | null> => {
    const file = newGameFile({ name, license });
    const res = await desktopCreateGame(name, JSON.stringify(file));
    if (!res.ok) return res.error ?? 'יצירת המשחק נכשלה';
    setNewGameOpen(false);
    setCodeError(null);
    setLoadNotice(null);
    refreshLibrary();
    if (await openCurrentGame('המשחק נוצר ונשמר, אבל לא נפתח. נסו לפתוח אותו מהרשימה.')) {
      setEditorOpen(true);
    } else {
      // המשחק החדש כבר "הנוכחי" על הדיסק. אסור שיישאר על המסך המשחק הקודם —
      // שמירה בעורך שלו הייתה נכתבת לקובץ של החדש. חוזרים למסך הפתיחה, שם
      // מוצגת השגיאה והמשחק החדש ברשימה.
      closeLoadedGame();
    }
    return null;
  };

  /** החלון נשתל ליד חלונות קוד הגישה — במסך הפתיחה ובמסך ההגדרות. */
  const newGameLayer = newGameOpen ? (
    <NewGameDialog onCreate={createNewGame} onClose={() => setNewGameOpen(false)} />
  ) : null;
  /** «ייצוא המשחק לקובץ» (המהדורה החינמית): להעברת המשחק למחשב אחר. */
  const exportCurrentGame = async () => {
    const name = pendingGame?.name ?? '';
    const gameId = pendingGame?.id ?? '';
    // השמות מ«שמות וקבוצות» שמורים רק בתוכנה, ולכן הם נשלחים לקובץ יחד איתו.
    const roster = rosterExportText(gameId);
    const res = await desktopExportGame(name, roster);
    if (res.ok) {
      let rosterLine = '';
      if (roster !== null) {
        rosterLine =
          res.roster === true
            ? `\n\n${rosterExportLine(loadRoster(gameId))}`
            : '\n\nשימו לב: השמות מ«שמות וקבוצות» לא נכנסו לקובץ הזה, ובמחשב השני צריך להוסיף אותם שוב.';
      }
      // הנתיב בתוך בידוד משמאל לימין (LRI…PDI): בלעדיו התיקיות בעברית וב-Latin
      // מתערבבות בטקסט מימין לשמאל, והנתיב נקרא בסדר הפוך.
      await showNotice(
        `המשחק נשמר בקובץ:\n\u2066${res.path ?? ''}\u2069${rosterLine}\n\nבמחשב אחר פותחים אותו ב«📦 פתיחת קובץ משחק (ZIP)» שבמסך הפתיחה.`,
        { title: 'הקובץ מוכן' },
      );
    } else if (!('canceled' in res && res.canceled)) {
      await showNotice(`לא הצלחנו לשמור את הקובץ: ${res.error ?? ''}`, { title: 'הייצוא נכשל' });
    }
  };
  const openNewGame = () => {
    // הכפתור נעול כשהמנהל לא אישר; גם התהליך הראשי בודק (game:create).
    if (createLocked) return;
    guard('בניית משחק חדש', () => setNewGameOpen(true));
  };

  /** החלת קובץ משחק מעודכן: רענון חם באמצע משחק, או עדכון התצוגה לפני התחלה. */
  const applyGame = useCallback((loaded: GameFile) => {
    setError(null);
    if (gameStartedRef.current) {
      // רענון חם באמצע משחק: ממזגים קודם שמות/קבוצות מעודכנים אל המרשם השמור
      // (סינכרונית, לפני setGame) — ואז GameHost טוען את המרשם המעודכן יחד עם
      // התוכן החדש. הניקוד/ההצבעות/המיקום נשמרים ב-engine.updateGame.
      mergeUsersIntoRoster(loaded);
      setGame(loaded); // אותו id → GameHost מרענן בלי remount
    } else setPendingGame(loaded);
  }, []);

  const applyRawGame = useCallback(
    (raw: unknown) => {
      try {
        // רענון חם/פוש: טעינה סלחנית — שקופית שנשברה בעדכון מושמטת ולא מפילה את
        // הרענון. (מסך האזהרה מוצג רק בטעינה הראשונית, לא באמצע משחק חי.)
        applyGame(parseGameFileLenient(raw).game);
      } catch (e) {
        setError(`רענון מהפוש נכשל:\n${(e as Error).message}`);
      }
    },
    [applyGame],
  );

  /** משיכה חוזרת של קובץ המשחק מכתובת ‎?game=URL‎ והחלתו (בלי מטמון). */
  const refetchGame = useCallback(async () => {
    if (params.gameUrl === null) return;
    try {
      const response = await fetch(params.gameUrl, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`השרת החזיר ${response.status} ${response.statusText}`);
      }
      applyRawGame(await response.json());
    } catch (e) {
      setError(`רענון קובץ המשחק נכשל:\n${(e as Error).message}`);
    }
  }, [params, applyRawGame]);

  /**
   * משיכה טרייה של הקובץ לרענון השמות במשחק (GameHost, rosterRefresh.ts) — בלי
   * להחיל את התוכן ובלי שגיאה על המסך: כישלון = null, והמשחק ממשיך כמו שהוא.
   */
  const fetchLatestGame = useCallback(async (): Promise<GameFile | null> => {
    if (params.gameUrl === null) return null;
    try {
      const response = await fetch(params.gameUrl, { cache: 'no-store' });
      if (!response.ok) return null;
      return parseGameFileLenient(await response.json()).game;
    } catch {
      return null;
    }
  }, [params]);

  // ערוץ הפוש (postMessage תמיד; SSE/WebSocket אם סופק &push=)
  useEffect(() => {
    if (params.gameUrl === null && params.pushUrl === null) return;
    return openPushChannel({
      pushUrl: params.pushUrl,
      onRefetch: () => void refetchGame(),
      onGame: applyRawGame,
    });
  }, [params, refetchGame, applyRawGame]);

  // חסימת התחלה עד סיום טעינה (ברירת מחדל): אחרי "התחל" ממתינים לסיום ההורדה
  // (עם סבבי ניסיון-חוזר על כשל), ואז ספירה-לאחור קצרה לפני מסך ההתחברות.
  const STARTUP_COUNTDOWN = 3;
  const MAX_PRELOAD_ROUNDS = 6; // מקסימום סבבי ניסיון-חוזר לפני שממשיכים בכל זאת
  const [starting, setStarting] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [preloadNonce, setPreloadNonce] = useState(0);
  /** אחרי כמה שניות של המתנה מציעים "התחל בכל זאת" (שסתום ביטחון). */
  const STARTUP_SKIP_AFTER_MS = 15000;
  const [canSkipWait, setCanSkipWait] = useState(false);

  // טעינה מוקדמת של כל מדיית המשחק — מתחילה כבר במסך ההגדרות וממשיכה במשחק.
  const mediaPreload = useMediaPreload(game ?? pendingGame, preloadNonce);

  const preloadReady =
    mediaPreload.done && (mediaPreload.failed === 0 || preloadNonce >= MAX_PRELOAD_ROUNDS);
  const preloadRetrying =
    mediaPreload.done && mediaPreload.failed > 0 && preloadNonce < MAX_PRELOAD_ROUNDS;

  // בזמן חסימה: אם ההורדה "הסתיימה" אך יש כשלונות — מנסים שוב סבב נוסף (נכסים
  // שכבר במטמון מסתיימים מיד; רק הנכשלים מנסים שוב), עד MAX_PRELOAD_ROUNDS.
  useEffect(() => {
    if (!starting || !preloadRetrying) return undefined;
    const t = window.setTimeout(() => setPreloadNonce((n) => n + 1), 1500);
    return () => window.clearTimeout(t);
  }, [starting, preloadRetrying]);

  // כשהטעינה מוכנה (או מיצינו את הניסיונות) — פותחים ספירה-לאחור בזמן הפענוח.
  useEffect(() => {
    if (starting && preloadReady && countdown === null) setCountdown(STARTUP_COUNTDOWN);
  }, [starting, preloadReady, countdown]);

  // שסתום ביטחון: מדיה כבדה מקבלת זמן אמיתי להסתיים (כדי שהנגינה תהיה מהמטמון
  // ולא הזרמה חיה מקרטעת), אבל אחרי המתנה סבירה מציעים למנחה להתחיל בכל זאת —
  // כך CDN איטי/תקוע לעולם לא כולא אותו במסך הטעינה.
  useEffect(() => {
    if (!starting) {
      setCanSkipWait(false);
      return undefined;
    }
    const t = window.setTimeout(() => setCanSkipWait(true), STARTUP_SKIP_AFTER_MS);
    return () => window.clearTimeout(t);
  }, [starting]);

  // טיק הספירה-לאחור; ב-0 נכנסים למשחק (מסך ההתחברות).
  useEffect(() => {
    if (countdown === null) return undefined;
    if (countdown <= 0) {
      if (pendingGame !== null) setGame(pendingGame);
      setStarting(false);
      setCountdown(null);
      setPreloadNonce(0);
      return undefined;
    }
    const t = window.setTimeout(() => setCountdown((c) => (c === null ? null : c - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [countdown, pendingGame]);

  // -------------------------------------------------------------------------
  // המחשב הזה מול מערכת יצירת המשחקים: משחק שהמנהל שלח למחשב יורד כמו קוד
  // שהוקלד, ועדכון שלו יורד כשהמשחק שונה במערכת. מה עושים ומתי — ב-
  // devicePlan.ts; כאן רק החיבור למסך. משחק חי לעולם אינו מופרע.
  // -------------------------------------------------------------------------
  const deviceOn = desktopApp && canUseDevice();
  useEffect(() => (deviceOn ? onDeviceState(setDeviceState) : undefined), [deviceOn]);
  useEffect(() => (deviceOn ? onDeviceDownloadProgress(setDeviceProgress) : undefined), [deviceOn]);

  // כל לחיצה או מקש = המפעיל כאן ובוחר בעצמו; מעכשיו רק הודעות, בלי פתיחה לבד.
  useEffect(() => {
    if (!deviceOn) return undefined;
    const acted = () => {
      operatorActedRef.current = true;
    };
    window.addEventListener('pointerdown', acted, true);
    window.addEventListener('keydown', acted, true);
    return () => {
      window.removeEventListener('pointerdown', acted, true);
      window.removeEventListener('keydown', acted, true);
    };
  }, [deviceOn]);

  // הספרייה נקראת מחדש אחרי כל בדיקה ואחרי כל הורדה של המחשב: הבדיקה רושמת
  // לכל חבילה ישנה איזה משחק היא (libraryBackfill), ובלי הקריאה הזו משחק
  // שכבר במחשב היה נראה חדש ויורד שוב.
  const deviceCheckedAt = deviceState?.checkedAt ?? null;
  const deviceBusyCode = deviceState?.downloading?.code ?? null;
  useEffect(() => {
    if (deviceCheckedAt === null || deviceBusyCode !== null) return undefined;
    let alive = true;
    setLibraryAt(null);
    void gameLibrary().then((list) => {
      if (!alive) return;
      setLibrary(list);
      setLibraryAt(deviceCheckedAt);
    });
    return () => {
      alive = false;
    };
  }, [deviceCheckedAt, deviceBusyCode]);

  const onScreenGameId = (game ?? pendingGame)?.id ?? null;
  const deviceItems = useMemo(
    () =>
      deviceState === null || deviceState.state === 'off'
        ? []
        : planDelivery(deviceState.games, library, { code: currentCode, gameId: onScreenGameId }),
    [deviceState, library, currentCode, onScreenGameId],
  );
  const deviceFailed = (item: DeliveryItem) => (deviceAttemptsRef.current[attemptKey(item.game)] ?? 0) >= MAX_ATTEMPTS;

  /**
   * הורדה של משחק שנשלח למחשב. background — בלי לגעת במסך; foreground —
   * כמו קוד שהוקלד: המשחק שעל המסך (אם ההורדה תחליף אותו) נסגר, וכשההורדה
   * מסתיימת המשחק נפתח. כישלון או עצירה מחזירים את מה שהיה על המסך.
   */
  const runDeviceDownload = async (item: DeliveryItem, mode: 'background' | 'foreground', pendingOpen: boolean) => {
    const g = item.game;
    if (g.code === null) return;
    const key = attemptKey(g);
    const prev = mode === 'foreground' && currentCode !== null && pendingGame !== null ? { code: currentCode } : null;
    deviceStopRef.current = false;
    setDeviceTask({ code: g.code, name: g.name, mode });
    setDeviceProgress(null);
    if (mode === 'foreground') {
      setCodeError(null);
      if (item.targetOnScreen) closeLoadedGame();
    }
    const res = await deviceDownload({
      code: g.code,
      gameId: g.gameId,
      name: g.name,
      version: g.version,
      pendingOpen,
    });
    // הספרייה מתעדכנת לפני שהמשימה משתחררת — אחרת המשחק שזה עתה ירד היה
    // נראה עדיין "חדש" ויורד שוב.
    const list = await gameLibrary();
    setLibrary(list);
    setDeviceTask(null);
    setDeviceProgress(null);
    if (res.ok) {
      if (mode === 'foreground' && (await openFromLibrary(g.code)) && prev !== null) {
        setDeviceNotice({ kind: 'updated', name: g.name });
      }
      return;
    }
    if (res.aborted === true && deviceStopRef.current) {
      // המפעיל עצר: לא מנסים שוב לבד בהפעלה הזו, ולא פותחים שום דבר לבד.
      operatorActedRef.current = true;
      deviceAttemptsRef.current = { ...deviceAttemptsRef.current, [key]: MAX_ATTEMPTS };
    } else if (res.aborted === true || res.busy === true) {
      // נעצר בגלל משחק שהתחיל או הורדה של המפעיל — ימשיך מאותה נקודה אחר כך.
      deviceTriedRef.current.delete(key);
    } else {
      const n = (deviceAttemptsRef.current[key] ?? 0) + 1;
      deviceAttemptsRef.current = { ...deviceAttemptsRef.current, [key]: n };
      if (mode === 'foreground' && prev === null) setCodeError(res.error ?? 'הורדת המשחק נכשלה');
      else if (n >= MAX_ATTEMPTS || mode === 'foreground') {
        setDeviceNotice({ kind: 'failed', name: g.name, error: res.error ?? 'שגיאה לא ידועה' });
      }
    }
    setDeviceAttemptsTick((t) => t + 1);
    if (prev !== null && item.targetOnScreen) await openFromLibrary(prev.code);
  };

  /** פתיחת משחק שנשלח למחשב וכבר הורד. auto = בלי שהמפעיל ביקש (מוצגת הודעה). */
  const openDelivered = async (item: DeliveryItem, auto: boolean) => {
    const code = item.copy?.code;
    if (code === undefined) return;
    const prev = currentCode !== null && pendingGame !== null ? { code: currentCode, name: pendingGame.name } : null;
    setDeviceNotice(null);
    const opened = await openFromLibrary(code);
    refreshLibrary(); // "ממתין לפתיחה" ירד מהמשחק שנפתח
    if (opened && auto) {
      setDeviceNotice({ kind: 'opened', name: item.game.name, prevCode: prev?.code ?? null, prevName: prev?.name ?? '' });
    }
  };

  const runDeliveryAction = (action: DeliveryAction, auto: null | 'any' | string, cycle: number) => {
    const { item } = action;
    if (action.type === 'open') {
      autoUsedRef.current = true;
      void openDelivered(item, true);
      return;
    }
    deviceTriedRef.current.set(attemptKey(item.game), cycle);
    if (action.type === 'foreground') {
      autoUsedRef.current = true;
      void runDeviceDownload(item, 'foreground', false);
      return;
    }
    // הורדה שהתחילה בפתיחת התוכנה — המשחק ייפתח לבד כשתסתיים (אם המפעיל לא נגע).
    if (auto === 'any' && item.kind === 'new' && autoCandidateRef.current === null) {
      autoCandidateRef.current = item.game.gameId.toLowerCase();
    }
    void runDeviceDownload(item, 'background', action.pendingOpen);
  };

  // הצעד הבא: אחרי כל בדיקה, כל הורדה וכל שינוי במסך.
  useEffect(() => {
    if (!deviceOn || deviceState === null || deviceState.checkedAt === null) return;
    // מחשב מושבת אינו מוריד ואינו פותח דבר (השרת ממילא לא שולח לו משחקים).
    if (deviceState.blocked) return;
    if (libraryAt !== deviceState.checkedAt) return;
    const cycle = deviceState.checkedAt;
    const quiet = game === null && !starting && sealConfig === null && sealTool === false && !showSeal;
    const busy = deviceTask !== null || deviceState.downloading !== null || downloading !== null;
    // פתיחה לבד רק כשהמסך פנוי לזה: אין חלון פתוח, ואין משחק מקובץ ZIP שנבחר ידנית.
    const calm =
      quiet &&
      !editorOpen &&
      !newGameOpen &&
      !guideOpen &&
      locked === null &&
      loadNotice === null &&
      error === null &&
      (pendingGame === null || currentCode !== null);
    let auto: null | 'any' | string = null;
    if (calm && !operatorActedRef.current && !autoUsedRef.current) {
      auto = Date.now() - launchedAtRef.current < DEVICE_AUTO_WINDOW_MS ? 'any' : autoCandidateRef.current;
    }
    const action = nextDeliveryAction(deviceItems, {
      quiet,
      busy,
      auto,
      attempts: (k) => (deviceTriedRef.current.get(k) === cycle ? MAX_ATTEMPTS : (deviceAttemptsRef.current[k] ?? 0)),
    });
    if (action !== null) runDeliveryAction(action, auto, cycle);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runDeliveryAction נבנית מחדש בכל רינדור; התלויות הן המצב שעליו היא מחליטה
  }, [
    deviceOn,
    deviceState,
    libraryAt,
    deviceItems,
    game,
    starting,
    deviceTask,
    downloading,
    editorOpen,
    newGameOpen,
    guideOpen,
    locked,
    loadNotice,
    error,
    pendingGame,
    currentCode,
    sealConfig,
    sealTool,
    showSeal,
    deviceAttemptsTick,
  ]);

  // משחק מתחיל: הורדה ברקע נעצרת (מה שירד נשמר), שלא תתחרה ברשת של הטלפונים.
  useEffect(() => {
    if ((game !== null || starting) && deviceTask?.mode === 'background') deviceCancel();
  }, [game, starting, deviceTask]);

  // «השבתת התוכנה»: רק אחרי שהמערכת אמרה במפורש שהמחשב הזה מושבת (נשמר במחשב,
  // ולכן גם בלי רשת). משחק שרץ, עורך פתוח ובניית משחק חדש אינם נקטעים — מסך
  // הנעילה מופיע כשהם נסגרים. הורדה של משחק שנשלח למחשב נעצרת.
  const deviceBlocked = deviceOn && deviceState?.blocked === true;
  const deviceLocked = deviceLockShown({
    blocked: deviceBlocked,
    playing: game !== null || starting,
    editing: editorOpen || newGameOpen,
  });
  useEffect(() => {
    if (deviceBlocked && deviceTask !== null) deviceCancel();
  }, [deviceBlocked, deviceTask]);
  useEffect(() => {
    if (game !== null) setDeviceNotice(null);
  }, [game]);

  /** "עדכון" / "הורדה" / "טעינת העדכון" שהמפעיל ביקש — כמו קוד שהוקלד. */
  const loadDelivered = async (item: DeliveryItem) => {
    if (item.game.code === null) return;
    if (
      (item.edited || (item.targetOnScreen && item.screenEdited)) &&
      !(await askConfirm(
        `העותק של "${item.game.name || 'המשחק'}" במחשב נערך כאן. טעינת העדכון תחליף אותו, והשינויים שנעשו במחשב יימחקו. להמשיך?`,
        { confirmLabel: 'טעינת העדכון', danger: true },
      ))
    ) {
      return;
    }
    guard('טעינת משחק שנשלח למחשב', () => {
      const key = attemptKey(item.game);
      deviceAttemptsRef.current = { ...deviceAttemptsRef.current, [key]: 0 };
      deviceTriedRef.current.delete(key);
      setDeviceNotice(null);
      void runDeviceDownload(item, 'foreground', false);
    });
  };
  const stopDeviceDownload = () => {
    deviceStopRef.current = true;
    deviceCancel();
  };

  /** מה המנהל אישר למחשב הזה. נשמר במחשב — בלי רשת נשאר מה שהתקבל. */
  const devicePerms = deviceState?.permissions ?? null;
  const deviceNumber = deviceState?.device?.id ? formatDeviceId(deviceState.device.id) : null;
  const lockText = (what: string) =>
    `${what} במחשב הזה דורשת אישור מהמנהל במערכת יצירת המשחקים${deviceNumber !== null ? ` (מספר המחשב: ${deviceNumber})` : ''}`;
  /** למה המשחק שעל המסך רץ עם שחקני דמה בלבד (signatureLock), ומה עושים. */
  const signatureLockText = (why: 'changed' | 'unsigned' | 'expired') =>
    why === 'expired'
      ? `תוקף המשחק הזה הסתיים${sealUntil !== null ? ` (${formatSealUntil(sealUntil)})` : ''}, ולכן הוא נפתח במצב דמה בלבד. לחידוש פנו לחוויה בקליק.`
      : sealConfig !== null
      ? 'קובץ המשחק שבתוכנה הזו שונה אחרי שנוצר, ולכן הוא נפתח במצב דמה בלבד. כדי לשחק עם שלטים או טלפונים, צרו את קובץ ה-EXE מחדש במערכת יצירת המשחקים.'
      : `${why === 'changed' ? 'קובץ המשחק שונה אחרי שהורד מהמערכת' : 'לקובץ המשחק אין חתימה של המערכת'}, ולכן הוא נפתח במצב דמה בלבד. כדי לשחק עם שלטים או טלפונים, הורידו את המשחק מחדש עם הקוד שלו.${deviceNumber !== null ? ` (מספר המחשב: ${deviceNumber})` : ''}`;
  const createLocked = deviceOn && devicePerms?.createGame !== true;
  const editLocked = deviceOn && !(devicePerms?.editGame === true || (currentLocal && devicePerms?.createGame === true));
  /**
   * «בדיקת ריסיברים» — כלי בדיקה, לא ללקוחות: רק ב-EXE של Windows, לא במשחק סגור,
   * ורק במחשב שהמנהל אישר לו בנייה או עריכה (בלי בדיקת מחשבים — מחשב פיתוח).
   * הפתיחה עוברת גם בקוד הגישה של המחשב.
   */
  const receiverLabAllowed =
    desktopApp &&
    sealConfig === null &&
    canUseReceiverLab() &&
    (!deviceOn || devicePerms?.createGame === true || devicePerms?.editGame === true);
  const openReceiverLab = () => guard('בדיקת ריסיברים', () => setReceiverLabOpen(true));
  // במהדורה החינמית אין מחשב במערכת: אין משחקים שנשלחים אליו, והשם לא נשמר
  // (device:rename סגור). המספר מוצג בשורת הגרסה.
  const showDevicePanel =
    !IS_FREE_EDITION &&
    deviceOn &&
    deviceState !== null &&
    deviceState.device !== null &&
    deviceState.state !== 'off' &&
    (deviceState.state !== 'unavailable' || deviceState.device.registered);
  const fgDevice = deviceTask?.mode === 'foreground' ? deviceTask : null;
  const bgDeviceName =
    deviceTask?.mode === 'background' ? deviceTask.name || 'משחק' : (deviceState?.downloading?.name ?? null);

  // ב-URL הציבורי בלי קובץ משחק (‎?game=‎) מפנים לאתר הראשי במקום להציג את בורר
  // קבצי הבדיקה — כדי שלא ישחקו בקבצים שנועדו רק לנסיון. פיתוח מקומי ו-EXE אופליין
  // אינם מושפעים (ראו shouldRedirectHome).
  const redirectHome =
    typeof window !== 'undefined' &&
    shouldRedirectHome({
      protocol: window.location.protocol,
      hostname: window.location.hostname,
      hasGameUrl: params.gameUrl !== null,
    });
  useEffect(() => {
    if (redirectHome) window.location.replace(MAIN_SITE_URL);
  }, [redirectHome]);
  if (redirectHome) {
    return (
      <Shell>
        <div className="screen">
          <div className="screen-content">
            <div className="spinner" />
            <p className="opening-hint">מעבירים אתכם לאתר הראשי…</p>
          </div>
        </div>
      </Shell>
    );
  }

  // המהדורה החינמית: בלי המייל של מי שמפעיל את התוכנה ואישור תנאי השימוש המסך הראשי אינו נפתח.
  if (IS_FREE_EDITION && deviceOn && deviceState !== null && deviceState.freeEmail === null && game === null) {
    return (
      <Shell>
        <FreeEmailScreen onSave={desktopSetFreeEmail} initialEmail={deviceState.freeSavedEmail ?? ''}>
          <VersionLine status={updateStatus} deviceId={deviceState.device?.id ?? null} />
        </FreeEmailScreen>
      </Shell>
    );
  }

  if (deviceLocked && deviceState !== null) {
    return (
      <Shell>
        <DeviceLockScreen
          state={deviceState}
          onRetry={() => void deviceSyncNow()}
          onQuit={canQuit() ? desktopQuit : null}
        >
          {updateStatus !== null && <UpdateBadge status={updateStatus} />}
          <VersionLine status={updateStatus} deviceId={deviceState.device?.id ?? null} />
        </DeviceLockScreen>
      </Shell>
    );
  }

  if (hash === '#debug') return <DebugApp />;

  if (game !== null) {
    return (
      <>
        <GameHost
          key={game.id}
          game={game}
          settings={settings}
          onSettingsChange={persistAndSetSettings}
          onRequestRefresh={() => void refetchGame()}
          voteServerUrl={params.voteServer ?? VOTE_SERVER_URL}
          offline={offline}
          onApplyGame={applyRawGame}
          clickerSave={clickerSave.view}
          onRosterChange={clickerSave.nudge}
          onReleaseClickers={clickerSave.release}
          onMoveClickers={clickerSave.move}
          demoOnly={signatureLock !== null}
          fetchLatestGame={params.gameUrl !== null && !offline ? fetchLatestGame : undefined}
        />
        {/* בזמן משחק — עיגול זעיר בפינה, לא פס מלא שמכער את המסך */}
        {!mediaPreload.done && <MediaLoadDot {...mediaPreload} />}
      </>
    );
  }

  if (receiverLabOpen && receiverLabAllowed) {
    return (
      <Shell bare fullWindow>
        <ReceiverLab onClose={() => setReceiverLabOpen(false)} />
      </Shell>
    );
  }

  // מסך ההגדרות — המסך הראשון אחרי טעינת משחק
  if (pendingGame !== null) {
    // חסימת התחלה עד סיום טעינה: מסך פתיחה עם התקדמות/ניסיונות-חוזרים וספירה.
    if (starting) {
      return (
        <Shell root={themeRootProps(pendingGame.setting)}>
          <StartupOverlay
            logo={pendingGame.setting.logo.src}
            preload={mediaPreload}
            retrying={preloadRetrying}
            countdown={countdown}
            countdownFrom={STARTUP_COUNTDOWN}
            {...(canSkipWait && countdown === null
              ? { onStartAnyway: () => setCountdown(0) }
              : {})}
          />
        </Shell>
      );
    }
    // מדריך הווידאו — על כל החלון, מעל מסך ההגדרות שממנו נפתח.
    if (guideOpen) {
      return (
        <Shell bare fullWindow root={themeRootProps(pendingGame.setting)}>
          <GuideScreen onClose={() => setGuideOpen(false)} />
        </Shell>
      );
    }
    // עורך המשחק המקומי — על כל החלון, מעל מסך ההגדרות שממנו נפתח.
    if (editorOpen) {
      return (
        <Shell bare fullWindow root={themeRootProps(pendingGame.setting)}>
          <GameEditor
            game={pendingGame}
            onApply={(edited) => setPendingGame(edited)}
            onClose={() => setEditorOpen(false)}
            licenseEditable={currentLocal}
          />
        </Shell>
      );
    }
    return (
      <Shell root={themeRootProps(pendingGame.setting)}>
        <SettingsScreen
          game={pendingGame}
          initial={settings}
          mode="start"
          allowDemo={params.demo || offline}
          offline={offline}
          qrAvailable={!offline && (pendingGame.room ?? '') !== ''}
          {...(sealConfig !== null ? { sealConfig } : {})}
          {...(signatureLock !== null ? { demoOnly: signatureLockText(signatureLock) } : {})}
          {...(sealConfig !== null && sealUntil !== null ? { sealUntilText: formatSealUntil(sealUntil) } : {})}
          {...(desktopApp && sealConfig === null ? { onPickAnother: () => guard('החלפת המשחק', pickAnotherGame) } : {})}
          {...(desktopApp && sealConfig === null && canCreateGame() ? { onNewGame: openNewGame } : {})}
          {...(IS_FREE_EDITION && desktopApp && sealConfig === null && canExportGame()
            ? { onExportGame: () => void exportCurrentGame() }
            : {})}
          {...(receiverLabAllowed ? { onReceiverLab: openReceiverLab } : {})}
          {...(createLocked ? { newGameLocked: lockText('בניית משחק חדש') } : {})}
          {...(currentLocal && sealConfig === null ? { sources: licenseSources(pendingGame) } : {})}
          {...(offline && sealConfig === null && canSaveEdits()
            ? { onEditGame: () => guard('עריכת המשחק', () => setEditorOpen(true)) }
            : {})}
          {...(editLocked ? { editLocked: lockText('עריכה') } : {})}
          {...(deviceOn
            ? {
                overlay: (
                  <DeviceNotices
                    notice={deviceNotice}
                    items={deviceItems}
                    downloadingName={bgDeviceName}
                    progress={deviceProgress}
                    onDismiss={() => setDeviceNotice(null)}
                    onBack={(code) => {
                      setDeviceNotice(null);
                      void openFromLibrary(code);
                    }}
                    onOpen={(item) => guard('החלפת המשחק', () => void openDelivered(item, false))}
                    onLoad={(item) => void loadDelivered(item)}
                    onCancel={stopDeviceDownload}
                  />
                ),
              }
            : {})}
          {...(offline ? { onOpenGuide: () => setGuideOpen(true) } : {})}
          {...(pendingNarration
            ? {
                narration: {
                  muted: narrationPrefs.muted,
                  volume: narrationPrefs.volume,
                  onMutedChange: narrationPrefs.setMuted,
                  onVolumeChange: narrationPrefs.setVolume,
                },
              }
            : {})}
          onSave={(saved) => {
            persistAndSetSettings(saved);
            // ברירת מחדל — חוסמים עד סיום טעינה (מסך פתיחה + ספירה); עם ההגדרה
            // "אפשר להתחיל מיד" — מעבר ישיר למשחק כמו קודם.
            if (saved.allowStartBeforeLoad) setGame(pendingGame);
            else setStarting(true);
          }}
        />
        {updateStatus !== null && <UpdateBadge status={updateStatus} />}
        <VersionLine status={updateStatus} deviceId={deviceState?.device?.id ?? null} />
        {gateLayer}
        {newGameLayer}
        {mediaIssues.length > 0 && !mediaAlertDismissed && (
          <MediaIssuesAlert issues={mediaIssues} onClose={() => setMediaAlertDismissed(true)} />
        )}
        {!mediaPreload.done && (
          <MediaLoadBar {...mediaPreload} startsImmediately={settings.allowStartBeforeLoad} />
        )}
      </Shell>
    );
  }

  if (remoteLoading) {
    return (
      <Shell>
        <div className="screen">
          <div className="screen-content">
            <div className="spinner" />
            <p className="opening-hint">טוען קובץ משחק מהכתובת...</p>
          </div>
        </div>
      </Shell>
    );
  }

  // מסך אזהרה — נמצאו שקופיות פגומות בודדות, אך שאר המשחק תקין. מציגים מה לתקן
  // בעמוד יצירת המשחק, ומאפשרים לדלג עליהן ולשחק בכל זאת בשאר השקופיות.
  if (loadNotice !== null) {
    const { game: noticeGame, dropped } = loadNotice;
    return (
      <Shell root={themeRootProps(noticeGame.setting)}>
        <ErrorScreen
          variant="warning"
          title={`נמצאו ${dropped.length} שקופיות בעייתיות`}
          issues={dropped}
          note="יש לתקן את השקופיות האלו בעמוד יצירת המשחק. אפשר לדלג עליהן ולשחק כרגיל בשאר השקופיות."
          onContinue={() => {
            setPendingGame(noticeGame);
            setLoadNotice(null);
          }}
          continueLabel="דלג על השקופיות הבעייתיות והמשך"
          onBack={params.gameUrl === null ? () => setLoadNotice(null) : undefined}
        />
      </Shell>
    );
  }

  // מסך שגיאה עצמאי — טעינת המשחק נכשלה. מחליף את בורר קבצי-הבדיקה כדי שיוצג רק
  // *מה* נכשל (רלוונטי במיוחד בטעינה מקישור באירוע חי). בטעינה מקישור מציעים
  // "נסה שוב" (טעינה מחדש); בבורר המקומי — "חזרה לבחירת קובץ".
  if (error !== null) {
    return (
      <Shell>
        <ErrorScreen
          variant="error"
          title="לא ניתן לפתוח את המשחק"
          message={error}
          onRetry={params.gameUrl !== null ? () => window.location.reload() : undefined}
          onBack={params.gameUrl === null ? () => setError(null) : undefined}
        />
      </Shell>
    );
  }

  // מסך פתיחה. ב-EXE (אופליין) — רק טעינת ZIP, מעוצב כמו מסכי האונליין; משחקי
  // הדוגמה וטעינת ה-JSON שייכים לפיתוח/אונליין ואינם מוצגים ב-EXE.
  const zipInput = (
    <input
      ref={zipInputRef}
      type="file"
      accept=".zip,application/zip"
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setError(null);
        loadZipFile(file);
      }}
    />
  );

  /**
   * בורר הקבצים נפתח בלחיצה על ה-label, ולכן אי אפשר "לעטוף" אותו — עוצרים את
   * הלחיצה, מבקשים קוד, ורק אז פותחים אותו בתוכנה.
   */
  const onPickZip = (e: React.MouseEvent) => {
    // משחק שנשלח למחשב יורד ויפתח מיד כשיסתיים — קובץ אחר עכשיו היה מוחלף בו.
    if (fgDevice !== null) {
      e.preventDefault();
      return;
    }
    // הלחיצה שהתוכנה עצמה שולחת לבורר אחרי הקוד עוברת גם דרך ה-label (הבורר
    // בתוכו). בלי זה היא נעצרה כאן שוב: הבורר לא נפתח, והחלון ביקש קוד מחדש.
    if (e.target === zipInputRef.current) return;
    if (gate?.enabled !== true) return;
    e.preventDefault();
    guard('טעינת קובץ משחק', () => zipInputRef.current?.click());
  };

  // כלי החתימה נפתח ישר על מסכו. ב-SealEXE אין "חזרה" — אין מאחוריו משחק.
  if (desktopApp && showSeal) {
    return (
      <Shell bare>
        <SealScreen {...(sealTool === true ? {} : { onBack: () => setShowSeal(false) })} />
        {updateStatus !== null && <UpdateBadge status={updateStatus} />}
        <VersionLine status={updateStatus} />
      </Shell>
    );
  }

  // סרטוני ההדרכה גם לפני שנטען משחק: מי שפותח את התוכנה בפעם הראשונה מתחיל כאן.
  if (desktopApp && guideOpen) {
    return (
      <Shell bare fullWindow>
        <GuideScreen onClose={() => setGuideOpen(false)} />
      </Shell>
    );
  }

  /** בנייה מאפס, בלי מערכת יצירת המשחקים — מאחורי קוד הגישה (בתוכנה המלאה). */
  const newGameButton = canCreateGame() ? (
    <button
      type="button"
      className={IS_FREE_EDITION ? 'offline-open-new offline-open-new--primary' : 'offline-open-new'}
      disabled={downloading !== null || fgDevice !== null || createLocked}
      onClick={openNewGame}
    >
      {createLocked ? '🔒' : '✨'} בניית משחק חדש
    </button>
  ) : null;

  if (desktopApp) {
    return (
      <Shell>
        <div className="screen settings-screen offline-open-screen">
          <div className="screen-content offline-open">
            <div className="offline-open-card">
              <div className="offline-open-icon" aria-hidden="true">
                🎯
              </div>
              <h1 className="offline-open-title">מנוע הטריוויה</h1>
              {IS_FREE_EDITION && <span className="offline-open-edition">מהדורה חינמית</span>}
              <p className="offline-open-lead">
                {IS_FREE_EDITION && canCreateGame() ? (
                  <>
                    בנו כאן משחק טריוויה משלכם עם שאלות, תמונות וסרטונים
                    <br />
                    או פתחו משחק שקיבלתם בקובץ
                  </>
                ) : (
                  <>
                    {canDownloadByCode()
                      ? 'בחרו קובץ משחק (ZIP), או הקלידו את קוד המשחק כדי למשוך אותו מהשרת'
                      : 'בחרו את קובץ המשחק (ZIP) כדי להתחיל'}
                    {canCreateGame() && !createLocked && <><br />או בנו כאן משחק חדש מאפס</>}
                  </>
                )}
              </p>
              {/* במהדורה החינמית בונים משחקים לבד, ולכן הבנייה היא הפעולה הראשית. */}
              {IS_FREE_EDITION && newGameButton}
              <label
                className={
                  IS_FREE_EDITION && canCreateGame()
                    ? 'picker-button offline-open-load offline-open-load--secondary'
                    : 'picker-button offline-open-load'
                }
                onClick={onPickZip}
              >
                📦 {IS_FREE_EDITION ? 'פתיחת קובץ משחק (ZIP)' : 'טעינת משחק (ZIP)'}
                {zipInput}
              </label>

              {/* חלופה: משיכת המשחק מהשרת לפי קוד — בלי להעביר קובץ ידנית. */}
              {canDownloadByCode() && (
                <form
                  className="offline-open-code"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (gameCode.trim() === '' || downloading !== null || fgDevice !== null) return;
                    guard('טעינת משחק לפי קוד', () => void loadFromCode(gameCode));
                  }}
                >
                  <span className="offline-open-code-or">או</span>
                  <input
                    type="text"
                    dir="ltr"
                    inputMode="numeric"
                    placeholder="קוד משחק"
                    value={gameCode}
                    disabled={downloading !== null || fgDevice !== null}
                    onChange={(e) => {
                      setGameCode(e.target.value);
                      setCodeError(null);
                    }}
                  />
                  <button type="submit" disabled={gameCode.trim() === '' || downloading !== null || fgDevice !== null}>
                    ☁ טען מהשרת
                  </button>
                </form>
              )}
              {!IS_FREE_EDITION && newGameButton}
              {/* נעול עד שהמנהל מאשר את המחשב — גם בלי רשת, לפי האישור האחרון שהתקבל. */}
              {canCreateGame() && createLocked && <p className="offline-open-lock">🔒 {lockText('בניית משחק חדש')}</p>}
              <GuideButton onClick={() => setGuideOpen(true)} />
              {downloading !== null && <DownloadBar progress={downloading} />}
              {/* משחק שנשלח למחשב יורד ונפתח — כמו קוד שהוקלד */}
              {fgDevice !== null && (
                <div className="offline-open-dl">
                  <p className="offline-open-note">📥 משחק שנשלח למחשב הזה: {fgDevice.name || 'משחק'}</p>
                  <DownloadBar progress={deviceProgress ?? { phase: 'connect' }} />
                  <button type="button" className="offline-open-clear" onClick={stopDeviceDownload}>
                    עצירת ההורדה
                  </button>
                </div>
              )}
              {codeError !== null && <p className="offline-open-error">{codeError}</p>}

              {/* משחקים שכבר הורדו — פתיחה מיידית בלי רשת ובלי הורדה מחדש. */}
              {library.length > 0 && downloading === null && fgDevice === null && (
                <section className="lib">
                  <h2 className="lib-title">
                    {library.some((g) => g.local || g.fromFile) ? 'המשחקים במחשב' : 'משחקים שהורדו למחשב'}
                  </h2>
                  <ul className="lib-list">
                    {library.map((g) => (
                      <li key={g.code} className="lib-item">
                        <button
                          type="button"
                          className="lib-open"
                          title={g.local || g.fromFile ? `פתיחת ${g.name || 'המשחק'}` : `פתיחת ${g.name || g.code} — בלי הורדה מחדש`}
                          onClick={() => guard('החלפת המשחק', () => void openFromLibrary(g.code))}
                        >
                          <span className="lib-name">{g.name || `משחק ${g.code}`}</span>
                          <span className="lib-meta">
                            {g.local ? (
                              // נבנה במחשב: אין קוד בשרת להציג, ואין "הורדה מחדש".
                              <>
                                ✨ נבנה במחשב
                                {g.savedAt > 0 && ` · ${new Date(g.savedAt).toLocaleDateString('he-IL')}`}
                              </>
                            ) : g.fromFile ? (
                              // נפתח מקובץ ZIP: אין קוד בשרת, ואין "הורדה מחדש".
                              <>
                                📦 נפתח מקובץ
                                {g.savedAt > 0 && ` · ${new Date(g.savedAt).toLocaleDateString('he-IL')}`}
                                {g.size > 0 && ` · ${(g.size / 1048576).toFixed(0)}MB`}
                              </>
                            ) : (
                              <>
                                קוד {g.code}
                                {g.savedAt > 0 && ` · הורד ${new Date(g.savedAt).toLocaleDateString('he-IL')}`}
                                {g.size > 0 && ` · ${(g.size / 1048576).toFixed(0)}MB`}
                              </>
                            )}
                          </span>
                        </button>
                        {!g.local && !g.fromFile && (
                          <button
                            type="button"
                            className="lib-refresh"
                            title="הורדה מחדש מהשרת (אם המשחק עודכן)"
                            onClick={() => guard('הורדת המשחק מחדש', () => void loadFromCode(g.code, true))}
                          >
                            ⟳
                          </button>
                        )}
                        <button
                          type="button"
                          className="lib-del"
                          title="מחיקה מהמחשב"
                          onClick={() => guard('מחיקת משחק', () => void removeFromLibrary(g))}
                        >
                          🗑
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className="lib-hint">
                    פתיחה מכאן היא מיידית ואינה דורשת אינטרנט.
                    {library.some((g) => !g.local && !g.fromFile) &&
                      ' אם ערכתם את המשחק באתר מאז ההורדה — לחצו ⟳ כדי למשוך את הגרסה המעודכנת.'}
                  </p>
                </section>
              )}
              {error !== null && <p className="offline-open-error">{error}</p>}
              {canGate() && gate?.configured === true && (
                <button
                  type="button"
                  className="offline-open-clear gate-link"
                  // כשאין קוד — פותחים שוב את חלון ההגדרה (אותו מסלול של
                  // ההתקנה); כשיש — חלון החלפה שדורש את הקוד הנוכחי.
                  onClick={() =>
                    gate.enabled
                      ? setChangeGate(true)
                      : setGate({ configured: false, enabled: false })
                  }
                >
                  🔒 {gate.enabled ? 'שינוי קוד הגישה' : 'הגדרת קוד גישה'}
                </button>
              )}
              {updateStatus !== null && <UpdateBadge status={updateStatus} />}
              <VersionLine status={updateStatus} deviceId={deviceState?.device?.id ?? null} />
              {gateLayer}
              {newGameLayer}
              {sealCapable && (
                <button
                  type="button"
                  className="offline-open-seal"
                  onClick={() => setShowSeal(true)}
                >
                  🔏 חתום EXE — סגירת משחק לקובץ בודד
                </button>
              )}
              {receiverLabAllowed && (
                <button type="button" className="offline-open-clear" onClick={openReceiverLab}>
                  🔧 בדיקת ריסיברים
                </button>
              )}
              {canSaveReport() && (
                <button type="button" className="offline-open-clear" onClick={() => desktopOpenReports()}>
                  📊 תוצאות של משחקים קודמים
                </button>
              )}
              {canStreamMedia() && (
                <button
                  type="button"
                  className="offline-open-clear"
                  onClick={() => {
                    setMediaCleared(false);
                    void desktopMediaClear().then((ok) => setMediaCleared(ok));
                  }}
                >
                  🧹 נקה מדיה זמנית מהדיסק
                </button>
              )}
              {mediaCleared && (
                <p className="offline-open-note">
                  המדיה הזמנית נוקתה. הגיבויים וקבצי התוצאות נשמרו כרגיל.
                </p>
              )}
            </div>
          </div>
          {showDevicePanel && deviceState !== null && (
            <DevicePanel
              state={deviceState}
              items={deviceItems}
              downloadingCode={deviceTask?.code ?? deviceState.downloading?.code ?? null}
              progress={deviceProgress}
              failed={deviceFailed}
              busy={downloading !== null || fgDevice !== null}
              screenCode={currentCode}
              onSync={() => void deviceSyncNow()}
              onRename={(name) => guard('שינוי שם המחשב', () => void deviceRename(name))}
              onOpen={(item) => guard('החלפת המשחק', () => void openDelivered(item, false))}
              onLoad={(item) => void loadDelivered(item)}
              onCancel={stopDeviceDownload}
            />
          )}
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="screen">
        <div className="screen-content">
          <h1 className="opening-title">חוויה בקליק</h1>
          <p className="opening-hint">בחרו קובץ משחק</p>
          <div className="picker-buttons">
            {Object.keys(RAW_FIXTURES).map((name) => (
              <button key={name} className="picker-button" onClick={() => loadRaw(RAW_FIXTURES[name])}>
                {name}
              </button>
            ))}
          </div>
          <label className="picker-button picker-upload">
            📦 טעינת משחק אופליין (ZIP)
            {zipInput}
          </label>
          <label className="picker-button picker-upload picker-upload--secondary">
            העלאת game.json...
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                file
                  .text()
                  .then((text: string) => loadRaw(JSON.parse(text) as unknown))
                  .catch((e: unknown) => setError(`קריאת הקובץ נכשלה: ${(e as Error).message}`));
              }}
            />
          </label>
          <p className="opening-hint" style={{ opacity: 0.5 }}>
            טעינה מקישור: ‎?game=&lt;URL&gt;&amp;demo=1 · מסך דיבאג: ‎#debug
          </p>
        </div>
      </div>
    </Shell>
  );
}
