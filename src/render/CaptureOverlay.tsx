/**
 * החלונית הגדולה של "קליטת שלטים בלחיצה": בכל לחיצה מוצג מספר השלט שנקלט
 * והשם ששובץ לו — ואם אין שם פנוי, "ממתין לשיוך". זה המשוב שמאפשר לעבור על
 * חדר שלם ולראות בוודאות שכל שלט נקלט.
 */

import { askConfirm } from './ConfirmDialog.tsx';

export interface CaptureFlash {
  id: string;
  name: string;
  /** false = השלט כבר היה ברשימה (לחיצה חוזרת) — מוצג אחרת. */
  isNew: boolean;
  /** מונה עולה — כדי שגם לחיצה זהה ברצף תיראה כאירוע חדש. */
  seq: number;
}

interface CaptureOverlayProps {
  flash: CaptureFlash | null;
  /** כמה שלטים נקלטו עד כה. */
  total: number;
  /** כמה שמות ממתינים לשלט. */
  waitingNames: number;
  /** מגירת השמות פתוחה — מתמקמים לצידה במקום מתחתיה. */
  aside: boolean;
  onStop: () => void;
  /** כמה שחקנים ברשימה כבר עם שם (לרמז «כל השמות לתור»). */
  namedPlayers?: number;
  /** «כל השמות לתור» (GameHost.reassign(true)). בלעדיו הרמז לא מוצג. */
  onReassignAll?: () => void;
}

/**
 * הרמז מוצג כששלט חדש נלחץ, אין שמות בתור, ויש ברשימה שמות שכבר מחוברים למספרים
 * אחרים — בדרך כלל מספרים 1, 2, 3… שהוקלדו במערכת בזמן שהשלטים בערכה נושאים
 * מספרים אחרים. בלי הרמז הלחיצות רק מוסיפות מספרים בלי שם, והמפעיל לא מבין למה.
 */
export function showReassignHint(flash: CaptureFlash | null, waitingNames: number, namedPlayers: number): boolean {
  return flash !== null && flash.isNew && flash.name.trim() === '' && waitingNames === 0 && namedPlayers > 0;
}

export function CaptureOverlay({
  flash,
  total,
  waitingNames,
  aside,
  onStop,
  namedPlayers = 0,
  onReassignAll,
}: CaptureOverlayProps) {
  const hint = onReassignAll !== undefined && showReassignHint(flash, waitingNames, namedPlayers);
  const confirmAll = async () => {
    if (onReassignAll === undefined) return;
    const ok = await askConfirm(
      `${namedPlayers === 1 ? 'השם שברשימה יחזור' : `כל ${namedPlayers} השמות שברשימה יחזרו`} לתור לפי הסדר, והשלטים יתנתקו מהם. הלחיצה הבאה על שלט תקבל את השם הראשון בתור.\nגם מספרים שהוקלדו (כאן או במערכת) יימחקו, ובמערכת הם יימחקו כשיש חיבור לאינטרנט.\n\nלהמשיך?`,
      { title: 'כל השמות לתור' },
    );
    if (ok) onReassignAll();
  };
  return (
    <div className={aside ? 'capture-overlay capture-overlay--aside' : 'capture-overlay'} dir="rtl">
      <div className="capture-box">
        <div className="capture-title">🎯 קליטת שלטים</div>
        {flash === null ? (
          <div className="capture-wait">לחצו על שלט כדי לקלוט אותו…</div>
        ) : (
          <div className={flash.isNew ? 'capture-hit' : 'capture-hit capture-hit--again'}>
            <div className="capture-id">{flash.id}</div>
            {flash.name.trim() === '' ? (
              <div className="capture-name capture-name--none">ממתין לשיוך</div>
            ) : (
              <div className="capture-name">{flash.name}</div>
            )}
            {!flash.isNew && <div className="capture-again">כבר נקלט</div>}
          </div>
        )}
        {hint && (
          <div className="capture-hint">
            <p>
              השלט הזה לא ברשימה, ואין שמות שממתינים לשלט: השמות שברשימה כבר מחוברים למספרים
              אחרים. כדי שכל לחיצה תקבל את השם הבא:
            </p>
            <button className="capture-hint-btn" onClick={() => void confirmAll()}>
              ↩️ כל השמות לתור
            </button>
          </div>
        )}
        <div className="capture-stats">
          נקלטו {total} שלטים
          {waitingNames > 0 ? ` · ${waitingNames} שמות ממתינים` : ''}
        </div>
        <button className="capture-stop" onClick={onStop}>
          ⏹ סיום קליטה
        </button>
      </div>
    </div>
  );
}
