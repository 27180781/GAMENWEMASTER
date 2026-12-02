/**
 * «הדחה» (gameType: elimination, src/app/elimination.ts) על המסך:
 *
 *   • EliminationIntro — לפני השאלה הראשונה: הכללים במשפט אחד («2 טעויות ואתם
 *     בחוץ»). רווח סוגר ומתחיל.
 *   • EliminationOverlay — אחרי חשיפת התשובה בשאלה שבה מישהו הודח, «כולם טעו»
 *     או שהמשחק הוכרע: מי יצא, כמה נשארו, ובהכרעה — המנצח. רווח סוגר וממשיך.
 *   • EliminationBadge — בפינה בזמן המשחק: כמה נשארו מתוך כמה.
 *
 * בלי onClose (מסך הצפייה) אין כפתור ואין סגירה בלחיצה.
 */

import { FitText } from './FitText.tsx';
import type { EliminationView } from '../app/elimination.ts';
import './elimination.css';

/** «טעות אחת» / «2 טעויות». */
export function strikesText(limit: number): string {
  return limit === 1 ? 'טעות אחת' : `${limit} טעויות`;
}

/** כמה שמות מוצגים לכל היותר במסך ההדחה; מעבר לזה — «ועוד N». */
export const ELIMINATED_SHOWN = 24;

interface IntroProps {
  limit: number;
  onClose?: (() => void) | undefined;
}

export function EliminationIntro({ limit, onClose }: IntroProps) {
  return (
    <div className="elim-overlay" onClick={onClose}>
      <div className="elim-panel elim-panel--intro" dir="rtl" onClick={(e) => e.stopPropagation()}>
        <div className="elim-icon" aria-hidden>
          🎯
        </div>
        <h2 className="elim-title">משחק הדחה</h2>
        <p className="elim-rule">
          {limit === 1 ? 'טעות אחת ואתם בחוץ!' : `${limit} טעויות ואתם בחוץ!`}
        </p>
        <ul className="elim-rules">
          <li>מי שלא עונה בזמן — נחשב כטעות</li>
          <li>אם כולם טועים באותה שאלה — אף אחד לא יוצא</li>
          <li>האחרון שנשאר במשחק מנצח</li>
        </ul>
        <div className="elim-foot">רווח — מתחילים</div>
      </div>
    </div>
  );
}

interface OverlayProps {
  view: EliminationView;
  onClose?: (() => void) | undefined;
}

export function EliminationOverlay({ view, onClose }: OverlayProps) {
  const winner = view.winner;
  const shown = view.eliminated.slice(0, ELIMINATED_SHOWN);
  const more = view.eliminated.length - shown.length;
  const size = shown.length <= 4 ? 'xl' : shown.length <= 10 ? 'lg' : 'md';
  return (
    <div className="elim-overlay" onClick={onClose}>
      <div
        className={`elim-panel${winner !== null ? ' elim-panel--winner' : view.rescued ? ' elim-panel--rescued' : ''}`}
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
      >
        {winner !== null ? (
          <>
            <div className="elim-icon elim-icon--crown" aria-hidden>
              👑
            </div>
            <h2 className="elim-title">נשאר אחרון במשחק!</h2>
            <FitText className="elim-winner" min={28}>
              {winner}
            </FitText>
          </>
        ) : view.rescued ? (
          <>
            <div className="elim-icon" aria-hidden>
              😮
            </div>
            <h2 className="elim-title">כולם טעו!</h2>
            <p className="elim-rule">הפעם אף אחד לא יוצא, וממשיכים</p>
          </>
        ) : (
          <>
            <h2 className="elim-title elim-title--out">
              {view.eliminated.length === 1 ? 'יצא מהמשחק' : `יצאו מהמשחק (${view.eliminated.length})`}
            </h2>
            <ul className={`elim-names elim-names--${size}`}>
              {shown.map((name, i) => (
                <li key={`${i}-${name}`} className="elim-name" style={{ animationDelay: `${Math.min(i, 24) * 0.06}s` }}>
                  <FitText className="elim-name-text" min={14}>
                    {name}
                  </FitText>
                </li>
              ))}
              {more > 0 && <li className="elim-name elim-name--more">ועוד {more.toLocaleString('en-US')}</li>}
            </ul>
          </>
        )}
        {winner !== null && view.eliminated.length > 0 && (
          <p className="elim-sub">
            {view.eliminated.length === 1
              ? `${view.eliminated[0]} יצא בשאלה הזו`
              : `${view.eliminated.length} יצאו בשאלה הזו`}
          </p>
        )}
        <div className="elim-stats">
          <span className="elim-alive">
            {view.alive === 1 ? 'נשאר משתתף אחד' : `נשארו ${view.alive.toLocaleString('en-US')} משתתפים`}
            {view.total > 0 && ` מתוך ${view.total.toLocaleString('en-US')}`}
          </span>
          {winner === null && view.struckCount > 0 && view.limit > 1 && (
            <span className="elim-struck">
              {view.struckCount === 1 ? 'משתתף אחד איבד «חיים»' : `${view.struckCount} איבדו «חיים»`}
            </span>
          )}
        </div>
        <div className="elim-foot">{winner !== null ? 'רווח — למסך המנצחים' : 'רווח — המשך למשחק'}</div>
      </div>
    </div>
  );
}

interface BadgeProps {
  alive: number;
  total: number;
  limit: number;
}

export function EliminationBadge({ alive, total, limit }: BadgeProps) {
  if (total === 0) return null;
  return (
    <div className="elim-badge" dir="rtl" title={`${strikesText(limit)} ואתם בחוץ`}>
      <span aria-hidden>🎯</span>
      <span>
        נשארו <b>{alive.toLocaleString('en-US')}</b> מתוך {total.toLocaleString('en-US')}
      </span>
    </div>
  );
}
