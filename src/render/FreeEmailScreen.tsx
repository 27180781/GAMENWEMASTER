/**
 * המהדורה החינמית: בפתיחה הראשונה מבקשים את המייל של מי שמפעיל את התוכנה
 * (בקשת נסים 2026-12-14), ובלעדיו המסך הראשי אינו נפתח. המייל נשמר במחשב,
 * וכשיש אינטרנט נשלח לחוויה בקליק (electron/freeInstall.cjs). אין צורך
 * באינטרנט כדי להקליד אותו.
 */

import { useState, type FormEvent, type ReactNode } from 'react';

interface FreeEmailScreenProps {
  onSave: (email: string) => Promise<{ ok: boolean; error?: string }>;
  /** שורת הגרסה, כמו במסך הפתיחה. */
  children?: ReactNode;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function FreeEmailScreen({ onSave, children }: FreeEmailScreenProps) {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const value = email.trim();
    if (!EMAIL_RE.test(value)) {
      setError('נא להקליד כתובת מייל תקינה');
      return;
    }
    setSaving(true);
    setError(null);
    const res = await onSave(value);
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
            לפני שמתחילים, נא להקליד את המייל של מי שמפעיל את התוכנה.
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
