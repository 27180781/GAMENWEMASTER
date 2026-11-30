/**
 * מסך "פתיחת המשחק" — מוצג אחרי לחיצה על "התחל" כשחסימת-הטעינה פעילה (ברירת
 * מחדל). שני שלבים:
 *   1. טעינה: פס התקדמות של הורדת כל המדיה, עם חיווי "מנסה שוב" כשמשהו נכשל.
 *   2. ספירה-לאחור: אחרי שהכול ירד, ספירה קצרה (בזמן שהדפדפן מפענח/מצייר) ואז
 *      מעבר למסך ההתחברות.
 * כשההגדרה "אפשר להתחיל מיד" מסומנת — המסך הזה לא מוצג כלל (מעבר ישיר למשחק).
 *
 * הצבעים כאן קבועים, בצבעי חוויה בקליק (כחול כהה וארבעת צבעי הלוגו), ואינם
 * נלקחים מצבעי המשחק: המסך מוצג לפני שמדיית המשחק עולה, על רקע משלו, וצבע טקסט
 * כהה שהלקוח בחר לתיבות היה הופך כאן את הספרות לשחור על שחור (בקשת נסים 2026-11-30).
 */

import type { MediaPreloadState } from '../app/useMediaPreload.ts';

interface StartupOverlayProps {
  logo: string;
  preload: MediaPreloadState;
  /** true כשמנסים שוב לטעון נכסים שנכשלו (כשל זמני של פרוקסי/Worker). */
  retrying: boolean;
  /** ספירה-לאחור בשניות עד פתיחת המשחק; null = עדיין בשלב הטעינה. */
  countdown: number | null;
  /** מאיזה מספר הספירה מתחילה — לנקודות שמתחת לטבעת. */
  countdownFrom: number;
  /** "התחל בכל זאת" — מוצג רק כשהטעינה מתארכת, כדי לא להיתקע על CDN איטי. */
  onStartAnyway?: (() => void) | undefined;
}

/** אורך היקף הטבעת (2πr, r = 170) — זהה ל-stroke-dasharray ב-CSS. */
const RING_LENGTH = 1068;

/** מאיפה ועד איפה הקשת יורדת בשנייה הנוכחית: n מתוך N נשאר → n−1 מתוך N. */
function ringStep(countdown: number, from: number): Record<string, string> {
  const total = Math.max(from, 1);
  const left = Math.min(Math.max(countdown, 0), total);
  const offset = (remaining: number) => `${RING_LENGTH * (1 - remaining / total)}`;
  return { '--ring-from': offset(left), '--ring-to': offset(Math.max(left - 1, 0)) };
}

export function StartupOverlay({ logo, preload, retrying, countdown, countdownFrom, onStartAnyway }: StartupOverlayProps) {
  const { total, loaded, failed } = preload;
  const done = loaded + failed;
  const pct = total > 0 ? Math.round((done / total) * 100) : 100;
  const counting = countdown !== null;

  return (
    <div className="screen startup-screen">
      <div className="startup-bg" aria-hidden="true">
        <span className="startup-glow startup-glow--blue" />
        <span className="startup-glow startup-glow--red" />
        <span className="startup-glow startup-glow--yellow" />
        <span className="startup-glow startup-glow--green" />
        <span className="startup-dots" />
      </div>
      <div className="startup-stripe" aria-hidden="true">
        <i /><i /><i /><i />
      </div>
      <div className="screen-content startup-content">
        {logo !== '' && <img className="startup-logo" src={logo} alt="" />}

        {counting ? (
          <div className="startup-count-wrap">
            <p className="startup-text">המשחק נפתח בעוד</p>
            <div className="startup-ring">
              <span className="startup-ring-glow" aria-hidden="true" />
              <svg className="startup-ring-svg" viewBox="0 0 380 380" aria-hidden="true">
                <defs>
                  <linearGradient id="startup-ring-grad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stopColor="#ffd23f" />
                    <stop offset="0.5" stopColor="#e84466" />
                    <stop offset="1" stopColor="#1c88b1" />
                  </linearGradient>
                </defs>
                <circle className="startup-ring-track" cx="190" cy="190" r="170" />
                {/* key = המספר: בכל שנייה הקשת יורדת עוד חלק אחד, ונגמרת בפתיחת המשחק */}
                <circle
                  key={countdown}
                  className="startup-ring-arc"
                  cx="190"
                  cy="190"
                  r="170"
                  style={ringStep(countdown, countdownFrom)}
                />
              </svg>
              <div key={countdown} className="startup-countdown" aria-live="polite">
                {countdown}
              </div>
            </div>
            <div className="startup-steps" aria-hidden="true">
              {Array.from({ length: Math.max(countdownFrom, 1) }, (_, i) => (
                <i key={i} className={i <= countdownFrom - countdown ? 'on' : undefined} />
              ))}
            </div>
            <p className="startup-ready">התכוננו!</p>
          </div>
        ) : (
          <div className="startup-load-wrap">
            <div className="startup-bar-track">
              <div className="startup-bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <p className="startup-text">
              {retrying ? 'מנסה שוב לטעון מדיה שנכשלה…' : 'טוען את המדיה של המשחק…'}
            </p>
            <p className="startup-sub">
              {done}/{total} ({pct}%)
              {failed > 0 && <span className="startup-failed"> · {failed} נכשלו</span>}
            </p>
            {onStartAnyway !== undefined && (
              <button className="picker-button startup-skip" onClick={onStartAnyway}>
                ▶ התחל בכל זאת
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
