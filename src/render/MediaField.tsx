/**
 * שדה מדיה של העורך: אזור שלוחצים עליו (או גוררים אליו קובץ) לבחירת קובץ מהמחשב,
 * תצוגה מקדימה של מה שנבחר, השם שלו, והסרה.
 *
 * באופליין (EXE) הקובץ נשמר בתיקיית המדיה של המשחק ומוגש כ-trivia-media://,
 * ונכנס לקובץ המשחק בשמירה הבאה. באונליין תמונה קטנה מוטמעת כ-data URL, ושאר
 * הקבצים רק בקישור. כאן היו שדה הקישור והתצוגה המקדימה של כל מדיה בעורך; עכשיו
 * הם משמשים גם את הלוגו, הרקעים והצלילים של הגדרות המשחק (SchemaFields), שעד
 * עכשיו קיבלו רק תיבת טקסט לכתובת, כלומר באופליין לא הייתה דרך לבחור להם קובץ.
 */

import { useEffect, useState, type DragEvent } from 'react';
import { classifyMediaUrl } from '../engine/index.ts';
import { canAddMediaFile, desktopMediaAddFile } from '../app/clickerBridge.ts';
import type { IssueLevel } from '../app/slideCheck.ts';

/** איזה קבצים השדה מקבל. */
export type MediaAccept = 'any' | 'image' | 'audio' | 'visual' | 'imageAudio';

/** גבול לתמונה מוטמעת כ-data URL באונליין (מעבר לכך — רק קישור). */
const MAX_INLINE_IMAGE = 1_800_000;

const ACCEPT_ATTR: Record<MediaAccept, string> = {
  any: 'image/*,video/*,audio/*',
  image: 'image/*',
  audio: 'audio/*',
  visual: 'image/*,video/*',
  imageAudio: 'image/*,audio/*',
};

const EMPTY_TEXT: Record<MediaAccept, string> = {
  any: 'בחירת קובץ',
  image: 'בחירת תמונה',
  audio: 'בחירת קובץ שמע',
  visual: 'בחירת תמונה או סרטון',
  imageAudio: 'בחירת תמונה או שיר',
};

/**
 * השם המקורי של קבצים שנבחרו בעריכה הזאת. בדיסק הם נשמרים בשם אקראי
 * (‎_edits/<uuid>.png‎), ובלי המפה השדה היה מציג מחרוזת שאיש לא מזהה.
 */
const pickedNames = new Map<string, string>();

type PreviewKind = 'image' | 'video' | 'audio' | 'youtube' | 'unknown';

/** סוג הקובץ לתצוגה המקדימה, גם ל-data: שאין לו סיומת. */
export function previewKind(src: string): PreviewKind {
  const text = src.trim();
  if (/^data:image\//i.test(text)) return 'image';
  if (/^data:video\//i.test(text)) return 'video';
  if (/^data:audio\//i.test(text)) return 'audio';
  return classifyMediaUrl(text);
}

/** שם קריא לקובץ שנבחר: השם המקורי, או החלק האחרון של הנתיב. */
export function mediaDisplayName(src: string): string {
  const text = src.trim();
  if (text === '') return '';
  const picked = pickedNames.get(text);
  if (picked !== undefined) return picked;
  if (/^data:/i.test(text)) return 'קובץ שמור בתוך המשחק';
  if (/^blob:/i.test(text)) return 'קובץ מהמשחק';
  const path = text.split(/[?#]/, 1)[0] ?? text;
  const last = path.split('/').filter(Boolean).pop() ?? text;
  let name = last;
  try {
    name = decodeURIComponent(last);
  } catch {
    // נתיב עם % שאינו קידוד תקין — מציגים אותו כמו שהוא
  }
  // קובץ שנוסף בעריכה קודמת: נשמר בשם אקראי
  const random = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(\w+)$/i.exec(
    name,
  );
  if (random) return `קובץ ${random[1]!.toUpperCase()} שנוסף בעריכה`;
  if (/^https?:/i.test(text)) {
    try {
      return `${new URL(text).host} · ${name}`;
    } catch {
      return name;
    }
  }
  return name;
}

/** האם הקובץ שנבחר מתאים לשדה. */
function fileFits(file: File, accept: MediaAccept): boolean {
  const type = file.type;
  if (accept === 'image') return type.startsWith('image/');
  if (accept === 'audio') return type.startsWith('audio/');
  if (accept === 'visual') return type.startsWith('image/') || type.startsWith('video/');
  if (accept === 'imageAudio') return type.startsWith('image/') || type.startsWith('audio/');
  return (
    type.startsWith('image/') ||
    type.startsWith('video/') ||
    type.startsWith('audio/') ||
    type === ''
  );
}

const WRONG_FILE: Record<MediaAccept, string> = {
  any: 'אפשר לבחור כאן תמונה, סרטון או קובץ שמע.',
  image: 'כאן בוחרים תמונה (JPG, PNG, GIF).',
  audio: 'כאן בוחרים קובץ שמע (MP3, WAV, M4A).',
  visual: 'כאן בוחרים תמונה או סרטון.',
  imageAudio: 'כאן בוחרים תמונה או קובץ שמע.',
};

export interface MediaFieldProps {
  label: string;
  value: string;
  onSet: (url: string) => void;
  /** איזה קבצים מתאימים לשדה. ברירת מחדל: כל מדיה. */
  accept?: MediaAccept;
  /** שורת הסבר קצרה מתחת לתווית. */
  hint?: string;
  /** «(לא חובה)» ליד התווית. */
  optional?: boolean;
  /** בעיה שנמצאה בבדיקת המשחק — מסמנת את השדה. */
  level?: IssueLevel | null;
  /** בלי שדה הקישור (תשובות תמונה, בגריד צפוף). */
  compact?: boolean;
}

export function MediaField({
  label,
  value,
  onSet,
  accept = 'any',
  hint,
  optional = false,
  level = null,
  compact = false,
}: MediaFieldProps) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [dragging, setDragging] = useState(false);
  /** קובץ שלא נטען (נמחק מהמחשב, קישור שבור, או טקסט במקום קובץ). */
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [value]);

  const pick = async (file: File) => {
    setNote('');
    if (!fileFits(file, accept)) {
      setNote(WRONG_FILE[accept]);
      return;
    }
    if (canAddMediaFile()) {
      // אופליין (EXE) — נשמר לתיקיית המדיה ומוגש כ-trivia-media://
      setBusy(true);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const url = await desktopMediaAddFile(file.name, bytes);
        if (url) {
          pickedNames.set(url, file.name);
          onSet(url);
        } else setNote('שמירת הקובץ נכשלה. נסו שוב, או בחרו קובץ אחר.');
      } finally {
        setBusy(false);
      }
      return;
    }
    // אונליין — תמונה קטנה כ-data URL; אחרת מפנים לקישור.
    if (!file.type.startsWith('image/') || file.size > MAX_INLINE_IMAGE) {
      setNote('אונליין: לקובץ גדול/וידאו השתמשו בקישור (URL).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? '');
      pickedNames.set(url, file.name);
      onSet(url);
    };
    reader.readAsDataURL(file);
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void pick(file);
  };

  const kind = value === '' ? null : previewKind(value);
  const name = mediaDisplayName(value);
  const classes = ['se-media'];
  if (level !== null) classes.push(`se-media--${level}`);
  if (compact) classes.push('se-media--compact');

  return (
    <div className={classes.join(' ')}>
      {label !== '' && (
        <span className="se-label">
          {label}
          {optional && <span className="se-optional"> (לא חובה)</span>}
        </span>
      )}
      {hint !== undefined && <p className="se-media-hint">{hint}</p>}
      <label
        className={dragging ? 'se-drop se-drop--over' : 'se-drop'}
        title={value === '' ? 'לחצו לבחירת קובץ מהמחשב, או גררו לכאן קובץ' : 'לחצו להחלפת הקובץ'}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {busy ? (
          <span className="se-drop-empty">שומר…</span>
        ) : kind === null ? (
          <span className="se-drop-empty">
            <span className="se-drop-plus" aria-hidden="true">
              ＋
            </span>
            {EMPTY_TEXT[accept]}
          </span>
        ) : broken ? (
          <span className="se-drop-broken">⚠️ הקובץ לא נמצא</span>
        ) : kind === 'video' ? (
          <video
            className="se-drop-preview"
            src={value}
            muted
            preload="metadata"
            onError={() => setBroken(true)}
          />
        ) : kind === 'audio' ? (
          <span className="se-drop-file" aria-hidden="true">
            🎵
          </span>
        ) : kind === 'youtube' ? (
          <span className="se-drop-file">▶ סרטון יוטיוב</span>
        ) : (
          <img className="se-drop-preview" src={value} alt="" onError={() => setBroken(true)} />
        )}
        <input
          type="file"
          accept={ACCEPT_ATTR[accept]}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pick(f);
            e.target.value = '';
          }}
        />
      </label>
      {kind === 'audio' && <audio className="se-media-audio" src={value} controls preload="none" />}
      {value !== '' ? (
        <div className="se-media-row">
          <span className="se-media-name" dir="auto" title={value}>
            {name}
          </span>
          <button
            type="button"
            className="se-media-clear"
            title="הסרת הקובץ"
            onClick={() => onSet('')}
          >
            ✕
          </button>
        </div>
      ) : (
        !compact && (
          <div className="se-media-row">
            <input
              className="se-input se-media-url"
              type="text"
              dir="ltr"
              placeholder="או הדביקו קישור לקובץ"
              defaultValue=""
              key={value}
              onBlur={(e) => {
                const url = e.target.value.trim();
                if (url !== '') onSet(url);
              }}
            />
          </div>
        )
      )}
      {note && <p className="se-note">{note}</p>}
    </div>
  );
}
