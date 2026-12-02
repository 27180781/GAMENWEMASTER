/**
 * «דו־קרב» (src/app/duel.ts) מעל מסך שאלת קרב: בראש המסך פס עם שני המתמודדים,
 * תוצאת הסיבובים ומספר הסיבוב; אחרי חשיפת התשובה כרטיס בתחתית — מי לקח את הסיבוב,
 * ובשאלה שהכריעה את הקרב הזוכה והפרס. במסך הראשי ובמסך הצפייה.
 */

import { useMemo, type CSSProperties } from 'react';
import { duelPrizeLine, type DuelQuestionView } from '../app/duel.ts';
import './duel.css';

export function DuelBanner({
  view,
  mainColor,
  secondaryColor,
}: {
  view: DuelQuestionView;
  mainColor: string;
  secondaryColor: string;
}) {
  const style = useMemo(
    () => ({ '--duel-main': mainColor, '--duel-text': secondaryColor }) as CSSProperties,
    [mainColor, secondaryColor],
  );
  const [a, b] = view.names;
  const [wa, wb] = view.wins;
  const prize = duelPrizeLine(view.prize, view.bonusPoints);
  return (
    <div className="duel-layer" style={style} aria-live="polite" dir="rtl">
      <div className="duel-bar">
        <span className="duel-bar-title">⚔️ דו־קרב</span>
        <span className={`duel-name${wa > wb ? ' duel-name--lead' : ''}`}>{a}</span>
        <span className="duel-score">
          {wa} : {wb}
        </span>
        <span className={`duel-name${wb > wa ? ' duel-name--lead' : ''}`}>{b}</span>
        <span className="duel-round">
          {view.rounds > 1 ? `סיבוב ${view.round} מתוך ${view.rounds}` : 'סיבוב יחיד'}
        </span>
      </div>
      {view.champion !== null ? (
        <div className={`duel-card${view.champion !== '' ? ' duel-card--champion' : ''}`}>
          {view.champion !== '' ? (
            <>
              <div className="duel-card-big">🏆 {view.champion}</div>
              <div className="duel-card-line">ניצח בדו־קרב{prize !== '' ? ` · ${prize}` : ''}</div>
            </>
          ) : (
            <div className="duel-card-big">תיקו! אין מנצח בדו־קרב</div>
          )}
          {view.loserRemoved !== null && <div className="duel-card-note">{view.loserRemoved} יוצא מהמשחק</div>}
        </div>
      ) : (
        view.roundWinner !== null && (
          <div className="duel-card">
            <div className="duel-card-line">
              {view.roundWinner !== '' ? `הסיבוב ל${view.roundWinner}` : 'אף אחד לא לקח את הסיבוב'}
            </div>
          </div>
        )
      )}
    </div>
  );
}
