/**
 * המהדורה החינמית: בפתיחה הראשונה מבקשים את המייל של מי שמפעיל את התוכנה
 * (בקשת נסים 2026-12-14), ובלעדיו המסך הראשי אינו נפתח. המייל נשמר במחשב,
 * וכשיש אינטרנט נשלח לחוויה בקליק (electron/freeInstall.cjs). אין צורך
 * באינטרנט כדי להקליד אותו.
 *
 * באותו מסך מאשרים את תנאי השימוש (electron/freeTerms.json, בקשת נסים
 * 2026-12-15): שימוש עצמי בלבד, בלי העברה, והשבתה מרחוק במקרה של הפרה. גרסה
 * חדשה של התנאים מחזירה את המסך, עם המייל שנשמר כבר ממולא.
 */

import { useState, type FormEvent, type ReactNode } from 'react';
import FREE_TERMS from '../../electron/freeTerms.json';

interface FreeEmailScreenProps {
  onSave: (email: string, termsVersion: string) => Promise<{ ok: boolean; error?: string }>;
  /** מייל שכבר נשמר במחשב (אישור של גרסה ישנה של התנאים). */
  initialEmail?: string;
  /** שורת הגרסה, כמו במסך הפתיחה. */
  children?: ReactNode;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function FreeEmailScreen({ onSave, initialEmail = '', children }: FreeEmailScreenProps) {
  const [email, setEmail] = useState(initialEmail);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setError('נא להקליד כתובת מייל תקינה');
      return;
    }
    if (!agreed) {
      setError('כדי להמשיך יש לאשר את תנאי השימוש');
      return;
    }
    setSaving(true);
    setError(null);
    const res = await onSave(value, FREE_TERMS.version);
    setSaving(false);
    if (!res.ok) setError(res.error ?? 'השמירה נכשלה');
  };

  return (
    <div className="screen settings-screen offline-open-screen" dir="rtl">
      <div className="screen-content offline-open">
        <form className="offline-open-card free-email" onSubmit={(e) => void submit(e)}>
          <div className="offline-open-icon" aria-hidden="true">
            ✉️
          </div>
          <h1 className="offline-open-title">ברוכים הבאים</h1>
          <p className="offline-open-lead">
            לפני שמתחילים, נא להקליד את המייל של מי שמפעיל את התוכנה ולאשר את תנאי השימוש.
            <br />
            כשהמחשב יתחבר לאינטרנט, המייל יישלח לחוויה בקליק.
          </p>
          <input
            className="free-email-input"
            type="email"
            dir="ltr"
            autoFocus
            autoComplete="email"
            placeholder="name@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-label="המייל של מי שמפעיל את התוכנה"
          />
          <section className="free-terms" aria-label={FREE_TERMS.title}>
            <h2 className="free-terms-title">{FREE_TERMS.title}</h2>
            <ol className="free-terms-list">
              {FREE_TERMS.items.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          </section>
          <label className="free-terms-agree">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>קראתי את תנאי השימוש ואני מסכים/ה להם</span>
          </label>
          <button type="submit" className="offline-open-load" disabled={saving}>
            {saving ? 'שומר…' : 'המשך'}
          </button>
          {error !== null && (
            <p className="offline-open-error" role="alert">
              {error}
            </p>
          )}
          {children}
        </form>
      </div>
    </div>
  );
}
