/**
 * "מסך המנחה" — קונסולת שליטה ויזואלית נפרדת (טאב/חלון נוסף באותו מחשב).
 * מקבל תמונות-מצב מהמסך הגדול (התצוגה) דרך ערוץ השליטה, ושולח אליו פקודות:
 * קדימה/אחורה, פקודות מנחה (1..6), דילוג (N), קפיצה לכל שקופית, ניהול שמות/
 * קבוצות (שלב א׳), ועריכת שקופיות חיה (שלב ב׳: הוספה/הסרה/עריכה/סדר).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameFile } from '../engine/index.ts';
import {
  HOST_STALE_MS,
  openControlChannel,
  type ControlChannel,
  type HostStateSnapshot,
} from '../app/controlChannel.ts';
import { canExtendDisplay, canOpenHostWindow, extendDisplay } from '../app/clickerBridge.ts';
import { EMPTY_ROSTER, loadRoster, saveRoster, type RosterData } from '../app/roster.ts';
import { downloadBlob } from '../app/xlsx.ts';
import { RosterPanel } from './RosterPanel.tsx';
import { SlideEditor } from './SlideEditor.tsx';

const TYPE_ICON: Record<string, string> = {
  trivia: '❓', survey: '📊', poll: '📊', ans_images: '🖼️', subject: '📺', function: '⚙️',
};
const STAGE_LABEL: Record<string, string> = {
  opening: 'לפני התחלה', playing: 'במשחק', winners: 'מנצחים', scoreboard: 'טבלת ניקוד',
};
const PHASE_LABEL: Record<string, string> = {
  showing: 'הצגה', voting: 'הצבעה', results: 'חשיפת תשובה', ended: 'הסתיים',
};

/**
 * מדריך הקמת שני מסכים: מעבר לתצוגה מורחבת + העברת חלון המשחק למקרן.
 * ב-EXE חלון המשחק נפתח במסך מלא ומסך המנחה הוא חלון של התוכנה. בדפדפן המשחק
 * נפתח בחלון רגיל ומסך המנחה בחלון קופץ (או בטאב, כשהדפדפן חסם חלונות). עד
 * 2026-10 גם הדפדפן קיבל את ההוראות של ה-EXE, ומנחה שעבד בדפדפן לא מצא בהן איך
 * לנהל את המשחק בלי שהקהל יראה (משוב לקוח, 2026-10-11).
 */
function SetupGuide({ onClose }: { onClose?: () => void }) {
  const desktop = canOpenHostWindow();
  return (
    <div className="hc-guide">
      <h2 className="hc-guide-title">🖥 הקמת שני מסכים (מחשב + מקרן)</h2>
      <ol className="hc-guide-steps">
        <li>
          חברו את המקרן/מסך שני, ועברו ל<b>תצוגה מורחבת</b>: הקישו{' '}
          <span className="hc-key">⊞ Win</span> + <span className="hc-key">P</span> ואז בחרו{' '}
          <b>"הרחב"</b> (Extend). במצב <b>"שכפל"</b> (Duplicate) המקרן מראה בדיוק את מה
          שעל מסך המחשב, כולל המסך הזה.
          {canExtendDisplay() && (
            <div>
              <button className="hc-guide-btn" onClick={() => extendDisplay()}>
                עבור לתצוגה מורחבת עכשיו
              </button>
            </div>
          )}
        </li>
        {desktop ? (
          <li>
            <b>חלון המשחק</b> (המסך הגדול) נפתח במסך מלא, ובמסך מלא אי אפשר לגרור אותו.
            צאו ממנו בכפתור 🗗 שבפינה או ב-<span className="hc-key">F11</span>, גררו אותו אל
            צג המקרן, ושם הקישו <span className="hc-key">F11</span> שוב למסך מלא.
          </li>
        ) : (
          <li>
            העבירו את <b>חלון המשחק</b> (החלון שבו המשחק פתוח) אל המקרן. אם הוא במסך מלא, צאו
            קודם ב-<span className="hc-key">F11</span>. לחצו עליו והקישו{' '}
            <span className="hc-key">⊞ Win</span> + <span className="hc-key">Shift</span> +{' '}
            <span className="hc-key">→</span> (או <span className="hc-key">←</span>), או גררו
            אותו בפס העליון אל צג המקרן, ושם הקישו <span className="hc-key">F11</span> למסך מלא
            (או ⛶ שבפינת המשחק).
          </li>
        )}
        <li>
          השאירו את <b>חלון המנחה הזה</b> על מסך המחשב — כאן שולטים במשחק בלי
          שהקהל רואה.
        </li>
        {!desktop && (
          <li>
            מסך המנחה נפתח כטאב בתוך חלון המשחק, ולא כחלון משלו? גררו את הטאב מסרגל
            הטאבים אל מחוץ לחלון, והוא יהפוך לחלון נפרד שאפשר להשאיר על מסך המחשב.
          </li>
        )}
      </ol>
      {onClose && (
        <button className="hc-guide-close" onClick={onClose}>
          הבנתי, סגור
        </button>
      )}
    </div>
  );
}

/** בלי תשובה מהמסך הראשי בתוך הזמן הזה (נסגר, או גרסה ישנה) — מוותרים ומסבירים. */
const REPORT_TIMEOUT_MS = 15000;

/** הפס «המסך הזה רק בשבילכם» נסגר פעם אחת לכל מחשב. */
const SETUP_TIP_KEY = 'trivia.hostConsole.setupTipDismissed';

function setupTipDismissed(): boolean {
  try {
    return localStorage.getItem(SETUP_TIP_KEY) === '1';
  } catch {
    return false;
  }
}

export function HostConsole() {
  const [snap, setSnap] = useState<HostStateSnapshot | null>(null);
  const [editGame, setEditGame] = useState<GameFile | null>(null);
  const [view, setView] = useState<'control' | 'roster' | 'edit'>('control');
  const [showGuide, setShowGuide] = useState(false);
  /**
   * פס קטן מעל הקונסולה עד שסוגרים אותו: המדריך מוצג מעצמו רק בהמתנה לחיבור,
   * וכשהמשחק כבר פתוח הקונסולה מתחברת מיד, כך שהמנחה לא ראה אותו.
   */
  const [setupTip, setSetupTip] = useState(() => !setupTipDismissed());
  const dismissSetupTip = () => {
    setSetupTip(false);
    try {
      localStorage.setItem(SETUP_TIP_KEY, '1');
    } catch {
      // בלי אחסון (מצב פרטי) הפס פשוט יחזור בפעם הבאה.
    }
  };
  /**
   * קובץ התוצאות בדפדפן: המסך הראשי בונה אותו ושולח לכאן, וההורדה קורית בחלון
   * הזה, על מסך המחשב. ב-EXE הוא נשמר מעצמו לתיקיית התוצאות, ולכן אין כפתור.
   */
  const [report, setReport] = useState<'idle' | 'busy' | 'done' | 'noAnswer'>('idle');
  const reportIdRef = useRef<string | null>(null);
  const reportTimerRef = useRef<number | null>(null);
  /** מסך התחברות לקבוצות פתוח בתצוגה (נפתח מכאן) — לחיווי + כפתור סגירה. */
  const [connectOpen, setConnectOpen] = useState(false);
  /** אין קשר עם המסך הראשי (אין פעימת-לב) — המצב המוצג עלול להיות ישן. */
  const [stale, setStale] = useState(false);
  const lastSeenRef = useRef(Date.now());
  const [roster, setRosterState] = useState<RosterData>(EMPTY_ROSTER);
  const rosterRevRef = useRef(0);
  const chRef = useRef<ControlChannel | null>(null);
  const gameIdRef = useRef<string>('');

  useEffect(() => {
    const ch = openControlChannel((msg) => {
      if (msg.t === 'game') {
        setEditGame(msg.game);
        return;
      }
      if (msg.t === 'reportFile') {
        if (msg.id !== reportIdRef.current) return; // בקשה של מסך מנחה אחר
        reportIdRef.current = null;
        if (reportTimerRef.current !== null) window.clearTimeout(reportTimerRef.current);
        downloadBlob(
          new Blob([msg.bytes], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          }),
          msg.name,
        );
        setReport('done');
        return;
      }
      if (msg.t !== 'state') return;
      // כל מצב שמגיע (כולל פעימת-לב) מוכיח שהמסך הראשי חי.
      lastSeenRef.current = Date.now();
      setStale(false);
      setSnap(msg);
      // המרשם נטען מחדש כשהמשחק התחלף, או כשהתצוגה שינתה אותו בעצמה (החלפת
      // מספר, שיוך מחדש — rosterRev).
      if (msg.gameId !== gameIdRef.current || (msg.rosterRev ?? 0) !== rosterRevRef.current) {
        gameIdRef.current = msg.gameId;
        rosterRevRef.current = msg.rosterRev ?? 0;
        setRosterState(loadRoster(msg.gameId));
      }
    });
    chRef.current = ch;
    ch.post({ t: 'hello' });
    // גלאי שקט: אם לא הגיעה פעימה זמן רב — מתריעים שהמצב המוצג אינו עדכני,
    // ומבקשים מצב מחדש (למקרה שהמסך הראשי פשוט נטען מחדש).
    const watch = window.setInterval(() => {
      const quiet = Date.now() - lastSeenRef.current;
      if (quiet > HOST_STALE_MS) {
        setStale(true);
        chRef.current?.post({ t: 'hello' });
      }
    }, 2000);
    return () => {
      window.clearInterval(watch);
      if (reportTimerRef.current !== null) window.clearTimeout(reportTimerRef.current);
      ch.close();
      chRef.current = null;
    };
  }, []);

  const post = chRef.current?.post ?? (() => {});
  const cmd = (c: 'advance' | 'back' | 'nextSlide') => post({ t: 'cmd', cmd: c });
  const host = (n: number) => post({ t: 'host', n });
  const goto = (slideId: number) => post({ t: 'goto', slideId });

  const updateRoster = (next: RosterData) => {
    setRosterState(next);
    if (gameIdRef.current !== '') saveRoster(gameIdRef.current, next);
    post({ t: 'roster' });
  };

  /**
   * תיקון ניקוד ממסך הניהול. הבקשה נשלחת לתצוגה — שם יושב המנוע — ולא מוחלת
   * כאן, כדי ששתי העמדות יראו תמיד את אותו ניקוד. התוצאה חוזרת בתמונת-המצב
   * הבאה, שמתפרסמת מיד עם השינוי.
   */
  const adjustPlayer = (voterId: string, delta: number) =>
    post({ t: 'score', target: 'player', id: voterId, delta });
  const adjustGroup = (groupId: string, delta: number) =>
    post({ t: 'score', target: 'group', id: groupId, delta });

  const requestReport = () => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    reportIdRef.current = id;
    setReport('busy');
    if (reportTimerRef.current !== null) window.clearTimeout(reportTimerRef.current);
    reportTimerRef.current = window.setTimeout(() => {
      if (reportIdRef.current !== id) return;
      reportIdRef.current = null;
      setReport('noAnswer');
    }, REPORT_TIMEOUT_MS);
    post({ t: 'report', id });
  };

  const applyGameEdit = (g: GameFile) => {
    setEditGame(g);
    post({ t: 'setGame', game: g });
  };

  /** מסכי הסיום — המנצחים והניקוד של כולם. */
  const atEnd = snap?.stage === 'winners' || snap?.stage === 'scoreboard';
  // בתצוגה המקדימה של המנצחים (W) השלב של השקופית נשאר, אבל הכפתורים שלה לא
  // רלוונטיים: דירוג הקבוצות כבר מופיע בכפתור של מסכי הסיום.
  const inResults = snap?.phase === 'results' && !atEnd;
  const inVoting = snap?.phase === 'voting';
  /** 4 ו-5 מזיזים את הטיימר רק בזמן ההצבעה עצמה; במסכי הסיום הם של דירוג הקבוצות. */
  const timerKeys = inVoting && !atEnd;
  const leaders = useMemo(() => snap?.leaders ?? [], [snap]);

  if (snap === null) {
    return (
      <div className="hc-root hc-waiting" dir="rtl">
        <div className="hc-waiting-box">
          <div className="hc-waiting-spin" />
          <h1>מסך המנחה</h1>
          <p>ממתין לחיבור עם המסך הראשי…</p>
          <p className="hc-waiting-hint">ודאו שהמשחק פתוח בחלון/טאב הראשי על מחשב זה.</p>
          <SetupGuide />
        </div>
      </div>
    );
  }

  return (
    <div className={`hc-root${stale ? ' hc-root--stale' : ''}`} dir="rtl">
      {stale && (
        <div className="hc-stale-bar" role="alert">
          ⚠️ אין קשר עם המסך הראשי — ייתכן שהמשחק נסגר או נטען מחדש. הנתונים
          שמוצגים כאן אינם מעודכנים, ופקודות לא יגיעו.
        </div>
      )}
      {setupTip && (
        <div className="hc-setup-tip">
          <span>🖥 המסך הזה רק בשבילכם. גם הקהל רואה אותו במקרן?</span>
          <button className="hc-setup-tip-open" onClick={() => setShowGuide(true)}>
            כך מסדרים
          </button>
          <button className="hc-setup-tip-close" title="לא להציג שוב" onClick={dismissSetupTip}>
            ✕
          </button>
        </div>
      )}
      <header className="hc-head">
        <div className="hc-title">
          <span className="hc-title-name">{snap.gameName || 'משחק'}</span>
          <span className="hc-badges">
            <span className="hc-badge">{STAGE_LABEL[snap.stage] ?? snap.stage}</span>
            {snap.stage === 'playing' && (
              <span className="hc-badge hc-badge--phase">{PHASE_LABEL[snap.phase] ?? snap.phase}</span>
            )}
            {snap.restrictedGroup !== undefined && (
              <span className="hc-badge hc-badge--group">🔒 {snap.restrictedGroup} בלבד</span>
            )}
          </span>
        </div>
        <div className="hc-tabs">
          <button className="hc-tab" onClick={() => setShowGuide(true)}>🖥 מדריך מסכים</button>
          <button
            className={`hc-tab${view === 'control' ? ' hc-tab--on' : ''}`}
            onClick={() => setView('control')}
          >
            🎮 שליטה
          </button>
          <button
            className={`hc-tab${view === 'edit' ? ' hc-tab--on' : ''}`}
            onClick={() => setView('edit')}
          >
            ✏️ עריכת שקופיות
          </button>
          <button
            className={`hc-tab${view === 'roster' ? ' hc-tab--on' : ''}`}
            onClick={() => setView('roster')}
          >
            👥 שמות וקבוצות
          </button>
        </div>
      </header>

      {showGuide && (
        <div className="hc-guide-overlay" onClick={() => setShowGuide(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            <SetupGuide onClose={() => setShowGuide(false)} />
          </div>
        </div>
      )}

      {view === 'roster' && (
        <>
          {connectOpen && (
            <div className="hc-connect-banner">
              מסך ההתחברות לקבוצות מוצג עכשיו על המסך הגדול
              <button
                className="hc-connect-close"
                onClick={() => {
                  post({ t: 'connect', categoryId: null });
                  setConnectOpen(false);
                }}
              >
                ✕ סגור אותו
              </button>
            </div>
          )}
          <RosterPanel
            roster={roster}
            onChange={updateRoster}
            scores={snap?.scores ?? {}}
            groupBonus={snap?.groupBonus ?? {}}
            onAdjustPlayer={adjustPlayer}
            onAdjustGroup={adjustGroup}
            onRenumber={(from, to, swap) => post({ t: 'renumber', from, to, swap })}
            onReassign={() => post({ t: 'reassign', all: false })}
            onReassignAll={() => post({ t: 'reassign', all: true })}
            onClose={() => {
              setView('control');
              if (connectOpen) {
                post({ t: 'connect', categoryId: null });
                setConnectOpen(false);
              }
            }}
            onOpenConnect={(categoryId) => {
              // פותח את מסך ההתחברות על המסך הגדול (התצוגה) — השחקנים מקישים
              // את מספר הקבוצה; סוגרים מהבאנר כאן או מה-✕ שבתצוגה.
              post({ t: 'connect', categoryId });
              setConnectOpen(true);
            }}
          />
        </>
      )}

      {view === 'edit' &&
        (editGame ? (
          <SlideEditor
            game={editGame}
            currentSlideId={snap.currentSlideId}
            phase={snap.stage === 'playing' ? snap.phase : ''}
            onChange={applyGameEdit}
          />
        ) : (
          <p className="se-empty">טוען את השקופיות…</p>
        ))}

      {view === 'control' && (
        <div className="hc-body">
          <section className="hc-slides">
            <h2 className="hc-section-title">שקופיות ({snap.slides.length})</h2>
            <ol className="hc-slide-list">
              {snap.slides.map((s) => (
                <li key={s.id}>
                  <button
                    className={`hc-slide${s.id === snap.currentSlideId ? ' hc-slide--current' : ''}`}
                    onClick={() => goto(s.id)}
                    disabled={snap.stage !== 'playing'}
                    title={snap.stage !== 'playing' ? 'קפיצה זמינה במהלך המשחק' : 'קפיצה לשקופית'}
                  >
                    <span className="hc-slide-num">{s.index + 1}</span>
                    <span className="hc-slide-icon">{TYPE_ICON[s.type] ?? '•'}</span>
                    <span className="hc-slide-que">{s.que || '(ללא כותרת)'}</span>
                    {s.id === snap.currentSlideId && <span className="hc-slide-now">עכשיו</span>}
                  </button>
                </li>
              ))}
            </ol>
          </section>

          <section className="hc-side">
            <div className="hc-controls">
              <h2 className="hc-section-title">שליטה</h2>
              <div className="hc-btn-row">
                <button className="hc-btn hc-btn--back" onClick={() => cmd('back')}>◀ אחורה</button>
                <button className="hc-btn hc-btn--fwd" onClick={() => cmd('advance')}>קדימה ▶</button>
              </div>
              <div className="hc-btn-grid">
                <button className="hc-btn" onClick={() => host(1)}>🏆 טבלת מובילים</button>
                <button className="hc-btn" onClick={() => host(3)}>👏 מחיאות כפיים</button>
                {inResults && <button className="hc-btn" onClick={() => host(4)}>📊 דירוג קבוצות</button>}
                {atEnd && snap.groupStandings !== undefined && (
                  <button className="hc-btn" title="מעל מסך הסיום (מקש 4)" onClick={() => host(4)}>
                    {snap.groupStandings ? '✕ סגירת דירוג הקבוצות' : '📊 דירוג קבוצות'}
                  </button>
                )}
                {inResults && <button className="hc-btn" onClick={() => host(5)}>📋 פירוט הצבעות</button>}
                {timerKeys && <button className="hc-btn" onClick={() => host(4)}>⏱ +10 שניות</button>}
                {timerKeys && <button className="hc-btn" onClick={() => host(5)}>⏱ −10 שניות</button>}
                {inVoting && <button className="hc-btn" onClick={() => host(6)}>⏸ השהיה / המשך</button>}
                {snap.groupRail !== undefined && (
                  <button
                    className="hc-btn"
                    title="דירוג הקבוצות וכמה מכל קבוצה ענו, בצד מסך השאלה (מקש G)"
                    onClick={() => post({ t: 'groupRail', shown: !snap.groupRail })}
                  >
                    {snap.groupRail ? '👥 הסתרת פס הקבוצות' : '👥 הצגת פס הקבוצות'}
                  </button>
                )}
                <button className="hc-btn hc-btn--skip" onClick={() => cmd('nextSlide')}>⏭ דילוג לשקופית הבאה</button>
              </div>
            </div>

            <div className="hc-live">
              <h2 className="hc-section-title">מעקב חי</h2>
              <div className="hc-live-stats">
                <div className="hc-stat">
                  <span className="hc-stat-num">{snap.votesTotal}</span>
                  <span className="hc-stat-lbl">הצביעו{snap.connected > 0 ? ` / ${snap.connected}` : ''}</span>
                </div>
              </div>
              <h3 className="hc-live-sub">מובילים</h3>
              <ol className="hc-leaders">
                {leaders.length === 0 && <li className="hc-leader hc-leader--empty">— אין ניקוד עדיין —</li>}
                {leaders.map((l, i) => (
                  <li key={`${l.name}-${i}`} className="hc-leader">
                    <span className="hc-leader-rank">{i + 1}</span>
                    <span className="hc-leader-name">{l.name}</span>
                    <span className="hc-leader-score">{Math.round(l.score)}</span>
                  </li>
                ))}
              </ol>
              {!canOpenHostWindow() && (
                <div className="hc-report">
                  <button className="hc-btn" disabled={report === 'busy'} onClick={requestReport}>
                    {report === 'busy' ? '⏳ מכין את הקובץ…' : '📊 הורדת קובץ התוצאות (אקסל)'}
                  </button>
                  <p className="hc-report-note" role={report === 'noAnswer' ? 'alert' : undefined}>
                    {report === 'done'
                      ? '✓ הקובץ ירד בחלון הזה.'
                      : report === 'noAnswer'
                        ? 'המסך הראשי לא ענה. רעננו את חלון המשחק ונסו שוב.'
                        : 'הקובץ יורד בחלון הזה, על מסך המחשב, ולא במקרן.'}
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
