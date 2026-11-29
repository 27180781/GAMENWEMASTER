/**
 * ההשתקה והעוצמה של הקריינות כ-state של React, עם השמירה של narrationPrefs.ts:
 * מסך ההגדרות שלפני המשחק (App) והמשחק עצמו (GameHost: מסך ההגדרות ⚙ ותפריט
 * ESC) קוראים וכותבים את אותם מפתחות, כך שבחירה לפני «התחל» נשארת במשחק.
 */

import { useCallback, useState } from 'react';
import {
  clampNarrationVolume,
  readNarrationMuted,
  readNarrationVolume,
  writeNarrationMuted,
  writeNarrationVolume,
} from './narrationPrefs.ts';

export interface NarrationPrefs {
  muted: boolean;
  volume: number;
  setMuted: (muted: boolean) => void;
  setVolume: (volume: number) => void;
}

/** gameId = המשחק שההשתקה שלו מוצגת; null = אין משחק (ואז לא נשמר כלום). */
export function useNarrationPrefs(gameId: string | null): NarrationPrefs {
  const [muted, setMutedState] = useState(() => (gameId === null ? false : readNarrationMuted(gameId)));
  const [volume, setVolumeState] = useState(() => readNarrationVolume());
  // משחק אחר נטען (מסך ההגדרות שלפני המשחק): קוראים את הבחירה שלו מיד, באותו רינדור.
  const [readFor, setReadFor] = useState(gameId);
  if (readFor !== gameId) {
    setReadFor(gameId);
    setMutedState(gameId === null ? false : readNarrationMuted(gameId));
    setVolumeState(readNarrationVolume());
  }
  const setMuted = useCallback(
    (next: boolean) => {
      setMutedState(next);
      if (gameId !== null) writeNarrationMuted(gameId, next);
    },
    [gameId],
  );
  const setVolume = useCallback((next: number) => {
    const value = clampNarrationVolume(next);
    setVolumeState(value);
    writeNarrationVolume(value);
  }, []);
  return { muted, volume, setMuted, setVolume };
}
