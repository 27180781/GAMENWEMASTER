/**
 * «קופסת הפתעה» (בקשת לקוחה של האקסטרים 2026-12-03 דרך נסים: «אולי תעשו קופסת הפתעה אמיתית -
 * שאח"כ מתחלפת לתמונה של הפרס»): קופסת מתנה מצוירת בקוד — גוף בצבע המשחק, סרט ופפיון זהובים.
 * סגורה היא מתנדנדת מדי פעם ונוצצת; כשהיא נפתחת המכסה עף, הקופסה שוקעת, וקרני אור חושפות את
 * תמונת הפרס (או את טקסט הפרס כשאין תמונה). בלי תמונות חיצוניות, ולכן עובדת גם באופליין.
 * במסך ההגרלה (DrawScreen) ובכרטיס הזוכה של שאלת הפרס (PrizeBanner), במסך הראשי ובמסך הצפייה.
 */

import type { CSSProperties } from 'react';
import './mysteryBox.css';

export function MysteryBox({
  open,
  size = 260,
  image,
  label,
}: {
  /** פתוחה: התמונה (או הטקסט) במקום הקופסה. */
  open: boolean;
  /** רוחב הקופסה בפיקסלים של הבמה. */
  size?: number;
  /** תמונת הפרס ('' / חסר = בלי). */
  image?: string | undefined;
  /** טקסט הפרס — מוצג בפתיחה כשאין תמונה. */
  label?: string | undefined;
}) {
  const style = { '--mbox-s': `${size}px` } as CSSProperties;
  const img = image !== undefined && image !== '' ? image : null;
  const text = label !== undefined ? label.trim() : '';
  return (
    <div className={`mbox${open ? ' mbox--open' : ' mbox--closed'}`} style={style} aria-hidden={!open}>
      {open && (
        <div className="mbox-reveal">
          <div className="mbox-rays" />
          <div className="mbox-prize">
            {img !== null ? (
              <img className="mbox-img" src={img} alt={text !== '' ? text : 'הפרס'} draggable={false} />
            ) : (
              <div className="mbox-text">{text !== '' ? text : '🎉'}</div>
            )}
          </div>
        </div>
      )}
      <div className="mbox-gift">
        <div className="mbox-body">
          <span className="mbox-ribbon" />
        </div>
        <div className="mbox-lid">
          <span className="mbox-ribbon" />
          <span className="mbox-bow mbox-bow--l" />
          <span className="mbox-bow mbox-bow--r" />
          <span className="mbox-knot" />
        </div>
        {!open && (
          <>
            <span className="mbox-spark mbox-spark--1">✦</span>
            <span className="mbox-spark mbox-spark--2">✦</span>
            <span className="mbox-spark mbox-spark--3">✦</span>
            <span className="mbox-q">?</span>
          </>
        )}
      </div>
    </div>
  );
}
