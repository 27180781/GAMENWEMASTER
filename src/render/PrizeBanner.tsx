/**
 * «שאלת פרס» (src/app/prizeQuestion.ts) מעל מסך השאלה: בראש המסך פס קטן — מה הפרס
 * (או «פרס בהפתעה» בקופסה) ומי עונה; וכשהתשובה הנכונה נחשפת, כרטיס בתחתית המסך
 * עם הזוכים (והקופסה נפתחת), או «הפעם לא». הצבעים כמו בשאר המסכים: mainColor הוא
 * המילוי ו-secondaryColor הטקסט. במסך הראשי ובמסך הצפייה.
 */

import { useMemo, type CSSProperties } from 'react';
import { prizeLine, prizeRuleLine, type PrizeQuestionView } from '../app/prizeQuestion.ts';
import { MysteryBox } from './MysteryBox.tsx';
import './prize.css';

export function PrizeBanner({
  view,
  mainColor,
  secondaryColor,
}: {
  view: PrizeQuestionView;
  mainColor: string;
  secondaryColor: string;
}) {
  const style = useMemo(
    () => ({ '--prize-main': mainColor, '--prize-text': secondaryColor }) as CSSProperties,
    [mainColor, secondaryColor],
  );
  const line = prizeLine(view.prize, view.bonusPoints);
  const decided = view.winners !== null;
  const won = decided && view.winners!.length > 0;
  // קופסת הפתעה: הפרס נשאר מוסתר עד שמישהו זוכה בו.
  const hidden = view.mystery && !won;
  return (
    <div className="prize-layer" style={style} aria-live="polite">
      <div className="prize-pill">
        <span className="prize-pill-title">🎁 שאלת פרס</span>
        <span className="prize-pill-prize">{hidden ? 'פרס בהפתעה' : line !== '' ? line : 'פרס'}</span>
        <span className="prize-pill-rule">{prizeRuleLine(view)}</span>
      </div>
      {decided && (
        <div className={`prize-card${won ? ' prize-card--won' : ' prize-card--lost'}`}>
          {won ? (
            <>
              {view.mystery ? (
                <div className="prize-card-box">
                  <MysteryBox open size={190} image={view.prizeImage} label={view.prize} />
                </div>
              ) : (
                view.prizeImage !== undefined &&
                view.prizeImage !== '' && <img className="prize-card-img" src={view.prizeImage} alt={line !== '' ? line : 'הפרס'} draggable={false} />
              )}
              <div className="prize-card-names">{view.winners!.join(' · ')}</div>
              <div className="prize-card-line">
                {view.winners!.length > 1 ? 'זכו' : 'זוכה'} {line !== '' ? `ב${line}` : 'בפרס'}!
              </div>
            </>
          ) : (
            <>
              {view.mystery && (
                <div className="prize-card-box">
                  <MysteryBox open={false} size={130} />
                </div>
              )}
              <div className="prize-card-line">
                {view.challenge === 'first' ? 'אף אחד לא ענה נכון' : 'הפעם לא'}
                {view.mystery ? ' · הפרס נשאר בקופסה' : ''}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
