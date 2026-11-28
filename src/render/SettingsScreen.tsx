/**
 * מסך ההגדרות. שני מצבי תצוגה:
 *   • משחק דמה, מסך פתיחה (mode 'start' + allowDemo) — מסך אינטרו ידידותי:
 *     כרטיס הסבר "זהו משחק לדוגמא", הוראות הפעלה, כפתור "התחל משחק", וכפתור
 *     "הגדרות מתקדמות" שחושף את הגדרות הדמה המפורטות. המעברים האוטומטיים
 *     בדמה נלקחים מה-JSON.
 *   • שאר המצבים (‏⚙ באמצע משחק, או משחק אונליין אמיתי) — הטופס המלא.
 */

import { useEffect, useState, type ReactNode } from 'react';
import type { GameFile } from '../engine/index.ts';
import { type AutoTransition, type GameSettings } from '../app/urlParams.ts';
import {
  canSaveReport,
  desktopOpenReports,
  isDesktopClicker,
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
  onReceiverLab,
  newGameLocked,
  editLocked,
  overlay,
  onOpenGuide,
  sealConfig,
  sources,
  demoOnly,
}: SettingsScreenProps) {
  // אונליין-דמו (‎?demo=1‎, לא אופליין): הקהל המדומה תמיד פעיל. אופליין: תלוי
  // בהקשר — ב-EXE עם קליקרים (RF317) הקהל כבוי (מקור ההצבעות הוא הקליקרים);
  // בדפדפן רגיל שטוען ZIP הוא דלוק (דמו). ערך זה מגיע מ-App לפי isDesktopClicker.
  const onlineDemo = allowDemo && !offline;
  const crowdEnabled = onlineDemo ? true : initial.crowdEnabled;
  // מצב קליקרים (RF317) פעיל כשרצים ב-EXE (אופליין) עם גשר קליקרים והקהל המדומה
  // כבוי — אז מקור ההצבעות הוא השלטים, ולא הטלפונים או הקהל המדומה.
  const clickerMode = offline && isDesktopClicker() && !crowdEnabled;
  // מסך בחירת מצב הפעלה (אופליין/EXE בלבד): "האם הריסיבר מחובר?" — כן ⇒ שלטים,
  // לא ⇒ מצב דמה. באונליין אין ריסיבר, ולכן המסך הזה אינו מוצג כלל.
  // מסך בחירת מקור ההצבעה מוצג ב-EXE (אופליין) לפני התחלת המשחק.
  const clickerCapable = offline && isDesktopClicker();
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

  // הגדרת חסימת-הטעינה — מוצגת בשני סוגי המסכים המתקדמים (className שונה).
  const loadBlockField = (cls: string) => (
    <label className={cls}>
      <input
        type="checkbox"
        checked={allowStartBeforeLoad}
        onChange={(e) => setAllowStartBeforeLoad(e.target.checked)}
      />
      <span>אפשר להתחיל את המשחק מיד — בלי לחסום עד סיום טעינת המדיה</span>
    </label>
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

  // הטופס המפורט — שתי עמודות (שחקנים והצבעה · מעברים אוטומטיים והתחברות)
  const columns = (
    <div className="demo-columns">
      <section className="demo-form demo-col">
        <div className="demo-col-title">שחקנים והצבעה</div>

        {crowdEnabled ? (
          // קהל מדומה פעיל (דמו): רק כמה שחקני-דמה לדמות.
          <label className="demo-field">
            <span>כמות שחקני דמה: {clampedVoters.toLocaleString()}</span>
            <div className="demo-field-inline">
              <input
                type="range"
                min="1"
                max="5000"
                step="1"
                value={clampedVoters}
                onChange={(e) => setVoterCount(Number(e.target.value))}
              />
              <input
                type="number"
                min="1"
                max="5000"
                value={clampedVoters}
                onChange={(e) => setVoterCount(Number(e.target.value))}
              />
            </div>
          </label>
        ) : clickerMode ? (
          // EXE עם קליקרים — ההצבעות מגיעות מהשלטים (RF317) דרך השרת המקומי.
          <>
            <p className="demo-hint">מצב קליקרים — ההצבעות מגיעות מהשלטים (RF317, פורט 8090).</p>
            <label className="demo-field">
              <span>מספר שלט מנחה (אופציונלי)</span>
              <input
                type="text"
                dir="ltr"
                placeholder="למשל: 305"
                value={hostVoterId}
                onChange={(e) => setHostVoterId(e.target.value)}
              />
              <span className="demo-hint">
                הקשות השלט הזה הן פקודות מנחה (0 קדימה, 2 אחורה, 1 מובילים...) — לא משתתף בהצבעות
              </span>
            </label>
          </>
        ) : (
          <>
            <p className="demo-hint">משחק אונליין — השחקנים מצביעים מהטלפון/קליקר האמיתי.</p>

            <label className="demo-field">
              <span>קצב עדכוני הצבעות (ms; השרת האמיתי ≈250)</span>
              <input
                type="number"
                min="50"
                max="2000"
                step="50"
                value={intervalMs}
                onChange={(e) => setIntervalMs(Number(e.target.value))}
              />
            </label>

            <label className="demo-field">
              <span>שלט מנחה — מזהה קליקר / מספר טלפון (אופציונלי)</span>
              <input
                type="text"
                dir="ltr"
                placeholder="למשל: 0501234567"
                value={hostVoterId}
                onChange={(e) => setHostVoterId(e.target.value)}
              />
              <span className="demo-hint">
                ההקשות שלו הן פקודות מנחה (0 קדימה, 2 אחורה, 1 מובילים...) — לא משתתף בהצבעות
              </span>
            </label>
          </>
        )}

        {loadBlockField('demo-field demo-field--row')}
      </section>

      <section className="demo-form demo-col">
        <div className="demo-col-title">מעברים אוטומטיים</div>
        <label className="demo-field demo-field--row">
          <input
            type="checkbox"
            checked={autoTransition.showAnswersAfterQuestion}
            onChange={(e) => patchAuto({ showAnswersAfterQuestion: e.target.checked })}
          />
          <span>הצגת התשובות אוטומטית לאחר הצגת השאלה</span>
        </label>
        <label className="demo-field demo-field--row">
          <input
            type="checkbox"
            checked={autoTransition.startTimerAfterLastAnswer}
            onChange={(e) => patchAuto({ startTimerAfterLastAnswer: e.target.checked })}
          />
          <span>התחלת הטיימר אוטומטית לאחר התשובה האחרונה</span>
        </label>
        <label className="demo-field demo-field--row">
          <input
            type="checkbox"
            checked={autoTransition.showCorrectAnswerAfterTimer}
            onChange={(e) => patchAuto({ showCorrectAnswerAfterTimer: e.target.checked })}
          />
          <span>הצגת התשובה הנכונה אוטומטית לאחר סיום הטיימר</span>
        </label>
        <label className="demo-field demo-field--row demo-field--auto-next">
          <input
            type="checkbox"
            checked={autoTransition.nextSlide.active}
            onChange={(e) =>
              patchAuto({ nextSlide: { ...autoTransition.nextSlide, active: e.target.checked } })
            }
          />
          <span>מעבר אוטומטי לשקופית הבאה — לאחר</span>
          <input
            type="number"
            min="1"
            max="120"
            value={autoTransition.nextSlide.seconds}
            onChange={(e) =>
              patchAuto({
                nextSlide: {
                  ...autoTransition.nextSlide,
                  seconds: Math.max(1, Math.min(120, Number(e.target.value) || 6)),
                },
              })
            }
          />
          <span>שניות</span>
        </label>
        <label className="demo-field demo-field--row demo-field--auto-next">
          <input
            type="checkbox"
            checked={autoTransition.media.image.active}
            onChange={(e) => patchAutoImage({ active: e.target.checked })}
          />
          <span>מעבר אוטומטי בתמונת מדיה — לאחר</span>
          <input
            type="number"
            min="1"
            max="120"
            value={autoTransition.media.image.seconds}
            onChange={(e) =>
              patchAutoImage({ seconds: Math.max(1, Math.min(120, Number(e.target.value) || 5)) })
            }
          />
          <span>שניות</span>
        </label>
        <label className="demo-field demo-field--row">
          <input
            type="checkbox"
            checked={autoTransition.media.video.playToEnd}
            onChange={(e) => patchAutoVideo(e.target.checked)}
          />
          <span>סרטון מדיה מתנגן עד הסוף ואז עובר אוטומטית</span>
        </label>

        {showQrOption && (
          <>
            <div className="demo-col-title demo-col-title--sub">התחברות שחקנים</div>
            <label className="demo-field demo-field--row">
              <input type="checkbox" checked={showQr} onChange={(e) => setShowQr(e.target.checked)} />
              <span>הצג QR להתחברות מטלפונים חכמים</span>
            </label>
          </>
        )}
      </section>
    </div>
  );

  // שדות ההגדרות המתקדמות למשחק טלפונים (מוצגים בתוך המודאל)
  const phoneAdvancedFields = (
    <>
      <label className="online-field">
        <span>מספר פלאפון מנחה</span>
        <input type="text" dir="ltr" value={hostVoterId} onChange={(e) => setHostVoterId(e.target.value)} />
      </label>
      <p className="online-note">
        שימו לב כי פלאפון מנחה אינו יכול להשתתף במשחק והקשותיו מבצעות פעולה שונה
      </p>
      <label className="online-check">
        <input
          type="checkbox"
          checked={showBottomInstructions}
          onChange={(e) => {
            setShowBottomInstructions(e.target.checked);
            if (e.target.checked) setShowBottomButtons(false); // סותר את שורת הכפתורים
          }}
        />
        <span>הצג הנחיות בתחתית המסך</span>
      </label>
      <label className="online-check">
        <input
          type="checkbox"
          checked={showBottomButtons}
          onChange={(e) => {
            setShowBottomButtons(e.target.checked);
            if (e.target.checked) setShowBottomInstructions(false); // סותר את ההנחיות
          }}
        />
        <span>הצג שורת כפתורי פקודה בתחתית המסך</span>
      </label>
      <label className="online-check">
        <input type="checkbox" checked={showQr} onChange={(e) => setShowQr(e.target.checked)} />
        <span>הצגת QR / קוד</span>
      </label>
      {loadBlockField('online-check')}

      {/* מעברים אוטומטיים — ברירת המחדל מקובץ המשחק, ניתנת לשינוי למשחק הזה */}
      <div className="online-subhead">מעברים אוטומטיים</div>
      <label className="online-check">
        <input
          type="checkbox"
          checked={autoTransition.showAnswersAfterQuestion}
          onChange={(e) => patchAuto({ showAnswersAfterQuestion: e.target.checked })}
        />
        <span>הצגת התשובות אוטומטית לאחר הצגת השאלה</span>
      </label>
      <label className="online-check">
        <input
          type="checkbox"
          checked={autoTransition.startTimerAfterLastAnswer}
          onChange={(e) => patchAuto({ startTimerAfterLastAnswer: e.target.checked })}
        />
        <span>התחלת הטיימר אוטומטית לאחר התשובה האחרונה</span>
      </label>
      <label className="online-check">
        <input
          type="checkbox"
          checked={autoTransition.showCorrectAnswerAfterTimer}
          onChange={(e) => patchAuto({ showCorrectAnswerAfterTimer: e.target.checked })}
        />
        <span>הצגת התשובה הנכונה אוטומטית לאחר סיום הטיימר</span>
      </label>
      <label className="online-check online-check--auto-next">
        <input
          type="checkbox"
          checked={autoTransition.nextSlide.active}
          onChange={(e) =>
            patchAuto({ nextSlide: { ...autoTransition.nextSlide, active: e.target.checked } })
          }
        />
        <span>מעבר אוטומטי לשקופית הבאה — לאחר</span>
        <input
          type="number"
          min="1"
          max="120"
          value={autoTransition.nextSlide.seconds}
          onChange={(e) =>
            patchAuto({
              nextSlide: {
                ...autoTransition.nextSlide,
                seconds: Math.max(1, Math.min(120, Number(e.target.value) || 6)),
              },
            })
          }
        />
        <span>שניות</span>
      </label>
      <label className="online-check online-check--auto-next">
        <input
          type="checkbox"
          checked={autoTransition.media.image.active}
          onChange={(e) => patchAutoImage({ active: e.target.checked })}
        />
        <span>מעבר אוטומטי בתמונת מדיה — לאחר</span>
        <input
          type="number"
          min="1"
          max="120"
          value={autoTransition.media.image.seconds}
          onChange={(e) =>
            patchAutoImage({ seconds: Math.max(1, Math.min(120, Number(e.target.value) || 5)) })
          }
        />
        <span>שניות</span>
      </label>
      <label className="online-check">
        <input
          type="checkbox"
          checked={autoTransition.media.video.playToEnd}
          onChange={(e) => patchAutoVideo(e.target.checked)}
        />
        <span>סרטון מדיה מתנגן עד הסוף ואז עובר אוטומטית</span>
      </label>
    </>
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
    mode === 'start' && (onPickAnother || onEditGame || onNewGame || onReceiverLab) ? (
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
          {onlinePhone ? phoneAdvancedFields : columns}
          <MediaCachePanel />
        </div>
        <button className="picker-button settings-modal-done" onClick={() => setAdvancedOpen(false)}>
          סגירה
        </button>
      </div>
    </div>
  ) : null;

  // מסך בחירת מצב הפעלה — אופליין/EXE עם גשר קליקרים, לפני תחילת המשחק.
  // "האם הריסיבר מחובר?" כן ⇒ הפעלת השלטים (RF317); לא ⇒ מצב דמה.
  if (clickerCapable && mode === 'start') {
    return (
      <div className="screen settings-screen clicker-intro-screen">
        {overlay}
        <div className="screen-content clicker-intro">
          <div className="clicker-intro-card">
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
                    נפעיל ברקע את תוכנת הקליטה (RF317) ונתחבר לשלטים אוטומטית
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
                <span className="clicker-choice-sub">הרצה עם שחקני דמה, בלי שלטים/טלפונים</span>
              </button>
            </div>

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
    <div className="screen settings-screen">
      {overlay}
      <div className="screen-content demo-settings">
        <h1 className="demo-title">הגדרות משחק ⚙</h1>
        <p className="demo-game-name">
          משחק: <strong>{game.name}</strong> · {game.questions.length} שקופיות
        </p>
        {columns}
        {actionButtons}
        {guideButton}
        {pickAnotherLink}
      </div>
    </div>
  );
}
