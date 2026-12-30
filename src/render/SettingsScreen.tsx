/**
 * מסך ההגדרות. מצבי התצוגה:
 *   • EXE לפני המשחק — «איך משחקים?»: בחירת מקור ההצבעות, והגדרות מתקדמות בחלון.
 *   • משחק דמה אונליין — מסך אינטרו ידידותי: כרטיס הסבר "זהו משחק לדוגמא",
 *     כפתור "התחל משחק", וכפתור "הגדרות מתקדמות" (חלון). המעברים האוטומטיים
 *     בדמה נלקחים מה-JSON.
 *   • משחק טלפונים אונליין — הוראות הפעלה, והגדרות מתקדמות בחלון.
 *   • שאר המצבים (‏⚙ באמצע משחק ב-EXE, או משחק אונליין בלי קוד) — הטופס המלא:
 *     כרטיסים עם מתגים («שחקנים והצבעה», «קריינות», «מעברים אוטומטיים»).
 * במשחק עם קריינות יש בכל אחד מהם מתג קריינות ועוצמה (narration), שחלים מיד.
 */

import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react';
import type { GameFile } from '../engine/index.ts';
import { type AutoTransition, type GameSettings } from '../app/urlParams.ts';
import {
  canSaveReport,
  desktopOpenReports,
  isDesktopClicker,
  isWebClicker,
  launchReceiver,
  type SealConfig,
} from '../app/clickerBridge.ts';
import { hostConsoleUrl, openHostConsole } from '../app/hostConsoleWindow.ts';
import { MediaCachePanel } from './MediaCachePanel.tsx';
import { phonesExpired, phonesUntilText } from '../app/gameLicense.ts';
import { GuideButton } from './GuideScreen.tsx';

interface SettingsScreenProps {
  game: GameFile;
  initial: GameSettings;
  /** 'start' — לפני תחילת המשחק; 'ingame' — נפתח מכפתור ההגדרות בזמן משחק. */
  mode: 'start' | 'ingame';
  /** החלת ההגדרות: במסך פתיחה מתחיל משחק; באמצע משחק "המשך משחק". */
  onSave: (settings: GameSettings) => void;
  /** באמצע משחק בלבד — החלת ההגדרות והתחלת המשחק מחדש. */
  onRestart?: (settings: GameSettings) => void;
  /** משחק אונליין עם רישיון פעיל (קוד חדר) ולא אופליין — מאפשר סימון QR. */
  qrAvailable?: boolean;
  /** אופציית שחקני הדמה זמינה רק כשהקישור כולל ‎?demo=1‎; אחרת משחק אונליין רגיל. */
  allowDemo?: boolean;
  /** המשחק נטען כאופליין (ZIP/EXE) — אז לא מציגים את מסך האינטרו "משחק לדוגמא". */
  offline?: boolean;
  /** EXE בלבד — "טען משחק אחר": שכחת המשחק השמור וחזרה לבורר קובץ ה-ZIP. */
  onPickAnother?: () => void;
  /** EXE בלבד — פתיחת עורך המשחק המקומי (לא זמין במשחק סגור). */
  onEditGame?: () => void;
  /** EXE בלבד — בניית משחק חדש מאפס (לא זמין במשחק סגור). */
  onNewGame?: () => void;
  /** המהדורה החינמית — «ייצוא המשחק לקובץ» להעברה למחשב אחר. */
  onExportGame?: () => void;
  /** EXE בלבד, במחשב שהמנהל אישר — מסך «בדיקת ריסיברים» (ReceiverLab). */
  onReceiverLab?: () => void;
  /**
   * הכפתור מוצג נעול (🔒) עם ההסבר הזה: המנהל עוד לא אישר למחשב הזה בניית
   * משחק חדש / עריכה. האישור נשמר במחשב, ולכן בלי רשת הכפתור נשאר כפי שהיה.
   */
  newGameLocked?: string;
  editLocked?: string;
  /** הודעות מעל המסך (משחק שנשלח למחשב) — בתוך המסך, מתחת לחלונות הקופצים שלו. */
  overlay?: ReactNode;
  /**
   * מקורות ההצבעה שהרישיון מתיר — רק למשחק שנבנה במחשב, שהרישיון שלו נקבע
   * בתוכנה. חסר = כמו היום (הכול לפי הקוד והחותמת).
   */
  sources?: { clickers: boolean; phones: boolean };
  /** פתיחת מדריך הווידאו (אופליין בלבד — הסרטונים מצורפים לתוכנה). */
  onOpenGuide?: () => void;
  /** משחק מוטבע ("סגור") ב-EXE — מגביל את מקורות ההצבעה שמותר לבחור. */
  sealConfig?: SealConfig;
  /**
   * קובץ המשחק אינו כפי שהמערכת חתמה עליו (electron/gameSignature.cjs): במסך
   * "איך משחקים?" נשאר רק מצב דמה, עם ההסבר הזה.
   */
  demoOnly?: string;
  /** משחק סגור שהוגדר לו תוקף בקישור ההורדה: עד מתי, לתצוגה (שעון ישראל). */
  sealUntilText?: string;
  /** רק במשחק עם קריינות (hasNarration): מתג הקריינות והעוצמה, כמו בתפריט ESC. */
  narration?: NarrationControl;
}

/**
 * הקריינות במסך ההגדרות: ההשתקה נשמרת למשחק הזה והעוצמה למחשב (narrationPrefs.ts).
 * שתיהן חלות מיד, כמו בתפריט ESC, ולא רק ב«המשך משחק».
 */
export interface NarrationControl {
  muted: boolean;
  volume: number;
  onMutedChange: (muted: boolean) => void;
  onVolumeChange: (volume: number) => void;
}

export function SettingsScreen({
  game,
  initial,
  mode,
  onSave,
  onRestart,
  qrAvailable = false,
  allowDemo = false,
  offline = false,
  onPickAnother,
  onEditGame,
  onNewGame,
  onExportGame,
  onReceiverLab,
  newGameLocked,
  editLocked,
  overlay,
  onOpenGuide,
  sealConfig,
  sources,
  demoOnly,
  sealUntilText,
  narration,
}: SettingsScreenProps) {
  // אונליין-דמו (‎?demo=1‎, לא אופליין): הקהל המדומה תמיד פעיל. אופליין: תלוי
  // בהקשר — ב-EXE עם קליקרים (RF317) הקהל כבוי (מקור ההצבעות הוא הקליקרים);
  // בדפדפן רגיל שטוען ZIP הוא דלוק (דמו). ערך זה מגיע מ-App לפי isDesktopClicker.
  // שלטים בדפדפן (משחק אונליין מקישור עם ‎?clickers=1‎, webClickers.ts): אותו מסך
  // «איך משחקים?» כמו ב-EXE, והקהל המדומה אינו נכפה.
  const webClickers = !offline && isWebClicker();
  const onlineDemo = allowDemo && !offline && !webClickers;
  const crowdEnabled = onlineDemo ? true : initial.crowdEnabled;
  // מצב קליקרים (RF317) פעיל כשרצים ב-EXE (אופליין) עם גשר קליקרים והקהל המדומה
  // כבוי — אז מקור ההצבעות הוא השלטים, ולא הטלפונים או הקהל המדומה.
  const clickerMode = ((offline && isDesktopClicker()) || webClickers) && !crowdEnabled;
  // מסך בחירת מצב הפעלה (אופליין/EXE בלבד): "האם הריסיבר מחובר?" — כן ⇒ שלטים,
  // לא ⇒ מצב דמה. באונליין אין ריסיבר, ולכן המסך הזה אינו מוצג כלל.
  // מסך בחירת מקור ההצבעה מוצג ב-EXE (אופליין) לפני התחלת המשחק.
  const clickerCapable = (offline && isDesktopClicker()) || webClickers;
  // אילו כרטיסים להציג — במשחק מוטבע ("סגור") מוגבל לפי כלי החותמת.
  // ובמשחק שנבנה במחשב — לפי הרישיון שנקבע לו. קובץ שאינו כפי שהמערכת חתמה
  // עליו — רק דמה.
  const realSources = demoOnly === undefined;
  const canPickClickers = realSources && (sealConfig?.allowClickers ?? true) && (sources?.clickers ?? true);
  // רישיון הטלפונים פג: החדר חזר למאגר ועלול להיות של לקוח אחר (gameLicense.ts).
  const roomExpired = (game.room ?? '') !== '' && phonesExpired(game);
  const canPickPhones =
    realSources &&
    (game.room ?? '') !== '' &&
    !roomExpired &&
    (sealConfig?.allowPhones ?? true) &&
    (sources?.phones ?? true);
  const [voterCount, setVoterCount] = useState(initial.voterCount);
  const [intervalMs, setIntervalMs] = useState(initial.intervalMs);
  const [hostVoterId, setHostVoterId] = useState(initial.hostVoterId);
  const [autoTransition, setAutoTransition] = useState<AutoTransition>(initial.autoTransition);
  /** הדפדפן חסם את חלון מסך המנחה — מציעים לפתוח אותו בטאב. */
  const [hostBlocked, setHostBlocked] = useState(false);
  const [showQr, setShowQr] = useState(initial.showQr);
  const [showBottomInstructions, setShowBottomInstructions] = useState(initial.showBottomInstructions);
  const [showBottomButtons, setShowBottomButtons] = useState(initial.showBottomButtons);
  const [allowStartBeforeLoad, setAllowStartBeforeLoad] = useState(initial.allowStartBeforeLoad);
  /** ההגדרות המתקדמות נפתחות בחלון קופץ (מודאל) — בלי גלילה בעמוד. */
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // ברירת המחדל של המעברים נטענת אסינכרונית (מה-JSON/‏localStorage) אחרי טעינת
  // המשחק — מסתנכרנים איתה כשהיא מתעדכנת, לפני שהמפעיל עורך ידנית.
  useEffect(() => {
    setAutoTransition(initial.autoTransition);
  }, [initial.autoTransition]);

  const clampedVoters = Math.min(5000, Math.max(1, Math.floor(voterCount) || 1));
  const patchAuto = (patch: Partial<AutoTransition>) =>
    setAutoTransition((a) => ({ ...a, ...patch }));
  const patchAutoImage = (patch: Partial<AutoTransition['media']['image']>) =>
    setAutoTransition((a) => ({ ...a, media: { ...a.media, image: { ...a.media.image, ...patch } } }));
  const patchAutoVideo = (playToEnd: boolean) =>
    setAutoTransition((a) => ({ ...a, media: { ...a.media, video: { playToEnd } } }));
  // QR רלוונטי רק למשחק אונליין עם רישיון שאינו דמו
  const showQrOption = qrAvailable && !crowdEnabled;
  // הפריסה נקבעת לפי סוג המשחק — זהה במסך הפתיחה ובכפתור ההגדרות שבמשחק.
  // אינטרו לדמה: משחק דמה אונליין (לא אופליין). כרטיסי טלפונים: אונליין עם קוד.
  const demoIntro = allowDemo && !offline;
  const onlinePhone = !allowDemo && qrAvailable;

  type SourceOverride = Partial<
    Pick<GameSettings, 'crowdEnabled' | 'voteClickers' | 'votePhones'>
  >;
  const buildSettings = (over?: SourceOverride): GameSettings => ({
    crowdEnabled: over?.crowdEnabled ?? crowdEnabled,
    voterCount: clampedVoters,
    // מהירות ההצבעה ואחוז העונים-נכון של הקהל המדומה אינם נערכים יותר במסך —
    // נשמרים על ברירת המחדל מה-URL/JSON כדי שסימולציית הדמה תמשיך לעבוד.
    speedFactor: initial.speedFactor,
    correctBias: initial.correctBias,
    intervalMs: Math.min(2000, Math.max(50, intervalMs || 300)),
    hostVoterId: hostVoterId.trim(),
    autoTransition,
    showQr: showQrOption ? showQr : false,
    showBottomInstructions,
    showBottomButtons,
    allowStartBeforeLoad,
    voteClickers: over?.voteClickers ?? initial.voteClickers,
    votePhones: over?.votePhones ?? initial.votePhones,
  });
  const save = () => onSave(buildSettings());
  // בחירת מקור ההצבעות (אופליין/EXE): שלטים בלבד (מפעיל את תוכנת הקליטה),
  // טלפונים בלבד, שניהם יחד, או מצב דמה. כל מצב מדליק/מכבה את המקורות המתאימים.
  const startWithClicker = () => {
    launchReceiver();
    onSave(buildSettings({ crowdEnabled: false, voteClickers: true, votePhones: false }));
  };
  const startWithPhones = () =>
    onSave(buildSettings({ crowdEnabled: false, voteClickers: false, votePhones: true }));
  const startWithBoth = () => {
    launchReceiver();
    onSave(buildSettings({ crowdEnabled: false, voteClickers: true, votePhones: true }));
  };
  const startWithDemo = () =>
    onSave(buildSettings({ crowdEnabled: true, voteClickers: false, votePhones: false }));

  // התחלה בלי לחכות לטעינת המדיה: גם בטופס המלא וגם בחלון ההגדרות המתקדמות.
  const loadBlockRow = (
    <ToggleRow
      title="התחלה בלי לחכות לטעינה"
      hint="אפשר להתחיל את המשחק לפני שכל המדיה נטענה"
      checked={allowStartBeforeLoad}
      onChange={setAllowStartBeforeLoad}
    />
  );

  const limitNumber = game.setting.limit.number;
  const maxParticipants =
    limitNumber === undefined || limitNumber >= Number.MAX_SAFE_INTEGER
      ? 'ללא הגבלה'
      : limitNumber.toLocaleString();
  const HOWTO_STEPS = [
    'ודאו שיש לכם חיבור לרשת יציב לאורך המשחק',
    'חייגו למספר הטלפון והקישו את הקוד',
    'במקש רווח במקלדת תוכלו להתקדם במשחק',
    'התחילו לשחק!',
  ];

  // כפתור ל"מסך המנחה" הנפרד: חלון משלו גם ב-EXE וגם בדפדפן (hostConsoleWindow.ts).
  // בדפדפן זה היה קישור לטאב חדש, שנפתח בתוך חלון המשחק ועבר איתו למקרן.
  const hostScreenLink = (
    <>
      <button
        className="settings-host-link"
        title="חלון שליטה נפרד: השאירו אותו על מסך המחשב, והעבירו את חלון המשחק למקרן"
        onClick={() => setHostBlocked(openHostConsole() === 'blocked')}
      >
        🎛 פתח מסך מנחה (חלון נפרד)
      </button>
      {hostBlocked && (
        <p className="settings-host-blocked" role="alert">
          הדפדפן חסם את החלון. אפשרו חלונות קופצים לאתר הזה, או{' '}
          <a href={hostConsoleUrl(window.location.pathname)} target="_blank" rel="noopener noreferrer">
            פתחו את מסך המנחה בטאב
          </a>{' '}
          וגררו את הטאב מסרגל הטאבים החוצה, כדי שיהיה חלון משלו.
        </p>
      )}
    </>
  );

  // כפתורי הפעולה: במסך פתיחה — "התחל משחק"; באמצע משחק — "התחל מחדש" + "המשך".
  // מתחתם — קישור למסך המנחה (זמין בכל המצבים).
  const actionButtons = (
    <>
      {mode === 'ingame' ? (
        <div className="settings-dual-actions">
          <button
            className="picker-button demo-start settings-restart"
            onClick={() => onRestart?.(buildSettings())}
          >
            🔄 התחלת המשחק מחדש
          </button>
          <button className="picker-button demo-start" onClick={save}>
            ▶ המשך משחק
          </button>
        </div>
      ) : (
        <button className="picker-button demo-start" onClick={save}>
          ▶ התחל משחק
        </button>
      )}
      {hostScreenLink}
    </>
  );

  // כרטיס «שחקנים והצבעה»: מה שמופיע בו תלוי במקור ההצבעות.
  const hostHint = 'לא חובה. ההקשות שלו הן פקודות מנחה (0 קדימה, 2 אחורה, 1 מובילים) ולא הצבעות';
  const playersCard = (
    <SetCard
      icon="👥"
      tone="violet"
      title="שחקנים והצבעה"
      subtitle={
        crowdEnabled
          ? 'מצב דמה: משתתפים מדומים מצביעים במקום הקהל'
          : clickerMode
            ? 'ההצבעות מגיעות מהשלטים דרך הריסיבר'
            : 'השחקנים מצביעים מהטלפון או מהשלט'
      }
    >
      {crowdEnabled ? (
        <FieldRow title="כמות שחקני דמה" hint="כמה משתתפים מדומים יצביעו בכל שאלה">
          {(id) => (
            <span className="set-voters">
              <input
                className="set-range"
                type="range"
                min="1"
                max="5000"
                step="1"
                aria-label="כמות שחקני דמה"
                value={clampedVoters}
                style={rangeFill(((clampedVoters - 1) / 4999) * 100)}
                onChange={(e) => setVoterCount(Number(e.target.value))}
              />
              <input
                id={id}
                className="set-input set-input--num"
                type="number"
                min="1"
                max="5000"
                value={clampedVoters}
                onChange={(e) => setVoterCount(Number(e.target.value))}
              />
            </span>
          )}
        </FieldRow>
      ) : clickerMode ? (
        <FieldRow title="מספר שלט מנחה" hint={hostHint}>
          {(id) => (
            <input
              id={id}
              className="set-input"
              type="text"
              dir="ltr"
              placeholder="למשל: 305"
              value={hostVoterId}
              onChange={(e) => setHostVoterId(e.target.value)}
            />
          )}
        </FieldRow>
      ) : (
        <>
          <FieldRow title="קצב עדכוני ההצבעות" hint="במילישניות. השרת האמיתי שולח בערך כל 250">
            {(id) => (
              <span className="set-unit">
                <input
                  id={id}
                  className="set-input set-input--num"
                  type="number"
                  min="50"
                  max="2000"
                  step="50"
                  value={intervalMs}
                  onChange={(e) => setIntervalMs(Number(e.target.value))}
                />
                <span>ms</span>
              </span>
            )}
          </FieldRow>
          <FieldRow title="שלט או טלפון מנחה" hint={hostHint}>
            {(id) => (
              <input
                id={id}
                className="set-input"
                type="text"
                dir="ltr"
                placeholder="למשל: 0501234567"
                value={hostVoterId}
                onChange={(e) => setHostVoterId(e.target.value)}
              />
            )}
          </FieldRow>
        </>
      )}
      {showQrOption && (
        <ToggleRow
          title="קוד QR להצטרפות"
          hint="הצגת QR להתחברות מטלפונים חכמים"
          checked={showQr}
          onChange={setShowQr}
        />
      )}
      {loadBlockRow}
    </SetCard>
  );

  // משחק טלפונים (בחלון ההגדרות המתקדמות): פלאפון המנחה ומה שמוצג בתחתית המסך.
  const phoneHostCard = (
    <SetCard icon="📱" tone="violet" title="מנחה ותצוגה" subtitle="פלאפון המנחה ומה שמוצג בתחתית המסך">
      <FieldRow
        title="מספר פלאפון מנחה"
        hint="לא חובה. פלאפון המנחה אינו משתתף במשחק, וההקשות שלו מפעילות פקודות מנחה"
      >
        {(id) => (
          <input
            id={id}
            className="set-input"
            type="text"
            dir="ltr"
            placeholder="למשל: 0501234567"
            value={hostVoterId}
            onChange={(e) => setHostVoterId(e.target.value)}
          />
        )}
      </FieldRow>
      <ToggleRow
        title="הנחיות בתחתית המסך"
        hint="מספר החיוג והקוד, לאורך כל המשחק"
        checked={showBottomInstructions}
        onChange={(on) => {
          setShowBottomInstructions(on);
          if (on) setShowBottomButtons(false); // סותר את שורת הכפתורים
        }}
      />
      <ToggleRow
        title="שורת כפתורי פקודה בתחתית המסך"
        hint="כפתורים קטנים לפקודות המנחה. לא יחד עם ההנחיות"
        checked={showBottomButtons}
        onChange={(on) => {
          setShowBottomButtons(on);
          if (on) setShowBottomInstructions(false); // סותר את ההנחיות
        }}
      />
      <ToggleRow title="הצגת QR / קוד" checked={showQr} onChange={setShowQr} />
      {loadBlockRow}
    </SetCard>
  );

  // מעברים אוטומטיים: ברירת המחדל מקובץ המשחק, וכאן משנים אותה למשחק הזה.
  const autoCard = (
    <SetCard icon="⏩" tone="sky" title="מעברים אוטומטיים" subtitle="מה מתקדם לבד, בלי ללחוץ על רווח">
      <ToggleRow
        title="הצגת התשובות לאחר הצגת השאלה"
        checked={autoTransition.showAnswersAfterQuestion}
        onChange={(on) => patchAuto({ showAnswersAfterQuestion: on })}
      />
      <ToggleRow
        title="התחלת הטיימר לאחר התשובה האחרונה"
        checked={autoTransition.startTimerAfterLastAnswer}
        onChange={(on) => patchAuto({ startTimerAfterLastAnswer: on })}
      />
      <ToggleRow
        title="הצגת התשובה הנכונה בסוף הטיימר"
        checked={autoTransition.showCorrectAnswerAfterTimer}
        onChange={(on) => patchAuto({ showCorrectAnswerAfterTimer: on })}
      />
      <ToggleRow
        title="מעבר לשקופית הבאה"
        checked={autoTransition.nextSlide.active}
        onChange={(on) => patchAuto({ nextSlide: { ...autoTransition.nextSlide, active: on } })}
        extra={
          <SecondsInput
            label="מעבר לשקופית הבאה, לאחר כמה שניות"
            value={autoTransition.nextSlide.seconds}
            fallback={6}
            onChange={(seconds) => patchAuto({ nextSlide: { ...autoTransition.nextSlide, seconds } })}
          />
        }
      />
      <ToggleRow
        title="מעבר בתמונת מדיה"
        checked={autoTransition.media.image.active}
        onChange={(on) => patchAutoImage({ active: on })}
        extra={
          <SecondsInput
            label="מעבר בתמונת מדיה, לאחר כמה שניות"
            value={autoTransition.media.image.seconds}
            fallback={5}
            onChange={(seconds) => patchAutoImage({ seconds })}
          />
        }
      />
      <ToggleRow
        title="סרטון מדיה מתנגן עד הסוף ואז ממשיך"
        checked={autoTransition.media.video.playToEnd}
        onChange={patchAutoVideo}
      />
    </SetCard>
  );

  // קריינות (רק במשחק שיש בו): ההשתקה והעוצמה חלות מיד, כמו בתפריט ESC.
  const narrationCard = narration ? (
    <SetCard icon="🎙️" tone="rose" title="קריינות" subtitle="חל מיד, גם באמצע המשחק">
      <ToggleRow
        title="קריינות פעילה"
        hint={
          narration.muted
            ? 'הקריין שותק במשחק הזה. משחקים אחרים לא מושפעים'
            : 'הקריין מקריא את השאלות, התשובות ומהלך המשחק'
        }
        checked={!narration.muted}
        onChange={(on) => narration.onMutedChange(!on)}
      />
      <FieldRow title="עוצמת הקריינות" hint="נפרדת מעוצמת הסאונד של המשחק" dim={narration.muted}>
        {(id) => (
          <VolumeSlider
            id={id}
            value={narration.volume}
            disabled={narration.muted}
            onChange={narration.onVolumeChange}
          />
        )}
      </FieldRow>
    </SetCard>
  ) : null;

  // הכרטיסים בשתי עמודות: בטופס המלא, ובחלון ההגדרות המתקדמות (בלי הקריינות,
  // שבמסכים האלה יש לה פס משלה במסך עצמו).
  const settingsGrid = (withNarration: boolean) => (
    <div className="set-grid">
      <div className="set-col">
        {onlinePhone ? phoneHostCard : playersCard}
        {withNarration && narrationCard}
      </div>
      <div className="set-col">{autoCard}</div>
    </div>
  );

  const advancedButton = (
    <button className="settings-advanced-open" onClick={() => setAdvancedOpen(true)}>
      ⚙ הגדרות מתקדמות
    </button>
  );

  // סרטוני ההדרכה — כפתור בולט ולא עוד קישור בשורה התחתונה (מסך פתיחה בלבד).
  const guideButton = mode === 'start' && onOpenGuide ? <GuideButton onClick={onOpenGuide} /> : null;

  // "טען משחק אחר" (EXE) — מוצג רק במסך הפתיחה, כשיש אפשרות לשכוח את המשחק השמור.
  const pickAnotherLink =
    mode === 'start' && (onPickAnother || onEditGame || onNewGame || onExportGame || onReceiverLab) ? (
      <div className="settings-secondary">
        {onPickAnother && (
          <button className="settings-pick-another" onClick={onPickAnother}>
            📂 טען משחק אחר
          </button>
        )}
        {onNewGame && (
          <button
            className="settings-pick-another"
            onClick={onNewGame}
            disabled={newGameLocked !== undefined}
            {...(newGameLocked !== undefined ? { title: newGameLocked } : {})}
          >
            {newGameLocked !== undefined ? '🔒' : '✨'} משחק חדש
          </button>
        )}
        {onEditGame && (
          <button
            className="settings-pick-another"
            onClick={onEditGame}
            disabled={editLocked !== undefined}
            {...(editLocked !== undefined ? { title: editLocked } : {})}
          >
            {editLocked !== undefined ? '🔒' : '✏️'} עריכת המשחק
          </button>
        )}
        {onExportGame && (
          <button
            className="settings-pick-another"
            onClick={onExportGame}
            title="שמירת המשחק כקובץ ZIP, כדי לפתוח אותו במחשב אחר ב«📦 פתיחת קובץ משחק (ZIP)»"
          >
            💾 ייצוא המשחק לקובץ
          </button>
        )}
        {onReceiverLab && (
          <button className="settings-pick-another" onClick={onReceiverLab}>
            🔧 בדיקת ריסיברים
          </button>
        )}
      </div>
    ) : null;

  // «תוצאות של משחקים קודמים» (EXE) — פותח את תיקיית קבצי האקסל, קובץ לכל
  // הפעלה. מוצג במסך הפתיחה, לפני שהמשחק מתחיל, גם במשחק חתום.
  const pastResultsLink =
    mode === 'start' && canSaveReport() ? (
      <div className="settings-secondary">
        <button className="settings-pick-another" onClick={() => desktopOpenReports()}>
          📊 תוצאות של משחקים קודמים
        </button>
      </div>
    ) : null;

  // חלון קופץ (מודאל) של ההגדרות המתקדמות — גלילה פנימית, בלי גלילת עמוד
  const advancedModal = advancedOpen ? (
    <div className="settings-modal-overlay" onClick={() => setAdvancedOpen(false)}>
      <div className="settings-modal" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <div className="settings-modal-head">
          <h2>הגדרות מתקדמות</h2>
          <button className="settings-modal-close" title="סגירה" onClick={() => setAdvancedOpen(false)}>
            ✕
          </button>
        </div>
        <div className="settings-modal-body">
          {settingsGrid(false)}
          <MediaCachePanel />
        </div>
        <button className="picker-button settings-modal-done" onClick={() => setAdvancedOpen(false)}>
          סגירה
        </button>
      </div>
    </div>
  ) : null;

  // במסכים הבהירים (איך משחקים? · דמה · טלפונים) הקריינות היא פס קטן במסך עצמו.
  const narrationStrip = narration ? <NarrationStrip narration={narration} /> : null;

  // מסך בחירת מצב הפעלה — אופליין/EXE עם גשר קליקרים, לפני תחילת המשחק.
  // "האם הריסיבר מחובר?" כן ⇒ הפעלת השלטים (RF317); לא ⇒ מצב דמה.
  if (clickerCapable && mode === 'start') {
    return (
      <div className="screen settings-screen clicker-intro-screen">
        {overlay}
        <div className="screen-content clicker-intro">
          <div className={`clicker-intro-card${narration ? ' clicker-intro-card--compact' : ''}`}>
            <div className="clicker-intro-icon" aria-hidden="true">
              🎛️
            </div>
            <h1 className="clicker-intro-title">איך משחקים?</h1>
            <p className="clicker-intro-lead">
              המשחק <strong>{game.name}</strong> מוכן. בחרו כיצד להצביע:
            </p>
            {demoOnly !== undefined && (
              <p className="clicker-intro-locked" role="alert">
                🔒 {demoOnly}
              </p>
            )}
            {demoOnly === undefined && sealUntilText !== undefined && (
              <p className="clicker-intro-locked" role="note">
                ⏳ המשחק בתוקף עד {sealUntilText}.
              </p>
            )}
            {demoOnly === undefined && roomExpired && (sealConfig?.allowPhones ?? true) && (sources?.phones ?? true) && (
              <p className="clicker-intro-locked" role="note">
                📱 רישיון הטלפונים של המשחק הסתיים{phonesUntilText(game) ? ` ב-${phonesUntilText(game)}` : ''}, ולכן
                אין כאן הצבעה מהטלפון. כדי לשחק עם טלפונים, חדשו את הרישיון והורידו את המשחק מחדש.
              </p>
            )}

            <div className="clicker-intro-actions">
              {canPickClickers && (
                <button className="clicker-choice clicker-choice--remotes" onClick={startWithClicker}>
                  <span className="clicker-choice-emoji" aria-hidden="true">
                    📡
                  </span>
                  <span className="clicker-choice-title">שחק עם שלטים</span>
                  <span className="clicker-choice-sub">
                    התוכנה מתחברת לבד לריסיבר (גם לכמה ריסיברים יחד) ולשלטים
                  </span>
                </button>
              )}
              {canPickPhones && (
                <button className="clicker-choice clicker-choice--phones" onClick={startWithPhones}>
                  <span className="clicker-choice-emoji" aria-hidden="true">
                    📱
                  </span>
                  <span className="clicker-choice-title">שחק עם טלפונים</span>
                  <span className="clicker-choice-sub">השחקנים מצביעים מהטלפון (אונליין)</span>
                </button>
              )}
              {canPickClickers && canPickPhones && (
                <button className="clicker-choice clicker-choice--both" onClick={startWithBoth}>
                  <span className="clicker-choice-emoji" aria-hidden="true">
                    📡📱
                  </span>
                  <span className="clicker-choice-title">שלטים + טלפונים</span>
                  <span className="clicker-choice-sub">שני המקורות יחד — ההצבעות ממוזגות</span>
                </button>
              )}
              <button className="clicker-choice clicker-choice--demo" onClick={startWithDemo}>
                <span className="clicker-choice-emoji" aria-hidden="true">
                  🎭
                </span>
                <span className="clicker-choice-title">מצב דמה</span>
                <span className="clicker-choice-sub">
                  {/* במשחק בלי טלפונים (תמיד במהדורה החינמית) אין טעם להזכיר אותם. */}
                  {canPickPhones
                    ? 'הרצה עם שחקני דמה, בלי שלטים/טלפונים'
                    : 'הרצה עם שחקני דמה, בלי שלטים — לנסות את המשחק לפני האירוע'}
                </span>
              </button>
            </div>

            {narrationStrip}

            <div className="clicker-intro-advanced">
              {guideButton}
              {advancedButton}
              {hostScreenLink}
              {pickAnotherLink}
              {pastResultsLink}
            </div>
          </div>
        </div>
        {advancedModal}
      </div>
    );
  }

  // מסך אינטרו לדמה — כרטיס הסבר + הוראות + התחל משחק + הגדרות מתקדמות (מודאל)
  if (demoIntro) {
    return (
      <div className="screen settings-screen demo-intro-screen">
        {overlay}
        <div className="screen-content demo-intro">
          <div className="demo-intro-card">
            <div className="demo-intro-bubble">
              <span className="demo-intro-bang" aria-hidden="true" />
              <div className="demo-intro-bubble-text">
                <strong>זהו משחק לדוגמא</strong>
                <p>
                  כאן תוכלו לראות איך יראה המשחק שיצרתם ולהתנסות בהפעלת המשחק עם משתתפי דמה
                  שיופיעו על המסך
                </p>
              </div>
            </div>
            <p className="demo-intro-howto">
              להפעלת המשחק דוגמא יש ללחוץ על ״התחל משחק״ ומקש רווח להתקדמות כל שלב במשחק
            </p>
          </div>

          {narrationStrip}

          <div className="demo-intro-actions">
            {actionButtons}
            {advancedButton}
          </div>
        </div>
        {advancedModal}
      </div>
    );
  }

  // מסך פתיחה של משחק אונליין טלפונים עם קוד בתוקף — כרטיסים לפי העיצוב
  if (onlinePhone) {
    return (
      <div className="screen settings-screen online-start-screen">
        {overlay}
        <div className="screen-content online-start">
          {/* הוראות הפעלה בלבד — מספר הטלפון והקוד ירדו מהמסך הזה (מוצגים בבאנר
              העליון ובמסך ההתחברות). כרטיס אחד ממורכז. */}
          <div className="online-grid online-grid--single">
            <section className="online-card online-howto">
              <h2 className="online-card-title">הוראות הפעלה</h2>
              <ol className="online-steps">
                {HOWTO_STEPS.map((step, i) => (
                  <li key={i} className="online-step">
                    <span className={`online-step-num online-step-num--${i}`}>{i + 1}</span>
                    <span className="online-step-text">{step}</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <div className="online-max online-max--standalone">
            מספר שלטים מקסימלי להפעלה: <b>{maxParticipants}</b>
          </div>

          {narrationStrip}

          <div className="online-actions">
            {advancedButton}
            {actionButtons}
          </div>
        </div>
        {advancedModal}
      </div>
    );
  }

  // הטופס המלא — ⚙ באמצע משחק, או מסך פתיחה של משחק אונליין בלי קוד
  return (
    <div className="screen settings-screen settings-screen--form">
      <span className="set-orb set-orb--a" aria-hidden="true" />
      <span className="set-orb set-orb--b" aria-hidden="true" />
      {overlay}
      <div className="screen-content set-form">
        <header className="set-hero">
          <span className="set-hero-badge" aria-hidden="true">
            <GearIcon />
          </span>
          <div className="set-hero-text">
            <h1 className="set-hero-title">הגדרות משחק</h1>
            <div className="set-hero-chips">
              <span className="set-chip set-chip--game" title={game.name}>
                🎮 <bdi>{game.name}</bdi>
              </span>
              <span className="set-chip">{game.questions.length} שקופיות</span>
            </div>
          </div>
        </header>

        {settingsGrid(true)}

        <footer className="set-footer">
          <div className="set-actions">
            {mode === 'ingame' ? (
              <>
                <button className="set-btn set-btn--primary" onClick={save}>
                  ▶ המשך משחק
                </button>
                <button
                  className="set-btn set-btn--danger settings-restart"
                  onClick={() => onRestart?.(buildSettings())}
                >
                  🔄 התחלת המשחק מחדש
                </button>
              </>
            ) : (
              <button className="set-btn set-btn--primary" onClick={save}>
                ▶ התחל משחק
              </button>
            )}
          </div>
          {hostScreenLink}
          {guideButton}
          {pickAnotherLink}
        </footer>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// אבני הבניין של המסך: כרטיס, שורת מתג, שורת שדה, עוצמה ופס הקריינות.
// הצבעים במשתני CSS (‎--set-*‎), כך שאותם רכיבים כהים בטופס המלא ובהירים
// במסכי הפתיחה ובחלון ההגדרות המתקדמות.
// ---------------------------------------------------------------------------

/** מילוי פס הגרירה עד הערך (‎--fill‎, באחוזים). */
function rangeFill(percent: number): CSSProperties {
  return { '--fill': `${Math.min(100, Math.max(0, percent))}%` } as CSSProperties;
}

interface SetCardProps {
  icon: string;
  tone: 'violet' | 'rose' | 'sky';
  title: string;
  subtitle?: string;
  children: ReactNode;
}

/** כרטיס הגדרות: אייקון, כותרת ושורת הסבר, ומתחתם שורות מופרדות בקו. */
function SetCard({ icon, tone, title, subtitle, children }: SetCardProps) {
  return (
    <section className={`set-card set-card--${tone}`}>
      <header className="set-card-head">
        <span className="set-card-icon" aria-hidden="true">
          {icon}
        </span>
        <div className="set-card-titles">
          <h2 className="set-card-title">{title}</h2>
          {subtitle !== undefined && <p className="set-card-sub">{subtitle}</p>}
        </div>
      </header>
      <div className="set-rows">{children}</div>
    </section>
  );
}

interface SwitchProps {
  id: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

/** מתג (checkbox עם role="switch"): הכפתור עובר לשמאל כשהוא דולק, כמו ב-RTL בטלפון. */
function Switch({ id, checked, onChange, disabled = false }: SwitchProps) {
  return (
    <span className="set-switch">
      <input
        id={id}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="set-switch-track" aria-hidden="true">
        <span className="set-switch-knob" />
      </span>
    </span>
  );
}

interface ToggleRowProps {
  title: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** פקד נוסף בשורה (מספר שניות), בין הטקסט למתג; מעומעם כשהמתג כבוי. */
  extra?: ReactNode;
}

/** שורה עם מתג: הטקסט מימין (לחיצה עליו מחליפה), המתג בקצה השמאלי. */
function ToggleRow({ title, hint, checked, onChange, disabled = false, extra }: ToggleRowProps) {
  const id = useId();
  return (
    <div className={`set-row${checked ? ' set-row--on' : ''}${disabled ? ' set-row--disabled' : ''}`}>
      <label className="set-row-text" htmlFor={id}>
        <span className="set-row-title">{title}</span>
        {hint !== undefined && <span className="set-row-hint">{hint}</span>}
      </label>
      {extra !== undefined && <span className="set-row-extra">{extra}</span>}
      <Switch id={id} checked={checked} onChange={onChange} disabled={disabled} />
    </div>
  );
}

interface FieldRowProps {
  title: string;
  hint?: string;
  /** מעומעם (למשל עוצמת קריינות מושתקת). */
  dim?: boolean;
  /** הפקד עצמו; מקבל את ה-id שהתווית מצביעה עליו. */
  children: (id: string) => ReactNode;
}

/** שורה עם שדה (טקסט, מספר או פס גרירה) בקצה השמאלי. */
function FieldRow({ title, hint, dim = false, children }: FieldRowProps) {
  const id = useId();
  return (
    <div className={`set-row set-row--field${dim ? ' set-row--disabled' : ''}`}>
      <label className="set-row-text" htmlFor={id}>
        <span className="set-row-title">{title}</span>
        {hint !== undefined && <span className="set-row-hint">{hint}</span>}
      </label>
      <span className="set-row-control">{children(id)}</span>
    </div>
  );
}

interface SecondsInputProps {
  label: string;
  value: number;
  /** ערך ריק או לא מספרי. */
  fallback: number;
  onChange: (seconds: number) => void;
}

/** «לאחר [N] שניות» בשורת מעבר אוטומטי (1–120). */
function SecondsInput({ label, value, fallback, onChange }: SecondsInputProps) {
  return (
    <span className="set-seconds">
      <span>לאחר</span>
      <input
        className="set-input set-input--num"
        type="number"
        min="1"
        max="120"
        aria-label={label}
        value={value}
        onChange={(e) => onChange(Math.max(1, Math.min(120, Number(e.target.value) || fallback)))}
      />
      <span>שניות</span>
    </span>
  );
}

interface VolumeSliderProps {
  id?: string;
  value: number;
  disabled: boolean;
  onChange: (volume: number) => void;
}

/** עוצמה 0–1: רמקול שקט מימין (המינימום ב-RTL), רמקול חזק משמאל, והאחוז. */
function VolumeSlider({ id, value, disabled, onChange }: VolumeSliderProps) {
  const percent = Math.round(value * 100);
  return (
    <span className={`set-volume${disabled ? ' set-volume--off' : ''}`}>
      <SpeakerIcon loud={false} />
      <input
        {...(id !== undefined ? { id } : { 'aria-label': 'עוצמת הקריינות' })}
        className="set-range"
        type="range"
        min="0"
        max="1"
        step="0.05"
        value={value}
        disabled={disabled}
        aria-valuetext={`${percent}%`}
        style={rangeFill(percent)}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <SpeakerIcon loud />
      <span className="set-volume-value" dir="ltr">
        {percent}%
      </span>
    </span>
  );
}

/** פס הקריינות במסכים הבהירים: מתג ועוצמה בשורה אחת. */
function NarrationStrip({ narration }: { narration: NarrationControl }) {
  const id = useId();
  return (
    <div className={`set-strip${narration.muted ? ' set-strip--muted' : ''}`} role="group" aria-label="קריינות">
      <span className="set-strip-icon" aria-hidden="true">
        🎙️
      </span>
      <label className="set-strip-label" htmlFor={id}>
        קריינות
      </label>
      <Switch id={id} checked={!narration.muted} onChange={(on) => narration.onMutedChange(!on)} />
      <span className="set-strip-divider" aria-hidden="true" />
      <VolumeSlider value={narration.volume} disabled={narration.muted} onChange={narration.onVolumeChange} />
    </div>
  );
}

/** רמקול (SVG, זהה בכל מחשב); עם גל שני כשהוא «חזק». */
function SpeakerIcon({ loud }: { loud: boolean }) {
  return (
    <svg className="set-volume-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 9.2h3.6L12 5.1v13.8l-4.9-4.1H3.5z" fill="currentColor" />
      <path d="M15.4 9.3a3.8 3.8 0 0 1 0 5.4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      {loud && (
        <path d="M18.2 6.6a7.6 7.6 0 0 1 0 10.8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
      )}
    </svg>
  );
}

/** גלגל שיניים לכותרת המסך (SVG, זהה בכל מחשב). */
function GearIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <g fill="currentColor">
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <rect key={deg} x="20.5" y="4" width="7" height="11" rx="2.2" transform={`rotate(${deg} 24 24)`} />
        ))}
        <path
          fillRule="evenodd"
          d="M24 10.5a13.5 13.5 0 1 0 0 27a13.5 13.5 0 1 0 0-27zm0 8a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11z"
        />
      </g>
    </svg>
  );
}
