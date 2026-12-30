/**
 * GameHost — שכבת ה-host שסביב המנוע (SPEC סעיפים 1, 5, 9):
 * מריצה את הטיימרים (המנוע עצמו חסר שעון), מזרימה קהל סינתטי דרך
 * ReplayAdapter, מנהלת מקלדת/סאונד/מסכי מסגרת, תפריט מפעיל ופקודות מנחה.
 *
 * זרימת שלבים בשקופית שאלה — כל מעבר ברווח (מקלדת) או 0 (שלט מנחה/טלפון):
 *   כניסה לשקופית → [מדיית פתיחה] → הצגת השאלה → חשיפת כל תשובה בלחיצה
 *   → לחיצה להפעלת הטיימר ופתיחת ההצבעה → עצירת הטיימר (אם לא נגמר לבד)
 *   → חשיפת התשובה הנכונה → [מדיית סיום] → השקופית הבאה.
 * מקש 2 צועד אחורה בכל שלב, עד חזרה לשקופית הקודמת.
 *
 * שאר פקודות המנחה (מקלדת או שלט): 1 מסך מובילים/חזרה · 3 מחיאות כפיים ·
 * 4 ‎+10 שניות · 5 ‎-10 שניות · 6 עצירת/המשך טיימר והצבעה.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  GameEngine,
  ReplayAdapter,
  betOutcomeSummary,
  betSlideFor,
  classifyMediaUrl,
  countsOfVotes,
  hasNarration,
  isVotableSlide,
  questionLabel,
  type GameFile,
  type VoteAdapter,
  type VoteSnapshot,
  WINNERS_CHAMPION_GUARD_MS,
  WINNERS_CHAMPION_SPEAK_MS,
  WINNERS_MAX,
  winnersShownCount,
} from '../engine/index.ts';
import { SocketVoteAdapter, isLiveVoteAdapter, type RawVote } from './socketAdapter.ts';
import { CompositeVoteAdapter } from './compositeAdapter.ts';
import { ClickerVoteAdapter, setClickerCaptureMode } from './clickerAdapter.ts';
import {
  isDesktopClicker,
  isWebClicker,
  showReceiver,
  canShowReceiver,
  launchReceiver,
  desktopStopReceiver,
  canSaveReport,
  desktopSaveReport,
  desktopOpenReports,
  desktopQueueResult,
  canQuit,
  desktopQuit,
  onClickerEvent,
} from './clickerBridge.ts';
import { avatarColor, railInitial } from '../render/avatar.ts';
import { CaptureOverlay, type CaptureFlash } from '../render/CaptureOverlay.tsx';
import { AllScoresScreen, LobbyScreen, WinnersListScreen, WinnersScreen } from '../render/screens.tsx';
import { OperatorMenu } from '../render/OperatorMenu.tsx';
import { RaffleOverlay, type RaffleEntry } from '../render/RaffleOverlay.tsx';
import type { RailPlayer, RevealState } from '../render/QuestionSlide.tsx';
import { revealBoard } from './revealBoard.ts';
import { correctListApplies, correctListCloseDelayMs, correctListOrder } from './correctList.ts';
import { BetResultsOverlay } from '../render/BetResultsOverlay.tsx';
import { CorrectListOverlay } from '../render/CorrectListOverlay.tsx';
import { DoubleResultOverlay } from '../render/DoubleResultOverlay.tsx';
import {
  doubleView,
  doubleWinsTickets,
  hasVillaSlides,
  stripVillaSlides,
  villaNewRunPlays,
  villaReachedIn,
  villaResume,
  villaRunOf,
  villaSlideIds,
  type DoubleView,
} from './villaDouble.ts';
import { RosterPanel } from '../render/RosterPanel.tsx';
import { SlideView } from '../render/SlideView.tsx';
import { VotesBreakdown } from '../render/VotesBreakdown.tsx';
import { GroupStandingsOverlay } from '../render/GroupStandingsOverlay.tsx';
import { HostCommandBar } from '../render/HostCommandBar.tsx';
import { ClickerDiagnostic } from '../render/ClickerDiagnostic.tsx';
import { WebClickerConnect } from '../render/WebClickerConnect.tsx';
import { receiversLabel, useClickerLink, useNewReceiver, useReceiverCount } from '../render/useClickerLink.ts';
import { WindowControls } from '../render/WindowControls.tsx';
import { Stage } from '../render/Stage.tsx';
import { themeRootProps } from '../render/theme.ts';
import type { TimerView } from '../render/TimerRing.tsx';
import { SettingsScreen } from '../render/SettingsScreen.tsx';
import { AudioManager } from './AudioManager.ts';
import { NarrationPlayer } from './narration/NarrationPlayer.ts';
import {
  emptyNarrationMemory,
  narrationStep,
  type DisplayedState,
  type NarrationBetSummary,
  type NarrationDrawView,
  type NarrationGroupStanding,
  type NarrationOverlay,
} from './narration/narrationDirector.ts';
import { longestLiveStreak } from './narration/hostRemarks.ts';
import {
  bankClips,
  groupNameClips,
  hostClips,
  playableHost,
  narrationAnswers,
  narrationFunctionAction,
  narrationRevealMatches,
  playableGroupClips,
  questionOrdinal,
  questionTotal,
  slideNarrationClips,
} from './narration/gameNarration.ts';
import { decodeSlideMedia } from './mediaDecode.ts';
import { extractHostVote } from './hostRemote.ts';
import { autoSkipDelayMs } from './autoSkip.ts';
import { phonesExpired } from './gameLicense.ts';
import { autoLeaderboardStep, completedQuestionCount } from './leaderboardSchedule.ts';
import { questionSoundCovered, replayQuestionSound } from './questionSound.ts';
import {
  assignGroupByNumber,
  isTypedNameVoter,
  joinByTypedName,
  captureRemote,
  categoryMemberTotal,
  displayName,
  forgetRosterSourceIds,
  groupCounts,
  loadRoster,
  loadRosterSource,
  playerGroupNames,
  reassignRoster,
  renumberPlayer,
  resetCategoryMemberships,
  saveRoster,
  saveRosterSource,
  syncRosterWithFile,
  type ReleasedClicker,
  type RosterData,
} from './roster.ts';
import { selectPlayersToRemove } from './functionPlayers.ts';
import { applyReleases, loadReleases, type MovedClicker } from './clickerRelease.ts';
import { aliasSnapshot, composeMap, mapDrawResults, mapIdLists, mapList, mapSet, renumberMap, type IdMap } from './renumber.ts';
import { createRefreshScheduler, shouldRefreshForVoter, type RefreshScheduler } from './rosterRefresh.ts';
import { groupCategories, groupStandings, hasGroupData } from './groupScore.ts';
import { buildGroupRail, groupRailAvailable, presentPlayers } from './groupRail.ts';
import { adjustGroupBonus } from '../engine/scoreAdjust.ts';
import {
  eligibleCount,
  restrictSnapshotToGroup,
  restrictSnapshotToVoters,
  slideGroupRestriction,
} from './groupRestriction.ts';
import {
  autoAssignToTeams,
  boardCategoryId,
  boardRaceReady,
  boardStandings,
  EMPTY_BOARD,
  ensureBoardTeams,
  playRound,
  rebuildBoard,
  type BoardState,
} from './snakesLadders.ts';
import { SnakesLaddersBoard, SnakesLaddersFinale } from '../render/SnakesLaddersBoard.tsx';
import {
  conquestStandings,
  countsForConquest,
  emptyConquest,
  playConquestRound,
  rebuildConquest,
  type ConquestState,
} from './conquest.ts';
import { ConquestBoard, ConquestFinale } from '../render/ConquestBoard.tsx';
import {
  canVote,
  computeElimination,
  eliminationRank,
  eliminationView,
  emptyElimination,
  roundWorthShowing,
} from './elimination.ts';
import { EliminationBadge, EliminationIntro, EliminationOverlay } from '../render/EliminationOverlay.tsx';
import { MediaPauseContext, NarrationSpeakingContext } from '../render/mediaPause.ts';
import { WinnersSoundContext } from '../render/winners/soundContext.ts';
import {
  HOST_HEARTBEAT_MS,
  openControlChannel,
  type ControlChannel,
  type HostCommand,
  type HostStateSnapshot,
} from './controlChannel.ts';
import { GroupConnectScreen } from '../render/GroupConnectScreen.tsx';
import { useLivePublisher } from '../live/useLivePublisher.ts';
import { maskPhoneLike } from '../live/snapshot.ts';
import { HostVideoChip } from '../live/video/HostVideoControls.tsx';
import { HostSelfView } from '../live/video/HostSelfView.tsx';
import { StageChipButton, StageManager, StageWindow } from '../live/video/StageHostViews.tsx';
import { useHostVideo } from '../live/video/useHostVideo.ts';
import { useStageHost } from '../live/video/useStage.ts';
import {
  endGame,
  getBackup,
  resolveBackupConfig,
  saveBackup,
  type BackupConfig,
  type BackupData,
} from './backup.ts';
import { backupToSnapshot, backupWithoutVillas, buildBackupPayload, rosterFromBackup } from './backupState.ts';
import type { ClickerSaveView } from './clickerSave.ts';
import { canDiskBackup, diskBackupKey, diskBackupKeys, loadDiskBackupAny, saveDiskBackup } from './diskBackup.ts';
import { downloadGameReport, buildGameReportBytes, reportFilename } from './gameReport.ts';
import { buildFunctionPayload, sendFunctionApi } from './functionApi.ts';
import { useConnectionHealth } from './useConnectionHealth.ts';
import { planCrowdVotes, snapshotAt } from './syntheticVotes.ts';
import { joinQrUrl, joinDialDisplay, type GameSettings } from './urlParams.ts';
import { hostScreenHints, type HostScreenHintInput } from './hostHints.ts';
import {
  isWinnersScreenSlide,
  NO_SCREEN_REVEAL,
  screenAutoHoldMs,
  screenAutoRevealMs,
  screenBack,
  screenForward,
  screenNextPlace,
  screenRevealFor,
  screenRevealStep,
  screenWinnersTotal,
  type ScreenReveal,
} from './screenWinners.ts';
import { screenSlideSoundSrc } from './screenSound.ts';
import {
  DRAW_HOLD_MS,
  DRAW_LATE_LEAD_MS,
  DRAW_LATE_MIN_MS,
  DRAW_SETTLE_MS,
  NAMES_MAX_ENTRIES,
  drawAutoDelayMs,
  drawAwardsNow,
  drawBack,
  drawBackupMeta,
  drawConfigOf,
  drawForward,
  drawPending,
  drawRound,
  drawSpinMs,
  drawTickets,
  pickDrawWinner,
  readDrawBackup,
  wheelSegments,
  winnersElsewhere,
  type DrawConfig,
  type DrawPerson,
  type DrawRound,
  type DrawView,
  type DrawWinner,
} from './drawSlide.ts';
import {
  prizeActive,
  prizeCandidates,
  prizeLinkFor,
  resolvePrizeWinners,
  type PrizeQuestionView,
} from './prizeQuestion.ts';
import { PrizeBanner } from '../render/PrizeBanner.tsx';
import {
  duelContenders,
  duelLinkFor,
  duelTally,
  readDuelRound,
  resolveDuelRound,
  writeDuelRound,
  type DuelQuestionView,
} from './duel.ts';
import { DuelBanner } from '../render/DuelBanner.tsx';
import { QrCode } from '../render/QrCode.tsx';
import { DebugOverlay } from '../render/DebugOverlay.tsx';
import { debugLog } from './debugLog.ts';
import { useEngineState } from './useEngineState.ts';
import {
  betResultsCloseDelayMs,
  narrationSafeDelayMs,
  narratorWaitMs,
  type NarrationBusy,
} from './narrationWait.ts';
import { askConfirm } from '../render/ConfirmDialog.tsx';
import { useNarrationPrefs } from './useNarrationPrefs.ts';
import { presenterAction } from './presenterKeys.ts';
import { rescueQuizOf, rescueSelect, rescueVoteCounts } from './rescueQuiz.ts';
import { joinGuideAutoOpens, joinGuideMode, type JoinGuideMode } from './joinGuide.ts';
import { JoinGuide } from '../render/JoinGuide.tsx';
import { RescueBanner } from '../render/RescueBanner.tsx';

type HostStage = 'opening' | 'playing' | 'winners' | 'scoreboard';

const NO_REVEAL: RevealState = { questionShown: false, answersShown: 0, revealCorrect: false };

/** כל כמה זמן נדגם שעון הלובי (ms) — תדר נמוך בכוונה, ראו lobbyElapsedMs. */
const LOBBY_SAMPLE_MS = 5_000;
/** כמה מנמיכים את סאונד המשחק בזמן שהקריין מדבר (רק כש-duck דלוק בקובץ). */
const NARRATION_DUCK = 0.25;

/**
 * נקודת ההתחלה של סיבוב ניסוחי האווירה לריצה הזאת (NarrationMemory.seed). בלי
 * הגרלה «מתחילים!» הוא תמיד אותו ניסוח, כי הוא נאמר פעם אחת לריצה.
 */
function narrationSeed(): number {
  return Math.floor(Math.random() * 1_000_000);
}

/**
 * פס הקבוצות שבצד מסך השאלה (groupRail.ts) מופיע מעצמו בכל משחק עם קבוצות.
 * המפעיל יכול להסתיר אותו (מקש G, תפריט ESC, מסך המנחה) — לכל משחק בנפרד,
 * כך שהסתרה במשחק אחד לא מעלימה אותו מהבא.
 */
const GROUP_RAIL_HIDDEN_KEY = 'trivia.groupRail.hidden.';

function readGroupRailHidden(gameId: string): boolean {
  try {
    return window.localStorage.getItem(GROUP_RAIL_HIDDEN_KEY + gameId) === '1';
  } catch {
    return false; // דפדפן בלי אחסון — הפס מוצג
  }
}

function writeGroupRailHidden(gameId: string, hidden: boolean): void {
  try {
    if (hidden) window.localStorage.setItem(GROUP_RAIL_HIDDEN_KEY + gameId, '1');
    else window.localStorage.removeItem(GROUP_RAIL_HIDDEN_KEY + gameId);
  } catch {
    /* דפדפן בלי אחסון — ההסתרה נשארת עד סוף המשחק בלבד */
  }
}

/**
 * טקסט חיווי חיבור למקור הצבעות (ריסיבר/טלפונים) לפי הסטטוס. בלי subject —
 * הנוסח המקורי של הסוקט ("מתחבר מחדש…"), כדי שהאונליין יישאר זהה מילה-במילה.
 */
function connStatusText(
  status: 'connected' | 'reconnecting' | 'offline',
  subject = '',
): string {
  const word =
    status === 'connected' ? 'מחובר' : status === 'reconnecting' ? 'מתחבר מחדש…' : 'מנותק';
  return subject === '' ? word : `${subject} ${word}`;
}

/** מספר המצטרפים המרבי שמוצג במסילה בכל רגע. */
const RAIL_MAX = 9;
/**
 * קצב עדכון ה-UI מהצבעות אמת (ms) — השרת שולח כל הצבעה בנפרד, ובהמון גדול
 * זה מאות אירועים בשנייה. צוברים ומעדכנים לכל היותר פעם ב-VOTE_THROTTLE_MS
 * (‏~7 עדכונים/שנייה) כדי למנוע סופת רינדור. ההצבעות מצטברות — לא הולך לאיבוד.
 */
const VOTE_THROTTLE_MS = 140;
/** השהיה בין שלבי מעבר אוטומטי (הצגת שאלה/תשובה · פתיחת הצבעה · חשיפת תשובה). */
const AUTO_STEP_MS = 1000;
/** «תוצאת הדאבל» במעבר אוטומטי נשארת יותר מתוצאות ההימור, כדי שיספיקו לקרוא את שורת ההשוואה. */
const DOUBLE_EXTRA_READ_MS = 3000;

interface GameHostProps {
  game: GameFile;
  /** הגדרות המשחק (שחקני דמה, שלט מנחה...) — נשמרות ברמת האפליקציה. */
  settings: GameSettings;
  onSettingsChange: (settings: GameSettings) => void;
  /**
   * "פוש רענון" למשחק אונליין: משיכה חוזרת של קובץ המשחק מכתובת ‎?game=URL‎.
   * מוזרק מ-App; undefined כשאין מקור למשוך ממנו (אופליין/העלאה ידנית).
   */
  onRequestRefresh?: () => void;
  /** כתובת שרת ההצבעות (ברירת מחדל מוזרקת מ-App). */
  voteServerUrl: string;
  /** המשחק נטען כאופליין (ZIP) — פטור מבאנר ההצטרפות ומבדיקת הרישיון. */
  offline: boolean;
  /** החלת משחק מעודכן מעריכה חיה במסך המנחה (עובר פענוח סלחני ו-hot-swap). */
  onApplyGame?: (raw: unknown) => void;
  /** שמירת מספרי השלטים בבונה (useClickerSave) — לשורת המצב במרשם. */
  clickerSave?: ClickerSaveView | null;
  /** «שיוך מחדש»: שיוכים ישנים של משתתפים מהבונה, למחיקה שם (useClickerSave). */
  onReleaseClickers?: (entries: ReleasedClicker[]) => void;
  /**
   * מספר שהוחלף ביד (לשונית השמות / «כל השמות לתור»): נשמר במחשב ונשלח לבונה
   * כשיש חיבור (useClickerSave.move).
   */
  onMoveClickers?: (entries: MovedClicker[]) => void;
  /** המרשם השתנה — כדי ששיוך חדש של שלט לשם מהבונה יישלח לבונה. */
  onRosterChange?: () => void;
  /**
   * קובץ המשחק אינו כפי שהמערכת חתמה עליו (electron/gameSignature.cjs): שחקני
   * דמה בלבד, מה שלא יהיה בהגדרות. מסך "איך משחקים?" כבר מציע רק דמה — זה גיבוי.
   */
  demoOnly?: boolean;
  /**
   * משיכה טרייה של קובץ המשחק (‎?game=URL‎, בלי מטמון) — רק למשחק אונליין.
   * GameHost ממזג ממנה את השמות והקבוצות בלבד: כשהמשחק מתחיל, וכשמצביע לא מוכר
   * מגיע מהטלפון (rosterRefresh.ts). undefined = אין ממה למשוך.
   */
  fetchLatestGame?: (() => Promise<GameFile | null>) | undefined;
}

export function GameHost({
  game,
  settings,
  onSettingsChange,
  onRequestRefresh,
  voteServerUrl,
  offline,
  onApplyGame,
  clickerSave = null,
  onReleaseClickers,
  onMoveClickers,
  onRosterChange,
  demoOnly = false,
  fetchLatestGame,
}: GameHostProps) {
  // שאלות הדאבל של הגרלת הווילה מופיעות פעם אחת בכל משחק (villaDouble.ts): כל
  // הפעלה מחליטה פעם אחת, כשהיא מתחילה, אם היא משחקת אותן, ומשחק שאינו משחק
  // אותן רץ על הקובץ בלעדיהן (stripVillaSlides). ההחלטה לא משתנה באמצע הפעלה,
  // כי השקופיות ממוספרות לפי המקום ושינוי היה מזיז אותן מתחת למשחק.
  const [villaPlayAtStart] = useState(() =>
    villaNewRunPlays(game, { run: villaRunOf(game), crowd: demoOnly || settings.crowdEnabled, reachedHere: false }),
  );
  /** ההפעלה הנוכחית משחקת את שאלות הדאבל שבקובץ. */
  const [villaPlay, setVillaPlayState] = useState(villaPlayAtStart);
  const villaPlayRef = useRef(villaPlayAtStart);
  /**
   * תשובת המפעיל בחלון הפתיחה של הפעלה עם שאלות דאבל: עוד לא ענה, «הפעלה
   * אמיתית», או «ניסיון בלי שאלות הדאבל». מתאפס בכל הפעלה חדשה.
   */
  const [villaChoice, setVillaChoiceState] = useState<'ask' | 'play' | 'skip'>('ask');
  const villaChoiceRef = useRef<'ask' | 'play' | 'skip'>('ask');
  /** ה-startedAt של ההפעלה שבה הופיעה שאלת דאבל בחלון הזה, או null. */
  const villaReachedRunRef = useRef<number | null>(null);
  /** הקובץ האחרון שהגיע (ה-prop), ממנו כל שינוי בהחלטה נבנה מחדש. */
  const latestGameRef = useRef(game);
  latestGameRef.current = game;
  // המנוע נוצר פעם אחת; רענון תוכן מתבצע דרך engine.updateGame בלי remount,
  // כדי לשמר את מהלך המשחק (ניקוד/מיקום). ראו useEffect על שינוי game למטה.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const engine = useMemo(() => new GameEngine(villaPlayAtStart ? game : stripVillaSlides(game)), []);
  /**
   * קובע אם ההפעלה משחקת את שאלות הדאבל, ומחליף את הקובץ במנוע בהתאם. רק בגבול
   * של הפעלה: לפני שהתחילה, לפני המשך מגיבוי, או לפני איפוס להתחלה מחדש.
   */
  const setVillaPlay = useCallback(
    (play: boolean) => {
      if (villaPlayRef.current === play) return;
      villaPlayRef.current = play;
      setVillaPlayState(play);
      const latest = latestGameRef.current;
      engine.updateGame(play ? latest : stripVillaSlides(latest));
      debugLog('game', play ? 'שאלות הדאבל במשחק בהפעלה הזאת' : 'ההפעלה הזאת בלי שאלות הדאבל');
    },
    [engine],
  );
  const setVillaChoice = useCallback((choice: 'ask' | 'play' | 'skip') => {
    villaChoiceRef.current = choice;
    setVillaChoiceState(choice);
  }, []);
  // מקור ההצבעות: שרת הסוקט האמיתי במשחק אונליין (יש קוד חדר ואין שחקני דמה),
  // אחרת ReplayAdapter (דמו/סינתטי, וגם אופליין — בלי רשת).
  const roomId = game.room ?? '';
  const hasRoom = roomId !== '';
  // מקורות ההצבעה (כשהקהל המדומה כבוי): קליקרים (RF317, EXE אופליין) ו/או
  // טלפונים (סוקט, לפי קוד חדר). ניתן לבחור אחד, השני, או שניהם יחד. הקליקרים
  // זמינים ב-EXE (`offline && isDesktopClicker`), ובדפדפן רק בקישור עם
  // ‎?clickers=1‎ (isWebClicker, webClickers.ts), כך שמשחק אונליין רגיל — שבו
  // useClicker תמיד false — נשאר בדיוק כפי שהיה.
  const clickersAvailable = (offline && isDesktopClicker()) || (!offline && isWebClicker());
  // חדר של רישיון טלפונים שפג (setting.phonesUntil) כבר אינו של המשחק ועלול
  // להיות של לקוח אחר: בלי טלפונים, גם כשההגדרות השמורות מבקשות אותם. נקבע
  // פעם אחת כשהמשחק עולה, כדי שמשחק שרץ לא יאבד את הטלפונים באמצע.
  const [roomExpired] = useState(() => phonesExpired(game));
  const phonesAvailable = hasRoom && !roomExpired;
  const crowdEnabled = demoOnly || settings.crowdEnabled;
  const crowdRef = useRef(crowdEnabled);
  crowdRef.current = crowdEnabled;
  const useClicker = !crowdEnabled && settings.voteClickers && clickersAvailable;
  const useSocket = !crowdEnabled && settings.votePhones && phonesAvailable;
  const isComposite = useClicker && useSocket; // שני המקורות יחד → מיזוג
  // באנר הצטרפות (חיוג + קוד): כשהטלפונים הם מקור הצבעות פעיל (גם ב-EXE סגור
  // עם קוד חדר). בדמו אין הזמנה לחייג. אזהרת רישיון: אין כלל מקור הצבעות.
  const showJoinBanner = useSocket;
  const showLicenseWarning = !offline && !hasRoom && !useClicker;
  // QR להתחברות מהטלפון — כשהטלפונים פעילים וסומן בהגדרות.
  const qrAvailable = useSocket;
  const showQrCode = settings.showQr && qrAvailable;
  const qrUrl = joinQrUrl(roomId);
  const joinDial = joinDialDisplay(game.setting.joinDial);
  const adapter = useMemo<VoteAdapter>(() => {
    if (isComposite)
      return new CompositeVoteAdapter([
        { kind: 'clicker', adapter: new ClickerVoteAdapter() },
        { kind: 'socket', adapter: new SocketVoteAdapter(voteServerUrl) },
      ]);
    if (useClicker) return new ClickerVoteAdapter();
    if (useSocket) return new SocketVoteAdapter(voteServerUrl);
    return new ReplayAdapter();
  }, [isComposite, useClicker, useSocket, voteServerUrl]);
  const audio = useMemo(() => new AudioManager(), []);
  /**
   * נגן הקריינות — **שכבה נפרדת** מ-AudioManager (ראו NarrationPlayer):
   * הוא לא עוצר את סאונד המשחק ולא נעצר על ידו. נוצר תמיד (זול), ופעיל רק
   * כשקובץ המשחק באמת מביא קריינות.
   */
  const narration = useMemo(() => new NarrationPlayer(), []);
  const state = useEngineState(engine);

  // מחזור חיי הריסיבר צמוד למצב השלטים: מעבר לדמה/טלפונים (למשל הדלקת "קהל
  // סינתטי" בתפריט המפעיל) סוגר את תוכנת הקליטה — אין בה צורך והחלון מפריע;
  // חזרה למצב שלטים מפעילה אותה מחדש. פועל רק על מעבר (לא בכניסה למשחק, שם
  // ההפעלה נעשית ממסך הבחירה). no-op בדפדפן.
  const prevUseClickerRef = useRef(useClicker);
  useEffect(() => {
    const prev = prevUseClickerRef.current;
    prevUseClickerRef.current = useClicker;
    if (useClicker && !prev) launchReceiver();
    else if (!useClicker && prev) desktopStopReceiver();
  }, [useClicker]);

  const [stage, setStage] = useState<HostStage>('opening');
  const [menuOpen, setMenuOpen] = useState(false);
  /** אישור יציאה מהמשחק (EXE) — ESC מקפיץ אותו, ובאישור סוגר את התוכנה. */
  const [exitConfirm, setExitConfirm] = useState(false);
  /** ב-EXE ניתן לצאת מהמשחק (סגירת התוכנה) — ESC מבקש אישור ואז יוצא. */
  const canExit = canQuit();
  /** מסך ההגדרות באמצע משחק (כפתור ⚙) — שכבה מעל; מצב המשחק נשמר. */
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** לשונית "שמות וקבוצות" — מרשם השחקנים, נגיש לכל אורך המשחק. */
  const [rosterOpen, setRosterOpen] = useState(false);
  /** חלון ניהול «במה» (מצלמות המשתתפים, src/live/video) — שכבה מעל, כמו תפריט המפעיל. */
  const [stageManagerOpen, setStageManagerOpen] = useState(false);
  /** אישור אזהרת הרישיון (משחק בלי קוד חדר) — נסגר בלחיצה. */
  const [licenseAck, setLicenseAck] = useState(false);
  const [roster, setRoster] = useState<RosterData>(() => loadRoster(game.id));
  const updateRoster = useCallback(
    (next: RosterData) => {
      setRoster(next);
      saveRoster(game.id, next);
    },
    [game.id],
  );
  /**
   * בונוסים ידניים לקבוצות (מזהה קבוצה → נקודות). יושב כאן ולא במנוע כי קבוצות
   * הן נתון של המרשם, והמנוע אינו מכיר אותן. ניקוד *אישי* לעומת זאת נשמר במנוע
   * עצמו — ראו GameEngine.adjustScore.
   */
  const [groupBonus, setGroupBonus] = useState<Record<string, number>>({});

  /** תיקון ניקוד אישי — הפרש, לא ערך מוחלט (ראו scoreAdjust.ts). */
  const adjustPlayer = useCallback(
    (voterId: string, delta: number) => {
      engine.adjustScore(voterId, delta);
    },
    [engine],
  );
  const adjustGroup = useCallback((groupId: string, delta: number) => {
    setGroupBonus((b) => adjustGroupBonus(b, groupId, delta));
  }, []);
  const adjustPlayerRef = useRef(adjustPlayer);
  adjustPlayerRef.current = adjustPlayer;
  const adjustGroupRef = useRef(adjustGroup);
  adjustGroupRef.current = adjustGroup;
  const groupBonusRef = useRef(groupBonus);
  groupBonusRef.current = groupBonus;

  /** מסך התחברות לקבוצות פעיל — מזהה הקטגוריה, או null. */
  const [connectCategory, setConnectCategory] = useState<string | null>(null);
  const connectCategoryRef = useRef<string | null>(null);
  connectCategoryRef.current = connectCategory;
  /**
   * מסך ההתחברות נפתח לבד בתחילת «סולמות וחבלים» (ולא מהמרשם): רווח סוגר אותו
   * ומתחיל, ומי שהתחבר ולא בחר קבוצה משובץ לבד (ראו closeBoardConnect).
   */
  const boardConnectRef = useRef(false);
  const closeBoardConnectRef = useRef<() => void>(() => {});
  /** «סולמות וחבלים» בלי שתי קבוצות: חלון הפתיחה שמציע ליצור קבוצות. */
  const [boardSetupPrompt, setBoardSetupPrompt] = useState(false);
  /** מחיל הקשות של שחקנים כשיוך לקבוצה לפי מספר (לחיצה אחרונה קובעת), ושומר. */
  const applyGroupPresses = useCallback(
    (categoryId: string, voters: Record<string, number>) => {
      setRoster((prev) => {
        let next = prev;
        for (const [voterId, num] of Object.entries(voters)) {
          next = assignGroupByNumber(next, voterId, categoryId, Number(num));
        }
        if (next !== prev) saveRoster(game.id, next);
        return next;
      });
    },
    [game.id],
  );
  const applyGroupPressesRef = useRef(applyGroupPresses);
  applyGroupPressesRef.current = applyGroupPresses;
  /**
   * הצטרפות לפי שם למי שנכנס בקישור / QR: כל מצביע נבדק פעם אחת בהפעלה, כדי
   * ששינוי ידני של המפעיל (הסרה מקבוצה) לא יידרס בהצבעה הבאה.
   */
  const nameJoinSeenRef = useRef(new Set<string>());
  const joinByName = useCallback(
    (voterIds: string[]) => {
      const fresh = voterIds.filter((id) => isTypedNameVoter(id) && !nameJoinSeenRef.current.has(id));
      if (fresh.length === 0) return;
      for (const id of fresh) nameJoinSeenRef.current.add(id);
      const next = joinByTypedName(rosterRef.current, fresh);
      if (next === rosterRef.current) return;
      // מיד, ולא רק ב-setRoster: הסינון לקבוצה באותה הצבעה קורא את rosterRef.
      rosterRef.current = next;
      setRoster((prev) => {
        const merged = joinByTypedName(prev, fresh);
        if (merged !== prev) saveRoster(game.id, merged);
        return merged;
      });
    },
    [game.id],
  );
  const joinByNameRef = useRef(joinByName);
  joinByNameRef.current = joinByName;
  const rosterRef = useRef(roster);
  rosterRef.current = roster;

  /**
   * רענון השמות מהבונה באמצע הפעלה אונליין (rosterRefresh.ts): בכניסה למשחק,
   * ופעם אחת לכל מצביע לא מוכר מהטלפון (ראו onPlayerJoined למטה). רק השמות
   * והקבוצות — אותו מיזוג של הטעינה, מול המרשם הנוכחי ברגע הסיום, כך שעריכות
   * של המפעיל ושיוכים שנעשו בינתיים נשמרים. כישלון רשת פשוט משאיר את מה שיש.
   */
  const fetchLatestGameRef = useRef(fetchLatestGame);
  fetchLatestGameRef.current = fetchLatestGame;
  const askedVotersRef = useRef<Set<string>>(new Set());
  const rosterRefreshRef = useRef<RefreshScheduler | null>(null);
  useEffect(() => {
    let alive = true;
    const scheduler = createRefreshScheduler(async () => {
      const fetchFile = fetchLatestGameRef.current;
      if (fetchFile === undefined) return;
      const file = await fetchFile();
      if (!alive || file === null || file.id !== game.id) return;
      const res = syncRosterWithFile(
        rosterRef.current,
        applyReleases(file, loadReleases(file.id)),
        loadRosterSource(file.id),
        false,
      );
      if (res === null) return;
      saveRosterSource(file.id, res.source);
      if (JSON.stringify(res.roster) === JSON.stringify(rosterRef.current)) return;
      debugLog('game', 'שמות המשתתפים עודכנו מהבונה', { players: res.roster.players.length });
      rosterRef.current = res.roster;
      setRoster(res.roster);
      saveRoster(game.id, res.roster);
    }, 10_000);
    rosterRefreshRef.current = scheduler;
    if (fetchLatestGameRef.current !== undefined) scheduler.request();
    return () => {
      alive = false;
      scheduler.dispose();
      if (rosterRefreshRef.current === scheduler) rosterRefreshRef.current = null;
    };
  }, [game.id]);
  // כל שינוי במרשם (לחיצה, שמות שנוספו, רענון) — אולי נקשר שלט לשם מהבונה.
  useEffect(() => {
    onRosterChange?.();
  }, [roster, onRosterChange]);
  /** איזו חוליה בשרשרת הקליקרים שבורה (null = הכול תקין). */
  const clickerLinkHint = useClickerLink();
  const receiverCount = useReceiverCount();
  // לרכיב החדש אין חלון קליטה: «חלון קליטת שלטים» בתפריט המפעיל לא היה עושה כלום.
  const newReceiver = useNewReceiver();

  /**
   * "קליטת שלטים בלחיצה": כל לחיצה מוסיפה את השלט לרשימה ותופסת את השם הבא
   * בתור. מנוי ישיר לאירועי הקליקר (ולא דרך מתאם ההצבעות) — כדי שזה יעבוד גם
   * כשאין חלון הצבעה פתוח, וכדי שהלחיצות האלה לא ייספרו כהצבעות.
   */
  const [captureOn, setCaptureOn] = useState(false);
  const [captureFlash, setCaptureFlash] = useState<CaptureFlash | null>(null);
  const captureSeq = useRef(0);
  useEffect(() => {
    // הדגל חוסם את מתאם ההצבעות כל עוד הקליטה פעילה (ראו clickerAdapter).
    setClickerCaptureMode(captureOn);
    if (!captureOn) return;
    const off = onClickerEvent((ev) => {
      if (ev.type !== 'key') return;
      captureSeq.current += 1;
      const seq = captureSeq.current;
      setRoster((prev) => {
        const res = captureRemote(prev, String(ev.remoteId));
        setCaptureFlash({ id: res.id, name: res.name, isNew: res.isNew, seq });
        if (res.roster !== prev) saveRoster(game.id, res.roster);
        return res.roster;
      });
    });
    // גם פירוק הרכיב באמצע קליטה חייב לשחרר את הדגל — אחרת ההצבעות היו
    // נשארות חסומות אחרי שהמשחק כבר התחלף.
    return () => {
      off();
      setClickerCaptureMode(false);
    };
  }, [captureOn, game.id]);
  // יציאה ממצב הקליטה מנקה את החיווי, שלא יישאר תלוי על המסך.
  useEffect(() => {
    if (!captureOn) setCaptureFlash(null);
  }, [captureOn]);

  /**
   * «שיוך מחדש» (אחרי אישור בלשונית השמות): השמות שקיבלו שלט בתוכנה חוזרים
   * לתור, השיוכים הישנים של משתתפים מהבונה נמחקים גם שם, והקליטה נדלקת כדי
   * שהלחיצה הבאה תתפוס את השם הראשון.
   */
  /** מונה שינויי מרשם שהתצוגה עשתה בעצמה — מסך המנחה טוען לפיו את המרשם מחדש. */
  const rosterRevRef = useRef(0);
  const reassignRef = useRef<(all?: boolean) => void>(() => {});
  const reassign = useCallback(
    (all = false) => {
      const res = reassignRoster(rosterRef.current, all);
      if (res.cleared === 0) return;
      forgetRosterSourceIds(game.id, [...res.released.map((r) => r.clickerId), ...res.moved.map((m) => m.from)]);
      updateRoster(res.roster);
      rosterRevRef.current += 1;
      if (res.released.length > 0) onReleaseClickers?.(res.released);
      if (res.moved.length > 0) onMoveClickers?.(res.moved);
      debugLog('game', all ? '«כל השמות לתור»' : '«שיוך מחדש»', {
        returned: res.returned,
        cleared: res.cleared,
        released: res.released.length,
        moved: res.moved.length,
      });
      setCaptureFlash(null);
      setCaptureOn(true);
    },
    [game.id, updateRoster, onReleaseClickers, onMoveClickers],
  );
  reassignRef.current = reassign;
  // אם הקטגוריה של מסך ההתחברות נמחקה — סוגרים אותו (אחרת המקשים נחסמים בלי מסך נראה)
  useEffect(() => {
    if (connectCategory !== null && !roster.categories.some((c) => c.id === connectCategory)) {
      setConnectCategory(null);
    }
  }, [connectCategory, roster.categories]);

  // -------------------------------------------------------------------------
  // אכיפת מגבלת הרישיון (setting.limit.number): רק N המשתתפים הראשונים —
  // לפי סדר הופעתם (חיבור/הצבעה/הצטרפות לקבוצה) — מורשים; מעבר לכך מתעלמים
  // מהם לגמרי, כדי שהמשחק ישמש רק כפי הרישיון. חסר/ריק = ללא הגבלה.
  // -------------------------------------------------------------------------
  const participantLimit = game.setting.limit.number ?? Number.MAX_SAFE_INTEGER;
  const participantLimitRef = useRef(participantLimit);
  participantLimitRef.current = participantLimit;
  const admittedRef = useRef<Set<string>>(new Set());
  /** משתתפים שהוסרו מהמשחק (שקופית function · players) — הצבעותיהם מסוננות. */
  const removedRef = useRef<Set<string>>(new Set());
  // איפוס רשימת המורשים/המוסרים כשמתחלף המשחק (id אחר) — רישיון חדש
  useEffect(() => {
    admittedRef.current = new Set();
    removedRef.current = new Set();
  }, [game.id]);
  const admit = useCallback((id: string): boolean => {
    const admitted = admittedRef.current;
    if (admitted.has(id)) return true;
    if (admitted.size >= participantLimitRef.current) {
      debugLog('socket', `מעל מגבלת הרישיון (${participantLimitRef.current}) — משתתף ${id} נדחה`);
      return false;
    }
    admitted.add(id);
    return true;
  }, []);
  const admitRef = useRef(admit);
  admitRef.current = admit;
  /** שמות שהגיעו מהשרת (טלפון → שם שחקן) — מיפוי אוטומטי במשחק טלפונים. */
  const [serverNames, setServerNames] = useState<Record<string, string>>({});
  /** סטטוס החיבור לשרת ההצבעות (רלוונטי רק במשחק אונליין אמיתי). */
  type VoteConnStatus = 'connected' | 'reconnecting' | 'offline';
  // מקור בודד — סטטוס אחד. מקור מרוכב (קליקרים+טלפונים) — סטטוס נפרד לכל אחד,
  // לחיווי ברור. ה-eff מאחד: במרוכב לפי המקור, אחרת הסטטוס הבודד.
  const [voteStatus, setVoteStatus] = useState<VoteConnStatus>('offline');
  const [clickerStatus, setClickerStatus] = useState<VoteConnStatus>('offline');
  const [socketStatus, setSocketStatus] = useState<VoteConnStatus>('offline');
  const effClickerStatus: VoteConnStatus = isComposite ? clickerStatus : voteStatus;
  const effSocketStatus: VoteConnStatus = isComposite ? socketStatus : voteStatus;
  /** אזהרות איכות חיבור — רק כשהמשחק תלוי בסוקט (טלפונים). */
  const connectionWarnings = useConnectionHealth({
    enabled: useSocket,
    socketStatus: effSocketStatus,
  });
  // דיבוג: סטטוס חיבור הסוקט (טלפונים) + אזהרות איכות
  useEffect(() => {
    if (useSocket) debugLog('socket', `סטטוס חיבור: ${effSocketStatus}`);
  }, [effSocketStatus, useSocket]);
  useEffect(() => {
    for (const w of connectionWarnings) {
      debugLog('socket', `אזהרת חיבור: ${w.message}`, { code: w.code, severity: w.severity });
    }
  }, [connectionWarnings]);
  /** השם להצגה: מרשם ידני, אחרת שם מהשרת, אחרת המספר עצמו. */
  const nameOf = useCallback(
    (voterId: string) => {
      const fromRoster = displayName(roster, voterId);
      if (fromRoster !== voterId) return fromRoster;
      return serverNames[voterId] ?? voterId;
    },
    [roster, serverNames],
  );
  const nameOfRef = useRef(nameOf);
  nameOfRef.current = nameOf;
  const [volume, setVolume] = useState(1);
  /**
   * קריינות אוטומטית: פעילה רק כשקובץ המשחק מביא אותה (setting.narration
   * דלוק עם ולו קטע אחד). בלי זה כל השכבה שקטה לגמרי והמשחק מתנהג כמו תמיד.
   * ההשתקה והעוצמה הן העדפת מפעיל (narrationPrefs.ts): ההשתקה לכל משחק, העוצמה
   * לכל המחשב. נשמרות רק כשהמפעיל משנה אותן — במסך ההגדרות או בתפריט ESC.
   */
  const narrationActive = useMemo(() => hasNarration(game), [game]);
  /** כמה שקופיות שאלה יש במשחק — קבוע לכל המשחק, ולא מחושב מחדש בכל הצבעה. */
  const narrationQuestionTotal = useMemo(() => questionTotal(game), [game]);
  const {
    muted: narrationMuted,
    volume: narrationVolume,
    setMuted: setNarrationMuted,
    setVolume: setNarrationVolume,
  } = useNarrationPrefs(game.id);
  /** הקריין מדבר כרגע (הקול עצמו) — מנמיך את סאונד המשחק (duck). */
  const [narrationSpeaking, setNarrationSpeaking] = useState(false);
  /**
   * הקריין עסוק: החליט לומר משפט ועוד טוען אותו, או אומר אותו — עם התקרה של
   * ההמתנה לו. כל המעברים האוטומטיים ממתינים לו (narrationWait.ts); null = שקט.
   */
  const [narrationBusy, setNarrationBusy] = useState<NarrationBusy | null>(null);
  /** מה שהמעברים האוטומטיים ממתינים לו — רק במשחק עם קריינות. */
  const narratorBusy = narrationActive ? narrationBusy : null;
  /**
   * האודיו של הקריין נפתח (אינטראקציה ראשונה, או autoplay מותר). עד אז הבמאי
   * דוחה את משפטי ה"פעם אחת למשחק", והפתיחה עצמה מריצה צעד — כך "ברוכים
   * הבאים" נאמר ברגע שהמפעיל נוגע בלובי, ולא נשרף על אודיו נעול.
   */
  const [narrationUnlocked, setNarrationUnlocked] = useState(() => narration.isUnlocked());
  /**
   * כמה זמן מוצג מסך ההתחברות (ms) — הקלט היחיד של פטפוט הלובי. נדגם בתדר
   * נמוך (כל 5 שניות) **ורק** כל עוד מסך הפתיחה מוצג והקריינות פעילה, כדי
   * שלא ירוץ שום טיימר חדש במהלך המשחק עצמו.
   */
  const [lobbyElapsedMs, setLobbyElapsedMs] = useState(0);
  const syntheticCrowd = crowdEnabled;
  /** מסך מובילים באמצע משחק (פקודת מנחה 1) — שכבה מעל, המשחק ממשיך מתחת. */
  const [leadersOverlay, setLeadersOverlay] = useState(false);
  const leadersOverlayRef = useRef(false);
  leadersOverlayRef.current = leadersOverlay;
  /** טבלת המובילים הפתוחה נפתחה לבד (showWinnersListAfter), ולא במקש 1 של המנחה. */
  const leadersAutoOpenedRef = useRef(false);
  if (!leadersOverlay) leadersAutoOpenedRef.current = false;
  /** פירוט הצבעות השחקנים (פקודת מנחה 5, בשלב חשיפת התשובה). */
  const [votesOverlay, setVotesOverlay] = useState(false);
  /** הגרלת משתתף (מקש R) — המאגר, המוגרל, ומזהה ריצה כדי לאפס את האנימציה. */
  const [raffle, setRaffle] = useState<{
    entries: RaffleEntry[];
    winner: RaffleEntry;
    run: number;
  } | null>(null);
  const raffleRef = useRef(raffle);
  raffleRef.current = raffle;
  /** מצב לוח "סולמות וחבלים קבוצתי" (רק ב-gameType מתאים). */
  const [board, setBoard] = useState<BoardState>(EMPTY_BOARD);
  /** מפת «כיבוש שטחים קבוצתי» (conquest.ts) — אותו מסלול של הלוח: boardOverlay / boardPending. */
  const [conquest, setConquest] = useState<ConquestState>(() => emptyConquest());
  const conquestRef = useRef(conquest);
  conquestRef.current = conquest;
  /** האם לוח המרוץ מוצג כרגע. */
  const [boardOverlay, setBoardOverlay] = useState(false);
  const boardOverlayRef = useRef(false);
  boardOverlayRef.current = boardOverlay;
  const boardRef = useRef(board);
  boardRef.current = board;
  /**
   * מזהה השקופית שסבב הלוח שלה כבר חושב וממתין להצגה (null = אין). הלוח *אינו*
   * נפתח מיד עם חשיפת התשובה הנכונה — קודם הקהל רואה את התשובה, ורק רווח נוסף
   * פותח את הלוח. שמירת מזהה השקופית (ולא סתם דגל) מבטיחה שהמתנה משקופית אחת
   * לא "תיפתח" בטעות על שקופית אחרת.
   *
   * state ולא ref בלבד, כי ההמתנה חייבת לעצור גם את המעברים האוטומטיים: הם
   * שולחים ADVANCE ישירות למנוע (לא דרך advance), ולכן בלי זה היו מדלגים על
   * הלוח לגמרי. כשהלוח היה נפתח מעצמו, boardOverlay הוא שחסם אותם.
   */
  const [boardPending, setBoardPending] = useState<number | null>(null);
  const boardPendingRef = useRef<number | null>(null);
  boardPendingRef.current = boardPending;
  /**
   * «הדחה» (gameType: elimination, src/app/elimination.ts). מצב ההדחה עצמו נגזר
   * מההצבעות (ראו elimFull / elimBefore למטה); כאן רק מה שעל המסך:
   *   elimPending — השקופית שההדחה שלה ממתינה לרווח (כמו boardPending),
   *   elimOverlay — מסך ההדחה פתוח, elimIntro — מסך הכללים לפני השאלה הראשונה.
   */
  const [elimPending, setElimPending] = useState<number | null>(null);
  const elimPendingRef = useRef<number | null>(null);
  elimPendingRef.current = elimPending;
  const [elimOverlay, setElimOverlay] = useState(false);
  const elimOverlayRef = useRef(false);
  elimOverlayRef.current = elimOverlay;
  const [elimIntro, setElimIntro] = useState(false);
  const elimIntroRef = useRef(false);
  elimIntroRef.current = elimIntro;
  /** השקופית שמסך ההדחה שלה כבר הוצג או נקבע — כדי שלא ייפתח שוב בכל רינדור. */
  const elimShownForRef = useRef<number | null>(null);
  /** מסך דירוג קבוצות (פקודת מנחה 4, בשלב חשיפת התשובה). */
  const [groupsOverlay, setGroupsOverlay] = useState(false);
  const groupsOverlayRef = useRef(false);
  /**
   * מסך "תוצאות ההימור" — צעד משלו ברווח אחרי חשיפת התשובה בשאלה שהכריעה
   * הימור (ראו bet.ts). betShownForRef זוכר לאיזו שקופית הוא כבר הוצג, כדי
   * שהרווח הבא ימשיך הלאה ולא יפתח אותו שוב.
   */
  const [betOverlay, setBetOverlay] = useState(false);
  const betOverlayRef = useRef(false);
  betOverlayRef.current = betOverlay;
  const betShownForRef = useRef<number | null>(null);
  /**
   * מסך «כל מי שענה נכון» (setting.showAllCorrect, ראו correctList.ts) — צעד
   * משלו ברווח אחרי חשיפת התשובה, כמו תוצאות ההימור. correctShownForRef זוכר
   * לאיזו שקופית הוא כבר הוצג, כדי שהרווח הבא ימשיך הלאה ולא יפתח אותו שוב.
   */
  const [correctOverlay, setCorrectOverlay] = useState(false);
  const correctOverlayRef = useRef(false);
  correctOverlayRef.current = correctOverlay;
  const correctShownForRef = useRef<number | null>(null);
  /**
   * «תוצאת הדאבל» (שאלת דאבל של הגרלת הווילה, ראו villaDouble.ts) — צעד משלו
   * ברווח אחרי חשיפת התשובה, אחרי «כל מי שענה נכון» ולפני תוצאות ההימור.
   * doubleShownForRef זוכר לאיזו שקופית היא כבר הוצגה.
   */
  const [doubleOverlay, setDoubleOverlay] = useState(false);
  const doubleOverlayRef = useRef(false);
  doubleOverlayRef.current = doubleOverlay;
  const doubleShownForRef = useRef<number | null>(null);
  /**
   * סדר ההגעה של כל המצביעים בשקופית הנוכחית (המהיר ראשון), בלי תקרה — למסך
   * «כל מי שענה נכון». נפרד מ-correctAnswerers כי ב«הרוב קובע» התשובה הנכונה
   * ידועה רק בסגירה, ועם שינוי הצבעה מי שצדק נקבע לפי ההצבעה שנרשמה.
   */
  const voteOrderRef = useRef<{ ids: string[]; seen: Set<string> }>({ ids: [], seen: new Set() });
  /**
   * מספרים שהוחלפו בשקופית הנוכחית (ישן → חדש, renumberVoter): מקור ההצבעות
   * צובר את ההצבעות של השקופית לפי המספר הפיזי, ולכן הן עוברות כאן למספר החדש
   * עד שהשקופית מתחלפת.
   */
  const voterAliasRef = useRef<IdMap>({});
  groupsOverlayRef.current = groupsOverlay;
  /** איזה סוג קבוצות (קטגוריה) מוצג במסך הקבוצות — מקש 5 מחליף (מודולו). */
  const [groupsCatIndex, setGroupsCatIndex] = useState(0);
  /** המפעיל הסתיר את פס הקבוצות שבצד מסך השאלה (ראו GROUP_RAIL_HIDDEN_KEY). */
  const [groupRailHidden, setGroupRailHiddenState] = useState(() => readGroupRailHidden(game.id));
  const groupRailHiddenRef = useRef(groupRailHidden);
  groupRailHiddenRef.current = groupRailHidden;
  const setGroupRailHidden = useCallback(
    (hidden: boolean) => {
      writeGroupRailHidden(game.id, hidden);
      setGroupRailHiddenState(hidden);
    },
    [game.id],
  );
  // משחק אחר באותו חלון (עריכה חיה שמחליפה קובץ) — ההעדפה שלו.
  useEffect(() => setGroupRailHiddenState(readGroupRailHidden(game.id)), [game.id]);
  /** מספר השאלות שהושלמו כשהוצגה לאחרונה טבלת המובילים האוטומטית — למניעת כפילות. */
  const autoLeadersShownAtRef = useRef(0);
  /** כמה מקומות פודיום כבר נחשפו במסך המנצחים (חשיפה אחד-אחד מהאחרון לראשון). */
  const [winnersRevealed, setWinnersRevealed] = useState(0);
  /** דפדוף ידני במסך ניקוד כל המשתתפים — כל רווח/0 מדפדף עמוד. */
  const [scoresPageBump, setScoresPageBump] = useState(0);
  const winnersRevealedRef = useRef(0);
  winnersRevealedRef.current = winnersRevealed;
  /**
   * «מסך מנצחים» בשקופית פונקציה (screenWinners.ts): כמה מקומות נחשפו בכניסה
   * הנוכחית לשקופית. הרשומה זוכרת לאיזו שקופית ולאיזו כניסה היא שייכת, ולכן כל
   * כניסה מתחילה בלי אף מקום חשוף. ה-ref מתעדכן מיד בכל צעד, כדי שלחיצה כפולה
   * מהירה תראה את הצעד הקודם (ולא תדלג על התיפוף לשקופית הבאה).
   */
  const [screenReveal, setScreenReveal] = useState<ScreenReveal>(NO_SCREEN_REVEAL);
  const screenRevealRef = useRef(screenReveal);
  screenRevealRef.current = screenReveal;
  /**
   * שקופיות «הגרלה» (drawSlide.ts): הזוכים של כל שקופית (נשמרים בגיבוי), והסיבוב
   * שרץ עכשיו. ה-ref מתעדכן מיד בכל צעד, כדי שלחיצה כפולה לא תגריל פעמיים.
   */
  const [drawResults, setDrawResults] = useState<Record<number, DrawWinner[]>>({});
  const drawResultsRef = useRef(drawResults);
  drawResultsRef.current = drawResults;
  const [drawSpin, setDrawSpin] = useState<{
    slideId: number;
    run: number;
    winnerId: string;
    durationMs: number;
    entries: string[];
    winnerIndex: number;
  } | null>(null);
  const drawSpinRef = useRef(drawSpin);
  drawSpinRef.current = drawSpin;
  const drawRunRef = useRef(0);
  const drawTimerRef = useRef<number | null>(null);
  /**
   * הקריין בהגרלה: מתי הסיבוב נכנס לשניות האחרונות שלו («והמזל נופל על…») ומתי הזוכה
   * נחשף («מזל טוב!»). שני טיימרים לכל סיבוב, מתנקים עם הטיימר של הסיבוב.
   */
  const [drawMark, setDrawMark] = useState<{ run: number; step: 'late' | 'revealed' } | null>(null);
  const drawMarkTimersRef = useRef<number[]>([]);
  /** המנגינה של ההגרלה (function.draw.music): מתנגנת בערוץ 'generic' רק בזמן הסיבוב. */
  const drawMusicTimerRef = useRef<number | null>(null);
  const drawMusicOnRef = useRef(false);
  /** מתי נחשף המקום הראשון (performance.now) — רווח מיד אחריו לא קוטע את התיפוף. */
  const championAtRef = useRef(-Infinity);
  /** שם המקום הראשון כבר על המסך, אחרי התיפוף של מסך המנצחים (הקריין ממתין לו). */
  const [championShown, setChampionShown] = useState(false);
  /** חלונית דיבוג (F12) — מוצגת מעל הכל; ‏?debug=1 פותח אותה מראש. */
  const [debugOpen, setDebugOpen] = useState(
    () => new URLSearchParams(window.location.search).get('debug') === '1',
  );
  const [timer, setTimer] = useState<TimerView | null>(null);
  /** שלבי החשיפה של השקופית הנוכחית (שאלה / תשובות / תשובה נכונה). */
  const [reveal, setReveal] = useState<RevealState>(NO_REVEAL);
  /**
   * לאיזו שקופית שייך `reveal` שלמעלה. איפוס שלבי החשיפה קורה ב-effect, ולכן
   * בקומיט שבו `state.currentSlideId` כבר התחלף `reveal` עדיין מתאר את
   * השקופית **הקודמת**. הצמד הזה (נכתב באותה מנה עם `setReveal`) מאפשר לכל
   * צרכן לזהות את חוסר ההתאמה ולדלג על הקומיט הזה — ראו הבמאי של הקריינות.
   */
  const [revealSlide, setRevealSlide] = useState<number | null>(null);
  /**
   * לאיזו כניסה לשקופית שייך `reveal` (GameState.slideEntry) — אותו רעיון,
   * גם כשנכנסים שוב לאותה שקופית ומזהה השקופית לא משתנה.
   */
  const [revealEntry, setRevealEntry] = useState<number | null>(null);
  /** מצב שליחת שקופית "פונקציה" ל-API (לתצוגה על המסך). */
  const [functionStatus, setFunctionStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  /** טקסט נלווה לשקופית פונקציה (למשל "הוסרו 12 שחקנים"). */
  const [functionDetail, setFunctionDetail] = useState<string>('');
  /** לאיזו שקופית שייך `functionDetail` (אותו טעם כמו `revealSlide`). */
  const [functionDetailSlide, setFunctionDetailSlide] = useState<number | null>(null);
  /** מזהי המצביעים האחרונים בשקופית הנוכחית (החדש ראשון) — לאווטרים המתעופפים. */
  const [answerers, setAnswerers] = useState<string[]>([]);
  const players = useMemo<RailPlayer[]>(
    () =>
      answerers.map((id) => {
        const name = nameOf(id);
        return { id, name, initial: railInitial(name), color: avatarColor(id) };
      }),
    [answerers, nameOf],
  );
  /** מי שענה נכונה על השקופית הנוכחית, לפי סדר הגעה (המהיר ראשון) — לפס המובילים. */
  const [correctAnswerers, setCorrectAnswerers] = useState<string[]>([]);
  const leaders = useMemo<RailPlayer[]>(() => {
    // «הראשון שעונה מנצח»: רק הזוכה ונקודותיו (ראו revealBoard.ts).
    const slide = engine.getGame().questions[state.currentSlideIndex];
    const board = revealBoard(
      slide?.setting.firstClicker === true,
      state.firstClickWinners[state.currentSlideId],
      engine.getSlideAwards(state.currentSlideId),
      correctAnswerers,
    );
    return board.map(({ id, points }) => {
      const name = nameOf(id);
      return { id, name, initial: railInitial(name), color: avatarColor(id), ...(points !== undefined ? { points } : {}) };
    });
  }, [engine, state, correctAnswerers, nameOf]);
  /** כל מי שהתחבר למשחק (לחץ מקש) — למסך הלובי. סדר הצטרפות. */
  const [connectedIds, setConnectedIds] = useState<string[]>([]);
  const connectedIdsRef = useRef<string[]>(connectedIds);
  connectedIdsRef.current = connectedIds;
  const addConnected = useCallback((id: string, name?: string) => {
    if (removedRef.current.has(id)) return; // הוסר מהמשחק — לא מצרפים חזרה
    if (!admitRef.current(id)) return; // מעל מגבלת הרישיון — לא מצרפים ללובי
    if (name !== undefined && name !== '') {
      setServerNames((prev) => (prev[id] === name ? prev : { ...prev, [id]: name }));
    }
    setConnectedIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setLobbyIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);
  /**
   * רשימת ה*תצוגה* של מסך ההתחברות. מקבילה ל-connectedIds, אבל מקש X מאפס
   * אותה — ורק אותה. connectedIds עצמו נשאר, כי הוא מזין את מאגר ההגרלה ואת
   * מאגר "הסרת משתתפים" של שקופית פונקציה; איפוסו היה מוציא מהמשחק מי
   * שהתחבר ועדיין לא צבר ניקוד. השחקנים תמיד מחוברים — מתאפסת רק התצוגה.
   */
  const [lobbyIds, setLobbyIds] = useState<string[]>([]);
  const connectedPlayers = useMemo<RailPlayer[]>(
    () =>
      lobbyIds.map((id) => {
        const name = nameOf(id);
        return { id, name, initial: railInitial(name), color: avatarColor(id) };
      }),
    [lobbyIds, nameOf],
  );
  /** מסך ההתחברות שנפתח במקש X באמצע המשחק (מעל השקופית). */
  const [lobbyOverlay, setLobbyOverlay] = useState(false);
  const lobbyOverlayRef = useRef(false);
  lobbyOverlayRef.current = lobbyOverlay;
  /**
   * «איך עונים» (joinGuide.ts): ההדרכה לקהל פתוחה. H בלובי פותח וסוגר; כשהבעלים
   * הדליקו setting.showJoinGuide, הרווח הראשון בלובי פותח אותה פעם אחת בהפעלה.
   */
  const [joinGuideOpen, setJoinGuideOpen] = useState(false);
  const joinGuideOpenRef = useRef(false);
  joinGuideOpenRef.current = joinGuideOpen;
  const joinGuideShownRef = useRef(false);
  // ההדרכה שייכת ללובי: כשהמשחק התחיל או שמסך ההתחברות של X נסגר, היא נסגרת.
  useEffect(() => {
    if (stage !== 'opening' && !lobbyOverlay) setJoinGuideOpen(false);
  }, [stage, lobbyOverlay]);
  const activeJoinMode = joinGuideMode({ useSocket, useClicker });
  // H פותח גם בדמו (בלי מקור הצבעות): לפי סוג המשחק בקובץ.
  const joinGuideShowMode: JoinGuideMode =
    activeJoinMode ?? (game.setting.limit.type === 'phones' ? 'phones' : 'clickers');
  const joinGuideAutoRef = useRef(false);
  joinGuideAutoRef.current = joinGuideAutoOpens({
    showJoinGuide: game.setting.showJoinGuide,
    mode: activeJoinMode,
    shownThisRun: joinGuideShownRef.current,
    syntheticCrowd,
  });
  /**
   * X — מסך התחברות מאופס. באמצע המשחק גם פותח אותו; אם הוא כבר מוצג (או
   * שאנחנו במסך הפתיחה), הלחיצה רק מאפסת את הרשימה המוצגת. רווח ממשיך את
   * המשחק בדיוק מהמקום שבו היה.
   */
  const showResetLobby = useCallback(() => {
    setLobbyIds([]);
    // במסך הפתיחה הלובי *הוא* המסך — שם X רק מאפס, בלי לפתוח שכבה מעליו
    // (ואז רווח ממשיך להתחיל את המשחק כרגיל).
    setLobbyOverlay(stage !== 'opening');
  }, [stage]);

  const crowdConfig = settings;
  const hostVoterId = settings.hostVoterId.trim();

  /**
   * הגרלת משתתף. המאגר נבנה *ברגע ההגרלה* (ולא בכל רינדור) מכל מי שהמערכת
   * מכירה: המרשם (שמות ומספרי שלט מקובץ המשחק), מי שהתחבר בטלפון, ומי שכבר
   * הצביע. שלט המנחה ומשתתפים שהוסרו בשקופית players לא נכנסים להגרלה.
   */
  const drawRaffle = useCallback(() => {
    const ids = new Set<string>();
    for (const p of rosterRef.current.players) ids.add(p.id);
    for (const id of connectedIdsRef.current) ids.add(id);
    const st = engine.getState();
    for (const id of Object.keys(st.scores)) ids.add(id);
    for (const votes of Object.values(st.votesBySlide)) for (const id of Object.keys(votes)) ids.add(id);
    ids.delete('');
    if (hostVoterId !== '') ids.delete(hostVoterId);
    for (const id of removedRef.current) ids.delete(id);

    const entries: RaffleEntry[] = [...ids].map((id) => ({ id, name: nameOfRef.current(id) }));
    if (entries.length === 0) {
      debugLog('command', 'R — הגרלה: אין משתתפים במאגר');
      return;
    }
    const winner = entries[Math.floor(Math.random() * entries.length)]!;
    debugLog('command', `R — הוגרל ${winner.name}`, { pool: entries.length });
    setRaffle((prev) => ({ entries, winner, run: (prev?.run ?? 0) + 1 }));
  }, [engine, hostVoterId]);
  const drawRaffleRef = useRef(drawRaffle);
  drawRaffleRef.current = drawRaffle;

  /** כל מי שהמערכת מכירה לשקופית «הגרלה» — אותו מאגר כמו במקש R. */
  const knownParticipants = useCallback((): string[] => {
    const ids = new Set<string>();
    for (const p of rosterRef.current.players) ids.add(p.id);
    for (const id of connectedIdsRef.current) ids.add(id);
    const st = engine.getState();
    for (const id of Object.keys(st.scores)) ids.add(id);
    for (const votes of Object.values(st.votesBySlide)) for (const id of Object.keys(votes)) ids.add(id);
    ids.delete('');
    if (hostVoterId !== '') ids.delete(hostVoterId);
    for (const id of removedRef.current) ids.delete(id);
    return [...ids];
  }, [engine, hostVoterId]);

  /** ההגרלה הבאה בשקופית הנוכחית: מי בהגרלה (בלי מי שכבר זכה בה), על איזו קבוצה, וכמה זוכים. */
  const currentDrawRound = useCallback(
    (cfg: DrawConfig): DrawRound => {
      const st = engine.getState();
      const slideId = st.currentSlideId;
      const results = drawResultsRef.current;
      return drawRound({
        config: cfg,
        known: knownParticipants(),
        scores: st.scores,
        votesBySlide: st.votesBySlide,
        game: engine.getGame(),
        slideIndex: st.currentSlideIndex,
        ranking: engine.getWinners(Number.MAX_SAFE_INTEGER).map((w) => w.voterId),
        groupNamesOf: (id) => playerGroupNames(rosterRef.current, id),
        takenHere: (results[slideId] ?? []).map((w) => w.id),
        takenHereGroups: (results[slideId] ?? []).map((w) => w.group ?? ''),
        takenElsewhere: winnersElsewhere(results, slideId),
      });
    },
    [engine, knownParticipants],
  );

  /** עוצר את המנגינה של ההגרלה, אם היא מתנגנת (סוף הסיבוב, ביטול, יציאה מהשקופית). */
  const stopDrawMusic = useCallback(() => {
    if (drawMusicTimerRef.current !== null) {
      window.clearTimeout(drawMusicTimerRef.current);
      drawMusicTimerRef.current = null;
    }
    if (drawMusicOnRef.current) {
      drawMusicOnRef.current = false;
      audio.stop('generic');
    }
  }, [audio]);

  const clearDrawTimer = useCallback(() => {
    if (drawTimerRef.current !== null) {
      window.clearTimeout(drawTimerRef.current);
      drawTimerRef.current = null;
    }
    for (const id of drawMarkTimersRef.current) window.clearTimeout(id);
    drawMarkTimersRef.current = [];
    stopDrawMusic();
  }, [stopDrawMusic]);

  /** הגרלת הזוכה הבא בשקופית הנוכחית: הזוכה נקבע עכשיו, והסיבוב הוא תצוגה בלבד. */
  const drawNext = useCallback(() => {
    const s = engine.getCurrentSlide();
    const cfg = drawConfigOf(s);
    if (cfg === null || drawSpinRef.current !== null) return;
    const slideId = s.id;
    const results = drawResultsRef.current;
    const here = results[slideId] ?? [];
    const round = currentDrawRound(cfg);
    if (here.length >= round.total) return;
    const pool = round.pool;
    const scores = engine.getState().scores;
    const winnerId = pickDrawWinner(pool, (id) => drawTickets(cfg.weighted, scores[id]));
    if (winnerId === null) {
      debugLog('game', 'הגרלה — אין משתתפים שעומדים בתנאי ההגרלה');
      return;
    }
    // בשאלת פרס המוגרל עוד לא זכה: הבונוס ניתן רק למי שיענה נכון (prizeQuestion.ts).
    const bonus = drawAwardsNow(cfg) ? cfg.bonusPoints : 0;
    if (bonus > 0) engine.adjustScore(winnerId, bonus);
    const won: DrawWinner = round.group !== null ? { id: winnerId, bonus, group: round.group } : { id: winnerId, bonus };
    const next = { ...results, [slideId]: [...here, won] };
    drawResultsRef.current = next;
    setDrawResults(next);
    const durationMs = drawSpinMs(cfg);
    const seg = wheelSegments(pool, winnerId, Math.random, cfg.style === 'wheel' ? undefined : NAMES_MAX_ENTRIES);
    drawRunRef.current += 1;
    const spin = {
      slideId,
      run: drawRunRef.current,
      winnerId,
      durationMs,
      entries: seg.ids,
      winnerIndex: seg.winnerIndex,
    };
    drawSpinRef.current = spin;
    setDrawSpin(spin);
    clearDrawTimer();
    // מנגינה משלך: מתנגנת בלולאה לאורך הסיבוב ונעצרת ברגע החשיפה, שם המצילה והתרועה
    // (DrawScreen) מכסות את העצירה. בלי מנגינה DrawScreen מתופף לאורך כל הסיבוב.
    if (cfg.playSound && cfg.musicSrc !== '') {
      drawMusicOnRef.current = true;
      audio.play('generic', cfg.musicSrc, { loop: true });
      drawMusicTimerRef.current = window.setTimeout(() => {
        drawMusicTimerRef.current = null;
        if (drawSpinRef.current?.run === spin.run) stopDrawMusic();
      }, durationMs);
    }
    setDrawMark(null);
    if (durationMs >= DRAW_LATE_MIN_MS) {
      drawMarkTimersRef.current.push(
        window.setTimeout(() => setDrawMark({ run: spin.run, step: 'late' }), durationMs - DRAW_LATE_LEAD_MS),
      );
    }
    drawMarkTimersRef.current.push(window.setTimeout(() => setDrawMark({ run: spin.run, step: 'revealed' }), durationMs));
    drawTimerRef.current = window.setTimeout(() => {
      drawTimerRef.current = null;
      if (drawSpinRef.current?.run !== spin.run) return;
      drawSpinRef.current = null;
      setDrawSpin(null);
    }, durationMs + DRAW_SETTLE_MS);
    debugLog('game', `הגרלה — הוגרל ${nameOfRef.current(winnerId)}`, {
      pool: pool.length,
      place: here.length + 1,
      group: round.group,
      bonus,
    });
  }, [engine, audio, currentDrawRound, clearDrawTimer, stopDrawMusic]);

  /** ביטול הזוכה האחרון בשקופית הנוכחית (צעד אחורה), כולל הבונוס שלו. */
  const drawUndo = useCallback(() => {
    const slideId = engine.getState().currentSlideId;
    const results = drawResultsRef.current;
    const here = results[slideId] ?? [];
    const last = here[here.length - 1];
    if (last === undefined) return;
    clearDrawTimer();
    if (drawSpinRef.current !== null) {
      drawSpinRef.current = null;
      setDrawSpin(null);
    }
    if (last.bonus > 0) engine.adjustScore(last.id, -last.bonus);
    const next = { ...results };
    if (here.length <= 1) delete next[slideId];
    else next[slideId] = here.slice(0, -1);
    drawResultsRef.current = next;
    setDrawResults(next);
    debugLog('game', `הגרלה — בוטל הזוכה ${nameOfRef.current(last.id)}`);
  }, [engine, clearDrawTimer]);

  /** איפוס כל ההגרלות (התחלה מחדש, משחק אחר) או טעינה מגיבוי. */
  const resetDraws = useCallback(
    (next: Record<number, DrawWinner[]> = {}) => {
      clearDrawTimer();
      drawSpinRef.current = null;
      setDrawSpin(null);
      drawResultsRef.current = next;
      setDrawResults(next);
    },
    [clearDrawTimer],
  );
  const resetDrawsRef = useRef(resetDraws);
  resetDrawsRef.current = resetDraws;
  // משחק אחר — ההגרלות של הקודם לא שייכות לו. וטיימר הסיבוב לא נשאר אחרי היציאה.
  useEffect(() => {
    resetDrawsRef.current();
  }, [game.id]);
  useEffect(() => () => clearDrawTimer(), [clearDrawTimer]);
  // יציאה משקופית ההגרלה באמצע סיבוב: המנגינה לא ממשיכה בשקופית הבאה.
  useEffect(() => {
    stopDrawMusic();
  }, [state.currentSlideId, stopDrawMusic]);
  /**
   * מקור ההצבעות הפעיל, לתצוגה בתפריט המפעיל. הנוסח הישן ("שרת ההצבעות") היה
   * שגוי במשחק שלטים — ודווקא כאן חשוב שהמנחה יראה במדויק מאיפה מגיעות
   * ההצבעות, בלי לנחש.
   */
  const voteSourceLabel = syntheticCrowd
    ? `קהל סינתטי (דמו) · ${settings.voterCount} שחקנים`
    : isComposite
      ? `שלטים${newReceiver ? '' : ' (RF317)'} + טלפונים`
      : useClicker
        ? `שלטים${newReceiver ? '' : ' (RF317)'}`
        : useSocket
          ? 'טלפונים (שרת ההצבעות)'
          : 'אין מקור הצבעות פעיל';

  const slide = engine.getCurrentSlide();
  const setting = engine.getGame().setting;
  const sounds = setting.sound;
  // רפרנס ל-sounds כדי שאפקטים לא יהיו תלויים בזהותו (משתנה ברענון חם) — כך
  // רענון תוכן באמצע שאלה לא מאפס בטעות את שלבי החשיפה.
  const soundsRef = useRef(sounds);
  soundsRef.current = sounds;

  // «מסך מנצחים» בשקופית פונקציה (screenWinners.ts): כמה מקומות במסך וכמה כבר
  // נחשפו — למסך עצמו, למסך הצפייה, לפס ההנחיות ולמעברים האוטומטיים.
  const screenSlideOn = stage === 'playing' && isWinnersScreenSlide(slide);
  const screenTotal = screenSlideOn ? screenWinnersTotal(engine.getWinners(setting.multiWinners).length) : 0;
  const screenShown = screenSlideOn
    ? Math.min(screenTotal, screenRevealFor(screenReveal, state.currentSlideId, state.slideEntry).shown)
    : 0;
  /** עוד מקומות לחשוף: המעבר האוטומטי לשקופית הבאה ממתין עד שכולם על המסך. */
  const screenRevealPending = screenSlideOn && screenShown < screenTotal;
  /** אחרי החשיפה האחרונה: ההשהיה של המעבר האוטומטי נספרת מהרגע שהמקום הראשון על המסך. */
  const screenHoldMs = screenSlideOn ? screenAutoHoldMs(screenTotal) : 0;

  // שקופית «הגרלה» (drawSlide.ts): כמה זוכים, כמה כבר הוגרלו, מי עוד בהגרלה, והאם
  // סיבוב רץ — למסך עצמו, למסך הצפייה, לפס ההנחיות ולמעברים האוטומטיים.
  const drawCfg = stage === 'playing' ? drawConfigOf(slide) : null;
  const drawSlideOn = drawCfg !== null;
  const drawHere = drawSlideOn ? (drawResults[state.currentSlideId] ?? []) : [];
  const drawSpinning = drawSlideOn && drawSpin !== null && drawSpin.slideId === state.currentSlideId;
  // מחושב בכל רינדור (מצב המשחק, המחוברים והמרשם משתנים), רק בשקופית הגרלה.
  const drawRoundNow = drawCfg !== null ? currentDrawRound(drawCfg) : null;
  const drawPoolNow = drawRoundNow?.pool ?? [];
  const drawTotalNow = drawRoundNow?.total ?? 0;
  const drawGroupNow = drawRoundNow?.group ?? '';
  const drawIsPending = drawCfg !== null && drawPending(drawHere.length, drawTotalNow, drawPoolNow.length, drawSpinning);
  const drawHoldMs = drawCfg !== null ? DRAW_HOLD_MS : 0;
  const drawView: DrawView | null = useMemo(() => {
    if (drawCfg === null) return null;
    const person = (id: string, group?: string): DrawPerson => {
      const name = nameOf(id);
      // השורה מתחת לשם: מספר שלט כמו שהוא, וטלפון מוסתר כמו במסך הצפייה (050•••567),
      // כי המסך הראשי מוקרן לקהל ושם הזוכה כבר מזהה אותו.
      return { name, idLabel: id !== name ? maskPhoneLike(id) : '', ...(group ? { group } : {}) };
    };
    const spinning = drawSpinning && drawSpin !== null;
    const shown = spinning ? drawHere.slice(0, -1) : drawHere;
    const spinningWinner = spinning ? drawHere[drawHere.length - 1] : undefined;
    const group = spinning ? (spinningWinner?.group ?? '') : drawGroupNow;
    return {
      style: drawCfg.style,
      playSound: drawCfg.playSound,
      music: drawCfg.musicSrc !== '',
      prize: drawCfg.prize,
      ...(drawCfg.text !== '' ? { text: drawCfg.text } : {}),
      total: drawTotalNow,
      poolSize: drawPoolNow.length,
      ...(group !== '' ? { group } : {}),
      bonusPoints: drawCfg.bonusPoints,
      ...(drawCfg.challenge !== 'none' ? { challenge: drawCfg.challenge } : {}),
      ...(drawCfg.challenge === 'question' && drawCfg.rule === 'fastest' ? { rule: 'fastest' as const } : {}),
      ...(drawCfg.challenge === 'task' && drawCfg.task !== '' ? { task: drawCfg.task } : {}),
      ...(drawCfg.mystery ? { mystery: true } : {}),
      ...(drawCfg.prizeImage !== '' ? { prizeImage: drawCfg.prizeImage } : {}),
      ...(drawCfg.duel !== undefined ? { duel: drawCfg.duel } : {}),
      winners: shown.map((w) => person(w.id, w.group)),
      spin: spinning
        ? {
            run: drawSpin.run,
            entries: drawSpin.entries.map((id) => person(id)),
            winner: person(drawSpin.winnerId, spinningWinner?.group),
            winnerIndex: drawSpin.winnerIndex,
            durationMs: drawSpin.durationMs,
          }
        : null,
    };
    // drawPoolNow.length מספיק: הרשימה עצמה נבנית מחדש בכל רינדור
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawCfg?.style, drawCfg?.playSound, drawCfg?.musicSrc, drawCfg?.prize, drawCfg?.text, drawCfg?.challenge, drawCfg?.rule, drawCfg?.task, drawCfg?.mystery, drawCfg?.prizeImage, drawCfg?.duel?.rounds, drawCfg?.duel?.bonusPoints, drawTotalNow, drawGroupNow, drawCfg?.bonusPoints, drawPoolNow.length, drawHere, drawSpin, drawSpinning, nameOf]);
  /** מה הקריין צריך לדעת על ההגרלה שמוצגת (narrationDirector, NarrationDrawView). */
  const drawNarration: NarrationDrawView | null = useMemo(() => {
    if (drawCfg === null) return null;
    const mark = drawSpinning && drawSpin !== null && drawMark?.run === drawSpin.run ? drawMark.step : null;
    const hidden = drawSpinning && mark !== 'revealed' ? 1 : 0;
    const revealed = Math.max(0, drawHere.length - hidden);
    const last = revealed > 0 ? drawHere[revealed - 1] : undefined;
    return {
      revealed,
      spinning: hidden === 1,
      late: mark === 'late',
      justRevealed: mark === 'revealed',
      winnerName: last !== undefined ? nameOf(last.id) : null,
      // בשאלת פרס המוגרל עוד לא זכה — הקריין אומר את שמו, בלי «מזל טוב».
      ...(drawAwardsNow(drawCfg) ? {} : { noCongrats: true }),
      ...(drawCfg.duel !== undefined ? { duel: true } : {}),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawCfg !== null, drawCfg?.challenge, drawCfg?.duel !== undefined, drawHere, drawSpin, drawSpinning, drawMark, nameOf]);
  /** המעברים האוטומטיים ממתינים לחשיפה במסך המנצחים ולהגרלה שעוד לא הסתיימה. */
  const autoRevealPending = screenRevealPending || drawIsPending;
  const autoHoldMs = screenHoldMs + drawHoldMs;
  /** פס ההנחיות: מה הרווח יעשה בשקופית הגרלה. */
  const drawHint =
    drawCfg === null
      ? null
      : drawSpinning
        ? ({ kind: 'wait' } as const)
        : drawIsPending
          ? ({ kind: 'draw', place: drawHere.length + 1, total: drawTotalNow } as const)
          : null;

  /**
   * «שאלת פרס» (prizeQuestion.ts): השאלה המנוקדת שאחרי שקופית הגרלה עם challenge
   * "question" / "first". מי עונה (לסינון ההקשות), ומה המסך מציג מעליה.
   */
  const prizeLink = stage === 'playing' ? prizeLinkFor(engine.getGame(), state.currentSlideIndex) : null;
  const prizeOn = prizeLink !== null && prizeActive(prizeLink, drawResults);
  const prizePlayers = prizeOn && prizeLink !== null ? prizeCandidates(prizeLink, drawResults) : null;
  /** מי רשאי להצביע עכשיו בשאלת פרס; null = אין הגבלה. */
  const prizeAllowedRef = useRef<ReadonlySet<string> | null>(null);
  prizeAllowedRef.current = prizePlayers === null ? null : new Set(prizePlayers);
  const prizeDecided = prizeOn && state.phase === 'results' && reveal.revealCorrect;
  const prizeWonIds = prizeDecided ? drawResults[state.currentSlideId] : undefined;
  const prizeView: PrizeQuestionView | null = useMemo(() => {
    if (!prizeOn || prizeLink === null) return null;
    const cfg = prizeLink.config;
    return {
      challenge: cfg.challenge === 'first' ? 'first' : 'question',
      fastest: cfg.rule === 'fastest',
      prize: cfg.prize,
      bonusPoints: cfg.bonusPoints,
      mystery: cfg.mystery,
      ...(cfg.prizeImage !== '' ? { prizeImage: cfg.prizeImage } : {}),
      players: (prizePlayers ?? []).map((id) => nameOf(id)),
      winners: prizeDecided ? (prizeWonIds ?? []).map((w) => nameOf(w.id)) : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prizeOn, prizeLink?.drawSlide.id, prizeLink?.config, prizePlayers?.join('|'), prizeDecided, prizeWonIds, nameOf]);

  /**
   * הכרעת שאלת הפרס: כשההצבעה נסגרת (voting → results) נקבעים הזוכים ומקבלים את
   * הבונוס. סגירה חוזרת של אותה שאלה מבטלת קודם את הבונוס של ההכרעה הקודמת. שחזור
   * מגיבוי אינו מכריע שוב: הזוכים והניקוד כבר בגיבוי.
   */
  const prizePhaseRef = useRef<{ slideId: number; entry: number; phase: string } | null>(null);
  useEffect(() => {
    const prev = prizePhaseRef.current;
    prizePhaseRef.current = { slideId: state.currentSlideId, entry: state.slideEntry, phase: state.phase };
    if (
      state.phase !== 'results' ||
      prev === null ||
      prev.phase !== 'voting' ||
      prev.slideId !== state.currentSlideId ||
      prev.entry !== state.slideEntry
    ) {
      return;
    }
    const g = engine.getGame();
    const link = prizeLinkFor(g, state.currentSlideIndex);
    const results = drawResultsRef.current;
    if (link === null || !prizeActive(link, results)) return;
    const q = g.questions[state.currentSlideIndex];
    if (q === undefined) return;
    const qid = q.id;
    const winners = resolvePrizeWinners({
      config: link.config,
      candidates: prizeCandidates(link, results),
      votes: engine.getState().votesBySlide[qid] ?? {},
      correctIds: new Set(q.question.answers.filter((a) => a.correct).map((a) => a.id)),
      arrival: voteOrderRef.current.ids,
      removed: removedRef.current,
    });
    for (const w of results[qid] ?? []) if (w.bonus > 0) engine.adjustScore(w.id, -w.bonus);
    const bonus = link.config.bonusPoints;
    if (bonus > 0) for (const id of winners) engine.adjustScore(id, bonus);
    const next: Record<number, DrawWinner[]> = { ...results };
    if (winners.length > 0) next[qid] = winners.map((id) => ({ id, bonus }));
    else delete next[qid];
    drawResultsRef.current = next;
    setDrawResults(next);
    debugLog('game', `שאלת פרס — ${winners.length > 0 ? `זכו: ${winners.map((id) => nameOfRef.current(id)).join(', ')}` : 'אף אחד לא זכה'}`);
  }, [engine, state.phase, state.currentSlideId, state.slideEntry, state.currentSlideIndex]);

  /**
   * «דו־קרב» (duel.ts): בשאלות הקרב שאחרי שקופית דו־קרב, כל עוד הקרב לא הוכרע,
   * רק שני המתמודדים נספרים לקרב (וב-audience "watch" רק הם יכולים להצביע).
   * הפס בראש המסך מציג את התוצאה; אחרי החשיפה — מי לקח את הסיבוב והזוכה בקרב.
   */
  const duelLink = stage === 'playing' ? duelLinkFor(engine.getGame(), state.currentSlideIndex) : null;
  const duelPlayers = duelLink !== null ? duelContenders(drawResults, duelLink.duelSlide.id) : [];
  const duelPrevRecords = duelLink !== null ? duelLink.before.map((id) => readDuelRound(drawResults[id])) : [];
  const duelPrev = duelLink !== null ? duelTally(duelPlayers, duelPrevRecords, duelLink.before) : null;
  const duelOn = duelLink !== null && duelPlayers.length === 2 && duelPrev !== null && duelPrev.decidedAt === null;
  /** מי רשאי להצביע עכשיו בשאלת קרב; null = אין הגבלה. */
  const duelAllowedRef = useRef<ReadonlySet<string> | null>(null);
  duelAllowedRef.current = duelOn && duelLink!.config.audience === 'watch' ? new Set(duelPlayers) : null;
  const duelRevealed = duelOn && state.phase === 'results' && reveal.revealCorrect;
  const duelHere = duelRevealed ? readDuelRound(drawResults[state.currentSlideId]) : null;
  const duelView: DuelQuestionView | null = useMemo(() => {
    if (!duelOn || duelLink === null || duelPrev === null) return null;
    const [a, b] = duelPlayers as [string, string];
    const wins =
      duelHere !== null
        ? duelTally(duelPlayers, [...duelPrevRecords, duelHere], [...duelLink.before, state.currentSlideId]).wins
        : duelPrev.wins;
    return {
      round: duelLink.round + 1,
      rounds: duelLink.config.rounds,
      names: [nameOf(a), nameOf(b)],
      wins,
      roundWinner: duelHere === null ? null : duelHere.winner !== null ? nameOf(duelHere.winner) : '',
      champion: duelHere === null || duelHere.final === undefined ? null : duelHere.final !== null ? nameOf(duelHere.final) : '',
      prize: duelLink.config.prize,
      bonusPoints: duelLink.config.bonusPoints,
      loserRemoved: duelHere?.removed !== undefined ? nameOf(duelHere.removed) : null,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duelOn, duelLink?.duelSlide.id, duelLink?.round, duelPlayers.join('|'), duelPrev?.wins.join('|'), duelHere, state.currentSlideId, nameOf]);

  /**
   * הכרעת סיבוב בדו־קרב: כשההצבעה נסגרת (voting → results) נקבע מי לקח את הסיבוב,
   * ובשאלה שמכריעה את הקרב — הזוכה מקבל את הבונוס, והמפסיד מוסר כש-onLose "remove".
   * סגירה חוזרת של אותה שאלה מבטלת קודם את ההכרעה הקודמת. שחזור מגיבוי אינו מכריע שוב.
   */
  const duelPhaseRef = useRef<{ slideId: number; entry: number; phase: string } | null>(null);
  useEffect(() => {
    const prev = duelPhaseRef.current;
    duelPhaseRef.current = { slideId: state.currentSlideId, entry: state.slideEntry, phase: state.phase };
    if (
      state.phase !== 'results' ||
      prev === null ||
      prev.phase !== 'voting' ||
      prev.slideId !== state.currentSlideId ||
      prev.entry !== state.slideEntry
    ) {
      return;
    }
    const g = engine.getGame();
    const link = duelLinkFor(g, state.currentSlideIndex);
    if (link === null) return;
    const results = drawResultsRef.current;
    const players = duelContenders(results, link.duelSlide.id);
    if (players.length < 2) return;
    const tally = duelTally(players, link.before.map((id) => readDuelRound(results[id])), link.before);
    if (tally.decidedAt !== null) return; // הקרב כבר הוכרע — השאלה רגילה
    const q = g.questions[state.currentSlideIndex];
    if (q === undefined) return;
    const qid = q.id;
    const old = readDuelRound(results[qid]);
    if (old !== null) {
      if (old.final && old.bonus > 0) engine.adjustScore(old.final, -old.bonus);
      if (old.removed !== undefined) {
        const back = new Set(removedRef.current);
        back.delete(old.removed);
        removedRef.current = back;
        engine.restoreVoters([old.removed]);
      }
    }
    const r = resolveDuelRound({
      contenders: players,
      rounds: link.config.rounds,
      round: link.round,
      prev: tally,
      votes: engine.getState().votesBySlide[qid] ?? {},
      correctIds: new Set(q.question.answers.filter((a) => a.correct).map((a) => a.id)),
      arrival: voteOrderRef.current.ids,
    });
    let bonus = 0;
    let removed: string | undefined;
    if (r.final !== undefined && r.final !== null) {
      bonus = link.config.bonusPoints;
      if (bonus > 0) engine.adjustScore(r.final, bonus);
      if (link.config.onLose === 'remove') {
        const loser = players.find((p) => p !== r.final);
        if (loser !== undefined) {
          removed = loser;
          removedRef.current = new Set([...removedRef.current, loser]);
          engine.removeVoters([loser]);
        }
      }
    }
    const next: Record<number, DrawWinner[]> = {
      ...results,
      [qid]: writeDuelRound({
        winner: r.winner,
        correct: r.correct,
        ...(r.final !== undefined ? { final: r.final } : {}),
        ...(removed !== undefined ? { removed } : {}),
        bonus,
      }),
    };
    drawResultsRef.current = next;
    setDrawResults(next);
    debugLog(
      'game',
      `דו־קרב — סיבוב ${link.round + 1}: ${r.winner !== null ? nameOfRef.current(r.winner) : 'אף אחד'}` +
        (r.final !== undefined ? ` · ${r.final !== null ? `ניצח ${nameOfRef.current(r.final)}` : 'תיקו'}` : ''),
    );
  }, [engine, state.phase, state.currentSlideId, state.slideEntry, state.currentSlideIndex]);

  /**
   * פס הקבוצות בצד מסך השאלה (groupRail.ts) — מופיע מעצמו בכל משחק עם קבוצות.
   * בין סגירת ההצבעה לחשיפת התשובה המנוע כבר ניקד, ולכן הפס מקבל את הניקוד
   * מלפני הסגירה: אחרת הסדר והניקוד היו מגלים איזו קבוצה צדקה לפני שהמנחה חשף.
   */
  const railHold = state.phase === 'results' && !reveal.revealCorrect;
  const railScoresRef = useRef({ scores: state.scores, answerTimes: state.answerTimes });
  if (
    !railHold &&
    (railScoresRef.current.scores !== state.scores || railScoresRef.current.answerTimes !== state.answerTimes)
  ) {
    railScoresRef.current = { scores: state.scores, answerTimes: state.answerTimes };
  }
  const railScores = railScoresRef.current;
  const groupRail = useMemo(() => {
    if (groupRailHidden || stage !== 'playing') return null;
    return buildGroupRail({
      roster,
      categoryIndex: groupsCatIndex,
      slide: engine.getCurrentSlide(),
      phase: state.phase,
      revealCorrect: reveal.revealCorrect,
      // בזמן ההצבעה — ההצבעות החיות (votesBySlide מתעדכן רק בסגירה).
      votes: state.phase === 'voting' ? engine.getLiveVoters() : (state.votesBySlide[state.currentSlideId] ?? null),
      scores: railScores.scores,
      answerTimes: railScores.answerTimes,
      groupBonus,
      present: presentPlayers(connectedIds, state.scores, state.votesBySlide),
      gameType: engine.getGame().setting.gameType,
    });
    // state ולא שדות ממנו: ההצבעות החיות יושבות במנוע, ו-state מתחלף בכל עדכון שלהן.
  }, [groupRailHidden, stage, roster, groupsCatIndex, engine, state, reveal.revealCorrect, railScores, groupBonus, connectedIds]);
  /** האם יש למשחק פס קבוצות בכלל — למתג ההסתרה ולרמז המקש G. */
  const railAvailable = useMemo(
    () => groupRailAvailable(roster, setting.gameType),
    [roster, setting.gameType],
  );
  const railAvailableRef = useRef(railAvailable);
  railAvailableRef.current = railAvailable;
  /**
   * האם מסך המנצחים נפתח בדירוג קבוצות: במשחק קלאסי עם קבוצות (פס הקבוצות),
   * וב«סולמות וחבלים» עם מרוץ — שם הדירוג הוא «תוצאות מרוץ הקבוצות» לפי הלוח.
   */
  const isConquestGame = setting.gameType === 'conquest_team';
  const isBoardGame = setting.gameType === 'snakes_ladders_team' || isConquestGame;
  const finaleAvailable = railAvailable || (isBoardGame && boardRaceReady(roster));
  const finaleAvailableRef = useRef(finaleAvailable);
  finaleAvailableRef.current = finaleAvailable;

  // דירוג הקבוצות במעבר בין שלבים. במשחק עם קבוצות מסך המנצחים נפתח בו (משוב
  // לקוח, «מי בראש», 7.9: הקבוצות לפני המנצחים האישיים), ורווח עובר ממנו לפודיום
  // האישי; חזרה ממסך הניקוד (2) נוחתת ישר בפודיום. בכל מעבר אחר הוא נסגר: שכבה
  // שנפתחה בזמן המשחק לא עולה מעל מסך המנצחים, ושכבה שנפתחה בסיום לא נשארת
  // פתוחה כשחוזרים ממנו למשחק (W). נקבע כבר ברינדור ולא ב-effect, כדי שאף פריים
  // (וגם לא הקריין או מסך הצפייה) לא יראה את המסך החדש עם השכבה הלא נכונה.
  const [groupsStage, setGroupsStage] = useState(stage);
  if (groupsStage !== stage) {
    setGroupsStage(stage);
    setGroupsOverlay(stage === 'winners' && groupsStage !== 'scoreboard' && finaleAvailable);
  }

  // פענוח-מקדים של השקופית הבאה: כשמציגים שקופית, מפענחים כבר את המדיה של הבאה
  // (תמונת שאלה / תמונות תשובה / רקע) כדי שהמעבר אליה יהיה מיידי. הסרטון-רקע
  // המשותף כבר פוענח פעם אחת (במסך ההגדרות) ולכן מדולג כאן.
  useEffect(() => {
    const questions = engine.getGame().questions;
    const idx = questions.findIndex((q) => q.id === slide.id);
    const next = idx >= 0 ? questions[idx + 1] : undefined;
    if (next) decodeSlideMedia(next, setting.triviaMedia.src);
  }, [engine, slide.id, setting.triviaMedia.src]);

  const stageRef = useRef<HostStage>('opening');
  stageRef.current = stage;
  const revealRef = useRef<RevealState>(reveal);
  revealRef.current = reveal;

  /**
   * «כל מי שענה נכון» של השקופית הנוכחית, המהיר ראשון (ריק כשההגדרה כבויה או
   * כשההצבעה עוד לא נסגרה). ראו correctList.ts.
   */
  const correctList = useMemo<string[]>(() => {
    const s = engine.getGame().questions[state.currentSlideIndex];
    if (s === undefined || state.phase !== 'results') return [];
    if (!correctListApplies(engine.getGame().setting, s)) return [];
    const correctIds = new Set(s.question.answers.filter((a) => a.correct).map((a) => a.id));
    return correctListOrder(
      voteOrderRef.current.ids,
      state.votesBySlide[state.currentSlideId] ?? {},
      correctIds,
      removedRef.current,
    );
    // voteOrderRef מתמלא לפני הסגירה (flushVotes רץ לפני ADVANCE), ולכן כשהשלב
    // הופך ל-results הוא כבר שלם.
  }, [engine, state]);
  const correctListRef = useRef(correctList);
  correctListRef.current = correctList;
  /** האם הצעד הבא ברווח הוא «כל מי שענה נכון» (התשובה כבר נחשפה, ועוד לא הוצג). */
  const correctPendingRef = useRef<() => boolean>(() => false);
  correctPendingRef.current = () => {
    const now = engine.getState();
    return (
      now.phase === 'results' &&
      revealRef.current.revealCorrect &&
      correctShownForRef.current !== now.currentSlideId &&
      correctListRef.current.length > 0
    );
  };
  /**
   * «תוצאת הדאבל» של השקופית הנוכחית: null כשאינה שאלת דאבל, כשההצבעה עוד לא
   * נסגרה, או כשאיש עוד לא שיחק. ראו villaDouble.ts.
   */
  const doubleViewNow = useMemo<DoubleView | null>(() => {
    if (state.phase !== 'results') return null;
    return doubleView(engine.getGame(), state.currentSlideIndex, state.votesBySlide, removedRef.current);
  }, [engine, state]);
  const doubleViewRef = useRef(doubleViewNow);
  doubleViewRef.current = doubleViewNow;
  /** האם הצעד הבא ברווח הוא «תוצאת הדאבל» (התשובה כבר נחשפה, ועוד לא הוצגה). */
  const doublePendingRef = useRef<() => boolean>(() => false);
  doublePendingRef.current = () => {
    const now = engine.getState();
    return (
      now.phase === 'results' &&
      revealRef.current.revealCorrect &&
      doubleShownForRef.current !== now.currentSlideId &&
      doubleViewRef.current !== null
    );
  };
  /** תצוגה מקדימה של מסך המנצחים (מקש W): השלב לחזור אליו, או null אם לא פעיל. */
  const winnersPreviewRef = useRef<HostStage | null>(null);
  /**
   * דגל שמורה ל-effect איפוס-השקופית לחשוף אותה במלואה (שאלה + כל התשובות,
   * בלי צליל) במקום לאפס: חזרה להצבעה (reenterAtAnswers).
   */
  const fastRevealRef = useRef(false);

  // -------------------------------------------------------------------------
  // גיבוי ותוצאות מול Supabase (מסמך האינטגרציה). פעיל במשחק אונליין מורשה
  // שאינו דמו; ניתן לעקוף כתובת לבדיקות דרך ‎?backupUrl=‎.
  // -------------------------------------------------------------------------
  const backupUrlOverride = useMemo(() => {
    const value = new URLSearchParams(window.location.search).get('backupUrl');
    return value !== null && value.trim() !== '' ? value.trim() : null;
  }, []);
  // אופציית שחקני הדמה זמינה עם ‎?demo=1‎, וגם באופליין (אין סוקט — הדמה הכרחי).
  const allowDemo = useMemo(() => {
    if (offline) return true;
    const value = new URLSearchParams(window.location.search).get('demo');
    return value !== null && ['', '1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
  }, [offline]);
  const backupCfg = useMemo<BackupConfig | null>(
    () =>
      resolveBackupConfig({
        offline,
        gameId: game.id,
        hasRoom,
        crowdEnabled: syntheticCrowd,
        backupUrlOverride,
      }),
    [offline, backupUrlOverride, hasRoom, syntheticCrowd, game.id],
  );
  // גיבוי אופליין לדיסק (EXE): כשאין גיבוי אונליין (backupCfg) אבל רצים ב-EXE
  // אופליין — שומרים את מצב המשחק לדיסק המקומי. כך גם באופליין שום נתון לא אובד.
  const diskBackup = offline && canDiskBackup();

  /** גיבוי חי שנמצא בטעינה — מציג חלונית "להמשיך מאותה נקודה?". */
  const [resumePrompt, setResumePrompt] = useState<BackupData | null>(null);
  /** בדיקת הגיבוי בטעינה עדיין רצה — מציג חיווי "בודק אם יש משחק שמור…". */
  const [backupChecking, setBackupChecking] = useState(false);
  /**
   * חלון פתיחה שמחכה לתשובה: «נמצא משחק פעיל» או אזהרת הרישיון. כל עוד הוא
   * על המסך המשחק לא מקבל פקודות — לא מהמקלדת, לא משלט המנחה ולא ממסך
   * המנחה. בלי זה רווח התחיל את המשחק מאחוריו (מוזיקת הפתיחה נעצרה וצליל
   * השאלה הראשונה התנגן), ו«המשך מהנקודה» החזיר אותו אחר כך.
   */
  /**
   * חלון הפתיחה של הפעלה עם שאלות דאבל: הן מופיעות פעם אחת, ולכן המפעיל בוחר
   * אם זו ההפעלה האמיתית או ניסיון בלעדיהן. אחרי בדיקת הגיבוי, כדי שלא יעלה יחד
   * עם «נמצא משחק פעיל» (המשך של הפעלה לא שואל: היא כבר החליטה).
   */
  const villaPrompt =
    stage === 'opening' && villaPlay && villaChoice === 'ask' && !backupChecking && resumePrompt === null;
  const startupModal = resumePrompt !== null || (showLicenseWarning && !licenseAck) || villaPrompt || boardSetupPrompt;
  /** בקובץ יש שאלות דאבל וההפעלה הזאת בלעדיהן: למה (שורה למפעיל במסך הפתיחה). */
  const villaOffReason: 'declined' | 'demo' | 'used' | null =
    !villaPlay && hasVillaSlides(game)
      ? villaChoice === 'skip'
        ? 'declined'
        : crowdEnabled
          ? 'demo'
          : 'used'
      : null;
  const startupModalRef = useRef(startupModal);
  startupModalRef.current = startupModal;
  const startedAtRef = useRef<number>(Date.now());
  const saveTimerRef = useRef<number | null>(null);
  const gameEndedRef = useRef(false);
  const reportDownloadedRef = useRef(false);

  /** בונה ושומר את מצב המשחק הנוכחי לגיבוי (זורק כדי שהקורא יידע אם הצליח). */
  const saveBackupNow = useCallback(async () => {
    if (backupCfg === null && !diskBackup) return;
    const payload = buildBackupPayload(
      engine.getGame(),
      engine.getState(),
      rosterRef.current,
      nameOf,
      startedAtRef.current,
      [...removedRef.current], // הסרות משתתפים שורדות קריסה/רענון
      groupBonusRef.current, // ובונוסים ידניים לקבוצות
      engine.getRemovedScores(), // והניקוד של מי שהוסר, להחזרה
      drawBackupMeta(drawResultsRef.current), // והזוכים בשקופיות «הגרלה»
    );
    if (backupCfg !== null) await saveBackup(backupCfg, engine.getGame().id, payload);
    else await saveDiskBackup(diskBackupKey(engine.getGame()), payload, false); // אופליין → דיסק
    debugLog('game', 'גיבוי נשמר', { phase: payload.meta.phase, currentQueId: payload.meta.currentQueId });
  }, [backupCfg, diskBackup, engine, nameOf]);
  const saveBackupNowRef = useRef(saveBackupNow);
  saveBackupNowRef.current = saveBackupNow;

  // מפתחות גיבוי הדיסק — מחרוזת יציבה (id+שם), נגזרת מחוץ לאפקט כדי שהבדיקה לא
  // תרוץ מחדש על כל רענון-תוכן של אותו משחק (זהות האובייקט משתנה, המפתח לא).
  const diskKeys = diskBackupKeys(game).join('\u0000');

  // טעינה: בדיקת גיבוי חי קיים למשחק (התאוששות מקריסה/רענון). getBackup מנצל
  // prefetch שכבר רץ במסך ההגדרות — כך שהתוצאה זמינה מיד עם הכניסה למשחק.
  useEffect(() => {
    if (backupCfg === null && !diskBackup) return;
    let cancelled = false;
    setBackupChecking(true);
    const check = backupCfg !== null ? getBackup(backupCfg, game.id) : loadDiskBackupAny(diskKeys.split('\u0000'));
    void check
      .then((data) => {
        if (cancelled || data === null) return;
        // משחק שכבר הסתיים (game-over) — לא מציעים המשך; מתחילים חדש.
        if (data.completed) return;
        const hasProgress = Object.keys(data.users).length > 0 || data.meta.currentQueId !== null;
        if (hasProgress) setResumePrompt(data);
      })
      .finally(() => {
        if (!cancelled) setBackupChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [backupCfg, diskBackup, game.id, diskKeys]);

  /** שחזור מגיבוי: הניקוד והמיקום למנוע, ומרשם מגיבוי אם אין מקומי. */
  const resumeFromBackup = useCallback(
    (saved: BackupData) => {
      try {
        // שאלות הדאבל: ההפעלה ממשיכה איתן רק אם היא זו שהקובץ נשלח אליה (villaResume).
        // הפעלה ששיחקה אותן וממשיכה מקובץ בלעדיהן יורדת מהן גם בגיבוי, כדי שהמיקום
        // וההצבעות יישבו על השקופיות הנכונות.
        const villa = villaResume(latestGameRef.current, saved.meta);
        const data = villa.drop ? backupWithoutVillas(saved) : saved;
        setVillaPlay(villa.play);
        if (villa.play) setVillaChoice('play');
        if (villa.drop) debugLog('game', 'ההפעלה ממשיכה בלי שאלות הדאבל ששיחקה (הקובץ כבר בלעדיהן)');
        engine.restore(backupToSnapshot(engine.getGame(), data));
        startedAtRef.current = data.meta.startedAt || Date.now();
        // שחזור המשתתפים שהוסרו (שקופית players) — שההסרה תמשיך להיאכף
        removedRef.current = new Set(data.meta.removedIds ?? []);
        // והניקוד שהיה להם, כדי ש«החזרת כל המשתתפים» תחזיר אותם איתו גם אחרי קריסה
        engine.setRemovedScores([...removedRef.current], data.meta.removedScores ?? {});
        setGroupBonus({ ...(data.meta.groupBonus ?? {}) }); // בונוסים קבוצתיים ידניים
        resetDrawsRef.current(readDrawBackup(data.meta.drawWinners)); // הזוכים בשקופיות «הגרלה»
        // מסנכרנים את מונה טבלת המובילים למצב המשוחזר, כדי שלא תקפוץ מיד בשחזור.
        autoLeadersShownAtRef.current = completedQuestionCount(engine.getGame(), engine.getState().slidesCompleted);
        if (rosterRef.current.categories.length === 0 && rosterRef.current.players.length === 0) {
          const restored = rosterFromBackup(data);
          if (restored.players.length > 0 || restored.categories.length > 0) updateRoster(restored);
        }
        // שחזור אל תוך הצבעה/תוצאות — כל התשובות כבר נחשפו לפני הקריסה, לכן
        // מציגים אותן מיד. (כשמזהה השקופית לא השתנה, effect האיפוס לא ירוץ —
        // ולכן קובעים כאן במפורש; כשהוא כן רץ, הוא מחשב את אותו הערך בעצמו.)
        const rs = engine.getState();
        const rSlide = engine.getCurrentSlide();
        if (isVotableSlide(rSlide) && rs.activeMedia === null && (rs.phase === 'voting' || rs.phase === 'results')) {
          setReveal({ questionShown: true, answersShown: rSlide.question.answers.length, revealCorrect: false });
        }
        setStage(data.meta.phase === 'ended' ? 'winners' : 'playing');
        // מרוץ הקבוצות: מצב הלוח נגזר מההצבעות, ולכן משחזרים אותו בהרצה חוזרת
        // של הסבבים שהושלמו — כך משחק שנקטע חוזר בדיוק לאותו מיקום על הלוח.
        if (engine.getGame().setting.gameType === 'conquest_team') {
          const catId = boardCategoryId(rosterRef.current);
          if (catId !== null) {
            const g = engine.getGame();
            const st2 = engine.getState();
            setConquest(
              rebuildConquest(g.questions, st2.votesBySlide, new Set(st2.slidesCompleted), {
                roster: rosterRef.current,
                categoryId: catId,
                settings: g.setting.gameTypeSettings.conquest,
              }),
            );
          }
        }
        if (engine.getGame().setting.gameType === 'snakes_ladders_team') {
          const catId = boardCategoryId(rosterRef.current);
          if (catId !== null) {
            const g = engine.getGame();
            const st2 = engine.getState();
            setBoard(
              rebuildBoard(g.questions, st2.votesBySlide, new Set(st2.slidesCompleted), {
                roster: rosterRef.current,
                categoryId: catId,
                progression: g.setting.gameTypeSettings.snakesLadders.progression,
              }),
            );
            // השקופית הנוכחית **אינה** ב-slidesCompleted (כך נשמר הגיבוי), ולכן
            // הסבב שלה לא הורץ בשחזור — הוא ירוץ חי כשהמנחה יחשוף שוב את
            // התשובה. לכן לא מסמנים אותה כ"חושבה", אחרת הסבב שלה היה נבלע.
          }
        }
        debugLog('game', 'שוחזר מגיבוי', { phase: data.meta.phase, currentQueId: data.meta.currentQueId });
      } catch (err) {
        debugLog('game', `שחזור מגיבוי נכשל (${String(err)})`);
      }
      setResumePrompt(null);
    },
    [engine, updateRoster, setVillaPlay, setVillaChoice],
  );

  // שמירה אוטומטית מדורגת (debounce ~1.5s) בשינויים משמעותיים במצב המשחק
  useEffect(() => {
    if ((backupCfg === null && !diskBackup) || resumePrompt !== null) return;
    // אחרי game-over הגיבוי ננעל — שמירה נוספת (completed:false) הייתה "פותחת"
    // אותו מחדש בשרת וגורמת להצעת המשך במשחק שכבר הסתיים. לכן לא שומרים יותר.
    if (gameEndedRef.current) return;
    if (stage !== 'playing' && stage !== 'winners' && stage !== 'scoreboard') return;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void saveBackupNowRef.current().catch((err) => debugLog('game', `שמירת גיבוי נכשלה (${String(err)})`));
    }, 1500);
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    };
  }, [backupCfg, diskBackup, resumePrompt, stage, state.scores, state.phase, state.currentSlideId, state.votesBySlide, state.slidesCompleted, drawResults]);

  // שאלות הדאבל מופיעות פעם אחת: ברגע ששאלת דאבל על המסך (כמו `display` בגיבוי,
  // שלפיו השרת מסמן אותן), החלון זוכר את ההפעלה, וכל הפעלה אחריה בו בלעדיהן.
  useEffect(() => {
    if (!villaPlayRef.current || villaReachedRunRef.current === startedAtRef.current) return;
    if (villaReachedIn(engine.getGame(), state)) {
      villaReachedRunRef.current = startedAtRef.current;
      debugLog('game', 'שאלת דאבל הופיעה: מכאן כל הפעלה חדשה בחלון הזה בלי שאלות הדאבל');
    }
  }, [engine, state]);

  // לפני שההפעלה מתחילה, ההחלטה על שאלות הדאבל הולכת אחרי שחקני הדמה (בלי דאבל איתם).
  useEffect(() => {
    if (stage !== 'opening') return;
    const latest = latestGameRef.current;
    setVillaPlay(
      villaNewRunPlays(latest, {
        run: villaRunOf(latest),
        crowd: crowdEnabled,
        reachedHere: villaReachedRunRef.current !== null,
        declined: villaChoiceRef.current === 'skip',
      }),
    );
  }, [crowdEnabled, stage, setVillaPlay]);

  // סיום משחק: הגענו למסך המנצחים באמת (לא תצוגה מקדימה של W) → שמירה אחרונה
  // ואז נעילת הגיבוי והעברתו לתוצאות.
  useEffect(() => {
    if ((backupCfg === null && !diskBackup) || stage !== 'winners' || winnersPreviewRef.current !== null)
      return;
    if (gameEndedRef.current) return;
    gameEndedRef.current = true;
    void (async () => {
      try {
        if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
        await saveBackupNowRef.current(); // מוודאים שהניקוד הסופי נשמר לפני game-over
        if (backupCfg !== null) {
          await endGame(backupCfg, game.id);
        } else {
          // אופליין — נועלים את גיבוי הדיסק (completed) כדי שלא יוצע המשך אחרי סיום.
          const payload = buildBackupPayload(
            engine.getGame(),
            engine.getState(),
            rosterRef.current,
            nameOf,
            startedAtRef.current,
            [...removedRef.current],
            groupBonusRef.current,
            engine.getRemovedScores(),
            drawBackupMeta(drawResultsRef.current),
          );
          await saveDiskBackup(diskBackupKey(engine.getGame()), payload, true);
          // והתוצאות למערכת, כדי שיופיעו ב«האירועים שלי» כמו משחק טלפונים: לתור
          // בדיסק, ומשם כשיש רשת (electron/resultUpload.cjs). לא בהרצת דמה, ולא
          // במשחק שנבנה במחשב (אין לו מזהה במערכת — התור דוחה אותו). המזהה של
          // ההפעלה הוא זמן ההתחלה, ולכן המשך מגיבוי שהגיע שוב לסוף אינו כפילות.
          if (!syntheticCrowd) {
            void desktopQueueResult({
              gameId: engine.getGame().id,
              runId: `exe-${startedAtRef.current}`,
              startedAt: startedAtRef.current,
              endedAt: Date.now(),
              gameState: { users: payload.users, questions: payload.questions, groups: payload.groups, meta: payload.meta },
            }).then((queued) => {
              if (queued) debugLog('game', 'התוצאות נכנסו לתור השליחה למערכת');
            });
          }
        }
        debugLog('game', 'המשחק הסתיים — הגיבוי ננעל והועבר לתוצאות');
      } catch (err) {
        debugLog('game', `סיום משחק (game-over) נכשל (${String(err)})`);
      }
    })();
  }, [backupCfg, diskBackup, syntheticCrowd, stage, game.id, engine, nameOf]);

  // סוף משחק → קובץ אקסל סיכום (משתתפים/שאלות/קבוצות). פעם אחת בלבד, ורק במסך
  // המנצחים האמיתי (לא תצוגה מקדימה של W). אופליין (EXE): שמירה לדיסק בתיקיית
  // התוצאות. אונליין: הורדה בדפדפן רק כשהתוצאות לא נשמרות בשרת (דמו). משחק
  // שנשמר בשרת (backupCfg) כבר לא מוריד מעצמו: ההורדה קפצה בחלון המשחק, כלומר
  // מול הקהל במקרן, והקובץ נושא את מספרי הטלפון של המשתתפים (משוב לקוח,
  // 2026-10-11). התוצאות נמצאות בבונה («האירועים שלי»), ובמשחק מורידים אותן
  // ביד: ממסך המנחה, שנשאר על מסך המחשב, או מתפריט המפעיל.
  // הנתונים = מצב הסיום, שהוא גם הגיבוי האחרון.
  const canReportToDisk = offline && canSaveReport();
  /** אונליין: «הורדת קובץ התוצאות» בתפריט המפעיל (אופליין בדפדפן — אין לאן). */
  const canDownloadReport = !offline;
  useEffect(() => {
    if (stage !== 'winners' || winnersPreviewRef.current !== null) return;
    if (!canReportToDisk && offline) return; // אופליין בדפדפן (לא EXE) — אין לאן
    if (!canReportToDisk && backupCfg !== null) return; // נשמר בשרת — בלי הורדה מול הקהל
    if (reportDownloadedRef.current) return;
    reportDownloadedRef.current = true;
    const g = engine.getGame();
    if (canReportToDisk) {
      void buildGameReportBytes(g, engine.getState(), rosterRef.current, nameOf, groupBonusRef.current)
        .then((bytes) => desktopSaveReport(reportFilename(g, new Date(startedAtRef.current)), bytes))
        .then((saved) => {
          if (saved !== null) debugLog('game', `קובץ תוצאות נשמר: ${saved}`);
        })
        .catch((err) => debugLog('game', `שמירת קובץ תוצאות נכשלה (${String(err)})`));
    } else {
      void downloadGameReport(g, engine.getState(), rosterRef.current, nameOf, groupBonusRef.current, startedAtRef.current).catch((err) =>
        debugLog('game', `יצירת קובץ סיכום נכשלה (${String(err)})`),
      );
    }
  }, [canReportToDisk, offline, backupCfg, stage, engine, nameOf]);

  /** הורדת קובץ התוצאות כמו שהוא עכשיו — מתפריט המפעיל (אונליין). */
  const downloadReportNow = useCallback(() => {
    void downloadGameReport(engine.getGame(), engine.getState(), rosterRef.current, nameOf, groupBonusRef.current, startedAtRef.current).catch(
      (err) => debugLog('game', `יצירת קובץ סיכום נכשלה (${String(err)})`),
    );
  }, [engine, nameOf]);

  /**
   * שמירת קובץ התוצאות *עכשיו* — דורסת את הקובץ הקודם של אותו משחק. משמשת גם
   * את השמירה האוטומטית אחרי כל שאלה וגם את הכפתור בתפריט המפעיל.
   * `busy` מונע בנייה כפולה במקביל אם שאלה נסגרת בזמן שהקודמת עוד נכתבת.
   */
  const liveReportBusyRef = useRef(false);
  const [reportSavedAt, setReportSavedAt] = useState<number | null>(null);
  const saveReportNow = useCallback(async (): Promise<boolean> => {
    if (!canReportToDisk || liveReportBusyRef.current) return false;
    liveReportBusyRef.current = true;
    try {
      const g = engine.getGame();
      const bytes = await buildGameReportBytes(g, engine.getState(), rosterRef.current, nameOf, groupBonusRef.current);
      const saved = await desktopSaveReport(reportFilename(g, new Date(startedAtRef.current)), bytes);
      if (saved !== null) {
        setReportSavedAt(Date.now());
        return true;
      }
      // כשל נפוץ: הקובץ פתוח כרגע באקסל ו-Windows נועל אותו לכתיבה.
      debugLog('game', 'שמירת קובץ תוצאות נכשלה (ייתכן שהקובץ פתוח באקסל)');
      return false;
    } catch (err) {
      debugLog('game', `שמירת קובץ תוצאות נכשלה (${String(err)})`);
      return false;
    } finally {
      liveReportBusyRef.current = false;
    }
  }, [canReportToDisk, engine, nameOf]);

  // אקסל חי (EXE): אחרי כל שאלה שנסגרה, הקובץ נכתב מחדש ודורס את הקודם — כך
  // יש תמיד תמונת מצב מעודכנת בדיסק, גם אם המשחק נקטע לפני מסך המנצחים.
  // נמדד: ~8ms ל-30 שאלות × 100 משתתפים, ~60ms בקצה העליון (500 משתתפים).
  // רץ בשלב התוצאות — רגע שקט שבו אין אנימציית מעבר — ולא בזמן ההצבעה.
  useEffect(() => {
    if (!canReportToDisk || stage !== 'playing' || state.phase !== 'results') return;
    void saveReportNow();
  }, [canReportToDisk, stage, state.phase, state.currentSlideId, saveReportNow]);

  // שקופית "פונקציה" (type: "function") — כשמגיעים אליה, שולחים את כל נתוני
  // המשחק ל-webhook שהוגדר בעורך (function.api). פעם אחת בכל כניסה לשקופית.
  useEffect(() => {
    if (stage !== 'playing') return;
    const s = engine.getCurrentSlide();
    if (s.type !== 'function') {
      setFunctionStatus('idle');
      return;
    }
    const action = s.function?.action ?? 'api';
    // פעולת "מסך" מטופלת ברינדור (SlideView מציג מנצחים/מובילים) — בלי side effect.
    // וכך גם «הגרלה»: הרווח מגריל (drawNext), והמסך הוא DrawScreen.
    if (action === 'screen' || action === 'draw' || action === 'duel') {
      setFunctionStatus('idle');
      return;
    }
    // פעולת "ניקוד" — כרגע איפוס ניקוד כל המשתתפים.
    if (action === 'score') {
      const op = s.function?.score?.operation ?? 'reset_all';
      if (op === 'reset_all') {
        engine.resetScores();
        // "איפוס הניקוד של כל המשתתפים" כולל את הבונוסים הקבוצתיים — אחרת
        // הקבוצות היו נשארות עם יתרון משקופיות שכבר אופסו.
        setGroupBonus({});
        setFunctionStatus('sent');
        setFunctionDetail('');
        setFunctionDetailSlide(s.id);
        debugLog('game', 'שקופית פונקציה — איפוס ניקוד כל המשתתפים');
      } else {
        setFunctionStatus('error');
        setFunctionDetail('');
        setFunctionDetailSlide(s.id);
        debugLog('game', `שקופית פונקציה — פעולת ניקוד לא מוכרת (${String(op)})`);
      }
      return;
    }

    // פעולת "players" — הסרת/השארת משתתפים כך שלא יוכלו להשתתף יותר.
    if (action === 'players') {
      const cfg = s.function?.players;
      if (!cfg) {
        setFunctionStatus('error');
        setFunctionDetail('');
        setFunctionDetailSlide(s.id);
        return;
      }
      const scores = engine.getState().scores;
      const roster = rosterRef.current;
      // המשתתפים הפעילים: מי שהתחבר/הצביע; בבחירת קבוצות גם משויכי המרשם (כך
      // ש חברי קבוצה שהוגדרו בקובץ המשחק ייחסמו גם אם עדיין לא הצביעו).
      const pool = new Set<string>([...connectedIdsRef.current, ...Object.keys(scores)]);
      if (cfg.selection === 'groups') for (const id of Object.keys(roster.memberships)) pool.add(id);
      for (const id of removedRef.current) pool.delete(id);
      const toRemove = selectPlayersToRemove([...pool], scores, cfg, {
        groupNamesOf: (id) => playerGroupNames(roster, id),
      });
      for (const id of toRemove) removedRef.current.add(id);
      const removedCount = engine.removeVoters(toRemove);
      const removedSet = new Set(toRemove);
      setConnectedIds((prev) => prev.filter((id) => !removedSet.has(id)));
      setLobbyIds((prev) => prev.filter((id) => !removedSet.has(id)));
      setAnswerers((prev) => prev.filter((id) => !removedSet.has(id)));
      setCorrectAnswerers((prev) => prev.filter((id) => !removedSet.has(id)));
      setFunctionStatus('sent');
      setFunctionDetail(`${removedCount} שחקנים הוסרו מהמשחק`);
      setFunctionDetailSlide(s.id);
      debugLog('game', `שקופית פונקציה — עדכון משתתפים (${cfg.mode}/${cfg.selection}) · הוסרו ${removedCount}`);
      return;
    }
    // פעולת "restore_players" — כל מי שהוסר חוזר, עם הניקוד שהיה לו (engine.restoreVoters).
    if (action === 'restore_players') {
      const ids = [...removedRef.current];
      removedRef.current = new Set();
      engine.restoreVoters(ids);
      setFunctionStatus('sent');
      setFunctionDetail(ids.length > 0 ? `${ids.length} שחקנים חזרו למשחק` : 'אין שחקנים שהוסרו');
      setFunctionDetailSlide(s.id);
      debugLog('game', `שקופית פונקציה — החזרת משתתפים · חזרו ${ids.length}`);
      return;
    }
    // פעולת "api" — שליחת נתוני המשחק ל-webhook.
    const api = s.function?.api;
    if (!api || api.url.trim() === '') {
      debugLog('game', 'שקופית פונקציה בלי כתובת API — מדלגים על השליחה');
      setFunctionStatus('error');
      return;
    }
    let cancelled = false;
    setFunctionStatus('sending');
    const payload = buildFunctionPayload(engine.getGame(), engine.getState(), rosterRef.current, nameOfRef.current);
    debugLog('game', `שקופית פונקציה — שולח נתונים ל-API (${api.method} · ${payload.participantCount} משתתפים)`, {
      url: api.url,
    });
    sendFunctionApi(api, payload)
      .then(() => {
        if (cancelled) return;
        setFunctionStatus('sent');
        debugLog('game', 'שקופית פונקציה — הנתונים נשלחו בהצלחה');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setFunctionStatus('error');
        debugLog('game', `שקופית פונקציה — השליחה נכשלה (${String(err)})`);
      });
    return () => {
      cancelled = true;
    };
  }, [stage, state.currentSlideId, engine]);

  // איפוס שלבי חשיפה + מסילת המצטרפים + זיהוי הקשת שלט המנחה, בכל כניסה
  // לשקופית — גם כניסה חוזרת לאותה שקופית (slideEntry), למשל חזרה בשאלה
  // הראשונה או בחירה בשקופית הנוכחית: היא מתחילה נקייה, עם צליל השאלה ובלי
  // התשובה הנכונה מסומנת. דילוג במקש N נכנס כך גם הוא. בחזרה להצבעה
  // (reenterAtAnswers) חושפים את השקופית במלואה במקום לאפס.
  useEffect(() => {
    const s = engine.getCurrentSlide();
    if (fastRevealRef.current) {
      fastRevealRef.current = false;
      setReveal(
        isVotableSlide(s)
          ? { questionShown: true, answersShown: s.question.answers.length, revealCorrect: false }
          : NO_REVEAL,
      );
    } else if (isVotableSlide(s) && engine.getState().activeMedia !== 'open') {
      const phase = engine.getState().phase;
      if (phase === 'voting' || phase === 'results') {
        // כניסה לשקופית שכבר באמצע הצבעה/תוצאות (שחזור מגיבוי) — התשובות כבר
        // נחשפו לפני הקריסה, לכן מציגים את כולן (ובלי סאונד הצגת-שאלה).
        setReveal({ questionShown: true, answersShown: s.question.answers.length, revealCorrect: false });
      } else {
        // הצגת השאלה מיד עם הכניסה לשקופית הצבעה — בלי "מסך רקע ריק" ולחיצה ראשונה.
        // (אם מתנגנת מדיית פתיחה חוסמת, השאלה מוצגת אחרי סיומה כרגיל.)
        setReveal({ questionShown: true, answersShown: 0, revealCorrect: false });
        // מאחורי מסך הפתיחה או טבלת המובילים הצליל היה נבלע — הוא מתנגן כשהכיסוי
        // יורד (ראו questionSound.ts).
        if (!questionSoundCovered(stageRef.current, leadersOverlayRef.current)) {
          audio.play('showQuestion', soundsRef.current.showQuestionMediaSound.src);
        }
      }
    } else {
      setReveal(NO_REVEAL);
    }
    // באותה מנת עדכון — כך ש-`reveal` ו-`revealSlide` תמיד מתארים יחד את אותה
    // שקופית, וצרכן שרץ בקומיט הקודם (עם מזהה חדש וחשיפה ישנה) יזהה ויחכה.
    setRevealSlide(state.currentSlideId);
    setRevealEntry(state.slideEntry);
    setAnswerers([]);
    setCorrectAnswerers([]);
    lastHostAnswerRef.current = null;
    setBetOverlay(false);
    setCorrectOverlay(false);
    setDoubleOverlay(false);
    voteOrderRef.current = { ids: [], seen: new Set() };
    voterAliasRef.current = {};
  }, [state.currentSlideId, state.slideEntry, engine, audio]);

  // תוצאות ההימור מוצגות פעם אחת לכל סגירה: יציאה משלב התוצאות (חזרה להצבעה,
  // שקופית אחרת) מאפסת את הזיכרון, כך שהכרעה מחדש תוצג שוב.
  useEffect(() => {
    if (state.phase !== 'results') {
      betShownForRef.current = null;
      correctShownForRef.current = null;
      doubleShownForRef.current = null;
      setCorrectOverlay(false);
      setDoubleOverlay(false);
    }
  }, [state.phase, state.currentSlideId]);

  // דיבוג: רישום מעברי שלב/שקופית/מדיה
  useEffect(() => {
    const total = engine.getGame().questions.length;
    const s = engine.getCurrentSlide();
    debugLog('phase', `${state.phase} · שקופית ${state.currentSlideIndex + 1}/${total}`, {
      slideId: state.currentSlideId,
      type: s.type,
      activeMedia: state.activeMedia,
    });
  }, [state.phase, state.currentSlideId, state.activeMedia, state.currentSlideIndex, engine]);

  // כל טעינת המדיה המוקדמת (שקופיות + סאונדים + מסכי זוכים) מטופלת מרוכז ב-
  // useMediaPreload ברמת ה-App, שטוען את הכול לפי סדר השקופיות כבר מההגדרות.

  // רענון תוכן חם ("פוש"): כשמגיע אובייקט game חדש — מחליפים את התוכן במנוע
  // בלי remount, כדי לשמר ניקוד/מיקום. שלבי החשיפה של השקופית הנוכחית נשמרים;
  // אם השקופית הנוכחית נמחקה, currentSlideId משתנה וה-effect שלמעלה מאפס אותם.
  const gameRef = useRef(game);
  useEffect(() => {
    if (gameRef.current === game) return; // אותו אובייקט — הטעינה הראשונית, לא רענון
    gameRef.current = game;
    if (stageRef.current === 'opening') {
      // לפני שההפעלה התחילה: ההחלטה על שאלות הדאבל לפי הקובץ החדש, כמו בפתיחה
      const play = villaNewRunPlays(game, {
        run: villaRunOf(game),
        crowd: crowdRef.current,
        reachedHere: villaReachedRunRef.current !== null,
        declined: villaChoiceRef.current === 'skip',
      });
      villaPlayRef.current = play;
      setVillaPlayState(play);
      engine.updateGame(play ? game : stripVillaSlides(game));
    } else if (!villaPlayRef.current) {
      engine.updateGame(stripVillaSlides(game));
    } else {
      // הפעלה שמשחקת שאלות דאבל נשארת עם שלה: קובץ שמוריד אותן, מזיז אותן או
      // קושר אותן להפעלה אחרת היה מזיז את השקופיות מתחת למשחק. התוכן נשאר כמו
      // שהוא עד סוף ההפעלה, והשמות והקבוצות מתעדכנים כרגיל.
      const run = villaRunOf(game);
      const same = villaSlideIds(engine.getGame()).join(',') === villaSlideIds(game).join(',');
      if (same && (run === null || run === startedAtRef.current)) engine.updateGame(game);
      else debugLog('game', 'רענון הקובץ לא הוחל: הוא משנה את שאלות הדאבל של ההפעלה שרצה');
    }
    // שמות/קבוצות מעודכנים מהקובץ כבר מוזגו למרשם השמור (App, לפני setGame) —
    // טוענים מחדש כדי שהלשונית/הדירוג הקבוצתי יראו אותם מיד. עריכות ידניות של
    // המפעיל נשמרות: כל שינוי מרשם נכתב ל-localStorage, והמיזוג הוא upsert.
    setRoster(loadRoster(game.id));
  }, [game, engine]);

  // -------------------------------------------------------------------------
  // טיימר ההצבעה — כולל עצירה והוספת/החסרת זמן (פקודות מנחה 4/5/6)
  // -------------------------------------------------------------------------

  const deadlineRef = useRef(0);
  /** לא-null = הטיימר עצור, והערך הוא הזמן שנותר (ms). */
  const pausedRemainingMsRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const pauseStartedAtRef = useRef(0);
  /** משך העצירות המצטבר בחלון הנוכחי — להקפאת הקהל הסינתטי. */
  const pausedAccumMsRef = useRef(0);
  /** true = הטיימר קופא כרגע בגלל שכבה חוסמת (ולא עצירה ידנית) — לְהַפְשָׁרָה בסגירה. */
  const overlayFrozeRef = useRef(false);
  /** האם שכבה חוסמת פתוחה (overlayActive) — לקוד שרץ מחוץ לרינדור. */
  const overlayActiveRef = useRef(false);
  /** ‎Date.now()‎ של פתיחת חלון ההצבעה הנוכחי (0 = אין חלון פתוח). */
  const votingOpenedAtRef = useRef(0);
  const lastHostAnswerRef = useRef<number | null>(null);

  /**
   * תצוגה מקדימה של מסך המנצחים (W) פתוחה. בזמן הצבעה היא שכבה חוסמת כמו
   * טבלת המובילים: חלון ההצבעה נשאר פתוח והטיימר קופא, וכשחוזרים (W או 2) הוא
   * ממשיך מאותה נקודה. בלי זה הטיימר התאפס לזמן המלא, וחלון ההצבעה נפתח מחדש
   * בלי ההצבעות שכבר נשלחו. (ה-ref נכתב תמיד יחד עם setStage.)
   */
  const winnersPreview = stage !== 'playing' && winnersPreviewRef.current !== null;
  const votingActive = (stage === 'playing' || winnersPreview) && state.phase === 'voting';

  /**
   * הזמן האפקטיבי שחלף מפתיחת ההצבעה (ms) — בלי משך העצירות, וקפוא בזמן עצירה.
   * זה השעון של הניקוד היורד: המנוע מנקד לפיו (elapsedMs ב-VOTE_SNAPSHOT)
   * והשקופית מציגה לפיו (TimerView.elapsedMs), ולכן הוספת/החסרת שניות לטיימר
   * (4/5) אינה משנה אותו — הניקוד ממשיך לרדת באותו קצב.
   */
  const votingElapsedMs = useCallback(() => {
    if (votingOpenedAtRef.current === 0) return 0;
    const now = pausedRef.current ? pauseStartedAtRef.current : Date.now();
    return Math.max(0, now - votingOpenedAtRef.current - pausedAccumMsRef.current);
  }, []);

  // -------------------------------------------------------------------------
  // Throttle להצבעות אמת — צובר snapshot מצטבר ומעדכן את המנוע/UI בקצב מוגבל
  // (leading + trailing), כדי שהמון גדול לא יגרום לסופת רינדור.
  // -------------------------------------------------------------------------
  const pendingVoteRef = useRef<VoteSnapshot | null>(null);
  /**
   * ה-snapshot האחרון שהגיע בזמן שההצבעה עצורה (6 או שכבה חוסמת). בעצירה
   * ההצבעות לא נקלטות, אבל גם לא נזרקות: הוא נקלט כשממשיכים או כשסוגרים את
   * ההצבעה (releaseHeldVotes). ה-snapshot מצטבר, ולכן מספיק האחרון. בלי זה
   * הצבעות שנשלחו בעצירה נספרו רק אם מישהו הצביע אחריהן — שרת ההצבעות שולח
   * snapshot רק כשמישהו מצביע — ומי שענה אחרון בעצירה לא קיבל ניקוד.
   */
  const heldVoteRef = useRef<VoteSnapshot | null>(null);
  const voteFlushTimerRef = useRef<number | null>(null);
  /** האטת רישום ההצבעות ללוג — לכל היותר פעם ב-500ms, שלא יציף. */
  const lastVoteLogRef = useRef(0);

  const flushPendingVotes = useCallback(() => {
    const snapshot = pendingVoteRef.current;
    if (snapshot === null) return;
    pendingVoteRef.current = null;
    engine.dispatch({
      type: 'VOTE_SNAPSHOT',
      snapshot,
      at: Date.now(),
      ...(votingOpenedAtRef.current > 0 ? { elapsedMs: votingElapsedMs() } : {}),
    });
    const nowLog = Date.now();
    if (nowLog - lastVoteLogRef.current >= 500) {
      lastVoteLogRef.current = nowLog;
      debugLog('vote', `נקלט snapshot · ${snapshot.total} הצביעו`, {
        total: snapshot.total,
        counts: snapshot.counts,
      });
    }
    const voters = snapshot.voters;
    if (voters) {
      const order = voteOrderRef.current;
      for (const id of Object.keys(voters)) {
        if (!order.seen.has(id)) {
          order.seen.add(id);
          order.ids.push(id);
        }
      }
      setAnswerers((prev) => {
        const seen = new Set(prev);
        const additions = Object.keys(voters).filter((id) => !seen.has(id));
        if (additions.length === 0) return prev;
        return [...additions.reverse(), ...prev].slice(0, RAIL_MAX);
      });
      // מובילים: מזהי מי שענה נכונה, לפי סדר הגעה (המהיר ראשון)
      const correctIds = new Set(
        engine.getCurrentSlide().question.answers.filter((a) => a.correct).map((a) => a.id),
      );
      if (correctIds.size > 0) {
        setCorrectAnswerers((prev) => {
          const seen = new Set(prev);
          const additions: string[] = [];
          for (const [voterId, answerId] of Object.entries(voters)) {
            if (!seen.has(voterId) && correctIds.has(answerId)) {
              seen.add(voterId);
              additions.push(voterId);
            }
          }
          return additions.length === 0 ? prev : [...prev, ...additions];
        });
      }
    }
  }, [engine, votingElapsedMs]);
  const flushVotesRef = useRef(flushPendingVotes);
  flushVotesRef.current = flushPendingVotes;

  const scheduleVoteFlush = useCallback(() => {
    if (voteFlushTimerRef.current !== null) return;
    flushPendingVotes(); // leading — ההצבעה הראשונה בכל חלון throttle נשלחת מיד
    voteFlushTimerRef.current = window.setTimeout(() => {
      voteFlushTimerRef.current = null;
      if (pendingVoteRef.current !== null) flushPendingVotes(); // trailing — האחרון שהצטבר
    }, VOTE_THROTTLE_MS);
  }, [flushPendingVotes]);
  const scheduleVoteFlushRef = useRef(scheduleVoteFlush);
  scheduleVoteFlushRef.current = scheduleVoteFlush;

  /** ההצבעות שהגיעו בזמן העצירה (heldVoteRef) נקלטות עכשיו. */
  const releaseHeldVotes = useCallback(() => {
    const held = heldVoteRef.current;
    heldVoteRef.current = null;
    if (held === null) return;
    // snapshot חדש יותר כבר ממתין — הוא מצטבר, ולכן מכיל גם את אלה
    if (pendingVoteRef.current !== null && pendingVoteRef.current.seq > held.seq) return;
    pendingVoteRef.current = held;
    scheduleVoteFlushRef.current();
  }, []);

  // ניקוי טיימר ה-throttle בעזיבת הקומפוננטה
  useEffect(
    () => () => {
      if (voteFlushTimerRef.current !== null) window.clearTimeout(voteFlushTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    if (!votingActive) {
      setTimer(null);
      pausedRef.current = false;
      pausedRemainingMsRef.current = null;
      votingOpenedAtRef.current = 0;
      overlayFrozeRef.current = false;
      // סגירת חלון ההצבעה — ניקוי ה-throttle (השאריות כבר נשלחו לפני הסגירה)
      if (voteFlushTimerRef.current !== null) {
        window.clearTimeout(voteFlushTimerRef.current);
        voteFlushTimerRef.current = null;
      }
      pendingVoteRef.current = null;
      heldVoteRef.current = null;
      return;
    }
    heldVoteRef.current = null; // חלון הצבעה חדש
    // קוראים את השקופית והסאונדים דרך המנוע/ref (ולא כתלות ישירה) — כדי שרענון
    // תוכן חם (updateGame, שמחליף את זהות האובייקטים) באמצע הצבעה לא יריץ מחדש
    // את ה-effect ויאפס את הטיימר לזמן מלא.
    const s = engine.getCurrentSlide();
    const total = s.question.timeForQue;
    const openedAt = Date.now();
    deadlineRef.current = openedAt + total * 1000;
    votingOpenedAtRef.current = openedAt;
    pausedAccumMsRef.current = 0;
    if (overlayActiveRef.current) {
      // ההצבעה נפתחה כששכבה חוסמת כבר על המסך (תפריט המפעיל, «קדימה» מהשלט
      // מתחת להגרלה...): מתחילה קפואה ובלי צליל, כמו הצבעה שהשכבה נפתחה מעליה,
      // ונפתחת כשהשכבה יורדת (אפקט ההקפאה למטה). אחרת הספירה רצה מתחת לשכבה,
      // וצליל הטיימר קוטע את מוזיקת הטבלה.
      pausedRemainingMsRef.current = total * 1000;
      pausedRef.current = true;
      pauseStartedAtRef.current = openedAt;
      overlayFrozeRef.current = true;
      setTimer({ remaining: total, total, paused: true, elapsedMs: 0, sampledAt: openedAt });
    } else {
      pausedRemainingMsRef.current = null;
      pausedRef.current = false;
      setTimer({ remaining: total, total, paused: false, elapsedMs: 0, sampledAt: openedAt });
      audio.play('timer', soundsRef.current.timerMediaSound.src, { loop: true });
    }

    const interval = window.setInterval(() => {
      if (pausedRef.current) return;
      const remainingMs = deadlineRef.current - Date.now();
      if (remainingMs <= 0) {
        flushVotesRef.current(); // ההצבעות האחרונות שהצטברו נספרות לפני הסגירה
        // תום הטיימר *סוגר* את ההצבעה בלבד (מעבר ל-results). חשיפת הפילוח/התשובה
        // הנכונה היא צעד נפרד — בלחיצה, או אוטומטית אם showCorrectAnswerAfterTimer דלוק.
        engine.dispatch({ type: 'VOTING_TIMEOUT', at: Date.now() });
      } else {
        setTimer({
          remaining: remainingMs / 1000,
          total,
          paused: false,
          elapsedMs: votingElapsedMs(),
          sampledAt: Date.now(),
        });
      }
    }, 200);
    return () => {
      window.clearInterval(interval);
      audio.stop('timer');
    };
  }, [votingActive, state.currentSlideId, engine, audio, votingElapsedMs]);

  /** הוספת/החסרת שניות לטיימר הפעיל (פקודות 4/5). */
  const adjustTimer = useCallback(
    (deltaSeconds: number) => {
      if (engine.getState().phase !== 'voting') return;
      const deltaMs = deltaSeconds * 1000;
      if (pausedRemainingMsRef.current !== null) {
        pausedRemainingMsRef.current = Math.max(0, pausedRemainingMsRef.current + deltaMs);
        const remaining = pausedRemainingMsRef.current / 1000;
        setTimer((t) =>
          t
            ? { ...t, remaining, total: Math.max(t.total, remaining), elapsedMs: votingElapsedMs(), sampledAt: Date.now() }
            : t,
        );
      } else {
        deadlineRef.current += deltaMs;
        const remaining = Math.max(0, (deadlineRef.current - Date.now()) / 1000);
        setTimer((t) =>
          t
            ? { ...t, remaining, total: Math.max(t.total, remaining), elapsedMs: votingElapsedMs(), sampledAt: Date.now() }
            : t,
        );
      }
    },
    [engine, votingElapsedMs],
  );

  /** עצירת/המשך הטיימר וההצבעה (פקודה 6). */
  const togglePause = useCallback(() => {
    if (engine.getState().phase !== 'voting') return;
    if (overlayActiveRef.current && pausedRemainingMsRef.current !== null) {
      // שכבה חוסמת פתוחה והטיימר כבר עצור מתחתיה: 6 לא מפעיל אותו (הוא היה
      // רץ מתחת לשכבה, וצלילו קוטע את מוזיקת הטבלה). הוא רק קובע מה יקרה כשהיא
      // תיסגר: עצירה של המנחה (נשאר עצור) או ההקפאה של השכבה (ממשיך לבד).
      overlayFrozeRef.current = !overlayFrozeRef.current;
      setTimer((t) => (t ? { ...t, elapsedMs: votingElapsedMs(), sampledAt: Date.now() } : t));
      return;
    }
    if (pausedRemainingMsRef.current === null) {
      pausedRemainingMsRef.current = Math.max(0, deadlineRef.current - Date.now());
      pausedRef.current = true;
      pauseStartedAtRef.current = Date.now();
      audio.stop('timer');
      const remaining = pausedRemainingMsRef.current / 1000;
      setTimer((t) => (t ? { ...t, remaining, paused: true, elapsedMs: votingElapsedMs(), sampledAt: Date.now() } : t));
    } else {
      deadlineRef.current = Date.now() + pausedRemainingMsRef.current;
      pausedAccumMsRef.current += Date.now() - pauseStartedAtRef.current;
      pausedRemainingMsRef.current = null;
      pausedRef.current = false;
      audio.play('timer', sounds.timerMediaSound.src, { loop: true });
      setTimer((t) => (t ? { ...t, paused: false, elapsedMs: votingElapsedMs(), sampledAt: Date.now() } : t));
      releaseHeldVotes();
    }
  }, [engine, audio, sounds, votingElapsedMs, releaseHeldVotes]);

  // -------------------------------------------------------------------------
  // זרימת השלבים: קדימה (רווח / 0) ואחורה (2)
  // -------------------------------------------------------------------------

  /** צעד במסך המנצחים של שקופית פונקציה: 1 חושף את המקום הבא, ‎-1 מסתיר את האחרון. */
  const stepScreen = useCallback(
    (delta: 1 | -1) => {
      const st = engine.getState();
      const total = screenWinnersTotal(engine.getWinners(engine.getGame().setting.multiWinners).length);
      const next = screenRevealStep(
        screenRevealRef.current,
        st.currentSlideId,
        st.slideEntry,
        delta,
        total,
        performance.now(),
      );
      screenRevealRef.current = next;
      setScreenReveal(next);
    },
    [engine],
  );

  /** הצעד הבא במחזור השקופית — רווח במקלדת או 0 בשלט המנחה. */
  const advanceStep = useCallback(() => {
    const current = engine.getState();
    if (current.phase === 'ended') return;
    const s = engine.getCurrentSlide();
    const now = Date.now();

    // מדיה חוסמת מוצגת — הלחיצה מסיימת אותה ועוברת מיד לשלב הבא
    if (current.activeMedia !== null) {
      const wasOpen = current.activeMedia === 'open';
      engine.dispatch({ type: 'MEDIA_ENDED', at: now });
      if (wasOpen && isVotableSlide(s)) {
        // מדיית הפתיחה הסתיימה → הצגת השאלה (אותה לחיצה, בלי מסך ביניים)
        setReveal((r) => ({ ...r, questionShown: true }));
        audio.play('showQuestion', sounds.showQuestionMediaSound.src);
      } else {
        // שקופית מדיה בלבד, או מדיית סיום → השקופית הבאה (בלי מסך צבע ריק)
        engine.dispatch({ type: 'ADVANCE', at: now });
      }
      return;
    }

    if (current.phase === 'showing' && isVotableSlide(s)) {
      // שלב הצגת השאלה
      if (!revealRef.current.questionShown) {
        setReveal((r) => ({ ...r, questionShown: true }));
        audio.play('showQuestion', sounds.showQuestionMediaSound.src);
        return;
      }
      // שלב חשיפת התשובות — אחת בכל לחיצה
      const totalAnswers = s.question.answers.length;
      if (revealRef.current.answersShown < totalAnswers) {
        setReveal((r) => ({ ...r, answersShown: r.answersShown + 1 }));
        return;
      }
      // כל התשובות חשופות — לחיצה נוספת מפעילה את הטיימר ופותחת את ההצבעה
      engine.dispatch({ type: 'OPEN_VOTING', at: now });
      return;
    }

    if (current.phase === 'voting') {
      // עצירת הטיימר וסגירת ההצבעה (אם לא נגמר כבר לבד) — בלי חשיפה: זו קורית
      // בלחיצה הבאה (שלב results), אחיד לכל סוגי השקופיות.
      releaseHeldVotes(); // נסגרת בזמן עצירה — ההצבעות שהגיעו בה נספרות
      flushVotesRef.current(); // ההצבעות האחרונות שהצטברו נספרות לפני הסגירה
      engine.dispatch({ type: 'ADVANCE', at: now });
      return;
    }

    if (current.phase === 'results') {
      // שלב חשיפת הפילוח/התשובה הנכונה — אחיד ל-trivia, סקר ותמונות.
      if (!revealRef.current.revealCorrect) {
        setReveal((r) => ({ ...r, revealCorrect: true }));
        audio.play('inShowAns', sounds.inShowAnsMediaSound.src);
        return;
      }
      // «כל מי שענה נכון» — צעד משלו אחרי חשיפת התשובה, פעם אחת לשקופית, לפני
      // תוצאות ההימור (קודם מי צדק בשאלה, ואז מה זה עשה להימורים).
      if (correctPendingRef.current()) {
        correctShownForRef.current = current.currentSlideId;
        setCorrectOverlay(true);
        return;
      }
      // «תוצאת הדאבל» — אחרי מי צדק ולפני ההימור: כמה מהמשפחה צדקו ומה זה שווה.
      if (doublePendingRef.current()) {
        doubleShownForRef.current = current.currentSlideId;
        setDoubleOverlay(true);
        if (doubleWinsTickets(doubleViewRef.current)) audio.playCue('fanfare');
        return;
      }
      // תוצאות ההימור — צעד משלו אחרי חשיפת התשובה, פעם אחת לשקופית: מי זכה,
      // מי הפסיד, ההימור הגדול. רק כשהשאלה הזאת הכריעה הימור.
      const outcomes = current.betOutcomes[current.currentSlideId];
      if (
        outcomes !== undefined &&
        Object.keys(outcomes).length > 0 &&
        betShownForRef.current !== current.currentSlideId
      ) {
        betShownForRef.current = current.currentSlideId;
        setBetOverlay(true);
        if (betOutcomeSummary(outcomes).won > 0) audio.playCue('fanfare');
        return;
      }
      // מדיית סיום (אם יש) ואז השקופית הבאה
      engine.dispatch({ type: 'ADVANCE', at: now });
      return;
    }

    // «מסך מנצחים» בשקופית פונקציה: חושפים אחד-אחד, מהמקום האחרון לראשון (כמו
    // במסך הסיום), ורק אחרי שכולם על המסך, ובלי לקטוע את התיפוף של המקום הראשון,
    // עוברים לשקופית הבאה (screenWinners.ts).
    if (isWinnersScreenSlide(s)) {
      const total = screenWinnersTotal(engine.getWinners(engine.getGame().setting.multiWinners).length);
      const mine = screenRevealFor(screenRevealRef.current, current.currentSlideId, current.slideEntry);
      const step = screenForward(mine.shown, total, performance.now() - mine.championAt);
      if (step === 'reveal') {
        stepScreen(1);
        return;
      }
      if (step === 'wait') return;
    }

    // שקופית «הגרלה»: כל רווח מגריל את הזוכה הבא; בזמן סיבוב — ממתינים; אחרי
    // הזוכה האחרון (או כשאין עוד מי להגריל) — לשקופית הבאה (drawSlide.ts).
    const drawCfgNow = drawConfigOf(s);
    if (drawCfgNow !== null) {
      const drawn = (drawResultsRef.current[current.currentSlideId] ?? []).length;
      const spinning = drawSpinRef.current !== null;
      const roundNow = currentDrawRound(drawCfgNow);
      const step = drawForward(drawn, roundNow.total, roundNow.pool.length, spinning);
      if (step === 'draw') {
        drawNext();
        return;
      }
      if (step === 'wait') return;
    }

    // showing של שקופית מדיה/טקסט: מדיית פתיחה → השקופית הבאה
    engine.dispatch({ type: 'ADVANCE', at: now });
  }, [engine, audio, sounds, releaseHeldVotes, stepScreen, currentDrawRound, drawNext]);

  /**
   * כניסה מחדש לשקופית במצב "כל התשובות חשופות, טיימר טרם הופעל" — בלי
   * לנגן שוב את מדיית הפתיחה (GOTO לבדו היה מציג אותה מחדש בשקופיות עם מדיה).
   */
  const reenterAtAnswers = useCallback(
    (slideId: number) => {
      const now = Date.now();
      // ה-effect של הכניסה לשקופית רץ גם בכניסה חוזרת לאותה שקופית; הדגל אומר
      // לו לחשוף את כל התשובות (בלי צליל השאלה) במקום לאפס.
      fastRevealRef.current = true;
      engine.dispatch({ type: 'GOTO', slideId, at: now });
      if (engine.getState().activeMedia === 'open') {
        engine.dispatch({ type: 'MEDIA_ENDED', at: now });
      }
    },
    [engine],
  );

  /** צעד אחד אחורה בכל שלב — מקש 2; בתחילת שקופית חוזר לשקופית הקודמת. */
  const stepBack = useCallback(() => {
    // תוצאות ההימור פתוחות — אחורה סוגר אותן (החשיפה נשארת)
    if (betOverlayRef.current) {
      setBetOverlay(false);
      return;
    }
    // «כל מי שענה נכון» פתוח — אחורה סוגר אותו (החשיפה נשארת)
    if (correctOverlayRef.current) {
      setCorrectOverlay(false);
      return;
    }
    // «תוצאת הדאבל» פתוחה — אחורה סוגר אותה (החשיפה נשארת)
    if (doubleOverlayRef.current) {
      setDoubleOverlay(false);
      return;
    }
    const current = engine.getState();
    const s = engine.getCurrentSlide();
    const now = Date.now();

    if (current.phase === 'ended') {
      engine.dispatch({ type: 'BACK', at: now });
      return;
    }
    // מדיה חוסמת מוצגת:
    if (current.activeMedia === 'open') {
      // מדיית הפתיחה היא ההתחלה של השקופית — חזרה = לשקופית הקודמת
      engine.dispatch({ type: 'BACK', at: now });
      return;
    }
    if (current.activeMedia === 'end') {
      // ביטול מדיית הסיום — חזרה לתוצאות עם התשובה הנכונה חשופה
      engine.dispatch({ type: 'MEDIA_ENDED', at: now });
      setReveal({ questionShown: true, answersShown: s.question.answers.length, revealCorrect: true });
      return;
    }
    if (current.phase === 'results') {
      if (revealRef.current.revealCorrect) {
        setReveal((r) => ({ ...r, revealCorrect: false }));
        return;
      }
      // חזרה לשלב שלפני ההצבעה: כל התשובות חשופות, בלי לנגן שוב את המדיה
      reenterAtAnswers(s.id);
      return;
    }
    if (current.phase === 'voting') {
      // ביטול ההצבעה — חזרה למצב שבו כל התשובות חשופות והטיימר טרם הופעל
      reenterAtAnswers(s.id);
      return;
    }
    // showing
    if (isVotableSlide(s)) {
      if (revealRef.current.answersShown > 0) {
        setReveal((r) => ({ ...r, answersShown: r.answersShown - 1 }));
        return;
      }
      if (revealRef.current.questionShown) {
        setReveal((r) => ({ ...r, questionShown: false }));
        return;
      }
    }
    // «מסך מנצחים» בשקופית פונקציה: מסתירים את המקום האחרון שנחשף; בלי חשופים —
    // לשקופית הקודמת, כמו קודם.
    if (isWinnersScreenSlide(s)) {
      const mine = screenRevealFor(screenRevealRef.current, current.currentSlideId, current.slideEntry);
      if (screenBack(mine.shown) === 'hide') {
        stepScreen(-1);
        return;
      }
    }
    // שקופית «הגרלה»: מבטלים את הזוכה האחרון (גם באמצע סיבוב); בלי זוכים — לשקופית הקודמת.
    if (drawConfigOf(s) !== null) {
      const drawn = (drawResultsRef.current[current.currentSlideId] ?? []).length;
      if (drawBack(drawn) === 'undo') {
        drawUndo();
        return;
      }
    }
    // בשקופית הראשונה אין קודמת: BACK היה מתחיל אותה מחדש, והכניסה מציגה שוב
    // את השאלה עם הצליל — «אחורה» שמקדם. יש לאן לחזור רק כשיש מדיית פתיחה.
    if (current.currentSlideIndex === 0 && s.openMedia.src === '') return;
    engine.dispatch({ type: 'BACK', at: now });
  }, [engine, reenterAtAnswers, stepScreen, drawUndo]);

  /**
   * דילוג לשקופית הבאה (מקש N, וגם «⏭ דילוג לשקופית הבאה» במסך המנחה): לחיצה
   * אחת עוברת לשקופית הבאה ונוחתת עליה כמו בכניסה רגילה — השאלה עם הצליל שלה,
   * והתשובות לפי המעבר האוטומטי של המשחק או ברווח. בשקופית האחרונה — סיום המשחק.
   * עד 2026-11 הדילוג חשף את כל התשובות בבת אחת, והקריין (שמקריא חשיפה מלאה
   * כתשובה האחרונה בלבד) דילג על כל השאר, וגם על חשיפה אוטומטית אחת-אחת.
   */
  const fastNextSlide = useCallback(() => {
    const now = Date.now();
    const questions = engine.getGame().questions;
    const nextIndex = engine.getState().currentSlideIndex + 1;
    if (nextIndex >= questions.length) {
      // אין שקופית הבאה — סיום, כמו בתפריט: טבלת המובילים נסגרת, אחרת הרווח
      // הראשון במסך המנצחים סגר אותה מאחוריו במקום לחשוף מקום.
      setLeadersOverlay(false);
      setStage('winners');
      return;
    }
    const target = questions[nextIndex]!;
    // אם לשקופית יש מדיית פתיחה (סרטון/תמונה) — נוחתים על *תחילת* השקופית ונותנים
    // למדיה להתנגן; רווח ייכנס לשאלה כרגיל ו-N ימשיך לשקופית הבאה. לא מדלגים עליה.
    engine.dispatch({ type: 'GOTO', slideId: target.id, at: now });
  }, [engine]);
  const fastNextSlideRef = useRef(fastNextSlide);
  fastNextSlideRef.current = fastNextSlide;

  // -------------------------------------------------------------------------
  // פקודות מנחה (מקלדת + שלט מנחה): 0 קדימה · 1 מובילים · 2 אחורה ·
  // 3 כפיים · 4/5 ‎±10 שניות · 6 עצירה/המשך
  // -------------------------------------------------------------------------

  /**
   * "קדימה" — מסלול אחיד למקלדת (רווח/0) ולשלט המנחה מהטלפון (0), בכל שלבי
   * המשחק: מסך מובילים פתוח נסגר, לובי מתחיל, שקופית מתקדמת שלב, ובמסך
   * המנצחים חושף מקום ואז עובר לניקוד כל המשתתפים.
   */
  const advance = useCallback(() => {
    const stage = stageRef.current;
    // מסך ההתחברות של המרוץ (נפתח לבד בתחילת המשחק): «קדימה» סוגר אותו ומתחיל.
    if (connectCategoryRef.current !== null && boardConnectRef.current) {
      closeBoardConnectRef.current();
      return;
    }
    // מסכי הסיום קודם: השכבות שלמטה מוצגות רק בזמן המשחק. שכבה שנשארה פתוחה
    // מאחורי מסך המנצחים (W, «סיום משחק» בתפריט) נסגרה ברווח במקום שייחשף
    // מקום, והרווח נראה כאילו לא עשה כלום. דירוג הקבוצות הוא היוצא מן הכלל: הוא
    // מוצג גם מעל מסכי הסיום (מקש 4), ורווח סוגר אותו וחוזר לאותו מקום.
    if ((stage === 'winners' || stage === 'scoreboard') && groupsOverlayRef.current) {
      setGroupsOverlay(false);
      return;
    }
    if (stage === 'winners') {
      // חשיפת המנצחים אחד-אחד; אחרי שכולם נחשפו — מעבר למסך ניקוד כל המשתתפים.
      // רווח בתוך WINNERS_CHAMPION_GUARD_MS מחשיפת המקום הראשון לא עושה כלום:
      // התיפוף והחבטה לא נקטעים בלחיצה כפולה (גם 0 בשלט המנחה עובר כאן).
      const podiumTotal = winnersShownCount(engine.getWinners(engine.getGame().setting.multiWinners).length);
      if (winnersRevealedRef.current < podiumTotal) setWinnersRevealed((n) => n + 1);
      else if (performance.now() - championAtRef.current >= WINNERS_CHAMPION_GUARD_MS) setStage('scoreboard');
      return;
    }
    if (stage === 'scoreboard') {
      // מסך הניקוד מדפדף לבד בלולאה; רווח/0 מדפדפים עמוד מיד (שליטה למנחה)
      setScoresPageBump((n) => n + 1);
      return;
    }
    // מסך המובילים (מקש 1) פתוח מעל המשחק — קדימה מסיר אותו (כמו לחיצה
    // נוספת על 1) במקום לקדם את המשחק שמאחוריו.
    if (leadersOverlayRef.current) {
      setLeadersOverlay(false);
      return;
    }
    // מסך דירוג הקבוצות (מקש 4) פתוח — רווח סוגר אותו וממשיך, במקום לקדם.
    if (groupsOverlayRef.current) {
      setGroupsOverlay(false);
      return;
    }
    // תוצאות ההימור פתוחות — רווח סוגר וממשיך (הצעד הבא הוא השקופית הבאה).
    if (betOverlayRef.current) {
      setBetOverlay(false);
      return;
    }
    // «כל מי שענה נכון» פתוח — רווח סוגר וממשיך (לתוצאת הדאבל, לתוצאות ההימור או לשקופית הבאה).
    if (correctOverlayRef.current) {
      setCorrectOverlay(false);
      return;
    }
    // «תוצאת הדאבל» פתוחה — רווח סוגר וממשיך (לתוצאות ההימור או לשקופית הבאה).
    if (doubleOverlayRef.current) {
      setDoubleOverlay(false);
      return;
    }
    // «הדחה»: מסך הכללים לפני השאלה הראשונה — רווח סוגר ומתחיל.
    if (elimIntroRef.current) {
      setElimIntro(false);
      return;
    }
    // מסך ההדחה פתוח — רווח סוגר וממשיך. כשהמשחק הוכרע (נשאר משתתף אחד) הוא
    // עובר ישר למסך המנצחים: אין עוד עם מי לשחק.
    if (elimOverlayRef.current) {
      setElimOverlay(false);
      if (elimDecidedHereRef.current) {
        setLeadersOverlay(false);
        setStage('winners');
      }
      return;
    }
    // ההדחה של השאלה חושבה וממתינה: קודם התשובה הנכונה על המסך, ורווח זה פותח
    // את מסך ההדחה (ולא מקדם שקופית).
    if (elimPendingRef.current !== null && elimPendingRef.current === engine.getState().currentSlideId) {
      setElimPending(null);
      elimPendingRef.current = null;
      setElimOverlay(true);
      audio.play('generic', soundsRef.current.genericMediaSound.src);
      return;
    }
    // לוח המרוץ (סולמות וחבלים) פתוח — רווח סוגר אותו וממשיך לשקופית הבאה.
    if (boardOverlayRef.current) {
      setBoardOverlay(false);
      return;
    }
    // סבב הלוח חושב וממתין: קודם הוצגה התשובה הנכונה, ורווח זה פותח את הלוח
    // (ולא מקדם שקופית) — כך הקהל מספיק לראות את התשובה לפני שהמרוץ נכנס.
    if (boardPendingRef.current !== null && boardPendingRef.current === engine.getState().currentSlideId) {
      boardPendingRef.current = null;
      setBoardPending(null);
      setBoardOverlay(true);
      audio.play('generic', soundsRef.current.genericMediaSound.src);
      return;
    }
    if (stage === 'opening' && joinGuideOpenRef.current) {
      setJoinGuideOpen(false);
      return;
    }
    // «איך עונים» דלוק בקובץ: הרווח הראשון בלובי מציג את ההדרכה, והבא אחריה מתחיל.
    if (stage === 'opening' && joinGuideAutoRef.current && !joinGuideShownRef.current) {
      joinGuideShownRef.current = true;
      joinGuideAutoRef.current = false;
      debugLog('command', '«איך עונים» — הדרכה לקהל לפני ההתחלה');
      setJoinGuideOpen(true);
      return;
    }
    if (stage === 'opening') setStage('playing');
    else if (stage === 'playing') advanceStep();
  }, [engine, advanceStep, audio]);
  const advanceRef = useRef(advance);
  advanceRef.current = advance;

  /** "אחורה" — מסלול אחיד: בשקופית (stepBack) וגם במסכי הסיום. */
  const goBack = useCallback(() => {
    const stage = stageRef.current;
    // במשחק עם קבוצות דירוג הקבוצות הוא הצעד הראשון של מסך המנצחים: 2 בתחילת
    // הפודיום חוזר אליו, ו-2 בו ממשיך אחורה כמו מתחילת הפודיום.
    const groupsStep = stage === 'winners' && winnersRevealedRef.current === 0 && finaleAvailableRef.current;
    if (stage === 'playing') stepBack();
    else if (groupsOverlayRef.current && !groupsStep) {
      // דירוג הקבוצות פתוח מעל מסך סיום — אחורה סוגר אותו, במקום לשנות את המסך
      // שמתחתיו בלי שרואים.
      setGroupsOverlay(false);
    } else if (stage === 'winners') {
      // מבטלים חשיפת מנצח אחרון. כשאין חשופים, בתצוגה המקדימה (W) חוזרים למשחק
      // בדיוק כמו ב-W — כולל ניקוי הסימון, שבלעדיו סוף המשחק האמיתי לא נרשם
      // (דוח, תוצאות, נעילת הגיבוי). במסך המנצחים האמיתי אין לאן לחזור: הסוף
      // כבר נרשם, ומשחק שממשיך אחריו לא נשמר. (כשהמנוע עצמו בסוף, החזרה גם
      // הקפיצה שוב את מסך המנצחים ואת המוזיקה שלו מההתחלה.)
      if (winnersRevealedRef.current > 0) setWinnersRevealed((n) => Math.max(0, n - 1));
      else if (groupsStep && !groupsOverlayRef.current) setGroupsOverlay(true);
      else if (winnersPreviewRef.current !== null) {
        setStage(winnersPreviewRef.current);
        winnersPreviewRef.current = null;
      }
    } else if (stage === 'scoreboard') setStage('winners');
  }, [stepBack]);

  const runHostCommand = useCallback(
    (command: number) => {
      switch (command) {
        case 0:
          advance();
          break;
        case 1:
          if (stageRef.current === 'playing') setLeadersOverlay((open) => !open);
          break;
        case 2:
          goBack();
          break;
        case 3:
          // מחיאות כפיים: הקובץ שהוגדר ב-genericMediaSound שבגייסון, ובלעדיו
          // מחיאות מסונתזות (WebAudio). הן מעל מה שמתנגן (הטיימר, מוזיקת
          // הפתיחה או הטבלה), שרק מונמך עד שהן נגמרות — ראו AudioManager.playApplause.
          audio.playApplause(soundsRef.current.genericMediaSound.src);
          break;
        case 4:
          // מסכי הסיום (מנצחים, הניקוד של כולם) — דירוג הקבוצות המלא מעל המסך,
          // וסגירה חוזרת לאותו מקום. המשחק עצמו לא נפתח מחדש, ולכן מה שנרשם בסוף
          // (הדוח, התוצאות, נעילת הגיבוי) לא זז. (משוב לקוח, «מי בראש», 7.9.)
          if (stageRef.current === 'winners' || stageRef.current === 'scoreboard') {
            if (hasGroupData(rosterRef.current)) setGroupsOverlay((open) => !open);
            break;
          }
          // בשלב חשיפת התשובה (results) עם נתוני קבוצות — פותח/סוגר את מסך דירוג
          // הקבוצות; אחרת (בזמן טיימר ההצבעה) נשאר קיצור להוספת 10 שניות.
          // דירוג הקבוצות ופירוט ההצבעות הדדית-בלעדיים — פתיחת האחד סוגרת את השני.
          if (engine.getState().phase === 'results' && hasGroupData(rosterRef.current)) {
            setVotesOverlay(false);
            setGroupsOverlay((open) => !open);
          } else {
            adjustTimer(10);
          }
          break;
        case 5:
          if (groupsOverlayRef.current) {
            // מסך הקבוצות פתוח — מקש 5 מעביר בין סוגי הקבוצות (קטגוריות).
            setGroupsCatIndex((i) => i + 1);
          } else if (stageRef.current === 'winners' || stageRef.current === 'scoreboard') {
            // מסכי הסיום, כשהדירוג סגור — כלום: פירוט ההצבעות והטיימר לא מוצגים
            // כאן, ושינוי שלהם מאחורי המסך היה צץ בחזרה מהתצוגה המקדימה (W).
          } else if (engine.getState().phase === 'results' && isVotableSlide(engine.getCurrentSlide())) {
            // בשלב חשיפת התשובה — פותח/סוגר את פירוט הצבעות השחקנים.
            setVotesOverlay((open) => !open);
          } else {
            // בזמן טיימר — קיצור להורדת 10 שניות.
            adjustTimer(-10);
          }
          break;
        case 6:
          togglePause();
          break;
      }
    },
    [engine, audio, adjustTimer, togglePause, advance, goBack],
  );
  const runHostCommandRef = useRef(runHostCommand);
  runHostCommandRef.current = runHostCommand;

  /** הרצת פקודה משורת הכפתורים התחתונה — לפי אותם מקשים כמו המקלדת. */
  const runHintKey = useCallback(
    (key: string) => {
      // כמו במקלדת: מסך שפתוח מעל הכול (הגרלה, «איך עונים», מסך ההתחברות של X)
      // מקבל רק את ההתקדמות, שסוגרת אותו, ושאר הפקודות חסומות בו.
      const blocking = raffleRef.current !== null || joinGuideOpenRef.current || lobbyOverlayRef.current;
      if (key === 'רווח') {
        if (raffleRef.current !== null) setRaffle(null);
        else if (joinGuideOpenRef.current) {
          joinGuideShownRef.current = true;
          setJoinGuideOpen(false);
        } else if (lobbyOverlayRef.current) setLobbyOverlay(false);
        else advance();
        return;
      }
      if (key === 'H') {
        if (raffleRef.current !== null || joinGuideOpenRef.current) return;
        if (stageRef.current === 'opening' || lobbyOverlayRef.current) {
          joinGuideShownRef.current = true;
          setJoinGuideOpen(true);
        }
        return;
      }
      if (blocking) return;
      if (key === 'N') {
        if (stageRef.current === 'playing') fastNextSlideRef.current();
        return;
      }
      if (key === 'G') {
        if (railAvailableRef.current) setGroupRailHidden(!groupRailHiddenRef.current);
        return;
      }
      const n = Number(key);
      if (Number.isInteger(n) && n >= 0 && n <= 6) runHostCommandRef.current(n);
    },
    [advance, setGroupRailHidden],
  );

  // -------------------------------------------------------------------------
  // גשר "מסך המנחה": התצוגה (מקור-האמת) מפרסמת תמונת-מצב למסך הנפרד ומבצעת את
  // הפקודות שמגיעות ממנו. המסך הנפרד עצמו מרונדר מ-main.tsx לפי ‎#host.
  // -------------------------------------------------------------------------
  const buildSnapshot = useCallback((): HostStateSnapshot => {
    const g = engine.getGame();
    const st = engine.getState();
    const votes = st.votesBySlide[st.currentSlideId] ?? {};
    const restricted = slideGroupRestriction(engine.getCurrentSlide(), g.setting.gameType);
    const leaders = Object.entries(st.scores)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([id, score]) => ({ name: nameOfRef.current(id), score }));
    return {
      t: 'state',
      gameId: g.id,
      gameName: g.name,
      stage: stageRef.current,
      phase: st.phase,
      currentSlideId: st.currentSlideId,
      currentSlideIndex: st.currentSlideIndex,
      slides: g.questions.map((q, i) => ({
        id: q.id,
        index: i,
        type: q.type,
        que: questionLabel(q.question),
        votable: isVotableSlide(q),
      })),
      votesTotal: Object.keys(votes).length,
      // בשקופית המוגבלת לקבוצה — "מתוך" סופר רק את המורשים להצביע, אחרת
      // המנחה היה רואה יחס מטעה (למשל 4/40 כשרק 5 רשאים לענות).
      connected:
        prizeAllowedRef.current !== null
          ? prizeAllowedRef.current.size
          : eligibleCount(rosterRef.current, connectedIdsRef.current, restricted),
      leaders,
      // ניקוד מלא (ולא רק המובילים) — מסך הניהול מציג אותו ליד כל שם ברשימה,
      // כדי שאפשר יהיה לתקן ניקוד גם למי שאינו בשמונת הראשונים.
      scores: { ...st.scores },
      groupBonus: { ...groupBonusRef.current },
      reveal: { ...revealRef.current },
      ...(restricted !== null ? { restrictedGroup: restricted } : {}),
      ...(railAvailableRef.current ? { groupRail: !groupRailHiddenRef.current } : {}),
      ...(hasGroupData(rosterRef.current) ? { groupStandings: groupsOverlayRef.current } : {}),
      rosterRev: rosterRevRef.current,
    };
  }, [engine]);

  const onHostControl = useCallback(
    (msg: HostCommand) => {
      // חלון פתיחה פתוח (startupModal) — פקודות המשחק ממתינות לתשובה עליו
      const gameCommand =
        msg.t === 'cmd' || msg.t === 'host' || msg.t === 'goto' || msg.t === 'connect';
      if (gameCommand && startupModalRef.current) return;
      switch (msg.t) {
        case 'cmd':
          if (msg.cmd === 'advance') advanceRef.current();
          else if (msg.cmd === 'back') goBack();
          else if (msg.cmd === 'nextSlide') {
            if (stageRef.current === 'playing') fastNextSlideRef.current();
          }
          break;
        case 'host':
          runHostCommandRef.current(msg.n);
          break;
        case 'goto':
          if (stageRef.current === 'playing')
            engine.dispatch({ type: 'GOTO', slideId: msg.slideId, at: Date.now() });
          break;
        case 'roster':
          setRoster(loadRoster(game.id)); // המרשם עודכן במסך המנחה — טעינה מחדש
          break;
        case 'setGame':
          onApplyGameRef.current?.(msg.game); // עריכה חיה — פענוח סלחני + hot-swap
          break;
        case 'connect':
          // פתיחת/סגירת מסך ההתחברות לקבוצות בתצוגה — ממסך המנחה.
          if (msg.categoryId === null) setConnectCategory(null);
          else if (stageRef.current === 'playing') setConnectCategory(msg.categoryId);
          break;
        case 'renumber':
          renumberVoterRef.current(msg.from, msg.to, msg.swap);
          break;
        case 'reassign':
          reassignRef.current(msg.all);
          break;
        case 'score':
          // תיקון ניקוד ידני ממסך הניהול. התצוגה מחזיקה את המנוע, ולכן היא
          // שמבצעת בפועל — וכך שתי העמדות תמיד מסכימות על אותו ניקוד.
          if (msg.target === 'player') adjustPlayerRef.current(msg.id, msg.delta);
          else adjustGroupRef.current(msg.id, msg.delta);
          break;
        case 'report': {
          // קובץ התוצאות למסך המנחה: התצוגה מחזיקה את המנוע ובונה אותו, ומסך
          // המנחה מוריד אותו אצלו, על מסך המחשב ולא במקרן.
          const g = engine.getGame();
          void buildGameReportBytes(g, engine.getState(), rosterRef.current, (id) => nameOfRef.current(id), groupBonusRef.current)
            .then((bytes) =>
              controlRef.current?.post({ t: 'reportFile', id: msg.id, name: reportFilename(g, new Date(startedAtRef.current)), bytes }),
            )
            .catch((err) => debugLog('game', `יצירת קובץ סיכום נכשלה (${String(err)})`));
          break;
        }
        case 'groupRail':
          if (railAvailableRef.current) setGroupRailHidden(!msg.shown);
          break;
      }
    },
    [engine, goBack, game.id, setGroupRailHidden],
  );

  const buildSnapshotRef = useRef(buildSnapshot);
  buildSnapshotRef.current = buildSnapshot;
  const onHostControlRef = useRef(onHostControl);
  onHostControlRef.current = onHostControl;
  const onApplyGameRef = useRef(onApplyGame);
  onApplyGameRef.current = onApplyGame;
  const controlRef = useRef<ControlChannel | null>(null);
  /** האם מסך מנחה כבר הזדהה — רק אז שולחים פעימות-לב (חיסכון במשחק רגיל). */
  const hostSeenRef = useRef(false);

  useEffect(() => {
    const ch = openControlChannel((msg) => {
      if (msg.t === 'state' || msg.t === 'game' || msg.t === 'reportFile') return; // הד/הצד-השני — התצוגה מתעלמת
      if (msg.t === 'hello') {
        hostSeenRef.current = true; // יש מסך מנחה מאזין — מכאן שולחים פעימות
        ch.post(buildSnapshotRef.current());
        ch.post({ t: 'game', game: engine.getGame() });
        return;
      }
      onHostControlRef.current(msg);
    });
    controlRef.current = ch;
    ch.post(buildSnapshotRef.current()); // מצב ראשוני לכל מסך מנחה שכבר פתוח
    ch.post({ t: 'game', game: engine.getGame() });
    return () => {
      ch.close();
      controlRef.current = null;
    };
  }, [engine]);

  // פרסום-מחדש בכל שינוי רלוונטי (שלב/שקופית/הצבעות חיות/מרשם/מחוברים).
  useEffect(() => {
    controlRef.current?.post(buildSnapshot());
    // groupBonus, הסתרת פס הקבוצות ודירוג הקבוצות נשמרים ב-ref (לא ב-deps של
    // buildSnapshot), ולכן הם חייבים להופיע כאן — אחרת שינוי בתצוגה לא היה מגיע
    // למסך הניהול.
  }, [stage, state, reveal, connectedIds, roster, groupBonus, groupRailHidden, groupsOverlay, buildSnapshot]);

  // פרסום המשחק המלא (לעריכה) בכל החלפת תוכן — כולל אחרי עריכה חיה (hot-swap).
  // הקובץ שהמנוע משחק בפועל (בלי שאלות הדאבל כשההפעלה בלעדיהן), כדי שהשקופיות
  // ומזהי «קפיצה לשקופית» במסך המנחה יתאימו למשחק.
  useEffect(() => {
    controlRef.current?.post({ t: 'game', game: engine.getGame() });
  }, [game, villaPlay, engine]);

  // פעימת-לב לערוץ השליטה: התצוגה מפרסמת מצב רק כשמשהו משתנה, ולכן בשקופית
  // סטטית מסך המנחה לא היה יודע אם הקשר נותק (או שהמשחק נסגר) — הוא היה מציג
  // מצב ישן בשקט. פעימה קבועה מאפשרת לו לזהות שקט ולהתריע.
  useEffect(() => {
    const id = window.setInterval(() => {
      // רק אם באמת יש מסך מנחה מאזין: בלי זה היינו בונים ומשדרים תמונת-מצב
      // מלאה (כל השקופיות) כל 3 שניות לחינם בכל משחק, גם כשאיש לא מקשיב.
      if (!hostSeenRef.current) return;
      controlRef.current?.post(buildSnapshotRef.current());
    }, HOST_HEARTBEAT_MS);
    return () => window.clearInterval(id);
  }, []);

  // חיבור ה-ReplayAdapter כמקור הצבעות: סינון שלט המנחה + הקפאה בעצירה
  const hostVoterIdRef = useRef(hostVoterId);
  hostVoterIdRef.current = hostVoterId;
  useEffect(() => {
    adapter.onVoteSnapshot((incoming) => {
      let snapshot = aliasSnapshot(incoming, voterAliasRef.current);
      if (hostVoterIdRef.current !== '') {
        const extraction = extractHostVote(incoming, hostVoterIdRef.current);
        snapshot = extraction.snapshot;
        // בסוקט אמיתי פקודות המנחה מגיעות מהאירועים הגולמיים (onRawVote למטה) —
        // כל לחיצה היא אירוע נפרד, בלי הדה-דופ שבולע לחיצות חוזרות על אותו מקש.
        // כאן רק מסננים את הקשת המנחה מהמונים. במקורות ללא אירועים גולמיים
        // (Replay/דמו) נשאר המסלול הישן מבוסס-ה-snapshot.
        if (
          !isLiveVoteAdapter(adapter) &&
          extraction.hostAnswer !== null &&
          extraction.hostAnswer !== lastHostAnswerRef.current
        ) {
          lastHostAnswerRef.current = extraction.hostAnswer;
          if (!startupModalRef.current) runHostCommandRef.current(extraction.hostAnswer);
        }
      }
      // אכיפת מגבלת הרישיון: מסננים ל-N המשתתפים המורשים בלבד, ובונים מחדש את
      // המונים/סה"כ מתוכם — כך שהצבעות מעבר לרישיון לא נספרות ולא משפיעות על הניקוד.
      if (snapshot.voters) {
        const voters: Record<string, number> = {};
        // «חידון חילוץ» (rescueQuiz.ts): בשקופית כזו רק מי שהוסר נספר, ולהפך בכל השאר.
        const rescueNow = rescueQuizOf(engine.getCurrentSlide()) !== null;
        for (const [voterId, answerId] of Object.entries(snapshot.voters)) {
          if (!rescueVoteCounts(rescueNow, removedRef.current, voterId)) continue; // הוסר מהמשחק — לא נספר
          // «הדחה»: מי שהודח (או הצטרף מאוחר מדי) כבר לא משחק — ההקשות שלו לא נספרות.
          if (elimActiveRef.current && voterId !== hostVoterIdRef.current && !canVote(elimBeforeRef.current, voterId))
            continue;
          if (!admitRef.current(voterId)) continue;
          voters[voterId] = answerId;
        }
        snapshot = {
          ...snapshot,
          voters,
          counts: countsOfVotes(voters),
          total: Object.keys(voters).length,
        };
      }
      // מי שנכנס בקישור / QR ושמו זהה לשם ברשימה מקבל את הקבוצה שלו (joinByTypedName).
      // לפני מסך ההתחברות וההגבלה לקבוצה, כדי שגם ההקשה הראשונה שלו תיספר בקבוצה.
      if (snapshot.voters) joinByNameRef.current(Object.keys(snapshot.voters));
      // מסך התחברות לקבוצות פעיל: ההקשות הן שיוך לקבוצה לפי מספר, לא הצבעה לשאלה
      const connectCat = connectCategoryRef.current;
      if (connectCat !== null) {
        if (snapshot.voters) applyGroupPressesRef.current(connectCat, snapshot.voters);
        return;
      }
      // שקופית המוגבלת לקבוצה: הקשות של מי שאינו בקבוצה המורשית נזרקות כאן —
      // לפני המנוע — ולכן אינן נספרות, אינן מזכות בניקוד ואינן מופיעות בפירוט.
      // הניקוד הקיים שלהם לא משתנה; הם פשוט מדלגים על השאלה. (הסינון אחרי
      // מסך ההתחברות לקבוצות, כדי שהצטרפות לקבוצה תמשיך לעבוד לכולם.)
      const restrictTo = slideGroupRestriction(engine.getCurrentSlide(), engine.getGame().setting.gameType);
      if (restrictTo !== null) {
        snapshot = restrictSnapshotToGroup(snapshot, rosterRef.current, restrictTo);
      }
      // «שאלת פרס» (prizeQuestion.ts): רק מי שהוגרל עונה — ההקשות של כל השאר נזרקות.
      const prizeAllowed = prizeAllowedRef.current;
      if (prizeAllowed !== null) snapshot = restrictSnapshotToVoters(snapshot, prizeAllowed);
      // «דו־קרב» (duel.ts): כשהקהל צופה, רק שני המתמודדים עונים.
      const duelAllowed = duelAllowedRef.current;
      if (duelAllowed !== null) snapshot = restrictSnapshotToVoters(snapshot, duelAllowed);
      // בזמן עצירה (6 או שכבה חוסמת) ההצבעות לא נקלטות עד שממשיכים או סוגרים
      // (heldVoteRef)
      if (pausedRef.current) {
        heldVoteRef.current = snapshot;
        return;
      }
      // צובר את ה-snapshot המצטבר; העדכון למנוע/UI מוגבל בקצב (leading+trailing)
      pendingVoteRef.current = snapshot;
      scheduleVoteFlushRef.current();
    });
    if (isLiveVoteAdapter(adapter)) {
      // מקור חי (סוקט/קליקרים): סטטוס חיבור + מיפוי שם השחקן + לובי + אירועי הקשה.
      // מקור מרוכב — סטטוס נפרד לכל מקור (ריסיבר/טלפונים) לחיווי ברור.
      if (adapter instanceof CompositeVoteAdapter) {
        adapter.onSourceStatus('clicker', setClickerStatus);
        adapter.onSourceStatus('socket', setSocketStatus);
      } else {
        adapter.onStatusChange(setVoteStatus);
      }
      adapter.onPlayerIdentified((phone, name) =>
        setServerNames((prev) => (prev[phone] === name ? prev : { ...prev, [phone]: name })),
      );
      adapter.onPlayerJoined((phone, name) => {
        addConnected(phone, name);
        // מצביע שאין לו שם במרשם — אולי השם נוסף בבונה אחרי שהקובץ נטען.
        if (
          fetchLatestGameRef.current !== undefined &&
          shouldRefreshForVoter(rosterRef.current, phone, name, askedVotersRef.current)
        ) {
          askedVotersRef.current.add(phone.trim());
          rosterRefreshRef.current?.request();
        }
      });
      // אירועי ההקשה הגולמיים מהטלפון — שני שימושים:
      //   1. שלט המנחה: כל לחיצה של המנחה היא פקודה (0–6), בכל שלב במשחק —
      //      גם כשאין חלון הצבעה פתוח, וגם לחיצות חוזרות על אותו מקש.
      //   2. לוג אבחון: הערך הגולמי שהטלפון שלח + לאיזו תשובה הוא ממופה
      //      (לפי answer.id) — נרשם רק בזמן הצבעה, שלא יציף את הלוג.
      adapter.onRawVote((raw: RawVote) => {
        const phone = String(raw.phone ?? '').trim();
        const n = Number(raw.vote);
        if (hostVoterIdRef.current !== '' && phone === hostVoterIdRef.current) {
          if (!Number.isInteger(n) || n < 0 || n > 6) return;
          if (startupModalRef.current) return; // חלון פתיחה פתוח — ראו startupModal
          debugLog('command', `שלט מנחה (טלפון): מקש ${raw.vote}`, { stage: stageRef.current });
          runHostCommandRef.current(n);
          return;
        }
        if (engine.getState().phase !== 'voting') return;
        const slide = engine.getCurrentSlide();
        const match = slide.question.answers.find((a) => a.id === n);
        const answerText = match ? match.ans.trim().slice(0, 40) : '⚠ אין תשובה עם id זה';
        debugLog('vote', `הצבעה גולמית מהטלפון: "${raw.vote}" → id=${n} → ${answerText}`, {
          phone: raw.phone,
          rawVote: raw.vote,
          mappedAnswerId: n,
          slideId: slide.id,
          slideType: slide.type,
          answerText: match?.ans ?? null,
        });
      });
      void adapter.connect(roomId);
    } else {
      setVoteStatus('connected');
      void adapter.connect('replay');
    }
    return () => adapter.disconnect();
  }, [adapter, engine, roomId, addConnected]);

  // ווליום
  useEffect(() => audio.setVolume(volume), [audio, volume]);

  // ניקוי האודיו בעזיבת המשחק (החלפת משחק/דמו) — עצירה והסרת מאזיני ה-unlock,
  // שאחרת מצטברים על window בכל mount.
  useEffect(() => () => audio.dispose(), [audio]);

  // -------------------------------------------------------------------------
  // קריינות: ווליום/השתקה (העדפת מפעיל), מצב דיבור, ניקוי, וטעינה מוקדמת.
  // -------------------------------------------------------------------------
  // השמירה עצמה רק בשינוי של המפעיל (setNarrationMuted / setNarrationVolume) —
  // משחק בלי קריינות, או משחק שלא נגעו בו, לא כותב כלום לאחסון.
  useEffect(() => {
    narration.setVolume(narrationVolume);
  }, [narration, narrationVolume]);

  useEffect(() => {
    narration.setMuted(narrationMuted);
  }, [narration, narrationMuted]);

  useEffect(() => narration.onSpeakingChange(setNarrationSpeaking), [narration]);

  useEffect(() => {
    const off = narration.onBusyChange(setNarrationBusy);
    setNarrationBusy(narration.getBusy());
    return off;
  }, [narration]);

  useEffect(() => {
    const off = narration.onUnlock(() => setNarrationUnlocked(true));
    // ייתכן שנפתח בין הרינדור הראשון למנוי (הקשר שרץ מיד בטעינה המוקדמת).
    if (narration.isUnlocked()) setNarrationUnlocked(true);
    return off;
  }, [narration]);

  // שעון הלובי — קיים רק במסך הפתיחה ורק כשיש קריינות. נעצר (ומתנקה) ברגע
  // שהמשחק מתחיל, ולכן אינו מוסיף ולו רינדור אחד למהלך המשחק.
  useEffect(() => {
    if (!narrationActive || stage !== 'opening') return;
    const startedAt = Date.now();
    setLobbyElapsedMs(0);
    const id = window.setInterval(() => setLobbyElapsedMs(Date.now() - startedAt), LOBBY_SAMPLE_MS);
    return () => window.clearInterval(id);
  }, [narrationActive, stage]);

  // ניקוי בעזיבת המשחק — עצירה, הסרת מאזינים וסגירת ה-AudioContext.
  useEffect(() => () => narration.dispose(), [narration]);

  // הנמכת סאונד המשחק בזמן שהקריין מדבר — **רק** כש-duck דלוק בקובץ. ברירת
  // המחדל היא שהקריינות היא שכבה נפרדת שאינה נוגעת בסאונד הקיים.
  const narrationDuck = game.setting.narration?.duck === true;
  useEffect(() => {
    if (!narrationActive || !narrationDuck) return;
    audio.setVolume(narrationSpeaking ? volume * NARRATION_DUCK : volume);
  }, [narrationActive, narrationDuck, narrationSpeaking, volume, audio]);

  // טעינה מוקדמת: בנק הביטויים, שמות הקבוצות וקטעי השקופית הראשונה, ברקע ובלי
  // לחסום דבר. שם קבוצה שנכשל כאן כבר ידוע כשמסך הקבוצות עולה (playableGroupClips).
  useEffect(() => {
    if (!narrationActive) return;
    const g = engine.getGame();
    const first = g.questions[0];
    void narration.preload([
      ...bankClips(g),
      ...groupNameClips(g),
      ...hostClips(g),
      ...(first ? slideNarrationClips(first) : []),
    ]);
  }, [narrationActive, engine, narration]);

  // ...ובכל כניסה לשקופית — הקטעים של השקופית הבאה.
  useEffect(() => {
    if (!narrationActive) return;
    const questions = engine.getGame().questions;
    const index = questions.findIndex((q) => q.id === state.currentSlideId);
    const next = index >= 0 ? questions[index + 1] : undefined;
    if (next) void narration.preload(slideNarrationClips(next));
  }, [narrationActive, state.currentSlideId, engine, narration]);

  // מדיה חוסמת (openMedia/endMedia) מתנגנת עם הקול שלה דרך הנגן — היא בלעדית,
  // ולכן עוצרת כל סאונד-ערוץ שמתנגן (בדיוק כמו שסאונד חדש עוצר את הקודמים).
  // בלי זה, סאונד ערוץ (למשל חשיפת תשובה) יכול להתערבב עם וידאו הסיום.
  // מתחת לטבלת המובילים המדיה ממתינה (MediaPauseContext), ולכן מוזיקת הטבלה
  // נשארת. העצירה קורית כשהטבלה יורדת והמדיה באמת מתחילה.
  useEffect(() => {
    if (stage === 'playing' && state.activeMedia !== null && !leadersOverlay) audio.stopAll();
  }, [stage, state.activeMedia, leadersOverlay, audio]);

  // סוף המשחק במנוע → מסך זוכים
  useEffect(() => {
    if (stage === 'playing' && state.phase === 'ended') {
      setLeadersOverlay(false);
      setStage('winners');
    }
  }, [stage, state.phase]);

  // כניסה למסך המנצחים — מתחילים בלי אף מקום חשוף (המנחה חושף אחד-אחד ברווח).
  useEffect(() => {
    if (stage === 'winners') setWinnersRevealed(0);
  }, [stage]);

  // הרגע שבו המקום הראשון נחשף (המקום האחרון בסדר החשיפה) — לשמירה על התיפוף שלו.
  useEffect(() => {
    if (stage !== 'winners') return;
    const total = winnersShownCount(engine.getWinners(engine.getGame().setting.multiWinners).length);
    championAtRef.current = total > 0 && winnersRevealed >= total ? performance.now() : -Infinity;
  }, [stage, winnersRevealed, engine]);

  // ...והרגע שבו השם שלו כבר על המסך: המסך מתופף לפניו, והקריין מכריז עליו רק אחרי
  // התיפוף (WINNERS_CHAMPION_SPEAK_MS). צעד אחורה או יציאה מהמסך מכבים את הדגל.
  useEffect(() => {
    setChampionShown(false);
    if (stage !== 'winners') return;
    const total = winnersShownCount(engine.getWinners(engine.getGame().setting.multiWinners).length);
    if (total === 0 || winnersRevealed < total) return;
    const id = window.setTimeout(() => setChampionShown(true), WINNERS_CHAMPION_SPEAK_MS);
    return () => window.clearTimeout(id);
  }, [stage, winnersRevealed, engine]);

  // קהל סינתטי: מזרים snapshots מצטברים בזמן הצבעה, לפי קונפיגורציית הדמו
  useEffect(() => {
    if (!votingActive || !syntheticCrowd) return;
    if (!(adapter instanceof ReplayAdapter)) return; // רק במצב דמו
    const replay = adapter;
    const plan = planCrowdVotes(slide, {
      voterCount: crowdConfig.voterCount,
      speedFactor: crowdConfig.speedFactor,
      correctBias: crowdConfig.correctBias,
    });
    const openedAt = Date.now();
    let seq = Date.now(); // seq גדל בין חלונות הצבעה חוזרים של אותה שקופית
    const interval = window.setInterval(() => {
      if (pausedRef.current) return; // הזמן קפוא בעצירה
      const elapsed = Date.now() - openedAt - pausedAccumMsRef.current;
      replay.emit(snapshotAt(plan, slide.id, elapsed, ++seq));
    }, crowdConfig.intervalMs);
    return () => window.clearInterval(interval);
  }, [votingActive, state.currentSlideId, syntheticCrowd, adapter, slide, crowdConfig]);

  // שרת אמיתי (סוקט): פותח חלון הצבעה בגבולות ההצבעה של השקופית, וגם בזמן מסך
  // ההתחברות לקבוצות — כדי שהקשות השחקנים יתקבלו תמיד (גם בין שאלה לשאלה), לא
  // רק בזמן הצבעה על שאלה. אחרת השרת שולח הקשות אך הן נזרקות (אין חלון פתוח).
  useEffect(() => {
    if (!isLiveVoteAdapter(adapter)) return;
    const windowOpen = votingActive || connectCategory !== null;
    adapter.setActiveSlide(windowOpen ? slide.id : null);
  }, [adapter, votingActive, connectCategory, slide.id]);

  // לובי בדמו: מדמה שחקנים שמתחברים בזמן מסך ההתחברות (באונליין ההתחברות
  // אמיתית דרך player/joined מהסוקט).
  useEffect(() => {
    if (stage !== 'opening' || !syntheticCrowd) return;
    const max = Math.min(crowdConfig.voterCount, 80);
    let i = 0;
    const interval = window.setInterval(() => {
      i += 1;
      if (i > max) {
        window.clearInterval(interval);
        return;
      }
      addConnected(`משתתף ${i}`);
    }, 140);
    return () => window.clearInterval(interval);
  }, [stage, syntheticCrowd, crowdConfig.voterCount, addConnected]);

  // -------------------------------------------------------------------------
  // מעברים אוטומטיים (autoTransition) — מבצע אוטומטית את השלב הבא לפי הדגלים:
  // הצגת השאלה+תשובות · פתיחת הטיימר · חשיפת התשובה הנכונה · מעבר לשקופית הבאה.
  // בכל רגע נבחרת פעולה אחת; לחיצת מפעיל ידנית פשוט מקדימה את אותה פעולה.
  // -------------------------------------------------------------------------
  const autoT = settings.autoTransition;
  const autoTRef = useRef(autoT);
  autoTRef.current = autoT;

  // שכבה חוסמת פתוחה (מובילים / פירוט הצבעות / מצב קבוצות / הגדרות / תפריט /
  // שמות) — המשחק "נעצר": המעברים האוטומטיים לא מתקדמים והטיימר קופא, וממשיכים
  // מאותה נקודה בדיוק כשהיא נסגרת. כך לא "מפסידים שאלה" כשמוצג מסך אחר.
  const overlayActive =
    leadersOverlay ||
    votesOverlay ||
    groupsOverlay ||
    betOverlay || // תוצאות ההימור — המשחק ממתין עד רווח
    correctOverlay || // «כל מי שענה נכון» — המשחק ממתין עד רווח
    doubleOverlay || // «תוצאת הדאבל» — המשחק ממתין עד רווח
    boardOverlay ||
    boardPending !== null || // הלוח מחושב וממתין לרווח — לא מדלגים עליו אוטומטית
    elimOverlay ||
    elimIntro ||
    elimPending !== null || // מסך ההדחה ממתין לרווח — לא מדלגים עליו אוטומטית
    raffle !== null ||
    connectCategory !== null ||
    boardSetupPrompt || // «אין קבוצות למרוץ» — ממתינים להחלטת המפעיל
    settingsOpen ||
    rosterOpen ||
    captureOn || // קליטת שלטים — המשחק ממתין, לא מתקדם מאחורי הגב
    lobbyOverlay || // מסך התחברות (X) — הטיימר קופא, וממשיכים ברווח
    winnersPreview || // תצוגת המנצחים המקדימה (W) — ממשיכים ב-W או ב-2
    menuOpen;
  overlayActiveRef.current = overlayActive;

  // -------------------------------------------------------------------------
  // הבמאי של הקריינות (ENGINE-narration.md): אפקט אחד שאוסף את מה שמוצג על
  // המסך מה-state הקיים, מריץ את narrationStep (טהור) ומזין את הנגן. רץ אחרי
  // אפקט איפוס-החשיפה של כניסה לשקופית, ולכן לעולם לא מקריא מצב ישן.
  // -------------------------------------------------------------------------
  /** איזו שכבה פתוחה מבחינת הקריין: שתיים מוקראות, כל השאר = שקט. */
  const narrationOverlay: NarrationOverlay = betOverlay
    ? 'betResults'
    : leadersOverlay
      ? 'leaders'
      : groupsOverlay
        ? 'groups'
        : raffle !== null
          ? 'raffle'
          : boardOverlay
            ? 'board'
            : votesOverlay ||
                correctOverlay ||
                doubleOverlay ||
                boardPending !== null ||
                elimOverlay ||
                elimIntro ||
                elimPending !== null ||
                connectCategory !== null ||
                boardSetupPrompt ||
                settingsOpen ||
                rosterOpen ||
                captureOn ||
                lobbyOverlay ||
                menuOpen
              ? 'other'
              : 'none';
  const narrationMemoryRef = useRef(emptyNarrationMemory(narrationSeed()));

  useEffect(() => {
    if (!narrationActive) return;
    // בקומיט של מעבר שקופית, `state.currentSlideId` כבר חדש אבל `reveal` עדיין
    // של השקופית הקודמת (האיפוס קורה ב-effect ומגיע קומיט אחד אחריו). לתת
    // לבמאי את הצמד הלא-מתאים היה מסמן את השאלה והתשובות כ"כבר נאמרו" ומבטל
    // מיד את המשפט שהתחיל — כלומר שקט מלא מהשקופית השנייה והלאה. מדלגים על
    // הקומיט הזה ומבטלים את מה שמתנגן; הקומיט הבא כבר מתואם. כך גם בכניסה
    // חוזרת לאותה שקופית, שבה רק מונה הכניסות משתנה.
    if (
      !narrationRevealMatches(revealSlide, state.currentSlideId) ||
      revealEntry !== state.slideEntry
    ) {
      narration.cancel();
      return;
    }
    const g = engine.getGame();
    // קוראים את השקופית לפי ה-state שרונדר (ולא getCurrentSlide), כדי שהקריין
    // ידבר בדיוק על מה שמוצג — גם אם בינתיים הגיעה הצבעה שדחפה state חדש.
    const s = g.questions.find((q) => q.id === state.currentSlideId) ?? engine.getCurrentSlide();
    const narrationSetting = g.setting.narration;
    // מספרי "צדקו / הצביעו" — מחושבים רק ברגע חשיפת התשובה הנכונה, כשההצבעה
    // כבר סגורה; במהלך ההצבעה לא נוגעים ב-votesBySlide.
    let correctCount: number | null = null;
    let votedCount: number | null = null;
    if (state.phase === 'results' && reveal.revealCorrect && isVotableSlide(s) && s.type !== 'bet') {
      const votes = state.votesBySlide[state.currentSlideId];
      if (votes !== undefined) {
        const correctIds = new Set(s.question.answers.filter((a) => a.correct).map((a) => a.id));
        const picks = Object.values(votes);
        votedCount = picks.length;
        correctCount = picks.filter((id) => correctIds.has(id)).length;
      }
    }
    // מחשבים ניקוד רק כשבאמת מציגים מובילים/מנצחים (מיון על כל המשתתפים).
    const leaderRows = narrationOverlay === 'leaders' ? engine.getWinners(3) : [];
    // המנחה האינטראקטיבי (hostRemarks.ts): מי המהיר ביותר שצדק ומי ברצף — רק ברגע
    // החשיפה, כשההצבעה כבר סגורה, ורק כשבקובץ יש מנחה.
    const host = playableHost(g, (url) => narration.hasFailed(url));
    let hostFacts: DisplayedState['hostFacts'] = null;
    if (host !== null && correctCount !== null && correctCount > 0 && isVotableSlide(s)) {
      const correctIds = new Set(s.question.answers.filter((a) => a.correct).map((a) => a.id));
      const votes = state.votesBySlide[state.currentSlideId] ?? {};
      const fastestId =
        correctListOrder(voteOrderRef.current.ids, votes, correctIds, removedRef.current)[0] ?? null;
      const played: { votes: Record<string, number>; correct: Set<number> }[] = [];
      for (const q of g.questions) {
        if (isVotableSlide(q) && q.type !== 'bet' && q.type !== 'survey' && !q.setting.majorityDecides) {
          const v = state.votesBySlide[q.id];
          if (v !== undefined) {
            played.push({ votes: v, correct: new Set(q.question.answers.filter((a) => a.correct).map((a) => a.id)) });
          }
        }
        if (q.id === state.currentSlideId) break;
      }
      const streak = longestLiveStreak(played);
      hostFacts = {
        fastest: fastestId !== null ? displayName(roster, fastestId) : null,
        streak: streak !== null ? { name: displayName(roster, streak.voterId), count: streak.count } : null,
      };
    }
    // דירוג הקבוצות — רק כשמסך הקבוצות מוצג, ובאותה צורה שהמסך עצמו מציג.
    let groups: NarrationGroupStanding[] = [];
    // ב«סולמות וחבלים» המסך מדרג לפי הלוח ולא לפי הניקוד: הקריין שותק בו, כדי
    // שלא יכריז על הקבוצה המובילה בניקוד מעל קבוצה אחרת שניצחה במרוץ.
    if (narrationOverlay === 'groups' && !(isBoardGame && boardRaceReady(roster))) {
      const cats = groupCategories(roster);
      const cat = cats.length > 0 ? cats[((groupsCatIndex % cats.length) + cats.length) % cats.length] : undefined;
      if (cat !== undefined) {
        groups = groupStandings(roster, cat.id, state.scores, state.answerTimes, groupBonus).map(
          (row) => ({ name: row.name, points: row.avgScore }),
        );
      }
    }
    let bet: NarrationBetSummary | null = null;
    if (narrationOverlay === 'betResults') {
      const outcomes = state.betOutcomes[state.currentSlideId] ?? {};
      const summary = betOutcomeSummary(outcomes);
      bet = {
        anyStake: Object.values(outcomes).some((o) => o.stake > 0),
        biggestWin: Math.max(0, summary.biggest?.delta ?? 0),
        biggestLoss: Math.max(0, ...summary.losers.map((l) => -l.delta)),
        leaderScore: engine.getWinners(1)[0]?.score ?? 0,
      };
    }
    const boardMove =
      narrationOverlay === 'board' && isConquestGame
        ? conquest.lastRound.some((row) => row.gained.length > 0)
          ? 'climb'
          : null
        : narrationOverlay === 'board'
        ? board.lastRound.some((row) => row.jump === 'ladder')
          ? 'climb'
          : board.lastRound.some((row) => row.jump === 'snake')
            ? 'fall'
            : null
        : null;
    const display: DisplayedState = {
      stage,
      phase: state.phase,
      slideId: state.currentSlideId,
      slideType: s.type,
      // מה שבאמת פעיל עכשיו, ולא limit.type: חבילת אופליין תמיד "clickers",
      // והמפעיל יכול להצביע בה גם בטלפונים (או רק בהם).
      voteMode: isComposite ? 'both' : useClicker ? 'clickers' : useSocket ? 'phones' : 'none',
      votable: isVotableSlide(s),
      questionOrdinal: questionOrdinal(g, s.id),
      answers: narrationAnswers(s),
      questionClip: s.narration?.question ?? null,
      correctClip: s.narration?.correct ?? null,
      majorityDecides: s.setting.majorityDecides,
      activeMedia: state.activeMedia,
      questionShown: reveal.questionShown,
      answersShown: reveal.answersShown,
      revealCorrect: reveal.revealCorrect,
      // «עצור» רק כשהמנחה עצר. ההקפאה של שכבה חוסמת אינה עצירה מבחינת הקריין:
      // היא מגיעה קומיט אחד אחרי השכבה, והייתה קוטעת את המשפט על השכבה
      // (מובילים, הגרלה) ואומרת «ממשיכים» בסגירה בלי שנאמר שעוצרים.
      timer: timer
        ? {
            remaining: timer.remaining,
            total: timer.total,
            paused: timer.paused && !overlayFrozeRef.current,
          }
        : null,
      overlay: narrationOverlay,
      leaders: leaderRows.map((w) => w.score),
      winners:
        stage === 'winners'
          ? engine
              .getWinners(g.setting.multiWinners)
              .slice(0, WINNERS_MAX)
              .map((w) => w.score)
          : [],
      winnersRevealed,
      championShown,
      functionAction: narrationFunctionAction(s),
      draw: drawNarration,
      duel:
        duelView !== null
          ? {
              round: duelView.round,
              rounds: duelView.rounds,
              roundWinner: duelView.roundWinner,
              champion: duelView.champion,
              loserRemoved: duelView.loserRemoved !== null,
            }
          : null,
      // רק תוצאה של *השקופית הזאת* נחשבת "הפעולה בוצעה" — אחרת שקופית הישרדות
      // שנייה הייתה מכריזה מיד את המספר שנשאר מהשקופית הקודמת.
      functionDone: functionDetail !== '' && functionDetailSlide === state.currentSlideId,
      remaining: connectedIds.length,
      announceQuestionNumber: narrationSetting?.announceQuestionNumber ?? true,
      lobbyElapsedMs: stage === 'opening' ? lobbyElapsedMs : 0,
      connectedCount: connectedIds.length,
      questionTotal: narrationQuestionTotal,
      correctCount,
      votedCount,
      leaderIds: leaderRows.map((w) => w.voterId),
      groups,
      // שם קבוצה שהקטע שלו לא נטען — כאילו אין לו קטע (הבמאי אומר את ההפרש).
      groupClips: playableGroupClips(g, (url) => narration.hasFailed(url)),
      bet,
      boardMove,
      winnersPreview: winnersPreviewRef.current !== null,
      enabled: !narrationMuted,
      // הדגל של הנגן נדלק כבר בתוך הקליק/המקש, לפני ההודעה (שמגיעה אחריו):
      // המסך שאותו אירוע פותח כבר נחשב פתוח, והשאלה הראשונה אינה נזרקת.
      audioUnlocked: narrationUnlocked || narration.isUnlocked(),
      bank: narrationSetting?.bank ?? {},
      host,
      hostFacts,
      leaderNames: leaderRows.map((w) => displayName(roster, w.voterId)),
      connectedNames: host !== null && stage === 'opening' ? connectedIds.map((id) => displayName(roster, id)) : [],
    };
    const decision = narrationStep(display, narrationMemoryRef.current);
    narrationMemoryRef.current = decision.memory;
    if (decision.clips.length > 0) {
      debugLog('narration', decision.events.join(' · '), { clips: decision.clips.length });
      narration.say(decision.clips);
    } else if (decision.cancel) {
      narration.cancel();
    }
  }, [
    narrationActive,
    narrationMuted,
    narrationUnlocked,
    narration,
    engine,
    stage,
    state,
    reveal,
    revealSlide,
    revealEntry,
    timer,
    narrationOverlay,
    winnersRevealed,
    championShown,
    functionDetail,
    functionDetailSlide,
    drawNarration,
    duelView,
    connectedIds,
    lobbyElapsedMs,
    narrationQuestionTotal,
    roster,
    groupsCatIndex,
    groupBonus,
    board,
    conquest,
    isConquestGame,
    isBoardGame,
    isComposite,
    useClicker,
    useSocket,
  ]);

  // הקפאת/הפשרת טיימר ההצבעה בזמן שכבה חוסמת. מכבדים עצירה ידנית (מקש 6): מפשירים
  // רק אם *אנחנו* הקפאנו בגלל השכבה, לא אם המנחה עצר בעצמו.
  useEffect(() => {
    if (engine.getState().phase !== 'voting') return;
    if (overlayActive) {
      if (pausedRemainingMsRef.current === null) {
        pausedRemainingMsRef.current = Math.max(0, deadlineRef.current - Date.now());
        pausedRef.current = true;
        pauseStartedAtRef.current = Date.now();
        overlayFrozeRef.current = true;
        audio.stop('timer');
        setTimer((t) =>
          t
            ? { ...t, remaining: pausedRemainingMsRef.current! / 1000, paused: true, elapsedMs: votingElapsedMs(), sampledAt: Date.now() }
            : t,
        );
      }
    } else if (overlayFrozeRef.current) {
      overlayFrozeRef.current = false;
      if (pausedRemainingMsRef.current !== null) {
        deadlineRef.current = Date.now() + pausedRemainingMsRef.current;
        pausedAccumMsRef.current += Date.now() - pauseStartedAtRef.current;
        pausedRemainingMsRef.current = null;
        pausedRef.current = false;
        audio.play('timer', soundsRef.current.timerMediaSound.src, { loop: true });
        setTimer((t) => (t ? { ...t, paused: false, elapsedMs: votingElapsedMs(), sampledAt: Date.now() } : t));
        releaseHeldVotes();
      }
    }
  }, [overlayActive, engine, audio, votingElapsedMs, releaseHeldVotes]);

  useEffect(() => {
    if (stage !== 'playing' || state.activeMedia !== null || overlayActive) return;
    // הקריין עסוק — טוען משפט או אומר אותו — והמעבר האוטומטי הבא ממתין לסיומו
    // (חשיפת תשובה, פתיחת הצבעה, חשיפת התשובה הנכונה). בלי זה מצב אוטומטי היה
    // חותך כל משפט באמצע, או חושף את התשובה הבאה לפני שהמשפט הקודם בכלל נטען.
    // לחיצה ידנית של המנחה עדיין מקדמת מיד. קטע שלא נטען או לא מדווח שנגמר
    // אינו עוצר את המשחק לנצח — יש תקרה (ראו narrationWait.ts).
    const s = engine.getCurrentSlide();
    const votable = isVotableSlide(s);
    const totalAnswers = s.question.answers.length;

    let action: (() => void) | null = null;
    let label = '';
    let delayMs = AUTO_STEP_MS;

    if (state.phase === 'showing' && votable) {
      if (autoT.showAnswersAfterQuestion && !reveal.questionShown) {
        label = 'הצגת השאלה';
        action = () => {
          setReveal((r) => ({ ...r, questionShown: true }));
          audio.play('showQuestion', sounds.showQuestionMediaSound.src);
        };
      } else if (autoT.showAnswersAfterQuestion && reveal.questionShown && reveal.answersShown < totalAnswers) {
        label = 'חשיפת תשובה';
        action = () => setReveal((r) => ({ ...r, answersShown: r.answersShown + 1 }));
      } else if (autoT.startTimerAfterLastAnswer && reveal.questionShown && reveal.answersShown >= totalAnswers) {
        label = 'פתיחת הצבעה + טיימר';
        action = () => engine.dispatch({ type: 'OPEN_VOTING', at: Date.now() });
      }
    } else if (state.phase === 'showing' && !votable) {
      // «מסך מנצחים» שעוד חושף מקומות: החשיפה האוטומטית (אפקט נפרד, למטה) קודמת
      // למעבר, וההשהיה נספרת מהרגע שהמקום הראשון על המסך (screenWinners.ts).
      if (autoT.nextSlide.active && !autoRevealPending) {
        label = 'שקופית הבאה';
        action = () => engine.dispatch({ type: 'ADVANCE', at: Date.now() });
        delayMs = Math.max(1, autoT.nextSlide.seconds) * 1000 + autoHoldMs;
      }
    } else if (state.phase === 'results') {
      // חשיפת הפילוח/התשובה הנכונה אוטומטית לאחר הטיימר — לכל סוגי השקופיות
      // (trivia/סקר/תמונות), רק אם הדגל דלוק. אחרת נשארים ב-results עד ללחיצה.
      if (autoT.showCorrectAnswerAfterTimer && !reveal.revealCorrect) {
        label = 'חשיפת התשובה/התוצאות';
        action = () => {
          setReveal((r) => ({ ...r, revealCorrect: true }));
          audio.play('inShowAns', sounds.inShowAnsMediaSound.src);
        };
      } else if (autoT.nextSlide.active && reveal.revealCorrect) {
        const outcomes = state.betOutcomes[state.currentSlideId];
        if (correctPendingRef.current()) {
          // קודם «כל מי שענה נכון» (נסגר לבד, ראו למטה), ואחריו ההימור או השקופית הבאה
          label = 'כל מי שענה נכון';
          action = () => {
            correctShownForRef.current = state.currentSlideId;
            setCorrectOverlay(true);
          };
          delayMs = Math.max(1, autoT.nextSlide.seconds) * 1000;
        } else if (doublePendingRef.current()) {
          // קודם «תוצאת הדאבל» (נסגרת לבד, ראו למטה), ואחריה ההימור או השקופית הבאה
          label = 'תוצאת הדאבל';
          action = () => {
            doubleShownForRef.current = state.currentSlideId;
            setDoubleOverlay(true);
            if (doubleWinsTickets(doubleViewRef.current)) audio.playCue('fanfare');
          };
          delayMs = Math.max(1, autoT.nextSlide.seconds) * 1000;
        } else if (
          outcomes !== undefined &&
          Object.keys(outcomes).length > 0 &&
          betShownForRef.current !== state.currentSlideId
        ) {
          // קודם תוצאות ההימור (נסגרות לבד אחרי ההשהיה, ראו למטה), ורק אז השקופית הבאה
          label = 'תוצאות ההימור';
          action = () => {
            betShownForRef.current = state.currentSlideId;
            setBetOverlay(true);
            if (betOutcomeSummary(outcomes).won > 0) audio.playCue('fanfare');
          };
          delayMs = Math.max(1, autoT.nextSlide.seconds) * 1000;
        } else {
          // מעבר אוטומטי לשקופית הבאה — רק אחרי שהפילוח כבר נחשף.
          label = 'שקופית הבאה';
          action = () => engine.dispatch({ type: 'ADVANCE', at: Date.now() });
          delayMs = Math.max(1, autoT.nextSlide.seconds) * 1000;
        }
      }
    }

    if (action === null) return;
    delayMs = narrationSafeDelayMs(delayMs, narratorWaitMs(narratorBusy, Date.now()));
    const fire = action;
    const desc = label;
    const timeout = window.setTimeout(() => {
      debugLog('auto', `מעבר אוטומטי: ${desc}`, { delayMs });
      fire();
    }, delayMs);
    return () => window.clearTimeout(timeout);
  }, [stage, state.phase, state.currentSlideId, state.activeMedia, state.betOutcomes, reveal, autoT, overlayActive, engine, audio, sounds, narratorBusy, autoRevealPending, autoHoldMs]);

  // מעבר אוטומטי של השקופית (setting.automaticSkip, ראו autoSkip.ts): X שניות
  // אחרי שהשקופית סיימה את תפקידה — בשאלה, מחשיפת התשובה — ולא מתחת לשכבה
  // חוסמת או באמצע משפט של הקריין. המעבר הוא הלחיצה הבאה של המנחה, ולכן
  // שאלה שהכריעה הימור מציגה קודם את תוצאות ההימור, כמו ברווח.
  useEffect(() => {
    if (stage !== 'playing') return;
    const delay = autoSkipDelayMs(slide, state.phase, {
      mediaPlaying: state.activeMedia !== null,
      answerRevealed: reveal.revealCorrect,
      covered: overlayActive,
      narratorWaitMs: narratorWaitMs(narratorBusy, Date.now()),
      revealPending: autoRevealPending,
      holdMs: autoHoldMs,
    });
    if (delay === null) return;
    const slideId = state.currentSlideId;
    const phase = state.phase;
    const timeout = window.setTimeout(() => {
      // המנחה (או «השקופית הבאה» של המעברים האוטומטיים) כבר קידם באותו רגע.
      const now = engine.getState();
      if (now.currentSlideId !== slideId || now.phase !== phase || now.activeMedia !== null) return;
      debugLog('auto', 'מעבר אוטומטי של השקופית (automaticSkip)', { delay });
      advanceRef.current();
    }, delay);
    return () => window.clearTimeout(timeout);
  }, [
    stage,
    state.phase,
    state.activeMedia,
    state.currentSlideId,
    slide,
    reveal.revealCorrect,
    overlayActive,
    narratorBusy,
    engine,
    autoRevealPending,
    autoHoldMs,
  ]);

  // «מסך מנצחים» בשקופית פונקציה במעבר אוטומטי (של המשחק או של השקופית): החשיפה
  // ממשיכה לבד, אחד בכל SCREEN_AUTO_REVEAL_MS, ושני המעברים שלמעלה ממתינים עד
  // שכולם על המסך. לחיצה של המנחה פשוט מקדימה את החשיפה הבאה.
  const screenAuto = autoT.nextSlide.active || slide.setting.automaticSkip.active;
  useEffect(() => {
    if (!screenSlideOn || !screenAuto || state.activeMedia !== null || overlayActive) return;
    const delay = screenAutoRevealMs(screenShown, screenTotal);
    if (delay === null) return;
    const slideId = state.currentSlideId;
    const entry = state.slideEntry;
    const timeout = window.setTimeout(
      () => {
        const now = engine.getState();
        if (now.currentSlideId !== slideId || now.slideEntry !== entry || now.activeMedia !== null) return;
        debugLog('auto', 'מעבר אוטומטי: חשיפת מקום במסך המנצחים', { place: screenTotal - screenShown });
        stepScreen(1);
      },
      narrationSafeDelayMs(delay, narratorWaitMs(narratorBusy, Date.now())),
    );
    return () => window.clearTimeout(timeout);
  }, [
    screenSlideOn,
    screenAuto,
    screenShown,
    screenTotal,
    state.activeMedia,
    state.currentSlideId,
    state.slideEntry,
    overlayActive,
    narratorBusy,
    engine,
    stepScreen,
  ]);

  // שקופית «הגרלה» במעבר אוטומטי: הזוכים מוגרלים לבד, אחד אחרי השני
  // (drawAutoDelayMs), ושני המעברים שלמעלה ממתינים עד שההגרלה הסתיימה.
  const drawAutoDelay =
    drawCfg !== null && screenAuto ? drawAutoDelayMs(drawHere.length, drawTotalNow, drawPoolNow.length, drawSpinning) : null;
  useEffect(() => {
    if (drawAutoDelay === null || state.activeMedia !== null || overlayActive) return;
    const slideId = state.currentSlideId;
    const entry = state.slideEntry;
    const timeout = window.setTimeout(
      () => {
        const now = engine.getState();
        if (now.currentSlideId !== slideId || now.slideEntry !== entry || now.activeMedia !== null) return;
        debugLog('auto', 'מעבר אוטומטי: הגרלת זוכה');
        drawNext();
      },
      narrationSafeDelayMs(drawAutoDelay, narratorWaitMs(narratorBusy, Date.now())),
    );
    return () => window.clearTimeout(timeout);
    // drawHere.length נכנס דרך drawAutoDelay; כל זוכה חדש מתזמן מחדש
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawAutoDelay, drawHere.length, state.activeMedia, state.currentSlideId, state.slideEntry, overlayActive, narratorBusy, engine]);

  // במעבר אוטומטי — מסך תוצאות ההימור נסגר לבד אחרי זמן קריאה (ההשהיה של
  // "השקופית הבאה" ועוד שתי שניות), ואז האפקט שלמעלה ממשיך לשקופית הבאה.
  // כמו שם, הזמן נספר רק אחרי שהקריין סיים ("תוצאות ההימור… ההימור הגדול של
  // הסבב… איזו זכייה!" ארוך מחלון של כמה שניות, והסגירה חתכה את סופו).
  useEffect(() => {
    if (stage !== 'playing' || !betOverlay || !autoT.nextSlide.active) return;
    // קטע שלא מדווח שנגמר לא משאיר את המסך לנצח — ראו narrationWait.ts.
    const timeout = window.setTimeout(
      () => setBetOverlay(false),
      betResultsCloseDelayMs(autoT.nextSlide.seconds, narratorWaitMs(narratorBusy, Date.now())),
    );
    return () => window.clearTimeout(timeout);
  }, [stage, betOverlay, autoT, narratorBusy]);

  // «כל מי שענה נכון» במעבר אוטומטי (של המשחק או של השקופית): נסגר לבד אחרי
  // זמן קריאה, ולפחות עמוד שלם לכל עמוד של שמות, ואז המעבר ממשיך כרגיל.
  const correctAutoSeconds = autoT.nextSlide.active
    ? autoT.nextSlide.seconds
    : slide.setting.automaticSkip.active
      ? slide.setting.automaticSkip.seconds
      : null;
  useEffect(() => {
    if (stage !== 'playing' || !correctOverlay || correctAutoSeconds === null) return;
    const timeout = window.setTimeout(
      () => setCorrectOverlay(false),
      correctListCloseDelayMs(
        betResultsCloseDelayMs(correctAutoSeconds, narratorWaitMs(narratorBusy, Date.now())),
        correctListRef.current.length,
      ),
    );
    return () => window.clearTimeout(timeout);
  }, [stage, correctOverlay, correctAutoSeconds, narratorBusy]);

  // טבלת המובילים שנפתחה לבד כל N שאלות (showWinnersListAfter), במעבר אוטומטי של
  // המשחק: נסגרת לבד אחרי זמן קריאה, כמו תוצאות ההימור, והמשחק ממשיך. עד 2026-12
  // היא חיכתה לרווח גם במעבר אוטומטי (בקשת לקוח, «טריוויה חנוכה» של משפחת פוקס).
  // טבלה שהמנחה פתח בעצמו (מקש 1) נשארת עד שהוא סוגר אותה.
  useEffect(() => {
    if (stage !== 'playing' || !leadersOverlay || !leadersAutoOpenedRef.current || !autoT.nextSlide.active) return;
    if (settingsOpen || rosterOpen || menuOpen) return;
    const timeout = window.setTimeout(() => {
      debugLog('auto', 'מעבר אוטומטי: סגירת טבלת המובילים');
      setLeadersOverlay(false);
    }, betResultsCloseDelayMs(autoT.nextSlide.seconds, narratorWaitMs(narratorBusy, Date.now())));
    return () => window.clearTimeout(timeout);
  }, [stage, leadersOverlay, autoT, narratorBusy, settingsOpen, rosterOpen, menuOpen]);

  // מסך המנצחים בסוף המשחק במעבר אוטומטי של המשחק: דירוג הקבוצות שלפניו נסגר לבד
  // אחרי זמן קריאה, והמקומות נחשפים לבד אחד-אחד, בקצב של «מסך מנצחים» באמצע המשחק
  // (screenAutoRevealMs), עד המקום הראשון. שם המסך נשאר: המעבר למסך הניקוד של כולם
  // נשאר ברווח של המנחה. לחיצה של המנחה רק מקדימה את הצעד הבא.
  const finalWinnersTotal =
    stage === 'winners' ? winnersShownCount(engine.getWinners(engine.getGame().setting.multiWinners).length) : 0;
  useEffect(() => {
    if (stage !== 'winners' || !autoT.nextSlide.active) return;
    if (settingsOpen || rosterOpen || menuOpen) return;
    const wait = narratorWaitMs(narratorBusy, Date.now());
    if (groupsOverlay) {
      const timeout = window.setTimeout(() => {
        debugLog('auto', 'מעבר אוטומטי: סגירת דירוג הקבוצות לפני המנצחים');
        setGroupsOverlay(false);
      }, betResultsCloseDelayMs(autoT.nextSlide.seconds, wait));
      return () => window.clearTimeout(timeout);
    }
    const delay = screenAutoRevealMs(winnersRevealed, finalWinnersTotal);
    if (delay === null) return;
    const timeout = window.setTimeout(() => {
      debugLog('auto', 'מעבר אוטומטי: חשיפת מקום במסך המנצחים', { place: finalWinnersTotal - winnersRevealed });
      setWinnersRevealed((n) => Math.min(finalWinnersTotal, n + 1));
    }, narrationSafeDelayMs(delay, wait));
    return () => window.clearTimeout(timeout);
  }, [stage, autoT, groupsOverlay, winnersRevealed, finalWinnersTotal, narratorBusy, settingsOpen, rosterOpen, menuOpen]);

  // «תוצאת הדאבל» במעבר אוטומטי: נסגרת לבד כמו תוצאות ההימור, ועוד כמה שניות
  // לקריאת שורת ההשוואה, ואז המעבר ממשיך כרגיל.
  useEffect(() => {
    if (stage !== 'playing' || !doubleOverlay || correctAutoSeconds === null) return;
    const timeout = window.setTimeout(
      () => setDoubleOverlay(false),
      betResultsCloseDelayMs(correctAutoSeconds, narratorWaitMs(narratorBusy, Date.now())) +
        DOUBLE_EXTRA_READ_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [stage, doubleOverlay, correctAutoSeconds, narratorBusy]);

  // מעבר אוטומטי של מדיה חוסמת (openMedia/endMedia + מסכי מדיה עצמאיים):
  //   • תמונה — מעבר אחרי autoT.media.image.seconds (אם image.active דלוק).
  //   • סרטון/יוטיוב — מטופל ב-onEnded של הנגן (ראו onBlockingMediaEnded), לא כאן.
  // המעבר עצמו הוא advance() — אותה התנהגות כמו לחיצה ידנית על המדיה (openMedia →
  // כניסה לשאלה; endMedia / מסך מדיה → שקופית הבאה).
  useEffect(() => {
    if (stage !== 'playing' || state.activeMedia === null || overlayActive) return;
    const s = engine.getCurrentSlide();
    const src = state.activeMedia === 'open' ? s.openMedia.src : s.endMedia.src;
    if (classifyMediaUrl(src) !== 'image') return; // רק תמונה; וידאו דרך onEnded
    if (!autoT.media.image.active) return;
    const timeout = window.setTimeout(
      () => {
        debugLog('auto', 'מעבר אוטומטי: תמונת מדיה', { seconds: autoT.media.image.seconds });
        advanceRef.current();
      },
      Math.max(1, autoT.media.image.seconds) * 1000,
    );
    return () => window.clearTimeout(timeout);
  }, [stage, state.activeMedia, state.currentSlideId, autoT, overlayActive, engine]);

  // סיום סרטון/יוטיוב חוסם — מעבר אוטומטי רק אם autoT.media.video.playToEnd דלוק.
  // (מחובר ל-onEnded של הנגן דרך SlideView; אם כבוי — הסרטון נשאר עד לחיצה.)
  // מדיה עוצרת מתחת לשכבה חוסמת, אבל אם בכל זאת נגמרה מתחתיה (מרוץ ברגע
  // הפתיחה, או יוטיוב שלא קיבל את פקודת העצירה) — המעבר ממתין שהשכבה תרד.
  // בלי זה הסוף סגר את טבלת המובילים, או קידם את המשחק מתחת לתפריט.
  const mediaEndedUnderCoverRef = useRef<string | null>(null);
  const onBlockingMediaEnded = useCallback(() => {
    if (!autoTRef.current.media.video.playToEnd) return;
    if (overlayActiveRef.current) {
      const st = engine.getState();
      mediaEndedUnderCoverRef.current = `${st.currentSlideId}:${st.activeMedia ?? ''}`;
      return;
    }
    advanceRef.current();
  }, [engine]);
  useEffect(() => {
    const ended = mediaEndedUnderCoverRef.current;
    if (overlayActive || ended === null) return;
    mediaEndedUnderCoverRef.current = null;
    // רק אם עדיין באותה מדיה (המנחה לא עבר הלאה בינתיים)
    if (
      stage === 'playing' &&
      state.activeMedia !== null &&
      ended === `${state.currentSlideId}:${state.activeMedia}`
    )
      advanceRef.current();
  }, [overlayActive, stage, state.currentSlideId, state.activeMedia]);

  // -------------------------------------------------------------------------
  // סאונד לפי מצב (SPEC סעיף 9): התחברות / מנצחים / רשימת זוכים / מובילים
  // -------------------------------------------------------------------------

  // התלות היא בקובץ עצמו ולא באובייקט הסאונדים: עדכון של המשחק בזמן שהוא רץ
  // (Shift+R, עדכון שנשלח למנוע) יוצר אובייקט חדש, וזה היה מתחיל את המוזיקה
  // מההתחלה — גם אצל הצופים. קובץ שבאמת השתנה עדיין מתחלף.
  const stageSoundSrc =
    stage === 'opening'
      ? sounds.playersConnectingMediaSound.src
      : stage === 'winners'
        ? sounds.winnersMediaSound.src
        : stage === 'scoreboard'
          ? sounds.winnersListMediaSound.src
          : null;
  useEffect(() => {
    if (stage === 'opening') {
      audio.play('playersConnecting', stageSoundSrc, { loop: true });
      return () => audio.stop('playersConnecting');
    }
    if (stage === 'winners') {
      audio.play('winners', stageSoundSrc);
      return () => audio.stop('winners');
    }
    if (stage === 'scoreboard') {
      audio.play('winnersList', stageSoundSrc);
      return () => audio.stop('winnersList');
    }
    return undefined;
  }, [stage, audio, stageSoundSrc]);

  // מסך מובילים באמצע המשחק (פקודה 1) — סאונד רשימת הזוכים
  const leadersSoundSrc = sounds.winnersListMediaSound.src;
  useEffect(() => {
    if (!leadersOverlay) return;
    audio.play('winnersList', leadersSoundSrc);
    return () => audio.stop('winnersList');
  }, [leadersOverlay, audio, leadersSoundSrc]);

  // שקופית «מסך» (טבלת מובילים / מסך מנצחים) — המנגינה שלה (screenSound.ts). כשהמנחה
  // פותח עליה את שכבת המובילים, השכבה מנגנת באותו ערוץ.
  const screenSoundSrc = stage === 'playing' ? screenSlideSoundSrc(slide, sounds.winnersListMediaSound.src) : '';
  useEffect(() => {
    if (screenSoundSrc === '' || leadersOverlay) return;
    audio.play('winnersList', screenSoundSrc);
    return () => audio.stop('winnersList');
  }, [screenSoundSrc, leadersOverlay, audio, state.currentSlideId, state.slideEntry]);

  // כיסוי עם צליל משלו ירד (מסך הפתיחה, טבלת המובילים, מסכי הסיום) — צליל
  // הצגת השאלה, אם השאלה עלתה מאחוריו ועדיין במצב "רק עלתה". בלי זה שאלה 1
  // והשאלה שאחרי טבלת המובילים האוטומטית עלו בלי הצליל (ראו questionSound.ts).
  // צליל הכיסוי נעצר ב-cleanup של האפקטים שלמעלה, ו-React מריץ את כל ה-cleanup
  // של קומיט לפני האפקטים שלו — כך שהצליל כאן לא נעצר מיד אחרי שהתחיל.
  const questionCovered = questionSoundCovered(stage, leadersOverlay);
  const questionCoveredRef = useRef(questionCovered);
  useEffect(() => {
    const wasCovered = questionCoveredRef.current;
    questionCoveredRef.current = questionCovered;
    const st = engine.getState();
    const r = revealRef.current;
    const replay = replayQuestionSound({
      wasCovered,
      covered: questionCovered,
      slideChanged: revealSlide !== st.currentSlideId || revealEntry !== st.slideEntry,
      view: {
        votable: isVotableSlide(engine.getCurrentSlide()),
        phase: st.phase,
        activeMedia: st.activeMedia,
        questionShown: r.questionShown,
        answersShown: r.answersShown,
        revealCorrect: r.revealCorrect,
      },
    });
    // בלי קובץ לצליל השאלה אין מה לנגן — ו-play ריק היה עוצר כל מה שמתנגן,
    // למשל מחיאות כפיים שהתחילו מתחת לטבלה.
    const src = soundsRef.current.showQuestionMediaSound.src;
    if (replay && src !== null && src.trim() !== '') audio.play('showQuestion', src);
  }, [questionCovered, revealSlide, revealEntry, engine, audio]);

  // -------------------------------------------------------------------------
  // "סולמות וחבלים קבוצתי": בסיום חשיפת התשובה מחשבים את הסבב (אחוז הצלחה לכל
  // קבוצה → צעדים → סולם/חבל) ומעלים את הלוח. האפקט תופס את כל דרכי החשיפה
  // (ידנית, אוטומטית, וחשיפה-מלאה) באופן אחיד, ורץ פעם אחת לכל שקופית.
  // -------------------------------------------------------------------------
  const isSnakesGame =
    engine.getGame().setting.gameType === 'snakes_ladders_team' || engine.getGame().setting.gameType === 'conquest_team';
  const boardDoneRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isSnakesGame || stage !== 'playing') return;
    // חייבים גם phase === 'results': במעבר שקופית יש רינדור-ביניים שבו
    // currentSlideId כבר החדש אך revealCorrect עדיין true מהשקופית הקודמת.
    // בלי התנאי הזה הסבב היה מחושב מוקדם ו"צורך" את השקופית החדשה, וכשהחשיפה
    // האמיתית שלה הגיעה — הלוח כבר לא היה נפתח.
    if (state.phase !== 'results' || !reveal.revealCorrect) return;
    const slide = engine.getCurrentSlide();
    if (!isVotableSlide(slide)) return;
    if (boardDoneRef.current === state.currentSlideId) return; // כבר חושב לשקופית הזו
    const categoryId = boardCategoryId(rosterRef.current);
    if (categoryId === null) return; // אין חלוקה לקבוצות — אין מרוץ
    const correctIds = slide.question.answers.filter((a) => a.correct).map((a) => a.id);
    const isConquest = engine.getGame().setting.gameType === 'conquest_team';
    // «כיבוש שטחים»: סקר (בלי תשובה נכונה) אינו סבב, והמפה לא נפתחת אחריו.
    if (isConquest && !countsForConquest(correctIds)) return;
    boardDoneRef.current = state.currentSlideId;
    const votes = state.votesBySlide[state.currentSlideId] ?? {};
    // מי שענה ועוד אינו בקבוצה (הצטרף אחרי מסך ההתחברות, או לא הקיש בו) משובץ
    // עכשיו לקבוצה הקטנה, ונספר כבר בסבב הזה.
    const assigned = autoAssignToTeams(rosterRef.current, categoryId, Object.keys(votes));
    if (assigned !== rosterRef.current) {
      rosterRef.current = assigned;
      updateRoster(assigned);
    }
    if (isConquest) {
      setConquest(
        playConquestRound({
          roster: assigned,
          categoryId,
          votes,
          correctAnswerIds: correctIds,
          settings: engine.getGame().setting.gameTypeSettings.conquest,
          seed: state.currentSlideId,
          state: conquestRef.current,
        }),
      );
    } else {
      const next = playRound({
        roster: assigned,
        categoryId,
        votes,
        correctAnswerIds: correctIds,
        progression: engine.getGame().setting.gameTypeSettings.snakesLadders.progression,
        seed: state.currentSlideId, // דטרמיניסטי — רענון/גיבוי מציגים אותו לוח
        board: boardRef.current,
      });
      setBoard(next);
    }
    // לא נפתח כאן: קודם התשובה הנכונה על המסך, והלוח ממתין לרווח הבא (advance).
    setBoardPending(state.currentSlideId);
  }, [isSnakesGame, stage, state.phase, reveal.revealCorrect, state.currentSlideId, state.votesBySlide, engine, updateRoster]);

  // -------------------------------------------------------------------------
  // «חידון חילוץ» (rescueQuiz.ts): בחשיפת התשובה הנכונה, מי שהוסר וצדק חוזר
  // למשחק — פעם אחת לכל שקופית, בכל דרכי החשיפה (ידנית או אוטומטית).
  // -------------------------------------------------------------------------
  const rescueDoneRef = useRef<Record<number, string[]>>({});
  const [rescueShown, setRescueShown] = useState<{ slideId: number; ids: string[] } | null>(null);
  useEffect(() => {
    if (stage !== 'playing') return;
    if (state.phase !== 'results' || !reveal.revealCorrect) return;
    const slide = engine.getCurrentSlide();
    if (slide.id !== state.currentSlideId) return;
    const cfg = rescueQuizOf(slide);
    if (cfg === null) return;
    const done = rescueDoneRef.current[slide.id];
    if (done !== undefined) {
      setRescueShown({ slideId: slide.id, ids: done });
      return;
    }
    const correctIds = new Set(slide.question.answers.filter((a) => a.correct).map((a) => a.id));
    const ids = rescueSelect(
      cfg,
      voteOrderRef.current.ids,
      state.votesBySlide[slide.id] ?? {},
      correctIds,
      removedRef.current,
    );
    rescueDoneRef.current[slide.id] = ids;
    if (ids.length > 0) {
      const next = new Set(removedRef.current);
      for (const id of ids) next.delete(id);
      removedRef.current = next;
      engine.restoreVoters(ids);
      if (cfg.score === 'zero') {
        const scores = engine.getState().scores;
        for (const id of ids) {
          const points = scores[id] ?? 0;
          if (points !== 0) engine.adjustScore(id, -points);
        }
      }
    }
    setRescueShown({ slideId: slide.id, ids });
    debugLog('game', `«חידון חילוץ» — חזרו למשחק ${ids.length}`);
  }, [stage, state.phase, reveal.revealCorrect, state.currentSlideId, state.votesBySlide, engine]);
  // ההודעה מוצגת רק כל עוד התשובה חשופה באותה שקופית.
  const rescueBanner =
    rescueShown !== null &&
    stage === 'playing' &&
    state.phase === 'results' &&
    reveal.revealCorrect &&
    rescueShown.slideId === state.currentSlideId
      ? rescueShown.ids
      : null;

  // -------------------------------------------------------------------------
  // החלפת מספר של משתתף (לשונית השמות, גם ממסך המנחה): שלט שנגמרה לו הסוללה
  // באמצע משחק, או טלפון אחר. כל מה שהמשתתף צבר עובר למספר החדש — ניקוד,
  // הצבעות, מקום בטבלת המובילים ובמנצחים, זוכה בהגרלה, קבוצות וקובץ התוצאות —
  // וכך בכל החלפה נוספת. בהחלפה בין שני שמות (`swap`) כל אחד מקבל את המספר של
  // השני, עם כל מה שצבר. השינוי נשמר במחשב ונשלח לבונה כשיש חיבור.
  // -------------------------------------------------------------------------
  const renumberVoter = useCallback(
    (rawFrom: string, rawTo: string, swap = false) => {
      const from = rawFrom.trim();
      const to = rawTo.trim();
      const res = renumberPlayer(rosterRef.current, from, to, swap);
      if (res.error !== undefined) {
        debugLog('game', `החלפת מספר ${from} → ${to} לא נעשתה (${res.error})`);
        return res;
      }
      const map: IdMap = renumberMap(from, to, res.kind === 'swap');
      updateRoster(res.roster);
      rosterRevRef.current += 1;
      // המנוע: בהחלפה דרך מזהה זמני, כדי ששני הצדדים לא יתמזגו.
      if (res.kind === 'swap') {
        const tmp = `~renumber-${Date.now()}`;
        engine.renameVoter(from, tmp);
        engine.renameVoter(to, from);
        engine.renameVoter(tmp, to);
      } else {
        engine.renameVoter(from, to);
      }
      // מה שהמארח מחזיק לפי מספר
      admittedRef.current = mapSet(admittedRef.current, map);
      removedRef.current = mapSet(removedRef.current, map);
      askedVotersRef.current = mapSet(askedVotersRef.current, map);
      const order = voteOrderRef.current;
      const ids = mapList(order.ids, map);
      voteOrderRef.current = { ids, seen: mapSet(order.seen, map) };
      rescueDoneRef.current = mapIdLists(rescueDoneRef.current, map);
      const draws = mapDrawResults(drawResultsRef.current, map);
      drawResultsRef.current = draws;
      setDrawResults(draws);
      setAnswerers((prev) => mapList(prev, map));
      setCorrectAnswerers((prev) => mapList(prev, map));
      setConnectedIds((prev) => mapList(prev, map));
      setLobbyIds((prev) => mapList(prev, map));
      // ההצבעות של השקופית הנוכחית שמקור ההצבעות עוד יחזיר עם המספר הישן
      voterAliasRef.current = composeMap(voterAliasRef.current, map);
      if (pendingVoteRef.current !== null) pendingVoteRef.current = aliasSnapshot(pendingVoteRef.current, map);
      if (heldVoteRef.current !== null) heldVoteRef.current = aliasSnapshot(heldVoteRef.current, map);
      if (res.moved.length > 0) onMoveClickers?.(res.moved);
      debugLog('game', `החלפת מספר: ${from} → ${to}${res.kind === 'swap' ? ' (החלפה בין שני שמות)' : ''}`, {
        kind: res.kind,
        moved: res.moved.length,
      });
      return res;
    },
    [engine, updateRoster, onMoveClickers],
  );
  const renumberVoterRef = useRef(renumberVoter);
  renumberVoterRef.current = renumberVoter;

  /**
   * פתיחת המרוץ: בכניסה הראשונה למשחק (לא בשחזור מאמצע) נפתח מסך ההתחברות
   * לקבוצות, כדי שמי שמצטרף מהטלפון או מהשלט יבחר קבוצה במספר. כשהקבוצות כבר
   * מלאות מהבונה (שני חברים לפחות בשתי קבוצות) הוא לא נפתח. בלי שתי קבוצות
   * בכלל — חלון שמציע ליצור ארבע קבוצות או להמשיך בלי מרוץ.
   */
  const boardIntroDoneRef = useRef(false);
  useEffect(() => {
    if (!isSnakesGame || stage !== 'playing' || boardIntroDoneRef.current) return;
    boardIntroDoneRef.current = true;
    const st = engine.getState();
    if (st.slidesCompleted.length > 0 || st.currentSlideIndex > 0) return; // שחזור מאמצע המשחק
    const r = rosterRef.current;
    if (boardRaceReady(r)) return;
    const catId = boardCategoryId(r);
    const cat = catId === null ? undefined : r.categories.find((c) => c.id === catId);
    if (cat !== undefined && cat.groups.length >= 2) {
      boardConnectRef.current = true;
      setConnectCategory(cat.id);
    } else setBoardSetupPrompt(true);
  }, [isSnakesGame, stage, engine]);

  // -------------------------------------------------------------------------
  // «הדחה» (gameType: elimination): מי שצובר את מכסת הטעויות יוצא, והאחרון
  // שנשאר מנצח. הכול נגזר מההצבעות ומסדר השקופיות (src/app/elimination.ts),
  // ולכן שחזור מגיבוי, רענון וחזרה אחורה מקבלים בדיוק אותו מצב בלי שמירה.
  //   elimBefore — עד לפני השקופית הנוכחית: מי רשאי להצביע בה (סינון ההקשות).
  //   elimFull   — כולל השקופית הנוכחית אחרי חשיפת התשובה: מסך ההדחה והתג.
  // -------------------------------------------------------------------------
  const isElimination = setting.gameType === 'elimination';
  const elimLimit = setting.gameTypeSettings.elimination.strikes;
  const elimActiveRef = useRef(isElimination);
  elimActiveRef.current = isElimination;
  const elimIgnore = useMemo(() => {
    const ids = new Set(removedRef.current);
    if (hostVoterId !== '') ids.add(hostVoterId);
    return ids;
    // removedRef משתנה יחד עם ההצבעות (removeVoters מעדכן את state), ולכן state.votesBySlide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostVoterId, state.votesBySlide]);
  const elimBefore = useMemo(() => {
    if (!isElimination) return emptyElimination(elimLimit);
    const completed = new Set(state.slidesCompleted);
    return computeElimination({
      slides: engine.getGame().questions,
      votesBySlide: state.votesBySlide,
      decided: (id) => completed.has(id),
      limit: elimLimit,
      beforeIndex: state.currentSlideIndex,
      ignore: elimIgnore,
    });
  }, [isElimination, elimLimit, engine, state.slidesCompleted, state.votesBySlide, state.currentSlideIndex, elimIgnore]);
  const elimBeforeRef = useRef(elimBefore);
  elimBeforeRef.current = elimBefore;
  const elimFull = useMemo(() => {
    if (!isElimination) return emptyElimination(elimLimit);
    const completed = new Set(state.slidesCompleted);
    const currentDecided = state.phase === 'results' && reveal.revealCorrect;
    return computeElimination({
      slides: engine.getGame().questions,
      votesBySlide: state.votesBySlide,
      decided: (id) => completed.has(id) || (currentDecided && id === state.currentSlideId),
      limit: elimLimit,
      beforeIndex: state.currentSlideIndex + 1,
      ignore: elimIgnore,
    });
  }, [isElimination, elimLimit, engine, state.slidesCompleted, state.votesBySlide, state.currentSlideIndex, state.currentSlideId, state.phase, reveal.revealCorrect, elimIgnore]);
  /** האם המשחק הוכרע בשקופית הנוכחית (סגירת מסך ההדחה עוברת למסך המנצחים). */
  const elimDecidedHereRef = useRef(false);
  elimDecidedHereRef.current = isElimination && elimFull.decidedAt !== null && elimFull.decidedAt === state.currentSlideId;
  const elimViewNow = useMemo(
    () => (isElimination ? eliminationView(elimFull, nameOf) : null),
    [isElimination, elimFull, nameOf],
  );

  // הדירוג בסוף: מי שנשאר קודם, אחריו מי שהודח מאוחר יותר (GameEngine.getWinners).
  useEffect(() => {
    engine.setRankBoost(isElimination ? eliminationRank(elimFull) : null);
  }, [engine, isElimination, elimFull]);

  // אחרי חשיפת התשובה: אם מישהו הודח, «כולם טעו» או שהמשחק הוכרע — מסך ההדחה
  // ממתין לרווח הבא (לא נפתח מעצמו, כדי שהקהל יראה קודם את התשובה הנכונה).
  useEffect(() => {
    if (!isElimination || stage !== 'playing') return;
    if (state.phase !== 'results' || !reveal.revealCorrect) return;
    if (elimShownForRef.current === state.currentSlideId) return;
    if (!roundWorthShowing(elimFull, state.currentSlideId)) return;
    elimShownForRef.current = state.currentSlideId;
    setElimPending(state.currentSlideId);
  }, [isElimination, stage, state.phase, reveal.revealCorrect, state.currentSlideId, elimFull]);
  // מעבר לשקופית אחרת: המתנה שלא נפתחה מתבטלת (רווח בשקופית אחרת לא יפתח אותה).
  useEffect(() => {
    setElimPending((p) => (p !== null && p !== state.currentSlideId ? null : p));
    setElimOverlay(false);
    if (elimShownForRef.current !== state.currentSlideId) elimShownForRef.current = null;
  }, [state.currentSlideId]);

  /** מסך הכללים: בכניסה הראשונה למשחק (לא בשחזור מאמצע). */
  const elimIntroDoneRef = useRef(false);
  useEffect(() => {
    if (!isElimination || stage !== 'playing' || elimIntroDoneRef.current) return;
    elimIntroDoneRef.current = true;
    const st = engine.getState();
    if (st.slidesCompleted.length > 0 || st.currentSlideIndex > 0) return; // שחזור מאמצע המשחק
    setElimIntro(true);
  }, [isElimination, stage, engine]);

  /** «יצירת 4 קבוצות» בחלון הפתיחה: קבוצות 1–4 ומסך ההתחברות. */
  const createBoardTeams = useCallback(() => {
    const name = engine.getGame().name.trim() || 'קבוצות המשחק';
    const next = ensureBoardTeams(rosterRef.current, ['קבוצה 1', 'קבוצה 2', 'קבוצה 3', 'קבוצה 4'], name);
    rosterRef.current = next;
    updateRoster(next);
    setBoardSetupPrompt(false);
    const catId = boardCategoryId(next);
    if (catId !== null) {
      boardConnectRef.current = true;
      setConnectCategory(catId);
    }
  }, [engine, updateRoster]);

  /** סגירת מסך ההתחברות של המרוץ: מי שמחובר ולא בחר קבוצה משובץ לקבוצה הקטנה. */
  const closeBoardConnect = useCallback(() => {
    const catId = connectCategoryRef.current;
    boardConnectRef.current = false;
    setConnectCategory(null);
    if (catId === null) return;
    const assigned = autoAssignToTeams(rosterRef.current, catId, connectedIdsRef.current);
    if (assigned !== rosterRef.current) {
      rosterRef.current = assigned;
      updateRoster(assigned);
    }
  }, [updateRoster]);
  closeBoardConnectRef.current = closeBoardConnect;

  // הלוח נסגר אוטומטית כשעוזבים את שלב החשיפה (מעבר שקופית וכו'), וגם ההמתנה
  // מתבטלת — כדי שלוח של שקופית קודמת לא ייפתח על השקופית הבאה.
  useEffect(() => {
    if (state.phase !== 'results') {
      setBoardOverlay(false);
      setBoardPending(null);
    }
  }, [state.phase, state.currentSlideId]);

  // פירוט ההצבעות (פקודה 5) ומסך הקבוצות (פקודה 4) רלוונטיים רק בשלב חשיפת
  // התשובה — נסגרים אוטומטית כשעוזבים את שלב ה-results או עוברים שקופית.
  useEffect(() => {
    if (state.phase !== 'results') {
      setVotesOverlay(false);
      setGroupsOverlay(false);
    }
  }, [state.phase, state.currentSlideId]);

  // טבלת מובילים אוטומטית (setting.showWinnersListAfter) — פעם בכל N שאלות
  // שהושלמו קופצת אוטומטית שכבת המובילים (המנחה סוגר אותה ברווח/0 וממשיך).
  // ה-ref הוא הספירה הגבוהה ביותר שכבר טופלה, כך שהטבלה לא נפתחת שוב אחרי
  // חזרה (ראו autoLeaderboardStep) ולא קופצת על שקופיות לא-מצביעות.
  useEffect(() => {
    if (stage !== 'playing' || state.phase === 'ended') return;
    const completed = completedQuestionCount(engine.getGame(), state.slidesCompleted);
    const step = autoLeaderboardStep(
      autoLeadersShownAtRef.current,
      completed,
      engine.getGame().setting.showWinnersListAfter,
    );
    autoLeadersShownAtRef.current = step.handled;
    if (step.show) {
      leadersAutoOpenedRef.current = true;
      setLeadersOverlay(true);
      debugLog('game', `טבלת מובילים אוטומטית אחרי ${completed} שאלות`);
    }
  }, [state.slidesCompleted, state.phase, stage, engine]);

  // דמו: במסך התחברות קבוצות מדמים הצטרפויות אקראיות (בלי קליקר אמיתי) כדי
  // שאפשר יהיה להדגים ולבדוק את המסך. במשחק אמיתי ההקשות מגיעות מהסוקט.
  useEffect(() => {
    if (connectCategory === null || !syntheticCrowd) return;
    const timer = window.setInterval(() => {
      const cat = rosterRef.current.categories.find((c) => c.id === connectCategory);
      const groupCount = cat?.groups.length ?? 0;
      if (groupCount === 0) return;
      const voters: Record<string, number> = {};
      const batch = 3 + Math.floor(Math.random() * 6);
      for (let i = 0; i < batch; i++) {
        // אותו מרחב מזהים כמו קהל ההצבעה בדמו (‏syntheticVotes: "משתתף N"),
        // כדי שהשיוך לקבוצות בדמו יתאים לניקוד ודירוג הקבוצות יעבוד גם בדמו.
        const voterId = `משתתף ${1 + Math.floor(Math.random() * crowdConfig.voterCount)}`;
        voters[voterId] = 1 + Math.floor(Math.random() * groupCount);
      }
      applyGroupPresses(connectCategory, voters);
    }, 500);
    return () => window.clearInterval(timer);
  }, [connectCategory, syntheticCrowd, crowdConfig.voterCount, applyGroupPresses]);

  // -------------------------------------------------------------------------
  // שליטת מפעיל: רווח/0/PageDown = השלב הבא, 2/PageUp = שלב אחורה, ספרות = פקודות מנחה,
  // Backspace = שקופית שלמה אחורה (עם אישור), ESC = תפריט
  // -------------------------------------------------------------------------

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target;
      // הקלדה בשדות טופס לא נחשבת פקודה. (בודקים instanceof Element כי מטרת
      // אירוע מ-window יכולה להיות window עצמו — בלי closest.)
      if (target instanceof Element && target.closest('input, select, textarea')) return;
      // F12 — פתיחה/סגירה של חלונית הדיבוג (עובד תמיד, גם כשתפריט/הגדרות פתוחים)
      if (event.key === 'F12' || event.code === 'F12') {
        event.preventDefault();
        debugLog('command', 'F12 — החלפת חלונית דיבוג');
        setDebugOpen((open) => !open);
        return;
      }
      // צירופים עם Ctrl/Cmd/Alt שייכים לדפדפן (Ctrl+R לרענון, DevTools וכו') —
      // לא חוטפים אותם כדי שלא נחסום פעולות דפדפן בזמן המשחק.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // שלט מצגות (presenterKeys.ts): PageDown = כמו רווח, PageUp = כמו 2.
      // F5 של כפתור «התחלת מצגת» נבלע, ולחיצה ארוכה לא מקדמת כמה שלבים.
      const presenter = presenterAction(event);
      if (presenter !== null) {
        event.preventDefault();
        if (presenter === 'swallow' || event.repeat) return;
      }
      // חלון פתיחה פתוח (startupModal) — המקשים שייכים לו (Tab ו-Enter על
      // הכפתורים שלו), ולא למשחק שמאחוריו.
      if (startupModal) return;
      // מסך התחברות קבוצות פתוח — חוסם שליטת מקלדת במשחק; Escape סוגר אותו
      if (connectCategory !== null) {
        if (
          boardConnectRef.current &&
          (event.key === 'Escape' || event.key === ' ' || event.key === 'Enter' || presenter === 'next')
        ) {
          event.preventDefault();
          closeBoardConnectRef.current();
        } else if (event.key === 'Escape') setConnectCategory(null);
        return;
      }
      // הגרלה מוצגת — כל המקשים חסומים חוץ מסגירה, שלא נתקדם בטעות במשחק.
      if (raffleRef.current !== null) {
        if (
          event.key === 'Escape' ||
          event.key === ' ' ||
          event.key === 'Enter' ||
          presenter === 'next' ||
          event.code === 'KeyR' ||
          event.key === 'r' ||
          event.key === 'R'
        ) {
          event.preventDefault();
          setRaffle(null);
        }
        return;
      }
      // «איך עונים» פתוח: רווח, Esc או H סוגרים, ושאר המקשים חסומים.
      if (joinGuideOpenRef.current) {
        if (
          event.key === 'Escape' ||
          event.key === ' ' ||
          event.key === 'Enter' ||
          presenter === 'next' ||
          event.code === 'KeyH'
        ) {
          event.preventDefault();
          joinGuideShownRef.current = true;
          setJoinGuideOpen(false);
        }
        return;
      }
      if (event.key === 'Escape') {
        // ESC סוגר קודם שכבות פתוחות; אחרת: ב-EXE — אישור יציאה מהמשחק,
        // באונליין/דפדפן — פתיחת/סגירת תפריט המפעיל (כמו קודם).
        if (stageManagerOpen) setStageManagerOpen(false);
        else if (lobbyOverlay) setLobbyOverlay(false);
        else if (captureOn) setCaptureOn(false);
        else if (rosterOpen) setRosterOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (menuOpen) setMenuOpen(false);
        else if (canExit) setExitConfirm((open) => !open);
        else setMenuOpen(true);
        return;
      }
      if (menuOpen || settingsOpen || rosterOpen || exitConfirm || captureOn || stageManagerOpen)
        return;
      // X — מסך התחברות שחקנים מאופס, גם באמצע המשחק. לפי code ולא לפי key,
      // כדי שיעבוד גם כשפריסת המקלדת עברית (שם אותו מקש מפיק 'ס').
      if (event.code === 'KeyX' || event.key === 'x' || event.key === 'X') {
        event.preventDefault();
        debugLog('command', 'X — מסך התחברות מאופס', { stage });
        showResetLobby();
        return;
      }
      // H — «איך עונים» לקהל, בלובי או במסך ההתחברות של X (מיקום פיזי, גם בעברית).
      if (event.code === 'KeyH' && (stage === 'opening' || lobbyOverlay)) {
        event.preventDefault();
        debugLog('command', 'H — «איך עונים»');
        joinGuideShownRef.current = true;
        setJoinGuideOpen(true);
        return;
      }
      // מסך ההתחברות פתוח: רווח ממשיך את המשחק מאיפה שהיה, ותו לא. שאר
      // הפקודות חסומות כדי שלא נתקדם בטעות בזמן שבודקים חיבור שלטים.
      if (lobbyOverlay) {
        if (event.key === ' ' || event.key === 'Enter' || presenter === 'next') {
          event.preventDefault();
          setLobbyOverlay(false);
        }
        return;
      }
      if (presenter === 'next' || presenter === 'back') {
        debugLog('command', presenter === 'next' ? 'שלט מצגות: קדימה' : 'שלט מצגות: אחורה', { stage });
        runHostCommandRef.current(presenter === 'next' ? 0 : 2);
        return;
      }
      if (event.key >= '0' && event.key <= '6') {
        debugLog('command', `שלט: מקש ${event.key}`, { stage });
        // 0/2 מטופלים בתוך advance/goBack לכל שלבי המשחק (כולל מסכי הסיום)
        runHostCommandRef.current(Number(event.key));
        return;
      }
      if (event.key === ' ' || event.key === 'Enter' || event.key === 'ArrowLeft') {
        event.preventDefault();
        debugLog('command', 'קדימה (רווח/Enter)', { stage });
        advance();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        debugLog('command', 'אחורה (חץ)', { stage });
        goBack();
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        if (stage === 'playing') {
          void askConfirm('לחזור שקופית שלמה אחורה?').then((ok) => {
            if (!ok) return;
            debugLog('command', 'BACK — שקופית שלמה אחורה');
            engine.dispatch({ type: 'BACK', at: Date.now() });
          });
        }
      } else if (event.code === 'KeyR' || event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        if (event.shiftKey) {
          // Shift+R — רענון יזום של קובץ המשחק מהשרת (בלי לאבד ניקוד/מיקום).
          // עבר מ-R כדי לפנות את R להגרלה, שהיא פעולה שמשתמשים בה באירוע חי.
          debugLog('command', 'Shift+R — רענון קובץ המשחק');
          onRequestRefresh?.();
        } else {
          drawRaffleRef.current();
        }
      } else if (event.code === 'KeyW' || event.key === 'w' || event.key === 'W') {
        // תצוגה מקדימה של מסך המנצחים הסופי — ובלחיצה נוספת חזרה למיקום במשחק.
        // לפי event.code (מיקום פיזי) כדי שיעבוד גם בפריסת מקלדת עברית.
        event.preventDefault();
        debugLog('command', 'W — תצוגת מנצחים מקדימה');
        if (winnersPreviewRef.current !== null) {
          setStage(winnersPreviewRef.current);
          winnersPreviewRef.current = null;
        } else if (stage === 'playing') {
          winnersPreviewRef.current = 'playing';
          setLeadersOverlay(false);
          setStage('winners');
        }
      } else if (event.code === 'KeyN' || event.key === 'n' || event.key === 'N') {
        // דילוג — כל לחיצה עוברת לשקופית הבאה ונוחתת על השאלה, כמו כניסה רגילה (מיקום פיזי)
        event.preventDefault();
        debugLog('command', 'N — דילוג לשקופית הבאה');
        if (stage === 'playing') fastNextSlideRef.current();
      } else if (event.code === 'KeyG' || event.key === 'g' || event.key === 'G') {
        // G — הסתרה/הצגה של פס הקבוצות שבצד מסך השאלה (מיקום פיזי, גם בעברית).
        event.preventDefault();
        if (!railAvailableRef.current) return;
        const hidden = !groupRailHiddenRef.current;
        debugLog('command', hidden ? 'G — פס הקבוצות הוסתר' : 'G — פס הקבוצות מוצג');
        setGroupRailHidden(hidden);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [stage, menuOpen, settingsOpen, rosterOpen, exitConfirm, captureOn, stageManagerOpen, lobbyOverlay, showResetLobby, canExit, leadersOverlay, connectCategory, startupModal, engine, advance, goBack, onRequestRefresh, setGroupRailHidden]);

  /** "התחלת המשחק מחדש" מתוך מסך ההגדרות — איפוס מלא וחזרה למסך הפתיחה. */
  const restartGame = useCallback((crowdNext?: boolean) => {
    const wasEnded = gameEndedRef.current;
    // הפעלה חדשה: ההחלטה על שאלות הדאבל מחדש, לפני האיפוס (הוא נכנס לשקופית
    // הראשונה של הקובץ שההפעלה משחקת). אחרי ששאלת דאבל הופיעה בחלון הזה, בלעדיהן.
    const latest = latestGameRef.current;
    setVillaChoice('ask');
    setVillaPlay(
      villaNewRunPlays(latest, {
        run: villaRunOf(latest),
        crowd: crowdNext ?? crowdRef.current,
        reachedHere: villaReachedRunRef.current !== null,
      }),
    );
    engine.reset();
    removedRef.current = new Set(); // התחלה מחדש — משתתפים שהוסרו יכולים לחזור
    rescueDoneRef.current = {}; // וחידוני החילוץ יכולים לחלץ שוב
    setRescueShown(null);
    resetDrawsRef.current(); // וההגרלות מתחילות מחדש
    autoLeadersShownAtRef.current = 0; // מונה טבלת המובילים האוטומטית מתאפס
    setStage('opening');
    setReveal(NO_REVEAL);
    setLeadersOverlay(false);
    setAnswerers([]);
    setCorrectAnswerers([]);
    // מרוץ הקבוצות מתאפס גם הוא: הקבוצות חוזרות לתחילת הלוח, והסימון "כבר
    // חושב לשקופית X" מתנקה — אחרת אחרי איפוס הלוח לא היה נפתח לשקופית שכבר
    // הוצגה בריצה הקודמת.
    setBoard(EMPTY_BOARD);
    setConquest(emptyConquest(engine.getGame().setting.gameTypeSettings.conquest.board));
    setBoardOverlay(false);
    boardDoneRef.current = null;
    setBoardPending(null);
    // «הדחה»: כולם חוזרים למשחק (המצב נגזר מההצבעות, שהתאפסו), ומסך הכללים
    // יופיע שוב בתחילת ההפעלה החדשה.
    setElimPending(null);
    setElimOverlay(false);
    setElimIntro(false);
    elimShownForRef.current = null;
    elimIntroDoneRef.current = false;
    // ריצה חדשה גם מבחינת הגיבוי: זמן התחלה טרי, והשמירות שיבואו יפתחו גיבוי
    // חי חדש לאותו משחק — במקום להיראות כהמשך של הריצה הקודמת. אם הריצה
    // הקודמת הסתיימה (game-over), הגיבוי הנעול שלה בארכיון "נפתח" מחדש בכוונה.
    startedAtRef.current = Date.now();
    gameEndedRef.current = false;
    reportDownloadedRef.current = false;
    winnersPreviewRef.current = null;
    // ריצה חדשה = קריינות מתחילה מהתחלה ("ברוכים הבאים" הוא פעם אחת לריצה).
    narrationMemoryRef.current = emptyNarrationMemory(narrationSeed());
    narration.cancel();
    setSettingsOpen(false);
    debugLog('command', 'התחלת המשחק מחדש (מתוך ההגדרות)', {
      backupRun: wasEnded ? 'ריצה חדשה אחרי סיום — הגיבוי ייפתח מחדש' : 'ריצה חדשה',
    });
  }, [engine, narration, setVillaChoice, setVillaPlay]);

  // מסך הצפייה (‎?view=‎, src/live): במשחק אונליין המסך הזה משודר בלייב למי
  // שפתח את קישור הצפייה — מה שמוצג כאן, בלי מה שמיועד למנחה בלבד.
  const connectCat =
    connectCategory === null ? undefined : roster.categories.find((c) => c.id === connectCategory);
  // וידאו וקול של המנחה במסך הצפייה — תוספת בתשלום: רק כשהרישיון כולל אותה
  // (‏setting.hostVideo מהבונה; השרת בודק שוב). ראו src/live/video.
  const hostVideo = useHostVideo({
    enabled: useSocket && setting.hostVideo === true,
    gameId: game.id,
    roomId,
  });
  // «במה»: משתתפים מדליקים מצלמה בקישור הצפייה, והמנחה מעלה עד 9 מהם למסך של
  // כולם — תוספת על וידאו המנחה (‏setting.hostVideoStage; השרת בודק שוב).
  const stageHost = useStageHost({
    enabled: useSocket && setting.hostVideo === true && setting.hostVideoStage === true,
    gameId: game.id,
    roomId,
    gen: hostVideo.live?.gen ?? null,
  });
  // הבמה כבר לא זמינה (הווידאו כבה בשרת, הרישיון) — החלון שלה לא נשאר חוסם מקשים.
  useEffect(() => {
    if (!stageHost.available) setStageManagerOpen(false);
  }, [stageHost.available]);
  const live = useLivePublisher({
    enabled: useSocket,
    gameId: game.id,
    roomId,
    audio,
    frame: {
      stage,
      game: engine.getGame(),
      state,
      reveal,
      timer,
      players,
      leaders,
      lobby: connectedPlayers,
      nameOf,
      roster,
      groupBonus,
      join: { show: showJoinBanner, code: roomId, qrUrl: showQrCode ? qrUrl : null, dial: joinDial },
      overlays: {
        leaders: leadersOverlay,
        votes: votesOverlay,
        lobby: lobbyOverlay,
        bet: betOverlay,
        correct: correctOverlay ? correctList : null,
        double: doubleOverlay ? doubleViewNow : null,
        groups: groupsOverlay
          ? {
              categoryIndex: groupsCatIndex,
              ...(isConquestGame && boardRaceReady(roster)
                ? {
                    conquest: {
                      standings: conquestStandings(roster, boardCategoryId(roster)!, conquest),
                      groups: roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? [],
                      size: conquest.size,
                      final: stage !== 'playing',
                    },
                  }
                : isBoardGame && boardRaceReady(roster)
                ? {
                    race: {
                      standings: boardStandings(roster, boardCategoryId(roster)!, board),
                      groups: roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? [],
                      final: stage !== 'playing',
                    },
                  }
                : {}),
            }
          : null,
        conquest:
          boardOverlay && isConquestGame
            ? { state: conquest, groups: roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? [] }
            : null,
        board: boardOverlay && !isConquestGame
          ? {
              board,
              groups: roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? [],
              progression: setting.gameTypeSettings.snakesLadders.progression,
            }
          : null,
        elimination: isElimination
          ? {
              badge:
                elimFull.participants.length >= 2 && !elimOverlay && !elimIntro
                  ? { alive: elimFull.alive.length, total: elimFull.participants.length, limit: elimLimit }
                  : null,
              intro: elimIntro ? elimLimit : null,
              view: elimOverlay ? elimViewNow : null,
              rank: eliminationRank(elimFull),
            }
          : null,
        connect:
          connectCat === undefined || connectCategory === null
            ? null
            : {
                categoryName: connectCat.name || 'קטגוריה',
                groups: connectCat.groups,
                counts: groupCounts(roster, connectCategory),
                total: categoryMemberTotal(roster, connectCategory),
              },
        raffle,
      },
      winnersRevealed,
      ...(screenSlideOn ? { screenRevealed: screenShown } : {}),
      ...(drawView !== null ? { draw: drawView } : {}),
      ...(prizeView !== null ? { prize: prizeView } : {}),
      ...(duelView !== null ? { duel: duelView } : {}),
      functionStatus,
      functionDetail,
      paused: overlayActive,
      video: hostVideo.live === null ? null : { ...hostVideo.live, stage: stageHost.live },
      groupRail,
    },
  });

  // תוצאות הימור שממתינות להצגה — לרמז הרווח בפס ההנחיות
  const betOutcomesNow = state.betOutcomes[state.currentSlideId];
  const betPending =
    state.phase === 'results' &&
    reveal.revealCorrect &&
    betOutcomesNow !== undefined &&
    Object.keys(betOutcomesNow).length > 0 &&
    betShownForRef.current !== state.currentSlideId;
  // «כל מי שענה נכון» ממתין — הרווח הבא פותח אותו (לרמז בפס ההנחיות)
  const correctPending =
    state.phase === 'results' &&
    reveal.revealCorrect &&
    correctList.length > 0 &&
    correctShownForRef.current !== state.currentSlideId;
  // «תוצאת הדאבל» ממתינה — הרווח הבא פותח אותה (לרמז בפס ההנחיות)
  const doublePending =
    state.phase === 'results' &&
    reveal.revealCorrect &&
    doubleViewNow !== null &&
    doubleShownForRef.current !== state.currentSlideId;

  // קליק עכבר אינו מקדם שלבים — קידום רק ברווח/0 (בקשת המנחה).
  // מה שהקהל רואה כאן משוכפל במסך הצפייה (src/live/LiveViewer.tsx) — שינוי
  // במסכים או בשכבות שמוצגים לקהל צריך להשתקף גם שם.

  // פס ההנחיות / שורת הכפתורים בתחתית: בכל מסך, כדי שתמיד יהיה אפשר להתקדם גם
  // בלי מקלדת (נסים 2026-12-13). לא מוצגים מתחת לחלונות של המפעיל (תפריט,
  // הגדרות, שמות וקבוצות, חלון פתיחה), שיש להם כפתורים משלהם, ולא במסך ההתחברות
  // לקבוצות שאינו של מרוץ (יש לו «סגירה» משלו).
  const hintsHidden =
    startupModal ||
    menuOpen ||
    settingsOpen ||
    rosterOpen ||
    exitConfirm ||
    captureOn ||
    stageManagerOpen ||
    (connectCategory !== null && !boardConnectRef.current);
  const screenHintInput: HostScreenHintInput | null = hintsHidden
    ? null
    : connectCategory !== null
      ? { screen: 'board-connect' }
      : raffle !== null
        ? { screen: 'raffle' }
        : joinGuideOpen && (stage === 'opening' || lobbyOverlay)
          ? { screen: 'join-guide' }
          : lobbyOverlay && stage !== 'opening'
            ? { screen: 'lobby-overlay' }
            : stage === 'opening'
              ? { screen: 'opening', guidePending: joinGuideAutoRef.current && !joinGuideShownRef.current }
              : stage === 'winners'
                ? {
                    screen: 'winners',
                    nextPlace: winnersRevealed < finalWinnersTotal ? finalWinnersTotal - winnersRevealed : null,
                    groupsOpen: groupsOverlay,
                    hasGroups: hasGroupData(roster),
                  }
                : stage === 'scoreboard'
                  ? { screen: 'scoreboard', groupsOpen: groupsOverlay, hasGroups: hasGroupData(roster) }
                  : {
                      screen: 'playing',
                      overlay: leadersOverlay
                        ? 'leaders'
                        : groupsOverlay
                          ? 'groups'
                          : boardOverlay || elimOverlay || elimIntro
                            ? 'other'
                            : null,
                      hints: {
                        phase: state.phase,
                        activeMedia: state.activeMedia,
                        slideType: slide.type,
                        votable: isVotableSlide(slide),
                        totalAnswers: slide.question.answers.length,
                        questionShown: reveal.questionShown,
                        answersShown: reveal.answersShown,
                        revealCorrect: reveal.revealCorrect,
                        hasNextSlide: state.currentSlideIndex + 1 < engine.getGame().questions.length,
                        hasGroups: hasGroupData(roster),
                        betPending,
                        betOverlay,
                        correctPending,
                        correctOverlay,
                        doublePending,
                        doubleOverlay,
                        screenNextPlace: screenSlideOn ? screenNextPlace(screenShown, screenTotal) : null,
                        drawNext: drawHint,
                        ...(railAvailable ? { groupRail: !groupRailHidden } : {}),
                      },
                    };
  const screenHints = screenHintInput === null ? [] : hostScreenHints(screenHintInput);
  const bottomHintsOn = settings.showBottomInstructions || settings.showBottomButtons;

  return (
    <div
      className={`game-root${showJoinBanner && stage !== 'opening' ? ' has-banner' : ''}`}
      dir="rtl"
      {...themeRootProps(setting)}
    >
      {/* שכבה חוסמת פתוחה = המשחק עצור, וזה כולל את המדיה: וידאו/סאונד נעצרים
          וממשיכים מאותה נקודה כשהיא נסגרת (הטיימר כבר קפא כך ממילא). */}
      <MediaPauseContext.Provider value={overlayActive}>
        <NarrationSpeakingContext.Provider value={narrationActive && narrationSpeaking}>
      <WinnersSoundContext.Provider value={audio}>
      <Stage>
        {/* באנר הצטרפות עליון — משחק אונליין עם קוד חדר, לכל אורך המשחק. במסך
            הלובי (opening) הוא מוסתר, ובמקומו מוצג מספר גדול+קוד בשליש העליון של
            הלובי (ראו LobbyScreen) כדי שיהיה ברור וגדול לקריאה. */}
        {showJoinBanner && stage !== 'opening' && (
          <div className="join-banner">
            📞 להצטרפות למשחק חייגו <b>{joinDial}</b> והקישו את קוד המשחק:{' '}
            <b className="join-banner-code">{roomId}</b>
            {showQrCode && <QrCode value={qrUrl} size={40} className="qr-banner" />}
          </div>
        )}

        {/* פס הנחיות תחתון — חיוג + קוד, לכל אורך המשחק (אם סומן בהגדרות) */}
        {/* פס הנחיות תחתון למנחה — לפי השלב הנוכחי מציג מה כל מקש עושה עכשיו
            (רווח משתנה + מקשי מספרים רלוונטיים), בצורה חכמה לפי מיקום המשחק. */}
        {settings.showBottomInstructions && screenHints.length > 0 && (
          <div className="bottom-instructions host-hints" dir="rtl">
            {screenHints.map((h) => (
              <span key={h.key} className="host-hint">
                <b className="host-hint-key">{h.key}</b>
                <span className="host-hint-label">{h.label}</span>
              </span>
            ))}
          </div>
        )}

        {/* חלופה לפס ההנחיות — שורת כפתורי פקודה קליקביליים (שם הפקודה, לא המספר),
            משתנה לפי השלב. מוצג רק כשסומן בהגדרות (וסותר את showBottomInstructions). */}
        {settings.showBottomButtons && screenHints.length > 0 && (
          <HostCommandBar hints={screenHints} onRun={runHintKey} />
        )}

        {/* אזהרות איכות חיבור — מופיעות רק כשהחיבור באמת בעייתי */}
        {connectionWarnings.length > 0 && (
          <div className={`conn-warnings${showJoinBanner ? ' conn-warnings--below-banner' : ''}`}>
            {connectionWarnings.map((warning) => (
              <div key={warning.code} className={`conn-warning conn-warning--${warning.severity}`}>
                {warning.severity === 'error' ? '⛔' : '⚠️'} {warning.message}
              </div>
            ))}
          </div>
        )}
        {/* מצב קליקרים: כשהשרשרת שבורה — אזהרה שאומרת *איזו* חוליה נפלה.
            חלון הקליטה מציג רק את חיבור הדונגל, ולכן "מחובר" שם אינו מעיד
            שהוא מחובר *אלינו* — ראו clickerLink.ts. */}
        {useClicker && isWebClicker() && <WebClickerConnect />}
        {useClicker && !isWebClicker() && effClickerStatus !== 'connected' && clickerLinkHint !== null && (
          <div className="conn-warnings">
            {/* «…» בסוף = בתהליך (מתחבר), לא תקלה: חיווי רך במקום אדום. */}
            {clickerLinkHint.endsWith('…') ? (
              <div className="conn-warning conn-warning--warn">⏳ {clickerLinkHint}</div>
            ) : (
              <div className="conn-warning conn-warning--error">⛔ {clickerLinkHint}</div>
            )}
          </div>
        )}
        {stage === 'opening' && (
          <LobbyScreen
            engine={engine}
            players={connectedPlayers}
            startHint={!bottomHintsOn}
            {...(showQrCode ? { qrUrl } : {})}
            {...(showJoinBanner ? { joinInfo: { dial: joinDial, code: roomId } } : {})}
          />
        )}
        {stage === 'opening' && villaOffReason !== null && (
          <span className="villa-off-badge" role="status">
            🎫{' '}
            {villaOffReason === 'declined'
              ? 'הפעלת ניסיון: בלי שאלות הדאבל'
              : villaOffReason === 'demo'
                ? 'עם שחקני דמה אין שאלות דאבל'
                : 'שאלות הדאבל כבר הופיעו בהפעלה של המשחק, ולכן ההפעלה הזאת בלעדיהן'}
          </span>
        )}
        {joinGuideOpen && (stage === 'opening' || lobbyOverlay) && (
          <JoinGuide
            mode={joinGuideShowMode}
            dial={joinDial}
            code={showJoinBanner ? roomId : ''}
            hasQr={showQrCode}
            ansIsNumber={game.setting.ansIsNumber}
          />
        )}
        {/* מקש X באמצע המשחק — אותו מסך התחברות, מאופס. תצוגה בלבד: המשחק
            עומד במקומו וממשיך ברווח. */}
        {lobbyOverlay && stage !== 'opening' && (
          <div className="lobby-overlay">
            <LobbyScreen
              engine={engine}
              players={connectedPlayers}
              {...(showQrCode ? { qrUrl } : {})}
              {...(showJoinBanner ? { joinInfo: { dial: joinDial, code: roomId } } : {})}
            />
            {!bottomHintsOn && (
              <div className="lobby-overlay-hint">
                X — איפוס הרשימה · רווח — חזרה למשחק מאותה נקודה
              </div>
            )}
          </div>
        )}
        {stage === 'playing' && (
          <>
            <SlideView
              engine={engine}
              state={state}
              timer={timer}
              reveal={reveal}
              players={players}
              leaders={leaders}
              functionStatus={functionStatus}
              functionDetail={functionDetail}
              nameOf={nameOf}
              roster={roster}
              groupBonus={groupBonus}
              onBlockingMediaEnded={onBlockingMediaEnded}
              groupRail={groupRail}
              {...(screenSlideOn ? { screenRevealed: screenShown } : {})}
              draw={drawView}
            />
            {prizeView !== null && (
              <PrizeBanner view={prizeView} mainColor={setting.mainColor} secondaryColor={setting.secondaryColor} />
            )}
            {duelView !== null && (
              <DuelBanner view={duelView} mainColor={setting.mainColor} secondaryColor={setting.secondaryColor} />
            )}
            {/* מיקום במשחק: שקופית נוכחית מתוך סה"כ */}
            <span className="slide-counter" dir="ltr">
              {state.currentSlideIndex + 1}/{engine.getGame().questions.length}
            </span>
          </>
        )}
        {stage === 'winners' && (
          <WinnersScreen engine={engine} nameOf={nameOf} revealed={winnersRevealed} covered={groupsOverlay} final />
        )}
        {stage === 'scoreboard' && (
          <AllScoresScreen
            engine={engine}
            nameOf={nameOf}
            pageBump={scoresPageBump}
            onPageChange={live.onScoresPage}
          />
        )}

        {/* טבלת הניקוד באמצע משחק (פקודת מנחה 1) — מסך נפרד מלא מעל כל התצוגה */}
        {stage === 'playing' && leadersOverlay && (
          <div className="leaders-overlay">
            <WinnersListScreen engine={engine} nameOf={nameOf} roster={roster} groupBonus={groupBonus} />
          </div>
        )}

        {/* פירוט הצבעות השחקנים (פקודת מנחה 5) — מי הצביע על מה, מחולק לפי תשובות */}
        {stage === 'playing' && votesOverlay && (
          <VotesBreakdown
            slide={slide}
            votes={state.votesBySlide[state.currentSlideId] ?? {}}
            nameOf={nameOf}
            ansIsNumber={setting.ansIsNumber}
            onClose={() => setVotesOverlay(false)}
          />
        )}

        {/* לוח "סולמות וחבלים קבוצתי" — עולה אוטומטית אחרי חשיפת התשובה */}
        {stage === 'playing' && boardOverlay && isConquestGame && (
          <ConquestBoard
            state={conquest}
            groups={roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? []}
            onCue={(kind) => audio.playCue(kind)}
            onClose={() => setBoardOverlay(false)}
          />
        )}
        {stage === 'playing' && boardOverlay && !isConquestGame && (
          <SnakesLaddersBoard
            board={board}
            groups={
              roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? []
            }
            progression={setting.gameTypeSettings.snakesLadders.progression}
            onCue={(kind) => audio.playCue(kind)}
            onClose={() => setBoardOverlay(false)}
          />
        )}

        {/* «הדחה»: תג «נשארו N מתוך M», מסך הכללים בהתחלה, ומסך ההדחה אחרי שאלה */}
        {stage === 'playing' && isElimination && !elimOverlay && !elimIntro && elimFull.participants.length >= 2 && (
          <EliminationBadge alive={elimFull.alive.length} total={elimFull.participants.length} limit={elimLimit} />
        )}
        {stage === 'playing' && elimIntro && (
          <EliminationIntro limit={elimLimit} onClose={() => advanceRef.current()} />
        )}
        {stage === 'playing' && elimOverlay && elimViewNow !== null && (
          <EliminationOverlay view={elimViewNow} onClose={() => advanceRef.current()} />
        )}

        {/* תוצאות ההימור — אחרי חשיפת התשובה בשאלה שהכריעה הימור; רווח סוגר וממשיך */}
        {stage === 'playing' && betOverlay && (
          <BetResultsOverlay
            outcomes={state.betOutcomes[state.currentSlideId] ?? {}}
            nameOf={nameOf}
            title={betSlideFor(engine.getGame(), state.currentSlideIndex)?.question.que ?? ''}
            onClose={() => setBetOverlay(false)}
          />
        )}

        {/* «כל מי שענה נכון» (setting.showAllCorrect) — אחרי חשיפת התשובה; רווח סוגר וממשיך */}
        {stage === 'playing' && correctOverlay && (
          <CorrectListOverlay ids={correctList} nameOf={nameOf} onClose={() => setCorrectOverlay(false)} />
        )}

        {/* «חידון חילוץ» — מי שחזר למשחק, כל עוד התשובה חשופה */}
        {rescueBanner !== null && <RescueBanner ids={rescueBanner} nameOf={nameOf} />}

        {/* «תוצאת הדאבל» (הגרלת הווילה) — אחרי חשיפת התשובה בשאלת דאבל; רווח סוגר וממשיך */}
        {stage === 'playing' && doubleOverlay && doubleViewNow !== null && (
          <DoubleResultOverlay view={doubleViewNow} onClose={() => setDoubleOverlay(false)} />
        )}

        {/* דירוג הקבוצות (פקודת מנחה 4) — קבוצה מובילה + מובילים בכל קבוצה; מקש 5 מחליף סוג.
            גם מעל מסכי הסיום (המנצחים והניקוד של כולם). */}
        {stage !== 'opening' && groupsOverlay && isConquestGame && boardRaceReady(roster) && (
          <ConquestFinale
            standings={conquestStandings(roster, boardCategoryId(roster)!, conquest)}
            groups={roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? []}
            size={conquest.size}
            final={stage !== 'playing'}
            onClose={() => setGroupsOverlay(false)}
          />
        )}
        {stage !== 'opening' && groupsOverlay && isBoardGame && !isConquestGame && boardRaceReady(roster) && (
          <SnakesLaddersFinale
            standings={boardStandings(roster, boardCategoryId(roster)!, board)}
            groups={roster.categories.find((c) => c.id === boardCategoryId(roster))?.groups ?? []}
            final={stage !== 'playing'}
            onClose={() => setGroupsOverlay(false)}
          />
        )}
        {stage !== 'opening' && groupsOverlay && !(isBoardGame && boardRaceReady(roster)) && (
          <GroupStandingsOverlay
            roster={roster}
            scores={state.scores}
            answerTimes={state.answerTimes}
            nameOf={nameOf}
            categoryIndex={groupsCatIndex}
            groupBonus={groupBonus}
            onClose={() => setGroupsOverlay(false)}
          />
        )}

        {/* כפתורי פינה: מזעור + מסך מלא + הגדרות + שמות וקבוצות */}
        <div className="corner-buttons">
          <WindowControls />
          <button title="הגדרות" onClick={() => setSettingsOpen((open) => !open)}>
            ⚙
          </button>
          <button title="שמות וקבוצות" onClick={() => setRosterOpen((open) => !open)}>
            👥
          </button>
        </div>

        {/* קליטת שלטים בלחיצה — החלונית הגדולה שמראה מה נקלט */}
        {captureOn && (
          <CaptureOverlay
            flash={captureFlash}
            total={roster.players.length}
            waitingNames={roster.pendingNames.length}
            aside={rosterOpen}
            onStop={() => setCaptureOn(false)}
            namedPlayers={roster.players.filter((p) => p.name.trim() !== '').length}
            onReassignAll={() => reassign(true)}
          />
        )}

        {rosterOpen && (
          <RosterPanel
            roster={roster}
            onChange={updateRoster}
            captureOn={captureOn}
            onToggleCapture={setCaptureOn}
            onReassign={() => reassign(false)}
            onReassignAll={() => reassign(true)}
            onRenumber={(from, to, swap) => {
              renumberVoter(from, to, swap);
            }}
            saveStatus={clickerSave}
            scores={state.scores}
            groupBonus={groupBonus}
            onAdjustPlayer={adjustPlayer}
            onAdjustGroup={adjustGroup}
            onClose={() => setRosterOpen(false)}
            onOpenConnect={(categoryId) => {
              setConnectCategory(categoryId);
              setRosterOpen(false);
            }}
          />
        )}

        {/* מסך התחברות לקבוצות — מסך מלא; ההקשות מצרפות שחקנים לקבוצה לפי מספר */}
        {connectCategory !== null &&
          (() => {
            const cat = roster.categories.find((c) => c.id === connectCategory);
            if (!cat) return null;
            return (
              <GroupConnectScreen
                categoryName={cat.name || 'קטגוריה'}
                groups={cat.groups}
                counts={groupCounts(roster, connectCategory)}
                total={categoryMemberTotal(roster, connectCategory)}
                onReset={() => updateRoster(resetCategoryMemberships(roster, connectCategory))}
                onClose={() => (boardConnectRef.current ? closeBoardConnect() : setConnectCategory(null))}
                {...(boardConnectRef.current
                  ? { hint: 'רווח כשכולם בחרו · מי שלא יבחר ישובץ לבד לקבוצה הקטנה' }
                  : {})}
              />
            );
          })()}

        {/* אזהרת רישיון — משחק אונליין בלי קוד חדר: אפשר להריץ רק עם שחקני דמה */}
        {showLicenseWarning && !licenseAck && (
          <div className="license-modal">
            <div className="license-modal-box">
              <div className="license-modal-icon">🔒</div>
              <h2>אין רישיון פעיל</h2>
              <p>למשחק זה אין קוד חדר — ניתן להפעיל אותו רק עם שחקני דמה.</p>
              <button onClick={() => setLicenseAck(true)}>הבנתי</button>
            </div>
          </div>
        )}

        {/* «סולמות וחבלים» בלי קבוצות: בלי שתי קבוצות אין מרוץ, ועד 2026-11 המשחק
            פשוט רץ כקלאסי בלי שאיש אמר. מציעים ליצור ארבע קבוצות ולפתוח את מסך ההתחברות. */}
        {boardSetupPrompt && (
          <div className="license-modal">
            <div className="license-modal-box" role="dialog" aria-labelledby="board-setup-title">
              <div className="license-modal-icon">{isConquestGame ? '🗺️' : '🎲'}</div>
              <h2 id="board-setup-title">{isConquestGame ? 'אין קבוצות לכיבוש' : 'אין קבוצות למרוץ'}</h2>
              <p>
                {isConquestGame ? '«כיבוש שטחים» הוא תחרות בין קבוצות' : '«סולמות וחבלים» הוא מרוץ בין קבוצות'}, ולמשחק
                הזה עוד אין לפחות שתי קבוצות. אפשר ליצור עכשיו ארבע קבוצות: המשתתפים יקישו את מספר הקבוצה שלהם, ומי
                שלא יבחר ישובץ לבד.
              </p>
              <div className="resume-actions">
                <button onClick={createBoardTeams}>יצירת 4 קבוצות</button>
                <button className="resume-new" onClick={() => setBoardSetupPrompt(false)}>
                  {isConquestGame ? 'להמשיך בלי כיבוש' : 'להמשיך בלי מרוץ'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* חיווי לא-חוסם בזמן בדיקת גיבוי חי (עד שהתשובה מ-Supabase חוזרת) */}
        {backupChecking && resumePrompt === null && (
          <div className="backup-checking" role="status">
            <span className="spinner" />
            <span>בודק אם יש משחק שמור…</span>
          </div>
        )}

        {/* שאלות הדאבל מופיעות פעם אחת: לפני הפעלה שמשחקת אותן המפעיל בוחר אם זו
            ההפעלה האמיתית או ניסיון בלעדיהן (villaDouble.ts). אין בחירה ברירת מחדל. */}
        {villaPrompt && (
          <div className="license-modal">
            <div className="license-modal-box villa-once-box" role="dialog" aria-labelledby="villa-once-title">
              <div className="license-modal-icon">🎫</div>
              <h2 id="villa-once-title">במשחק הזה יש שאלות דאבל</h2>
              <p>
                שאלות הדאבל של הגרלת הווילה מופיעות פעם אחת בלבד: בהפעלה הראשונה שמגיעה אליהן, גם אם זו הפעלת
                ניסיון עם אדם אחד. בכל הפעלה אחריה המשחק יוצא בלעדיהן.
              </p>
              <div className="resume-actions villa-once-actions">
                <button onClick={() => setVillaChoice('play')}>▶ ההפעלה האמיתית: עם שאלות הדאבל</button>
                <button
                  className="resume-new"
                  onClick={() => {
                    setVillaChoice('skip');
                    setVillaPlay(false);
                  }}
                >
                  הפעלת ניסיון: בלי שאלות הדאבל
                </button>
              </div>
            </div>
          </div>
        )}

        {/* גיבוי חי נמצא — התאוששות מקריסה/רענון */}
        {resumePrompt !== null && (
          <div className="license-modal">
            <div className="license-modal-box">
              <div className="license-modal-icon">💾</div>
              <h2>נמצא משחק פעיל</h2>
              <p>קיים גיבוי של המשחק. להמשיך מהנקודה שנשמרה, או להתחיל משחק חדש?</p>
              <div className="resume-actions">
                <button onClick={() => resumeFromBackup(resumePrompt)}>▶ המשך מהנקודה</button>
                <button className="resume-new" onClick={() => setResumePrompt(null)}>
                  משחק חדש
                </button>
              </div>
            </div>
          </div>
        )}

        {isComposite ? (
          // שני מקורות יחד — חיווי נפרד וברור לכל אחד (ריסיבר + טלפונים).
          // כשיש וידאו מנחה, הכפתור שלו יושב באותה פינה, והחיווי עולה מעליו.
          <span className={`vote-sources${hostVideo.available ? ' vote-sources--above-video' : ''}`}>
            <span
              className="vote-source"
              title={`שלטים${newReceiver ? '' : ' (RF317)'} · ${connStatusText(effClickerStatus, 'הריסיבר')}${receiversLabel(receiverCount)}`}
            >
              <i className={`status-dot status-dot--${effClickerStatus}`} />
              🎛️ שלטים{receiversLabel(receiverCount)}
            </span>
            <span
              className="vote-source"
              title={`טלפונים · חדר ${roomId} · ${connStatusText(effSocketStatus)}`}
            >
              <i className={`status-dot status-dot--${effSocketStatus}`} />
              📱 טלפונים
            </span>
          </span>
        ) : (
          <span
            className={`status-dot status-dot--${useSocket || useClicker ? voteStatus : 'connected'}`}
            title={
              syntheticCrowd
                ? `מצב דמו: ${crowdConfig.voterCount} שחקני דמה`
                : useClicker
                  ? `שלטים${newReceiver ? '' : ' (RF317)'} · ${connStatusText(voteStatus, 'הריסיבר')}${receiversLabel(receiverCount)}`
                  : useSocket
                    ? `שרת הצבעות · חדר ${roomId} · ${connStatusText(voteStatus)}`
                    : 'אין מקור הצבעות (אין קוד חדר במשחק)'
            }
          />
        )}
        {!isComposite && useClicker && receiverCount !== null && receiverCount > 1 && (
          <span
            className="vote-source vote-source--count"
            title={`${receiverCount} רסיברים מחוברים ופעילים יחד`}
          >
            🎛️ {receiverCount} רסיברים
          </span>
        )}
        {hostVideo.available && (
          <HostVideoChip
            video={hostVideo}
            extra={
              stageHost.available ? (
                <StageChipButton stage={stageHost} onManage={() => setStageManagerOpen(true)} />
              ) : null
            }
          />
        )}
        {hostVideo.available && <HostSelfView video={hostVideo} />}
        {stageHost.available && <StageWindow stage={stageHost} />}
        {stageManagerOpen && stageHost.available && (
          <StageManager
            stage={stageHost}
            videoLive={hostVideo.live !== null}
            onClose={() => setStageManagerOpen(false)}
          />
        )}
        {syntheticCrowd && (
          <span className="demo-badge">
            דמו · {crowdConfig.voterCount.toLocaleString()} שחקנים
            {hostVoterId !== '' && ` · שלט מנחה: ${hostVoterId}`}
          </span>
        )}

        {settingsOpen && (
          <SettingsScreen
            game={game}
            initial={demoOnly ? { ...settings, crowdEnabled: true } : settings}
            mode="ingame"
            allowDemo={allowDemo}
            offline={offline}
            qrAvailable={qrAvailable}
            onSave={(saved) => {
              onSettingsChange(saved);
              setSettingsOpen(false);
            }}
            onRestart={(saved) => {
              onSettingsChange(saved);
              restartGame(demoOnly || saved.crowdEnabled);
            }}
            {...(narrationActive
              ? {
                  narration: {
                    muted: narrationMuted,
                    volume: narrationVolume,
                    onMutedChange: setNarrationMuted,
                    onVolumeChange: setNarrationVolume,
                  },
                }
              : {})}
          />
        )}

        {menuOpen && (
          <OperatorMenu
            engine={engine}
            state={state}
            volume={volume}
            onVolumeChange={setVolume}
            narrationAvailable={narrationActive}
            narrationMuted={narrationMuted}
            onNarrationMutedChange={setNarrationMuted}
            narrationVolume={narrationVolume}
            onNarrationVolumeChange={setNarrationVolume}
            {...(railAvailable
              ? { groupRail: !groupRailHidden, onGroupRailChange: (shown: boolean) => setGroupRailHidden(!shown) }
              : {})}
            {...(hostVideo.available ? { hostVideo } : {})}
            {...(stageHost.available
              ? {
                  stage: stageHost,
                  onManageStage: () => {
                    setMenuOpen(false);
                    setStageManagerOpen(true);
                  },
                }
              : {})}
            voteSource={voteSourceLabel}
            hostVoterId={hostVoterId}
            {...(canReportToDisk
              ? { onSaveReport: () => void saveReportNow(), reportSavedAt }
              : {})}
            {...(useClicker && canShowReceiver() && !newReceiver
              ? { onShowReceiver: () => showReceiver() }
              : {})}
            {...(canReportToDisk ? { onOpenReports: () => desktopOpenReports() } : {})}
            {...(canDownloadReport ? { onDownloadReport: downloadReportNow } : {})}
            onEndGame={() => {
              setLeadersOverlay(false);
              setStage('winners');
              setMenuOpen(false);
            }}
            onClose={() => setMenuOpen(false)}
          />
        )}

        {/* אישור יציאה מהמשחק (EXE) — ESC מקפיץ, ובאישור סוגר את התוכנה */}
        {exitConfirm && (
          <div className="license-modal">
            <div className="license-modal-box">
              <div className="license-modal-icon">🚪</div>
              <h2>יציאה מהמשחק</h2>
              <p>האם ברצונך לצאת מהמשחק ולסגור את התוכנה?</p>
              <div className="resume-actions">
                <button onClick={() => desktopQuit()}>🚪 צא מהמשחק</button>
                <button className="resume-new" onClick={() => setExitConfirm(false)}>
                  ביטול
                </button>
              </div>
            </div>
          </div>
        )}

        {raffle !== null && (
          <RaffleOverlay
            key={raffle.run}
            entries={raffle.entries}
            winner={raffle.winner}
            onClose={() => setRaffle(null)}
          />
        )}

        {/* כפתור תפריט המפעיל (EXE) — כי ESC משמש ליציאה; עדין בפינה */}
        {canExit && !menuOpen && !exitConfirm && (
          <button
            className="operator-menu-fab"
            title="תפריט מפעיל"
            onClick={() => setMenuOpen(true)}
          >
            ☰
          </button>
        )}

        {debugOpen && (
          <DebugOverlay
            onClose={() => setDebugOpen(false)}
            info={[
              { label: 'מצב', value: `${stage} · ${state.phase}` },
              {
                label: 'שקופית',
                value: `${state.currentSlideIndex + 1}/${engine.getGame().questions.length} · ${slide.type}`,
              },
              {
                label: 'טיימר',
                value: timer
                  ? `${timer.remaining.toFixed(1)}ש׳ / ${timer.total}ש׳${timer.paused ? ' ⏸' : ''}`
                  : '—',
              },
              { label: 'הצבעות', value: String(state.liveVotes?.total ?? 0) },
              {
                label: 'חשיפה',
                value: `שאלה ${reveal.questionShown ? '✓' : '✗'} · תשובות ${reveal.answersShown} · נכונה ${reveal.revealCorrect ? '✓' : '✗'}`,
              },
              {
                label: 'מקור הצבעות',
                value: syntheticCrowd
                  ? `דמו · ${crowdConfig.voterCount}`
                  : hasRoom
                    ? `אונליין · חדר ${roomId}`
                    : 'אין',
              },
              {
                label: 'חיבור',
                value: isComposite
                  ? `ריסיבר ${effClickerStatus} · טלפונים ${effSocketStatus}`
                  : useSocket
                    ? effSocketStatus
                    : useClicker
                      ? effClickerStatus
                      : syntheticCrowd
                        ? 'דמו (מקומי)'
                        : '—',
              },
            ]}
          />
        )}
        {/* חיווי הריסיבר — רק כשהשלטים הם מקור הצבעות; במצב טלפונים/דמה ב-EXE
            תג "ממתין לריסיבר" היה מטעה. */}
        {/* הודעת הלחיצות רק בלובי: בזמן השאלות היא מוקרנת מול הקהל. */}
        {useClicker && <ClickerDiagnostic showPresses={stage === 'opening'} />}
      </Stage>
      </WinnersSoundContext.Provider>
        </NarrationSpeakingContext.Provider>
      </MediaPauseContext.Provider>
    </div>
  );
}
