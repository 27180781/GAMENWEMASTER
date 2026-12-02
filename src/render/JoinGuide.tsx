/**
 * «איך עונים» — הדרכה מצוירת לקהל (src/app/joinGuide.ts). הצעדים מתחלפים לבד
 * בלולאה; המנחה סוגר ברווח, ב-Esc או ב-H.
 */

import { useEffect, useMemo, useState } from 'react';
import { JOIN_GUIDE_STEP_MS, joinGuideSteps, type JoinGuideInput, type JoinGuideStep } from '../app/joinGuide.ts';
import { ANSWER_LETTERS, COIN_COLORS } from './QuestionSlide.tsx';

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

function Visual({ step, ansIsNumber }: { step: JoinGuideStep; ansIsNumber: boolean }) {
  const v = step.visual;
  if (v.kind === 'big') {
    return (
      <div className="jg-big" dir={v.ltr ? 'ltr' : undefined}>
        {v.value}
      </div>
    );
  }
  if (v.kind === 'keypad') {
    return (
      <div className="jg-phone">
        <div className="jg-keypad">
          {KEYPAD.map((k) => (
            <span key={k} className={`jg-key${k === v.highlight ? ' jg-key--on' : ''}`}>
              {k}
            </span>
          ))}
        </div>
      </div>
    );
  }
  if (v.kind === 'clicker') {
    return (
      <div className="jg-clicker">
        {COIN_COLORS.slice(0, 4).map((c, i) => (
          <span
            key={i}
            className={`jg-coin${i === v.highlight ? ' jg-coin--on' : ''}`}
            style={{ background: c.bg, color: c.fg }}
          >
            {ansIsNumber ? i + 1 : ANSWER_LETTERS[i]}
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className="jg-names">
      {['✔', '✔', '✔'].map((mark, i) => (
        <span key={i} className="jg-name" style={{ animationDelay: `${i * 0.5}s` }}>
          <span className="jg-name-avatar">{mark}</span>
          <span className="jg-name-bar" />
        </span>
      ))}
    </div>
  );
}

export function JoinGuide(props: JoinGuideInput) {
  const { mode, dial, code, hasQr, ansIsNumber } = props;
  const steps = useMemo(
    () => joinGuideSteps({ mode, dial, code, hasQr, ansIsNumber }),
    [mode, dial, code, hasQr, ansIsNumber],
  );
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setIndex((i) => (i + 1) % steps.length), JOIN_GUIDE_STEP_MS);
    return () => window.clearInterval(t);
  }, [steps.length]);
  const step = steps[Math.min(index, steps.length - 1)]!;
  return (
    <div className="join-guide" role="dialog" aria-label="איך עונים">
      <div className="jg-card">
        <div className="jg-heading">🎬 איך עונים?</div>
        <div key={step.id} className="jg-step">
          <div className="jg-step-num">
            {index + 1} / {steps.length}
          </div>
          <div className="jg-title">
            <span className="jg-icon">{step.icon}</span> {step.title}
          </div>
          <Visual step={step} ansIsNumber={ansIsNumber} />
          <div className="jg-text">{step.text}</div>
        </div>
        <div className="jg-dots">
          {steps.map((s, i) => (
            <span key={s.id} className={`jg-dot${i === index ? ' jg-dot--on' : ''}`} />
          ))}
        </div>
      </div>
    </div>
  );
}
