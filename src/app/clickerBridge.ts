/**
 * גשר קליקרי RF317 בצד ה-renderer. במצב EXE (Electron) ה-preload חושף את
 * `window.triviaDesktop` עם מנויים לאירועי לחיצה/סטטוס מהשרת המקומי (פורט 8090).
 * בדפדפן רגיל אין אובייקט כזה — הפונקציות מחזירות no-op ו-isDesktopClicker=false.
 */

export interface ClickerKeyEvent {
  type: 'key';
  /** מספר הכפתור: 1..8 = תשובות (כפתור 1 = תשובה 1); 0 = כפתור F. */
  button: number;
  /** מזהה הקליקר (Int16). */
  remoteId: number;
}
export interface ClickerStatusEvent {
  type: 'status';
  code: number;
  /** 'connected' | 'disconnected' | 'connecting' | 'not_connected' | 'unknown'. */
  status: string;
  /** הרכיב החדש בלבד: כמה רסיברים פתוחים עכשיו («התחבר לרסיברים מרובים»). */
  receivers?: number;
}
export type ClickerEvent = ClickerKeyEvent | ClickerStatusEvent;

/** מצב שרת הקליקרים המקומי — ראו clickerLink.ts. */
export type { ClickerServerState } from './clickerLink.ts';
import type { ClickerServerState } from './clickerLink.ts';
import { webClickerHub, webClickersEnabled } from './webClickers.ts';

/** התחברות/ניתוק של תוכנת הריסיבר (RF317SocketForm) לסוקט המקומי. */
export interface ReceiverClient {
  connected: boolean;
  who: string | null;
}

/** הגדרות משחק מוטבע ("סגור") ב-EXE — נקבעות בכלי החותמת בשרת. */
export interface SealConfig {
  /** קוד חדר לטלפונים ('' = בלי טלפונים). */
  room?: string;
  /** לאפשר שלטים (RF317). */
  allowClickers: boolean;
  /** לאפשר טלפונים (סוקט אונליין). */
  allowPhones: boolean;
  /** מגבלת משתתפים (null/undefined = כמו ב-JSON של המשחק). */
  limit?: number | null;
  /** שם המשחק (מטא). */
  name?: string;
}

/** משחק מוטבע ב-EXE, בלי הבייטים: ההגדרות שבסוף הקובץ וגודל ה-ZIP. */
export interface SealedGameInfo {
  config: SealConfig;
  size: number;
}

/**
 * מה החתימה של קובץ המשחק אומרת (electron/gameSignature.cjs). demoOnly: שחקני
 * דמה בלבד. why: 'changed' — הקובץ שונה אחרי שהמערכת חתמה עליו; 'unsigned' —
 * אין לו חתימה והמתג «לחייב חתימה על קובצי משחק» דולק.
 */
export interface GameSignatureInfo {
  state: 'valid' | 'invalid' | 'unsigned' | 'error';
  demoOnly: boolean;
  /** 'expired' — תוקף שהוגדר לקובץ הסגור (בקישור ההורדה) עבר. */
  why: 'changed' | 'unsigned' | 'expired' | null;
  /** עד מתי הקובץ הסגור בתוקף (ISO), או null — בלי הגבלת זמן. גרסה ישנה: חסר. */
  until?: string | null;
}

/**
 * משחק שנטען ב-main ישירות מהדיסק: המדיה כבר חולצה למטמון, וה-renderer מקבל
 * רק את data.json (טקסט זעיר) ואת רשימת שמות הקבצים — בלי בייטי ה-ZIP.
 */
export interface SavedGamePayload {
  cacheKey: string;
  /** נתיב data.json בתוך הארכיון (לחישוב נתיבים יחסיים). */
  dataPath: string;
  dataJson: string;
  /** כל שמות הקבצים שחולצו (נתיבים יחסיים, קדימה-סלאש). */
  names: string[];
  /** שם קובץ המשחק שנשמר (מטא), אם קיים. */
  name?: string;
  /** הגדרות משחק מוטבע — רק כשמקור הטעינה הוא 'sealed'. */
  config?: SealConfig;
  /** המשחק נבנה במחשב ולא הורד מהשרת — הרישיון שלו נערך בעורך. */
  local?: boolean;
  /** הקוד של המשחק בספרייה (כשנטען ממנה) — כדי לדעת איזה משחק על המסך. */
  code?: string;
  /** בדיקת החתימה, שרצה ב-main על data.json. במשחק סגור `config` כבר מצומצם לתנאים החתומים. */
  signature?: GameSignatureInfo;
}

/** מצב חלון המשחק ב-EXE. בדפדפן אין כזה — ושם משתמשים ב-Fullscreen API. */
export interface DesktopWindowState {
  fullscreen: boolean;
  minimizable: boolean;
}

interface TriviaDesktop {
  isDesktop?: boolean;
  platform?: string;
  onClicker?: (cb: (ev: ClickerEvent) => void) => () => void;
  onReceiver?: (cb: (info: ReceiverClient) => void) => () => void;
  /** מנוי למצב שרת הקליקרים המקומי (מאזין / הפורט תפוס). */
  onClickerServer?: (cb: (info: ClickerServerState) => void) => () => void;
  /** הפעלת תוכנת הריסיבר (RF317SocketForm) שמצורפת ל-EXE — מתחברת לשרת המקומי. */
  launchReceiver?: () => void;
  /** הקפצת חלון הריסיבר לחזית — להגדרת טווח שלטים / לחיצת Connect. */
  showReceiver?: () => void;
  /** סגירת תוכנת הריסיבר — במעבר לדמה/טלפונים (אין בה צורך). */
  stopReceiver?: () => void;
  /** זכירת המשחק האחרון (בייטי ZIP + שם) לטעינה אוטומטית בפתיחה הבאה. */
  rememberGame?: (name: string, bytes: Uint8Array) => Promise<string | null> | void;
  /** שליפת המשחק האחרון שנשמר — { name, bytes } או null. */
  getLastGame?: () => Promise<{ name: string; bytes: Uint8Array } | null>;
  /** משחק מוטבע ("סגור") ב-EXE — { config, size } או null. הבייטים נשארים ב-main. */
  getSealedGame?: () => Promise<SealedGameInfo | null>;
  /** בייטי המשחק המוטבע — רק לנפילה האחורה כש-loadSavedGame('sealed') נכשל. */
  getSealedGameBytes?: () => Promise<Uint8Array | null>;
  /** מחיקת המשחק האחרון השמור ("טען משחק אחר"). */
  forgetGame?: () => void;
  /** המשחקים שכבר הורדו ונשמרו במחשב. */
  gameLibrary?: () => Promise<LibraryGame[]>;
  /** בחירת משחק שכבר הורד כמשחק הנוכחי — בלי הורדה מחדש. */
  gameLibrarySelect?: (code: string) => Promise<boolean>;
  /** מחיקת משחק מהספרייה. */
  gameLibraryDelete?: (code: string) => Promise<boolean>;
  /** מצב קוד הגישה להחלפת/עריכת המשחק. */
  gateStatus?: () => Promise<GateStatus>;
  gateSet?: (code: string | null) => Promise<boolean>;
  gateVerify?: (code: string) => Promise<boolean>;
  gateChange?: (current: string, next: string | null) => Promise<boolean>;
  /** גיבוי אופליין לדיסק — שמירת מצב המשחק (JSON) לפי מזהה. */
  backupSave?: (id: string, json: string) => Promise<boolean>;
  /** שליפת גיבוי אופליין (JSON) לפי מזהה, או null. */
  backupLoad?: (id: string) => Promise<string | null>;
  /** מחיקת גיבוי אופליין לפי מזהה. */
  backupClear?: (id: string) => void;
  /** שמירת קובץ תוצאות (אקסל) לדיסק; מחזיר את הנתיב המלא או null. */
  saveReport?: (name: string, bytes: Uint8Array) => Promise<string | null>;
  /** פתיחת תיקיית התוצאות בסייר הקבצים. */
  openReports?: () => void;
  /** תוצאת הפעלה למערכת (דרך תור בדיסק, electron/resultUpload.cjs). */
  queueResult?: (entry: ResultUploadEntry) => Promise<boolean>;
  /** "שמירה בשם" — דיאלוג שמירה של Windows וכתיבת הבייטים לקובץ שנבחר. */
  saveFileAs?: (name: string, bytes: Uint8Array) => Promise<SaveFileResult>;
  exportGame?: (name: string, roster?: string | null) => Promise<ExportGameResult>;
  setFreeEmail?: (email: string, termsVersion: string) => Promise<{ ok: boolean; email?: string; error?: string }>;
  /** יציאה מהמשחק (סגירת ה-EXE). */
  quit?: () => void;
  /** חילוץ מדיית ה-ZIP לדיסק (מצב זרימה) — מחזיר { cacheKey } או null. */
  mediaExtract?: (bytes: Uint8Array) => Promise<{ cacheKey: string } | null>;
  /** ניקוי מדיה זמנית מהדיסק (לא נוגע בגיבויים/בתוצאות). */
  mediaClear?: (cacheKey?: string) => Promise<boolean>;
  /** פתיחת חלון "מסך המנחה" הנפרד (EXE). */
  openHostWindow?: () => void;
  /** ממסר הודעות שליטה בין החלונות (ראו controlChannel.ts). */
  controlPost?: (msg: unknown) => void;
  onControl?: (cb: (msg: unknown) => void) => () => void;
  /** שמירת קובץ מדיה (עריכה חיה) לתיקיית המדיה; מחזיר trivia-media:// או null. */
  mediaAddFile?: (name: string, bytes: Uint8Array) => Promise<string | null>;
  /** טעינת המשחק השמור/המוטבע ישירות מהדיסק ב-main (בלי בייטי ZIP בצינור). */
  loadSavedGame?: (source: 'last' | 'sealed') => Promise<SavedGamePayload | null>;
  /** בדיקת החתימה של משחק שנטען כאן (הטקסט של data.json); במשחק סגור גם התצורה המצומצמת. */
  checkGameSignature?: (dataJson: string) => Promise<(GameSignatureInfo & { config?: SealConfig }) | null>;
  /** מעבר לתצוגת מסכים מורחבת (Windows DisplaySwitch /extend). */
  extendDisplay?: () => void;
  /** מצב חלון המשחק ב-EXE (מסך מלא / ניתן למזעור). */
  windowState?: () => Promise<DesktopWindowState | null>;
  /** מסך מלא של חלון Electron — לא Fullscreen API של הדפדפן. */
  setWindowFullscreen?: (on: boolean) => Promise<DesktopWindowState | null>;
  /** מזעור חלון המשחק. */
  minimizeWindow?: () => Promise<DesktopWindowState | null>;
  /** מנוי לשינויי מצב החלון (כולל F11 ומנהל החלונות). */
  onWindowState?: (cb: (state: DesktopWindowState | null) => void) => () => void;
  /** מספר הגרסה של התוכנה הרצה (EXE). */
  appVersion?: () => Promise<string>;
  /** מצב החתימה של הקובץ שרץ — יכולת חתימה, והאם הוא כלי החתימה עצמו. */
  sealMode?: () => Promise<SealMode>;
  /** חתימת ZIP ל-EXE חדש (כלי "חתום EXE"). */
  sealGame?: (
    zipBytes: Uint8Array,
    config: SealConfig,
    suggested: string,
    opts: SealOptions,
  ) => Promise<SealResult>;
  /** מנוי להתקדמות החתימה. מחזיר פונקציית ביטול-מנוי. */
  onSealProgress?: (cb: (p: SealProgress) => void) => () => void;
  /** שמירת משחק ערוך לתוך חבילת ה-ZIP שעל הדיסק. */
  saveEditedGame?: (dataJson: string) => Promise<SaveEditResult>;
  /** בניית משחק חדש מאפס — נשמר בספרייה ונבחר כמשחק הנוכחי. */
  createGame?: (name: string, dataJson: string) => Promise<CreateGameResult>;
  /** הורדת משחק מהשרת לפי קוד (נשמר כ"משחק אחרון"). */
  downloadGameByCode?: (code: string) => Promise<RemoteDownloadResult>;
  /** מנוי להתקדמות ההורדה מהשרת. מחזיר פונקציית ביטול-מנוי. */
  onDownloadProgress?: (cb: (p: DownloadProgress) => void) => () => void;
  /** מנוי למצב העדכון האוטומטי (null = אין מה להציג). ביטול-מנוי בהחזרה. */
  onUpdateStatus?: (cb: (s: UpdateStatus | null) => void) => () => void;
  /** דיווח שהמחשב חזר לרשת. */
  reportOnline?: () => void;
  /** מנוי למצב המחשב מול מערכת יצירת המשחקים (מזהה, אישורים, משחקים שנשלחו). */
  onDeviceState?: (cb: (s: DeviceState) => void) => () => void;
  /** בדיקה עכשיו מול המערכת. */
  deviceSync?: () => Promise<DeviceState | null>;
  /** שם למחשב ('' = בלי שם). נשלח למערכת בבדיקה הבאה. */
  deviceRename?: (name: string) => Promise<DeviceInfo | null>;
  /** הורדת משחק שנשלח למחשב — בלי להחליף את המשחק הנוכחי. */
  deviceDownload?: (request: DeviceDownloadRequest) => Promise<DeviceDownloadResult>;
  /** הפסקת ההורדה של משחק שנשלח למחשב (מה שירד נשמר להמשך). */
  deviceCancel?: () => void;
  /** מנוי להתקדמות ההורדה של משחק שנשלח למחשב. */
  onDeviceDownloadProgress?: (cb: (p: DeviceDownloadProgress) => void) => () => void;
}

/**
 * מצב העדכון האוטומטי. שום מצב אינו דורש פעולה מיידית — העדכון נכנס לתוקף
 * בפתיחה הבאה, ולעולם לא קוטע משחק שרץ.
 * - `downloading` — מוריד ברקע.
 * - `ready`  — גרסת ההתקנה הורדה ותותקן בסגירת התוכנה.
 * - `sealer` — כלי "חתום EXE" החליף את עצמו; ייכנס לתוקף בפתיחה הבאה.
 * - `manual` — נמצאה גרסה חדשה אך אין הרשאת כתיבה לתיקייה; נדרשת הורדה ידנית.
 */
export interface UpdateStatus {
  /**
   * checking / current / offline / unsupported נוספו כדי שיהיה אפשר *לראות*
   * שהתוכנה בודקת עדכון — קודם היה חיווי רק כשכבר היה מה להוריד, ולכן לא
   * הייתה שום דרך לדעת אם מנגנון העדכון בכלל פועל.
   */
  state:
    | 'checking'
    | 'current'
    | 'downloading'
    /** ההורדה נקטעה (אין רשת) — מה שירד נשמר וההמשך אוטומטי. */
    | 'paused'
    | 'ready'
    | 'sealer'
    | 'manual'
    | 'offline'
    | 'unsupported';
  version?: string;
  percent?: number;
  /** בהורדה: כמה בייטים ירדו ומהו סך ההורדה. בעדכון הפרשי הסך קטן בהרבה מהמתקין המלא. */
  transferred?: number;
  total?: number;
  /** בהורדה: false = הקובץ כולו יורד ולא רק השינויים, ו-fullReason אומר למה (FULL_REASON ב-updateDownload.cjs). */
  differential?: boolean;
  fullReason?: string | null;
  /** למצב unsupported: למה אין עדכון אוטומטי לקובץ הזה. */
  reason?: 'sealed' | 'portable' | 'dev';
}

/**
 * מצב החתימה של הקובץ שרץ.
 * - `capable`: אפשר לחתום ממנו (קובץ נייד ארוז שאינו חתום בעצמו).
 * - `tool`: הוא *כלי החתימה* (‏SealEXE.exe) — ולכן אינו נגן משחקים, ולא יטען
 *   שום משחק שמור אלא ייפתח ישר על מסך החתימה.
 */
export interface SealMode {
  capable: boolean;
  tool: boolean;
}

/** תוצאת "שמירה בשם": הנתיב שנשמר, ביטול של המשתמש, או שגיאה. */
export interface SaveFileResult {
  ok: boolean;
  path?: string;
  canceled?: boolean;
  error?: string;
}

/** «ייצוא המשחק לקובץ». roster = השמות מ«שמות וקבוצות» נכנסו לקובץ. */
export interface ExportGameResult extends SaveFileResult {
  roster?: boolean;
}

/** תוצאת שמירת עריכה. addedMedia = כמה קובצי מדיה הוטמעו בחבילה. */
export interface CreateGameResult {
  ok: boolean;
  /** קוד המשחק בספרייה (local-…). */
  code?: string;
  error?: string;
}

export interface SaveEditResult {
  ok: boolean;
  addedMedia?: number;
  error?: string;
}

/** התקדמות הורדת משחק מהשרת. */
export interface DownloadProgress {
  /** connect — מבקשים את הרשימה; download — הקבצים יורדים; pack — נארזים לחבילה במחשב. */
  phase: 'connect' | 'download' | 'pack';
  received?: number;
  /** סך הבתים; 0 כל עוד גודל אחד הקבצים אינו ידוע (בהורדה ישירה — עד שכולם התחילו). */
  total?: number;
  /** בהורדה ישירה: כמה קבצים בחבילה וכמה מהם כבר הושלמו. */
  files?: number;
  filesDone?: number;
}

/** תוצאת הורדת משחק מהשרת לפי קוד. */
export interface RemoteDownloadResult {
  ok: boolean;
  bytes?: number;
  error?: string;
}

/** אפשרויות חתימה — בסיס עדכני מהרשת מול ה-EXE שרץ. */
export interface SealOptions {
  /** להוריד את גרסת המנוע האחרונה כבסיס (ברירת מחדל). false = הכלי עצמו. */
  useLatest: boolean;
}

/** התקדמות החתימה: הורדת הבסיס, ואז כתיבת ה-EXE. */
export interface SealProgress {
  phase: 'base' | 'writing' | 'done';
  received?: number;
  total?: number;
}

/** תוצאת חתימה. baseSource='latest' = נחתם על גרסת המנוע שהורדה מהרשת. */
export interface SealResult {
  ok: boolean;
  path?: string;
  size?: number;
  baseSource?: 'latest' | 'self';
  canceled?: boolean;
  error?: string;
}

function desktop(): TriviaDesktop | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { triviaDesktop?: TriviaDesktop }).triviaDesktop;
}

/** האם רצים ב-EXE (אפליקציית שולחן עבודה — Electron), ללא תלות בקליקרים. */
export function isDesktopApp(): boolean {
  return desktop()?.isDesktop === true;
}

/** הגשר עצמו — לבדיקת יכולות (ראו windowMode.ts). undefined בדפדפן. */
export function desktopBridge(): TriviaDesktop | undefined {
  return desktop();
}

/** האם רצים ב-EXE עם גשר קליקרים זמין. */
export function isDesktopClicker(): boolean {
  const d = desktop();
  return d?.isDesktop === true && typeof d.onClicker === 'function';
}

/**
 * שלטים בדפדפן (משחק אונליין מקישור, ‎?clickers=1‎): הלחיצות מגיעות מהרכזת של
 * webClickers.ts — מ«עוזר השלטים» המקומי או מ-WebHID — באותה צורה כמו ב-EXE.
 */
export function isWebClicker(): boolean {
  return !isDesktopClicker() && webClickersEnabled();
}

/** יש מקור שלטים בדף הזה: ה-EXE, או הקליטה בדפדפן. */
export function clickersSupported(): boolean {
  return isDesktopClicker() || isWebClicker();
}

/** מנוי לאירועי לחיצה/סטטוס מהקליקרים. מחזיר פונקציית ביטול-מנוי. */
export function onClickerEvent(cb: (ev: ClickerEvent) => void): () => void {
  const d = desktop();
  if (typeof d?.onClicker !== 'function') {
    return isWebClicker() ? webClickerHub().onEvent(cb) : () => {};
  }
  return d.onClicker(cb);
}

/** מנוי להתחברות/ניתוק של תוכנת הריסיבר לסוקט. מחזיר פונקציית ביטול-מנוי. */
/** מנוי למצב שרת הקליקרים שלנו (מאזין / הפורט תפוס). */
export function onClickerServer(cb: (info: ClickerServerState) => void): () => void {
  const d = desktop();
  if (typeof d?.onClickerServer !== 'function') return () => {};
  return d.onClickerServer(cb);
}

export function onReceiverClient(cb: (info: ReceiverClient) => void): () => void {
  const d = desktop();
  if (typeof d?.onReceiver !== 'function') {
    return isWebClicker() ? webClickerHub().onClient(cb) : () => {};
  }
  return d.onReceiver(cb);
}

/**
 * הפעלת תוכנת הריסיבר (RF317SocketForm) המצורפת ל-EXE, שמתחברת לשרת המקומי
 * (פורט 8090) ומזרימה את לחיצות השלטים. no-op אם אין גשר (דפדפן) או אם
 * ה-preload אינו חושף את הפעולה (גרסת EXE ישנה).
 */
export function launchReceiver(): void {
  if (isWebClicker()) {
    webClickerHub().start();
    return;
  }
  desktop()?.launchReceiver?.();
}

/**
 * הקפצת חלון תוכנת הקליטה לחזית (משחזר ממוזער) — כדי להגדיר טווח שלטים
 * (Min/Max Remote ID) וללחוץ Connect. no-op אם אין גשר או פעולה כזו.
 */
export function showReceiver(): void {
  desktop()?.showReceiver?.();
}

/** האם קיים גשר קליטה שיודע להקפיץ את חלון הריסיבר (EXE עם תמיכה). */
export function canShowReceiver(): boolean {
  return typeof desktop()?.showReceiver === 'function';
}

/** סגירת תוכנת הריסיבר (EXE) — במעבר לדמה/טלפונים. no-op בדפדפן. */
export function desktopStopReceiver(): void {
  if (isWebClicker()) {
    webClickerHub().stop();
    return;
  }
  desktop()?.stopReceiver?.();
}

/**
 * משחק שנפתח מקובץ ZIP: נשמר בספרייה (‎«המשחקים במחשב»‎) ונבחר כנוכחי, לטעינה
 * אוטומטית בפתיחה הבאה. מחזיר את הקוד בספרייה, או null (דפדפן, גרסה ישנה, תקלה).
 */
export async function rememberGame(name: string, bytes: Uint8Array): Promise<string | null> {
  try {
    const code = await desktop()?.rememberGame?.(name, bytes);
    return typeof code === 'string' && code !== '' ? code : null;
  } catch {
    return null;
  }
}

/** שליפת המשחק האחרון שנשמר (EXE) — { name, bytes } או null. */
export async function getLastGame(): Promise<{ name: string; bytes: Uint8Array } | null> {
  const fn = desktop()?.getLastGame;
  if (typeof fn !== 'function') return null;
  try {
    return await fn();
  } catch {
    return null;
  }
}

/**
 * מחיקת בחירת המשחק הנוכחי (EXE) — "טען משחק אחר". המשחקים שהורדו נשארים
 * בספרייה, ואפשר לבחור מהם שוב בלי הורדה. no-op בדפדפן.
 */
export function forgetGame(): void {
  desktop()?.forgetGame?.();
}

/** משחק שכבר הורד ונשמר במחשב. */
export interface LibraryGame {
  code: string;
  name: string;
  /** חותמת זמן ההורדה (ms). 0 כשאין מטא. */
  savedAt: number;
  /** גודל החבילה בבתים. */
  size: number;
  /** נבנה במחשב ולא הורד — אין לו עותק בשרת (גרסה ישנה: חסר). */
  local?: boolean;
  /** המשחק במערכת יצירת המשחקים (null = לא ידוע). */
  gameId?: string | null;
  /** הגרסה של החבילה, כפי שהמערכת מכריזה עליה (null = לא ידוע). */
  version?: string | null;
  /** נערך בעורך שבמחשב אחרי ההורדה (ms; 0 = לא נערך). */
  editedAt?: number;
  /** נשלח למחשב והורד ברקע, ועוד לא נפתח. */
  pendingOpen?: boolean;
  /** נפתח מקובץ ZIP בדיסק: אין לו קוד בשרת להורדה מחדש (גרסה ישנה: חסר). */
  fromFile?: boolean;
}

/** האם ה-EXE מנהל ספריית משחקים שהורדו. */
export function canBrowseLibrary(): boolean {
  return typeof desktop()?.gameLibrary === 'function';
}

/** המשחקים שכבר הורדו, החדש קודם. רשימה ריקה בדפדפן או בגרסה ישנה. */
export async function gameLibrary(): Promise<LibraryGame[]> {
  const fn = desktop()?.gameLibrary;
  if (typeof fn !== 'function') return [];
  try {
    return (await fn()) ?? [];
  } catch {
    return [];
  }
}

/** בחירת משחק שכבר הורד כמשחק הנוכחי — בלי הורדה מחדש. */
export async function gameLibrarySelect(code: string): Promise<boolean> {
  const fn = desktop()?.gameLibrarySelect;
  if (typeof fn !== 'function') return false;
  try {
    return (await fn(code)) === true;
  } catch {
    return false;
  }
}

/** מחיקת משחק מהספרייה. */
export async function gameLibraryDelete(code: string): Promise<boolean> {
  const fn = desktop()?.gameLibraryDelete;
  if (typeof fn !== 'function') return false;
  try {
    return (await fn(code)) === true;
  } catch {
    return false;
  }
}

/**
 * מצב קוד הגישה. `configured: false` = המשתמש עוד לא נשאל, ואז מוצג לו חלון
 * ההגדרה פעם אחת.
 */
export interface GateStatus {
  configured: boolean;
  enabled: boolean;
}

/** האם ה-EXE מכיר קוד גישה (גרסה חדשה מספיק). */
export function canGate(): boolean {
  return typeof desktop()?.gateStatus === 'function';
}

/** מצב קוד הגישה. בדפדפן/גרסה ישנה — "מוגדר וכבוי", כלומר בלי מחסום. */
export async function gateStatus(): Promise<GateStatus> {
  const fn = desktop()?.gateStatus;
  if (typeof fn !== 'function') return { configured: true, enabled: false };
  try {
    return (await fn()) ?? { configured: true, enabled: false };
  } catch {
    return { configured: true, enabled: false };
  }
}

/** קביעת הקוד בפעם הראשונה. null/ריק = ויתור על קוד. */
export async function gateSet(code: string | null): Promise<boolean> {
  const fn = desktop()?.gateSet;
  if (typeof fn !== 'function') return false;
  try {
    return (await fn(code)) === true;
  } catch {
    return false;
  }
}

/** בדיקת קוד. מחזיר true גם כשאין מחסום — הקורא אינו צריך לבדוק בנפרד. */
export async function gateVerify(code: string): Promise<boolean> {
  const fn = desktop()?.gateVerify;
  if (typeof fn !== 'function') return true;
  try {
    return (await fn(code)) === true;
  } catch {
    return false;
  }
}

/** החלפת/הסרת הקוד — דורשת את הנוכחי. */
export async function gateChange(current: string, next: string | null): Promise<boolean> {
  const fn = desktop()?.gateChange;
  if (typeof fn !== 'function') return false;
  try {
    return (await fn(current, next)) === true;
  } catch {
    return false;
  }
}

/**
 * משחק מוטבע ("סגור") ב-EXE — { config, size } או null (בדפדפן/EXE גנרי). את
 * המשחק עצמו טוענים ב-desktopLoadSavedGame('sealed'), בלי להעביר אותו לכאן.
 */
export async function getSealedGame(): Promise<SealedGameInfo | null> {
  const fn = desktop()?.getSealedGame;
  if (typeof fn !== 'function') return null;
  try {
    return await fn();
  } catch {
    return null;
  }
}

/** בייטי ה-ZIP של המשחק המוטבע — רק כשהמסלול המהיר נכשל. null בדפדפן או בכשל. */
export async function getSealedGameBytes(): Promise<Uint8Array | null> {
  const fn = desktop()?.getSealedGameBytes;
  if (typeof fn !== 'function') return null;
  try {
    return await fn();
  } catch {
    return null;
  }
}

/** האם קיים גשר עם גיבוי-דיסק (EXE) — לגיבוי אופליין. */
export function canDiskBackup(): boolean {
  return typeof desktop()?.backupSave === 'function';
}

/** שמירת גיבוי אופליין (JSON) לפי מזהה משחק. מחזיר האם הצליח. */
export async function desktopBackupSave(id: string, json: string): Promise<boolean> {
  const fn = desktop()?.backupSave;
  if (typeof fn !== 'function') return false;
  try {
    return await fn(id, json);
  } catch {
    return false;
  }
}

/** שליפת גיבוי אופליין (JSON) לפי מזהה משחק, או null. */
export async function desktopBackupLoad(id: string): Promise<string | null> {
  const fn = desktop()?.backupLoad;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(id);
  } catch {
    return null;
  }
}

/** מחיקת גיבוי אופליין לפי מזהה משחק. */
export function desktopBackupClear(id: string): void {
  desktop()?.backupClear?.(id);
}

/** האם קיים גשר שיודע לשמור קבצי תוצאות לדיסק (EXE). */
export function canSaveReport(): boolean {
  return typeof desktop()?.saveReport === 'function';
}

/** שמירת קובץ תוצאות (אקסל) לדיסק; מחזיר את הנתיב המלא או null. */
export async function desktopSaveReport(name: string, bytes: Uint8Array): Promise<string | null> {
  const fn = desktop()?.saveReport;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(name, bytes);
  } catch {
    return null;
  }
}

/** תוצאת הפעלה שנשלחת למערכת היצירה (save-offline-result), כדי שתופיע ב«האירועים שלי». */
export interface ResultUploadEntry {
  /** מזהה המשחק בבונה (UUID). */
  gameId: string;
  /** מזהה ההפעלה — השרת שומר כל הפעלה פעם אחת. */
  runId: string;
  startedAt: number;
  endedAt: number;
  /** אותה צורה כמו גיבוי חי: users / questions / groups / meta. */
  gameState: Record<string, unknown>;
}

/** הכנסת תוצאת הפעלה לתור השליחה (EXE). false = לא נשלחת או שאין גשר. */
export async function desktopQueueResult(entry: ResultUploadEntry): Promise<boolean> {
  const fn = desktop()?.queueResult;
  if (typeof fn !== 'function') return false;
  try {
    return await fn(entry);
  } catch {
    return false;
  }
}

/** פתיחת תיקיית התוצאות בסייר הקבצים (EXE). */
export function desktopOpenReports(): void {
  desktop()?.openReports?.();
}

/**
 * "שמירה בשם" דרך דיאלוג השמירה של Windows (EXE). null = אין גשר — דפדפן, או
 * תוכנה ישנה בלי הערוץ — והקורא מוריד את הקובץ כמו בדפדפן.
 */
export async function desktopSaveFileAs(
  name: string,
  bytes: Uint8Array,
): Promise<SaveFileResult | null> {
  const fn = desktop()?.saveFileAs;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(name, bytes);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** האם התוכנה יודעת לייצא את המשחק הנוכחי לקובץ ZIP. */
export function canExportGame(): boolean {
  return typeof desktop()?.exportGame === 'function';
}

/**
 * «ייצוא המשחק לקובץ»: דיאלוג שמירה, והחבילה הנוכחית נשמרת כ-ZIP. `roster` =
 * השמות והקבוצות מ«שמות וקבוצות» (rosterExportText), שנכנסים לקובץ יחד איתה.
 */
export async function desktopExportGame(name: string, roster: string | null = null): Promise<ExportGameResult> {
  const fn = desktop()?.exportGame;
  if (typeof fn !== 'function') return { ok: false, error: 'לא זמין בתוכנה הזו' };
  try {
    return await fn(name, roster);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** המהדורה החינמית: שמירת המייל של מי שמפעיל את התוכנה ואישור תנאי השימוש (הגרסה שאושרה). */
export async function desktopSetFreeEmail(
  email: string,
  termsVersion: string,
): Promise<{ ok: boolean; email?: string; error?: string }> {
  const fn = desktop()?.setFreeEmail;
  if (typeof fn !== 'function') return { ok: false, error: 'לא זמין בתוכנה הזו' };
  try {
    return await fn(email, termsVersion);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** האם ניתן לצאת מהמשחק (EXE — סגירת התוכנה). */
export function canQuit(): boolean {
  return typeof desktop()?.quit === 'function';
}

/** יציאה מהמשחק (סגירת ה-EXE). no-op בדפדפן. */
export function desktopQuit(): void {
  desktop()?.quit?.();
}

/** האם ה-EXE תומך בזרימת מדיה מהדיסק (trivia-media://) במקום Blob בזיכרון. */
export function canStreamMedia(): boolean {
  return typeof desktop()?.mediaExtract === 'function';
}

/** חילוץ מדיית ה-ZIP לדיסק לזרימה; מחזיר { cacheKey } או null (בדפדפן/שגיאה). */
export async function desktopMediaExtract(
  bytes: Uint8Array,
): Promise<{ cacheKey: string } | null> {
  const fn = desktop()?.mediaExtract;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(bytes);
  } catch {
    return null;
  }
}

/** ניקוי מדיה זמנית מהדיסק (cacheKey חסר = כל המטמון). no-op בדפדפן. */
export async function desktopMediaClear(cacheKey?: string): Promise<boolean> {
  const fn = desktop()?.mediaClear;
  if (typeof fn !== 'function') return false;
  try {
    return await fn(cacheKey);
  } catch {
    return false;
  }
}

/** האם ה-EXE יודע לפתוח חלון "מסך מנחה" נפרד. */
export function canOpenHostWindow(): boolean {
  return typeof desktop()?.openHostWindow === 'function';
}

/** פתיחת חלון "מסך המנחה" הנפרד (EXE). no-op בדפדפן. */
export function openHostWindow(): void {
  desktop()?.openHostWindow?.();
}

/**
 * טעינת המשחק השמור ('last') או המוטבע ('sealed') ישירות מהדיסק ב-main —
 * בלי להעביר את ה-ZIP המלא בצינור. null בדפדפן, כשאין משחק, או בכשל.
 */
export async function desktopLoadSavedGame(
  source: 'last' | 'sealed',
): Promise<SavedGamePayload | null> {
  const fn = desktop()?.loadSavedGame;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(source);
  } catch {
    return null;
  }
}

/**
 * בדיקת החתימה של משחק שנטען ב-renderer (קובץ ZIP מהדיסק, או המסלול האיטי של
 * משחק סגור). null בדפדפן או בכשל — ואז המשחק כרגיל: תקלה לעולם אינה נועלת.
 */
export async function desktopCheckGameSignature(
  dataJson: string,
): Promise<(GameSignatureInfo & { config?: SealConfig }) | null> {
  const fn = desktop()?.checkGameSignature;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(dataJson);
  } catch {
    return null;
  }
}

/** האם ה-EXE יודע לשמור קובץ מדיה לדיסק (עריכה חיה של מדיה). */
export function canAddMediaFile(): boolean {
  return typeof desktop()?.mediaAddFile === 'function';
}

/** שמירת קובץ מדיה לדיסק (EXE); מחזיר trivia-media:// או null. */
export async function desktopMediaAddFile(name: string, bytes: Uint8Array): Promise<string | null> {
  const fn = desktop()?.mediaAddFile;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(name, bytes);
  } catch {
    return null;
  }
}

/** האם ה-EXE יודע לעבור לתצוגה מורחבת (Windows). */
export function canExtendDisplay(): boolean {
  return typeof desktop()?.extendDisplay === 'function';
}

/** מעבר לתצוגת מסכים מורחבת (EXE, Windows). no-op בדפדפן. */
export function extendDisplay(): void {
  desktop()?.extendDisplay?.();
}

/**
 * האם אפשר לשלוט בחלון האמיתי (EXE חדש). ב-EXE ישן — אין את הגשר הזה, ואז
 * ממשיכים ב-Fullscreen API של הדפדפן בדיוק כמו קודם.
 */
export function canControlWindow(): boolean {
  const d = desktop();
  return typeof d?.setWindowFullscreen === 'function' && typeof d.minimizeWindow === 'function';
}

/** מצב חלון המשחק. null בדפדפן / EXE ישן. */
export async function getWindowState(): Promise<DesktopWindowState | null> {
  const fn = desktop()?.windowState;
  if (typeof fn !== 'function') return null;
  try {
    return await fn();
  } catch {
    return null;
  }
}

/** כניסה/יציאה ממסך מלא של חלון ה-EXE. */
export async function setWindowFullscreen(on: boolean): Promise<DesktopWindowState | null> {
  const fn = desktop()?.setWindowFullscreen;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(on);
  } catch {
    return null;
  }
}

/** מזעור חלון ה-EXE (יוצא ממסך מלא קודם). */
export async function minimizeWindow(): Promise<DesktopWindowState | null> {
  const fn = desktop()?.minimizeWindow;
  if (typeof fn !== 'function') return null;
  try {
    return await fn();
  } catch {
    return null;
  }
}

/** מנוי לשינויי מצב החלון (כולל F11). מחזיר פונקציית ביטול-מנוי. */
export function onWindowState(cb: (state: DesktopWindowState) => void): () => void {
  const fn = desktop()?.onWindowState;
  if (typeof fn !== 'function') return () => {};
  return fn((state) => {
    if (state !== null) cb(state);
  });
}

/** מספר הגרסה של ה-EXE הרץ, או null בדפדפן/גרסה ישנה. */
export async function getAppVersion(): Promise<string | null> {
  const fn = desktop()?.appVersion;
  if (typeof fn !== 'function') return null;
  try {
    return await fn();
  } catch {
    return null;
  }
}

/**
 * מצב החתימה של הקובץ שרץ. בדפדפן/גרסה ישנה — הכול כבוי, וההתנהגות זהה למה
 * שהיה לפני שהכלי נוסף.
 */
export async function getSealMode(): Promise<SealMode> {
  const fn = desktop()?.sealMode;
  if (typeof fn !== 'function') return { capable: false, tool: false };
  try {
    const mode = await fn();
    return { capable: mode?.capable === true, tool: mode?.tool === true };
  } catch {
    return { capable: false, tool: false };
  }
}

/** חתימת ZIP ל-EXE חדש. מחזיר תוצאה עם הנתיב שנשמר, ביטול, או שגיאה. */
export async function desktopSealGame(
  zipBytes: Uint8Array,
  config: SealConfig,
  suggested: string,
  opts: SealOptions,
): Promise<SealResult> {
  const fn = desktop()?.sealGame;
  if (typeof fn !== 'function') return { ok: false, error: 'החתימה אינה זמינה בגרסה הזו' };
  try {
    return await fn(zipBytes, config, suggested, opts);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** מנוי להתקדמות החתימה. מחזיר פונקציית ביטול-מנוי (no-op בדפדפן). */
export function onSealProgress(cb: (p: SealProgress) => void): () => void {
  const fn = desktop()?.onSealProgress;
  if (typeof fn !== 'function') return () => {};
  return fn(cb);
}

/** האם אפשר לשמור עריכה לקובץ המשחק (EXE עם חבילה על הדיסק). */
export function canSaveEdits(): boolean {
  return typeof desktop()?.saveEditedGame === 'function';
}

/** שמירת המשחק הערוך לחבילה שעל הדיסק. */
export async function saveEditedGame(dataJson: string): Promise<SaveEditResult> {
  const fn = desktop()?.saveEditedGame;
  if (typeof fn !== 'function') return { ok: false, error: 'שמירה אינה זמינה בגרסה הזו' };
  try {
    return await fn(dataJson);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** האם התוכנה יודעת לבנות משחק חדש מאפס (EXE בלבד). */
export function canCreateGame(): boolean {
  return typeof desktop()?.createGame === 'function';
}

/** בניית משחק חדש: נשמר בספרייה ונבחר כנוכחי; הטעינה במסלול הרגיל. */
export async function desktopCreateGame(name: string, dataJson: string): Promise<CreateGameResult> {
  const fn = desktop()?.createGame;
  if (typeof fn !== 'function') return { ok: false, error: 'לא זמין בגרסה הזו' };
  try {
    return await fn(name, dataJson);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** האם התוכנה יודעת להוריד משחק מהשרת לפי קוד (EXE בלבד). */
export function canDownloadByCode(): boolean {
  return typeof desktop()?.downloadGameByCode === 'function';
}

/** הורדת משחק מהשרת לפי קוד. השמירה והטעינה נעשות בצד ה-main. */
export async function downloadGameByCode(code: string): Promise<RemoteDownloadResult> {
  const fn = desktop()?.downloadGameByCode;
  if (typeof fn !== 'function') return { ok: false, error: 'לא זמין בגרסה הזו' };
  try {
    return await fn(code);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** מנוי להתקדמות ההורדה מהשרת. מחזיר פונקציית ביטול-מנוי (no-op בדפדפן). */
export function onDownloadProgress(cb: (p: DownloadProgress) => void): () => void {
  const fn = desktop()?.onDownloadProgress;
  if (typeof fn !== 'function') return () => {};
  return fn(cb);
}

/**
 * מנוי למצב העדכון האוטומטי, כולל בדיקה מחדש בכל פעם שהמחשב חוזר לרשת.
 * מחזיר פונקציית ביטול-מנוי. no-op בדפדפן ובגרסאות שאינן מתעדכנות.
 */
export function onUpdateStatus(cb: (s: UpdateStatus | null) => void): () => void {
  const d = desktop();
  if (typeof d?.onUpdateStatus !== 'function') return () => {};
  const off = d.onUpdateStatus(cb);
  const onOnline = () => d.reportOnline?.();
  window.addEventListener('online', onOnline);
  return () => {
    window.removeEventListener('online', onOnline);
    off();
  };
}

// ---------------------------------------------------------------------------
// המחשב הזה מול מערכת יצירת המשחקים (electron/deviceSync.cjs): מזהה ושם,
// האישורים שהמנהל נתן למחשב, ומשחקים שהמנהל שלח אליו מחלון הרישיון.
// ---------------------------------------------------------------------------

/** מה המנהל אישר למחשב הזה. נשמר במחשב, ולכן תקף גם בלי רשת. */
export interface DevicePermissions {
  /** בניית משחק חדש מאפס (ועריכה של משחק שנבנה כאן). */
  createGame: boolean;
  /** עריכה בתוכנה של משחקים שהורדו מהמערכת. */
  editGame: boolean;
}

/** משחק שהמנהל שלח למחשב. code/version חסרים כשאין לו רישיון בתוקף. */
export interface DeviceGame {
  gameId: string;
  name: string;
  code: string | null;
  version: string | null;
  expiresAt: string | null;
  reason?: 'no_license' | 'unavailable';
}

export interface DeviceInfo {
  /** 8 ספרות. */
  id: string;
  /** השם כפי שהמערכת מכירה אותו. */
  name: string | null;
  /** שם שהוקלד כאן ועוד לא הגיע למערכת. */
  pendingName: string | null;
  /** המערכת כבר מכירה את המחשב. */
  registered: boolean;
  permissions: DevicePermissions;
  /** המנהל השבית את התוכנה במחשב הזה (כמו DeviceState.blocked). */
  blocked: boolean;
}

/**
 * - `off` — אין חיבור למערכת בתוכנה הזו (EXE סגור, כלי החתימה, פיתוח בלי שרת).
 * - `starting` — יש מזהה; הבדיקה הראשונה עוד לא חזרה.
 * - `ok` — הבדיקה האחרונה הצליחה.
 * - `offline` / `busy` / `error` — הבדיקה האחרונה נכשלה; `games` מהבדיקה הקודמת נשאר.
 * - `unavailable` — המערכת עוד לא מכירה את הבדיקה (שרת ישן).
 */
export interface DeviceState {
  state: 'off' | 'starting' | 'ok' | 'offline' | 'busy' | 'unavailable' | 'error';
  syncing: boolean;
  permissions: DevicePermissions;
  /**
   * «השבתת התוכנה»: המנהל השבית את התוכנה במחשב הזה, והמחשב קיבל את זה בבדיקה
   * מוצלחת. נשמר במחשב ולכן תקף גם בלי רשת; נפתח רק בבדיקה מוצלחת שאומרת
   * אחרת. בכל מקרה אחר — false, והתוכנה פתוחה.
   */
  blocked: boolean;
  device: DeviceInfo | null;
  games: DeviceGame[];
  checkedAt: number | null;
  error: string | null;
  /** משחק שנשלח למחשב ויורד עכשיו. */
  downloading: { code: string; gameId: string | null; name: string } | null;
  /**
   * מתי קוד הגישה אופס מהמערכת בהרצה הזו («איפוס קוד הגישה» במנוע ההרצה), או
   * null. חסר בגרסת preload ישנה.
   */
  gateResetAt?: number | null;
  /**
   * המהדורה החינמית: המייל של מי שמפעיל את התוכנה, או null כשעוד לא הוקלד
   * (אז המסך הראשי אינו נפתח). חסר במהדורה המלאה.
   */
  freeEmail?: string | null;
  /** המייל שנשמר במחשב גם כשהתנאים שאושרו איתו ישנים (למילוי מראש במסך האישור). */
  freeSavedEmail?: string | null;
  seq: number;
}

export interface DeviceDownloadRequest {
  code: string;
  gameId: string;
  name: string;
  /** הגרסה שהבדיקה הכריזה עליה. */
  version: string | null;
  /** לסמן "נשלח ועוד לא נפתח" (הורדה ברקע). */
  pendingOpen: boolean;
}

export interface DeviceDownloadResult {
  ok: boolean;
  code?: string;
  error?: string;
  /** ההורדה הופסקה (ביטול, או התחלת משחק) — מה שירד נשמר להמשך. */
  aborted?: boolean;
  /** הורדה אחרת פעילה. */
  busy?: boolean;
}

export type DeviceDownloadProgress = DownloadProgress & { code: string };

/** האם התוכנה מכירה את החיבור למערכת (EXE חדש מספיק). */
export function canUseDevice(): boolean {
  return typeof desktop()?.onDeviceState === 'function';
}

/** מנוי למצב המחשב. המצב הנוכחי מגיע מיד. מחזיר פונקציית ביטול-מנוי. */
export function onDeviceState(cb: (s: DeviceState) => void): () => void {
  const fn = desktop()?.onDeviceState;
  if (typeof fn !== 'function') return () => {};
  return fn(cb);
}

/** בדיקה עכשיו מול המערכת. */
export async function deviceSyncNow(): Promise<DeviceState | null> {
  const fn = desktop()?.deviceSync;
  if (typeof fn !== 'function') return null;
  try {
    return await fn();
  } catch {
    return null;
  }
}

/** שם למחשב ('' = בלי שם). null בכישלון. */
export async function deviceRename(name: string): Promise<DeviceInfo | null> {
  const fn = desktop()?.deviceRename;
  if (typeof fn !== 'function') return null;
  try {
    return await fn(name);
  } catch {
    return null;
  }
}

/** הורדת משחק שנשלח למחשב, בלי להחליף את המשחק הנוכחי. */
export async function deviceDownload(request: DeviceDownloadRequest): Promise<DeviceDownloadResult> {
  const fn = desktop()?.deviceDownload;
  if (typeof fn !== 'function') return { ok: false, error: 'לא זמין בגרסה הזו' };
  try {
    return await fn(request);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** הפסקת ההורדה של משחק שנשלח למחשב. */
export function deviceCancel(): void {
  desktop()?.deviceCancel?.();
}

/** מנוי להתקדמות ההורדה של משחק שנשלח למחשב. */
export function onDeviceDownloadProgress(cb: (p: DeviceDownloadProgress) => void): () => void {
  const fn = desktop()?.onDeviceDownloadProgress;
  if (typeof fn !== 'function') return () => {};
  return fn(cb);
}
