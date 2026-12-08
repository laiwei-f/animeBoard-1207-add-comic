import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Globe,
  HardDrive,
  ListMusic,
  Loader2,
  LocateFixed,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  RotateCcw,
  SkipBack,
  SkipForward,
  Subtitles,
  Type,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AsmrTrackItem, PureAsmrItem } from '../types';
import {
  ASMR_SUBTITLE_FONT_PRESETS,
  ASMR_SUBTITLE_MAX_DRAWER_HEIGHT,
  ASMR_SUBTITLE_MAX_FONT_SIZE,
  ASMR_SUBTITLE_MAX_LINE_HEIGHT,
  ASMR_SUBTITLE_MIN_DRAWER_HEIGHT,
  ASMR_SUBTITLE_MIN_LINE_HEIGHT,
  ASMR_SUBTITLE_PREFS_EVENT,
  DEFAULT_ASMR_SUBTITLE_PREFS,
  clampAsmrSubtitleDrawerHeight,
  clampAsmrSubtitleFontSize,
  clampAsmrSubtitleLineHeight,
  formatDurationSec,
  loadAsmrSubtitlePrefs,
  resolveAsmrSubtitleFontFamily,
  saveAsmrSubtitlePrefs,
  type AsmrSubtitleDisplayMode,
  type AsmrSubtitlePrefs,
  type SubtitleCue,
} from '../utils/asmr';
import { AsmrCoverThumb } from './AsmrCoverThumb';

export type AsmrLoopMode = 'list' | 'single' | 'stop_after_track';

interface AsmrMiniPlayerProps {
  work: PureAsmrItem;
  track: AsmrTrackItem;
  trackIndex: number;
  totalAudioTracks: number;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  loopMode: AsmrLoopMode;
  sleepRemainingSec: number | null;
  sleepStopAfterTrack: boolean;
  cues: SubtitleCue[];
  activeCue: SubtitleCue | null;
  subtitleTitle?: string;
  onTogglePlay: () => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onSeek: (sec: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onChangeRate: (rate: number) => void;
  onCycleLoopMode: () => void;
  onSetSleepTimer: (mode: 'off' | '15' | '30' | '60' | 'track') => void;
  onOpenWorkDetail: () => void;
  onClosePlayer: () => void;
}

const SPEED_OPTIONS = [0.8, 1.0, 1.15, 1.25, 1.5];
const QUICK_FONT_SIZES = [14, 18, 24, 32, 48, 64];
const QUICK_LINE_HEIGHTS = [1.2, 1.5, 1.8, 2.2, 2.6];
const QUICK_DRAWER_HEIGHTS = [260, 360, 480, 620];
const DISPLAY_MODE_OPTIONS: Array<{ key: AsmrSubtitleDisplayMode; label: string; title: string }> = [
  { key: 'single', label: '仅单行', title: '仅显示下方单行同步字幕' },
  { key: 'full', label: '仅完整', title: '仅显示完整多行同步台本（隐藏下方单行）' },
  { key: 'both', label: '双显', title: '同时显示完整台本与下方单行字幕' },
];

export const AsmrMiniPlayer: React.FC<AsmrMiniPlayerProps> = ({
  work,
  track,
  trackIndex,
  totalAudioTracks,
  isPlaying,
  isLoading,
  currentTime,
  duration,
  volume,
  muted,
  playbackRate,
  loopMode,
  sleepRemainingSec,
  sleepStopAfterTrack,
  cues,
  activeCue,
  subtitleTitle,
  onTogglePlay,
  onPrevTrack,
  onNextTrack,
  onSeek,
  onChangeVolume,
  onToggleMute,
  onChangeRate,
  onCycleLoopMode,
  onSetSleepTimer,
  onOpenWorkDetail,
  onClosePlayer,
}) => {
  const [subtitlePrefs, setSubtitlePrefs] = useState<AsmrSubtitlePrefs>(() => loadAsmrSubtitlePrefs());
  const [showSubtitleDrawer, setShowSubtitleDrawer] = useState(
    () => loadAsmrSubtitlePrefs().displayMode !== 'single'
  );
  const [showSubtitleHeaderBar, setShowSubtitleHeaderBar] = useState(false);
  const [showSubtitleStylePanel, setShowSubtitleStylePanel] = useState(false);
  const [autoFollowSubtitle, setAutoFollowSubtitle] = useState(true);
  const [manualScrollPaused, setManualScrollPaused] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  const subtitleScrollRef = useRef<HTMLDivElement | null>(null);
  const cueBtnRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map());
  const manualPauseTimerRef = useRef<number | null>(null);
  const wasDrawerOpenRef = useRef(false);
  const hideFontPanelTimerRef = useRef<number | null>(null);
  const isPointerInsideFontPanelRef = useRef(false);
  const isFontInputFocusedRef = useRef(false);
  const hideHeaderTimerRef = useRef<number | null>(null);
  const isPointerInsideHeaderRef = useRef(false);
  const isResizingDrawerRef = useRef(false);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const clampedTime = Math.min(safeDuration || Number.MAX_SAFE_INTEGER, Math.max(0, currentTime));
  const isLocalSource = Boolean(track.localPath);

  useEffect(() => {
    const handlePrefsEvent = (e: Event) => {
      const detail = (e as CustomEvent<AsmrSubtitlePrefs>).detail;
      if (detail) setSubtitlePrefs(detail);
      else setSubtitlePrefs(loadAsmrSubtitlePrefs());
    };
    const handleStorage = () => setSubtitlePrefs(loadAsmrSubtitlePrefs());
    window.addEventListener(ASMR_SUBTITLE_PREFS_EVENT, handlePrefsEvent);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(ASMR_SUBTITLE_PREFS_EVENT, handlePrefsEvent);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (manualPauseTimerRef.current !== null) {
        window.clearTimeout(manualPauseTimerRef.current);
      }
      if (hideFontPanelTimerRef.current !== null) {
        window.clearTimeout(hideFontPanelTimerRef.current);
      }
      if (hideHeaderTimerRef.current !== null) {
        window.clearTimeout(hideHeaderTimerRef.current);
      }
    };
  }, []);

  const updateSubtitlePrefs = useCallback((patch: Partial<AsmrSubtitlePrefs>) => {
    setSubtitlePrefs((prev) => saveAsmrSubtitlePrefs({ ...prev, ...patch }));
  }, []);

  const handleSelectDisplayMode = useCallback(
    (mode: AsmrSubtitleDisplayMode) => {
      updateSubtitlePrefs({ displayMode: mode });
      setShowSubtitleDrawer(mode !== 'single');
    },
    [updateSubtitlePrefs]
  );

  const openFontPanel = useCallback(() => {
    if (hideFontPanelTimerRef.current !== null) {
      window.clearTimeout(hideFontPanelTimerRef.current);
      hideFontPanelTimerRef.current = null;
    }
    setShowSubtitleStylePanel(true);
  }, []);

  const scheduleHideFontPanel = useCallback(() => {
    if (hideFontPanelTimerRef.current !== null) {
      window.clearTimeout(hideFontPanelTimerRef.current);
    }
    hideFontPanelTimerRef.current = window.setTimeout(() => {
      hideFontPanelTimerRef.current = null;
      if (!isPointerInsideFontPanelRef.current && !isFontInputFocusedRef.current) {
        setShowSubtitleStylePanel(false);
      }
    }, 320);
  }, []);

  const openHeaderBar = useCallback(() => {
    if (hideHeaderTimerRef.current !== null) {
      window.clearTimeout(hideHeaderTimerRef.current);
      hideHeaderTimerRef.current = null;
    }
    setShowSubtitleHeaderBar(true);
  }, []);

  const scheduleHideHeaderBar = useCallback((delayMs = 360) => {
    if (hideHeaderTimerRef.current !== null) {
      window.clearTimeout(hideHeaderTimerRef.current);
    }
    hideHeaderTimerRef.current = window.setTimeout(() => {
      hideHeaderTimerRef.current = null;
      if (!isPointerInsideHeaderRef.current && !isResizingDrawerRef.current) {
        setShowSubtitleHeaderBar(false);
      }
    }, delayMs);
  }, []);

  const handleStartDrawerResize = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      isResizingDrawerRef.current = true;
      const startY = e.clientY;
      const startHeight = subtitlePrefs.drawerHeightPx;
      let latestHeight = startHeight;

      const onMove = (ev: PointerEvent) => {
        const delta = startY - ev.clientY;
        const maxAvail = Math.max(
          ASMR_SUBTITLE_MIN_DRAWER_HEIGHT,
          Math.min(ASMR_SUBTITLE_MAX_DRAWER_HEIGHT, window.innerHeight - 135)
        );
        latestHeight = Math.min(maxAvail, clampAsmrSubtitleDrawerHeight(startHeight + delta));
        setSubtitlePrefs((prev) => ({ ...prev, drawerHeightPx: latestHeight }));
      };

      const onUp = () => {
        isResizingDrawerRef.current = false;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        setSubtitlePrefs((prev) => saveAsmrSubtitlePrefs({ ...prev, drawerHeightPx: latestHeight }));
        if (!isPointerInsideHeaderRef.current) {
          scheduleHideHeaderBar(400);
        }
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [subtitlePrefs.drawerHeightPx, scheduleHideHeaderBar]
  );

  const resolvedFontFamily = useMemo(
    () => resolveAsmrSubtitleFontFamily(subtitlePrefs),
    [subtitlePrefs]
  );

  const activeCueIndex = useMemo(() => {
    if (!activeCue || cues.length === 0) return -1;
    return cues.indexOf(activeCue);
  }, [cues, activeCue]);

  const followCueIndex = useMemo(() => {
    if (cues.length === 0) return -1;
    if (activeCueIndex >= 0) return activeCueIndex;
    let lo = 0;
    let hi = cues.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (cues[mid].timeSec <= clampedTime + 0.08) {
        ans = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return ans;
  }, [cues, activeCueIndex, clampedTime]);

  const scrollToCueIndex = useCallback((idx: number, behavior: ScrollBehavior = 'smooth') => {
    if (idx < 0) return;
    const container = subtitleScrollRef.current;
    const el = cueBtnRefs.current.get(idx);
    if (!container || !el) return;
    const containerRect = container.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const targetTop =
      container.scrollTop +
      (elRect.top - containerRect.top) -
      container.clientHeight / 2 +
      elRect.height / 2;
    container.scrollTo({
      top: Math.max(0, targetTop),
      behavior,
    });
  }, []);

  const pauseAutoScrollTemporarily = useCallback(() => {
    if (!autoFollowSubtitle) return;
    setManualScrollPaused(true);
    if (manualPauseTimerRef.current !== null) {
      window.clearTimeout(manualPauseTimerRef.current);
    }
    manualPauseTimerRef.current = window.setTimeout(() => {
      setManualScrollPaused(false);
      manualPauseTimerRef.current = null;
    }, 4500);
  }, [autoFollowSubtitle]);

  const handleJumpToCurrentCue = useCallback(() => {
    if (manualPauseTimerRef.current !== null) {
      window.clearTimeout(manualPauseTimerRef.current);
      manualPauseTimerRef.current = null;
    }
    setManualScrollPaused(false);
    setAutoFollowSubtitle(true);
    const targetIdx = followCueIndex >= 0 ? followCueIndex : 0;
    requestAnimationFrame(() => scrollToCueIndex(targetIdx, 'smooth'));
  }, [followCueIndex, scrollToCueIndex]);

  // Auto-scroll when drawer opens, active cue advances, or font size/family changes
  useEffect(() => {
    const drawerOpen = showSubtitleDrawer && cues.length > 0;
    const justOpened = drawerOpen && !wasDrawerOpenRef.current;
    wasDrawerOpenRef.current = drawerOpen;

    if (!drawerOpen) {
      cueBtnRefs.current.clear();
      return;
    }
    const targetIdx = followCueIndex >= 0 ? followCueIndex : 0;
    if (justOpened) {
      setManualScrollPaused(false);
      if (manualPauseTimerRef.current !== null) {
        window.clearTimeout(manualPauseTimerRef.current);
        manualPauseTimerRef.current = null;
      }
      openHeaderBar();
      scheduleHideHeaderBar(1800);
      const raf = requestAnimationFrame(() => {
        scrollToCueIndex(targetIdx, 'auto');
      });
      return () => cancelAnimationFrame(raf);
    }
    if (!autoFollowSubtitle || manualScrollPaused || followCueIndex < 0) return;
    const raf = requestAnimationFrame(() => {
      scrollToCueIndex(followCueIndex, 'smooth');
    });
    return () => cancelAnimationFrame(raf);
  }, [
    showSubtitleDrawer,
    cues.length,
    followCueIndex,
    autoFollowSubtitle,
    manualScrollPaused,
    subtitlePrefs.fontSize,
    subtitlePrefs.fontKey,
    subtitlePrefs.customFont,
    subtitlePrefs.lineHeight,
    subtitlePrefs.drawerHeightPx,
    openHeaderBar,
    scheduleHideHeaderBar,
    scrollToCueIndex,
  ]);

  const sleepLabel = useMemo(() => {
    if (sleepStopAfterTrack) return '播完本轨';
    if (typeof sleepRemainingSec === 'number' && sleepRemainingSec > 0) {
      return formatDurationSec(sleepRemainingSec);
    }
    return '';
  }, [sleepRemainingSec, sleepStopAfterTrack]);

  const showBottomSingleStrip =
    (activeCue || cues.length > 0) &&
    (subtitlePrefs.displayMode === 'single' || subtitlePrefs.displayMode === 'both');

  const cueRowGapPx = Math.max(1, Math.round((subtitlePrefs.lineHeight - 1.0) * 10));
  const cueRowPadY = Math.max(2, Math.round((subtitlePrefs.lineHeight - 0.85) * 6));

  return (
    <div className="shrink-0 bg-white/95 backdrop-blur-md border-t border-zinc-200/90 shadow-[0_-4px_20px_-6px_rgba(0,0,0,0.08)] z-30 relative">
      {/* Expandable Full Subtitle Drawer */}
      {showSubtitleDrawer && cues.length > 0 && (
        <div
          className="absolute bottom-full left-0 right-0 bg-white/98 backdrop-blur-md border-t border-zinc-200 shadow-2xl flex flex-col"
          style={{
            height: `${subtitlePrefs.drawerHeightPx}px`,
            minHeight: `${ASMR_SUBTITLE_MIN_DRAWER_HEIGHT}px`,
            maxHeight: 'calc(100vh - 135px)',
          }}
        >
          {/* Top-Edge Drag Handle for Height Resize */}
          <div
            onPointerDown={handleStartDrawerResize}
            onMouseEnter={() => {
              isPointerInsideHeaderRef.current = true;
              openHeaderBar();
            }}
            onMouseLeave={() => {
              isPointerInsideHeaderRef.current = false;
              scheduleHideHeaderBar();
            }}
            className="absolute -top-1.5 left-0 right-0 h-3 cursor-ns-resize z-40 flex items-center justify-center group"
            title="上下拖拽调整完整台本区域高度"
          >
            <div className="w-12 h-1 rounded-full bg-zinc-300/75 group-hover:bg-violet-400 transition-colors" />
          </div>

          {/* Top Hover Strip (reveals top header bar on hover when faded out) */}
          <div
            onMouseEnter={() => {
              isPointerInsideHeaderRef.current = true;
              openHeaderBar();
            }}
            onMouseLeave={() => {
              isPointerInsideHeaderRef.current = false;
              scheduleHideHeaderBar();
            }}
            className={`absolute top-0 left-0 right-0 h-8 z-20 flex items-start justify-center pt-1.5 transition-opacity duration-200 ${
              showSubtitleHeaderBar ? 'pointer-events-none opacity-0' : 'pointer-events-auto opacity-100'
            }`}
          >
            <span className="px-2.5 py-0.5 rounded-full bg-white/85 border border-zinc-200/80 shadow-2xs text-[10px] text-zinc-400 backdrop-blur-xs">
              移入顶部显示控制栏 · 拖拽顶边调高度
            </span>
          </div>

          {/* Auto-Fading Overlay Top Header Bar */}
          <div
            onMouseEnter={() => {
              isPointerInsideHeaderRef.current = true;
              openHeaderBar();
            }}
            onMouseLeave={() => {
              isPointerInsideHeaderRef.current = false;
              scheduleHideHeaderBar();
            }}
            className={`absolute top-0 left-0 right-0 z-30 px-4 sm:px-6 py-2 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md shadow-sm transition-all duration-300 ease-out ${
              showSubtitleHeaderBar
                ? 'opacity-100 translate-y-0 pointer-events-auto'
                : 'opacity-0 -translate-y-2 pointer-events-none'
            }`}
          >
            <div className="max-w-5xl mx-auto flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 min-w-0">
                <Subtitles className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                <span className="truncate">同步台本 / 字幕：{subtitleTitle || '已匹配字幕'}</span>
                <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">
                  ({activeCueIndex >= 0 ? activeCueIndex + 1 : Math.max(0, followCueIndex + 1)}/{cues.length})
                </span>
              </div>

              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                {/* Subtitle Display Mode Switcher */}
                <div
                  className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-50 p-0.5 text-[11px]"
                  title="选择显示下方单行字幕或完整多行台本"
                >
                  {DISPLAY_MODE_OPTIONS.map((opt) => {
                    const active = subtitlePrefs.displayMode === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => handleSelectDisplayMode(opt.key)}
                        title={opt.title}
                        className={`px-2 py-0.5 rounded transition-colors ${
                          active
                            ? 'bg-zinc-900 text-white font-medium shadow-2xs'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (!autoFollowSubtitle || manualScrollPaused) {
                      handleJumpToCurrentCue();
                    } else {
                      setAutoFollowSubtitle(false);
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    autoFollowSubtitle && !manualScrollPaused
                      ? 'bg-violet-50 border-violet-200 text-violet-800'
                      : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                  }`}
                  title={
                    autoFollowSubtitle && !manualScrollPaused
                      ? '已开启随进度自动滚动（点击暂停跟随）'
                      : '点击定位到当前播放行并恢复自动滚动'
                  }
                >
                  <LocateFixed className="w-3 h-3" />
                  <span>
                    {manualScrollPaused
                      ? '定位当前'
                      : autoFollowSubtitle
                      ? '跟随滚动'
                      : '已暂停跟随'}
                  </span>
                </button>

                <button
                  type="button"
                  onMouseEnter={openFontPanel}
                  onMouseLeave={scheduleHideFontPanel}
                  onClick={() => {
                    if (showSubtitleStylePanel) setShowSubtitleStylePanel(false);
                    else openFontPanel();
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                    showSubtitleStylePanel
                      ? 'bg-zinc-900 border-zinc-900 text-white'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                  title="移入或点击打开右侧排版设置（字体 / 字号 / 行距 / 高度）"
                >
                  <Type className="w-3 h-3" />
                  <span>字体 · {subtitlePrefs.fontSize}px</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSubtitleDrawer(false)}
                  className="px-2 py-1 rounded-md text-[11px] text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
                >
                  收起
                </button>
              </div>
            </div>
          </div>

          {/* Drawer Body: Scrollable Full Cues + Right-Side Auto-Hiding Font/Spacing/Height Panel */}
          <div className="relative flex-1 min-h-0 flex overflow-hidden">
            {/* Scrollable Cue List */}
            <div
              ref={subtitleScrollRef}
              onWheel={pauseAutoScrollTemporarily}
              onTouchStart={pauseAutoScrollTemporarily}
              onPointerDown={(e) => {
                if (e.target === subtitleScrollRef.current) {
                  pauseAutoScrollTemporarily();
                }
              }}
              className="flex-1 min-w-0 overflow-y-auto px-4 sm:px-6 pt-5 pb-3 pr-10"
            >
              <div
                className="max-w-4xl mx-auto flex flex-col"
                style={{ gap: `${cueRowGapPx}px` }}
              >
                {cues.map((cue, idx) => {
                  const isCur = idx === activeCueIndex;
                  return (
                    <button
                      key={`${cue.timeSec}-${idx}`}
                      ref={(el) => {
                        if (el) cueBtnRefs.current.set(idx, el);
                        else cueBtnRefs.current.delete(idx);
                      }}
                      type="button"
                      onClick={() => {
                        if (manualPauseTimerRef.current !== null) {
                          window.clearTimeout(manualPauseTimerRef.current);
                          manualPauseTimerRef.current = null;
                        }
                        setManualScrollPaused(false);
                        onSeek(cue.timeSec);
                      }}
                      style={{
                        paddingTop: `${cueRowPadY}px`,
                        paddingBottom: `${cueRowPadY}px`,
                      }}
                      className={`w-full text-left flex items-baseline gap-3 px-3 rounded-lg transition-colors border-l-2 ${
                        isCur
                          ? 'bg-violet-50 border-violet-600 text-violet-950 font-semibold'
                          : 'border-transparent text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
                      }`}
                    >
                      <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">
                        {formatDurationSec(cue.timeSec)}
                      </span>
                      <span
                        className="break-words"
                        style={{
                          fontFamily: resolvedFontFamily,
                          fontSize: `${subtitlePrefs.fontSize}px`,
                          lineHeight: subtitlePrefs.lineHeight,
                        }}
                      >
                        {cue.text}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Subtle Right-Edge Hover Handle (reveals right-side font/layout settings on hover) */}
            <div
              onMouseEnter={openFontPanel}
              className={`absolute top-1/2 -translate-y-1/2 right-2 z-10 transition-opacity duration-200 ${
                showSubtitleStylePanel ? 'opacity-0 pointer-events-none' : 'opacity-80 hover:opacity-100'
              }`}
            >
              <button
                type="button"
                onClick={openFontPanel}
                className="flex flex-col items-center gap-1 px-1.5 py-2.5 rounded-lg border border-zinc-200/90 bg-white/90 hover:bg-white shadow-sm text-[10px] text-zinc-500 hover:text-violet-700"
                title="移入此处调整台本字体、字号、行距与区域高度"
              >
                <Type className="w-3.5 h-3.5" />
                <span className="writing-vertical-rl tracking-wider">排版</span>
              </button>
            </div>

            {/* Right-Side Font, Size, Line-Height & Drawer Height Panel (Auto fades out & hides on mouse leave) */}
            <div
              onMouseEnter={() => {
                isPointerInsideFontPanelRef.current = true;
                openFontPanel();
              }}
              onMouseLeave={() => {
                isPointerInsideFontPanelRef.current = false;
                scheduleHideFontPanel();
              }}
              className={`absolute top-2 right-3 bottom-2 z-20 w-72 sm:w-80 bg-white/95 backdrop-blur-md border border-zinc-200/95 rounded-xl shadow-xl p-3 flex flex-col gap-2.5 overflow-y-auto text-[11px] transition-all duration-300 ease-out ${
                showSubtitleStylePanel
                  ? 'opacity-100 translate-x-0 pointer-events-auto'
                  : 'opacity-0 translate-x-2 pointer-events-none'
              }`}
            >
              <div className="flex items-center justify-between pb-1.5 border-b border-zinc-100">
                <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-800">
                  <Type className="w-3.5 h-3.5 text-violet-600" />
                  <span>台本排版与区域设置</span>
                </span>
                <button
                  type="button"
                  onClick={() => updateSubtitlePrefs({ ...DEFAULT_ASMR_SUBTITLE_PREFS })}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900"
                  title="恢复默认字体、字号、行距与高度"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>重置</span>
                </button>
              </div>

              {/* Font Presets */}
              <div className="space-y-1.5">
                <div className="text-zinc-500 font-medium">台本字体</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ASMR_SUBTITLE_FONT_PRESETS.map((preset) => {
                    const active = subtitlePrefs.fontKey === preset.key;
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => updateSubtitlePrefs({ fontKey: preset.key })}
                        className={`px-2 py-1 rounded-md border text-left transition-colors ${
                          active
                            ? 'bg-violet-600 border-violet-600 text-white font-medium'
                            : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-white hover:border-zinc-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                {subtitlePrefs.fontKey === 'custom' && (
                  <input
                    type="text"
                    value={subtitlePrefs.customFont}
                    onFocus={() => {
                      isFontInputFocusedRef.current = true;
                      openFontPanel();
                    }}
                    onBlur={() => {
                      isFontInputFocusedRef.current = false;
                      if (!isPointerInsideFontPanelRef.current) {
                        scheduleHideFontPanel();
                      }
                    }}
                    onChange={(e) => updateSubtitlePrefs({ customFont: e.target.value })}
                    placeholder="系统字体名，如 霞鹜文楷, Yu Mincho"
                    className="w-full px-2.5 py-1 rounded-md border border-zinc-300 bg-white text-zinc-800 text-[11px] focus:outline-none focus:border-violet-500"
                  />
                )}
              </div>

              {/* Font Size (12px - 64px) */}
              <div className="space-y-1.5 pt-1.5 border-t border-zinc-100">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500 font-medium">字幕字号 (12–{ASMR_SUBTITLE_MAX_FONT_SIZE}px)</span>
                  <span className="font-mono-num text-zinc-900 font-semibold">
                    {subtitlePrefs.fontSize}px
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateSubtitlePrefs({
                        fontSize: clampAsmrSubtitleFontSize(subtitlePrefs.fontSize - 1),
                      })
                    }
                    className="p-1 rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 shrink-0"
                    title="减小字号"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={12}
                    max={ASMR_SUBTITLE_MAX_FONT_SIZE}
                    step={1}
                    value={subtitlePrefs.fontSize}
                    onChange={(e) =>
                      updateSubtitlePrefs({ fontSize: clampAsmrSubtitleFontSize(Number(e.target.value)) })
                    }
                    className="flex-1 accent-violet-600 cursor-pointer h-1.5"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateSubtitlePrefs({
                        fontSize: clampAsmrSubtitleFontSize(subtitlePrefs.fontSize + 1),
                      })
                    }
                    className="p-1 rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 shrink-0"
                    title="增大字号"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <div className="grid grid-cols-6 gap-1">
                  {QUICK_FONT_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updateSubtitlePrefs({ fontSize: sz })}
                      className={`py-0.5 rounded border font-mono-num text-center transition-colors ${
                        subtitlePrefs.fontSize === sz
                          ? 'bg-zinc-900 border-zinc-900 text-white'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-white hover:text-zinc-900'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              {/* Line Height / Spacing (1.0 - 3.0) */}
              <div className="space-y-1.5 pt-1.5 border-t border-zinc-100">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500 font-medium">台本行距</span>
                  <span className="font-mono-num text-zinc-900 font-semibold">
                    {subtitlePrefs.lineHeight.toFixed(1)}x
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateSubtitlePrefs({
                        lineHeight: clampAsmrSubtitleLineHeight(subtitlePrefs.lineHeight - 0.1),
                      })
                    }
                    className="p-1 rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 shrink-0"
                    title="减小行距"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={ASMR_SUBTITLE_MIN_LINE_HEIGHT}
                    max={ASMR_SUBTITLE_MAX_LINE_HEIGHT}
                    step={0.1}
                    value={subtitlePrefs.lineHeight}
                    onChange={(e) =>
                      updateSubtitlePrefs({
                        lineHeight: clampAsmrSubtitleLineHeight(Number(e.target.value)),
                      })
                    }
                    className="flex-1 accent-violet-600 cursor-pointer h-1.5"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateSubtitlePrefs({
                        lineHeight: clampAsmrSubtitleLineHeight(subtitlePrefs.lineHeight + 0.1),
                      })
                    }
                    className="p-1 rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 shrink-0"
                    title="增大行距"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <div className="grid grid-cols-5 gap-1">
                  {QUICK_LINE_HEIGHTS.map((lh) => (
                    <button
                      key={lh}
                      type="button"
                      onClick={() => updateSubtitlePrefs({ lineHeight: lh })}
                      className={`py-0.5 rounded border font-mono-num text-center transition-colors ${
                        Math.abs(subtitlePrefs.lineHeight - lh) < 0.05
                          ? 'bg-zinc-900 border-zinc-900 text-white'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-white hover:text-zinc-900'
                      }`}
                    >
                      {lh.toFixed(1)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Full Subtitle Drawer Height (180 - 760px) */}
              <div className="space-y-1.5 pt-1.5 border-t border-zinc-100">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-500 font-medium">台本区域高度 (支持拖顶边)</span>
                  <span className="font-mono-num text-zinc-900 font-semibold">
                    {subtitlePrefs.drawerHeightPx}px
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      updateSubtitlePrefs({
                        drawerHeightPx: clampAsmrSubtitleDrawerHeight(subtitlePrefs.drawerHeightPx - 20),
                      })
                    }
                    className="p-1 rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 shrink-0"
                    title="降低高度"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <input
                    type="range"
                    min={ASMR_SUBTITLE_MIN_DRAWER_HEIGHT}
                    max={ASMR_SUBTITLE_MAX_DRAWER_HEIGHT}
                    step={10}
                    value={subtitlePrefs.drawerHeightPx}
                    onChange={(e) =>
                      updateSubtitlePrefs({
                        drawerHeightPx: clampAsmrSubtitleDrawerHeight(Number(e.target.value)),
                      })
                    }
                    className="flex-1 accent-violet-600 cursor-pointer h-1.5"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      updateSubtitlePrefs({
                        drawerHeightPx: clampAsmrSubtitleDrawerHeight(subtitlePrefs.drawerHeightPx + 20),
                      })
                    }
                    className="p-1 rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 shrink-0"
                    title="增加高度"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {QUICK_DRAWER_HEIGHTS.map((dh) => (
                    <button
                      key={dh}
                      type="button"
                      onClick={() => updateSubtitlePrefs({ drawerHeightPx: dh })}
                      className={`py-0.5 rounded border font-mono-num text-center transition-colors ${
                        subtitlePrefs.drawerHeightPx === dh
                          ? 'bg-zinc-900 border-zinc-900 text-white'
                          : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:bg-white hover:text-zinc-900'
                      }`}
                    >
                      {dh}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Live Single-Line Synced Subtitle Strip */}
      {showBottomSingleStrip && (
        <div className="bg-violet-50/70 border-b border-violet-100 px-4 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => handleSelectDisplayMode('full')}
            className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded border border-violet-200/80 bg-white/75 hover:bg-white text-[11px] text-violet-800 shrink-0"
            title="切换为仅显示完整多行台本（隐藏下方单行字幕）"
          >
            <span>切换完整台本</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSubtitleDrawer((v) => !v)}
            className="flex-1 min-w-0 max-h-32 overflow-y-auto inline-flex items-center justify-center gap-2 text-violet-950 font-medium hover:underline text-center"
            title="点击展开/收起完整同步台本"
          >
            <Subtitles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
            <span
              className="leading-snug break-words"
              style={{
                fontFamily: resolvedFontFamily,
                fontSize: `${subtitlePrefs.fontSize}px`,
              }}
            >
              {activeCue ? activeCue.text : '已加载同步字幕（等待下一句对白…）'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowSubtitleDrawer(true);
              openFontPanel();
            }}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-violet-200 bg-white/80 hover:bg-white text-[11px] text-violet-800 shrink-0"
            title="在完整台本右侧设置字体与字号"
          >
            <Type className="w-3 h-3" />
            <span className="hidden sm:inline font-mono-num">{subtitlePrefs.fontSize}px</span>
          </button>
        </div>
      )}

      {/* Main Player Controls Row */}
      <div className="px-4 sm:px-6 py-2.5 flex items-center gap-3 sm:gap-4 flex-wrap md:flex-nowrap">
        {/* Left: Cover & Track Info */}
        <button
          type="button"
          onClick={onOpenWorkDetail}
          className="flex items-center gap-2.5 min-w-0 max-w-[260px] text-left group shrink-0"
          title="查看当前作品与全部音轨"
        >
          <div className="w-10 h-10 rounded-lg overflow-hidden border border-zinc-200 bg-zinc-100 shrink-0">
            <AsmrCoverThumb
              localCoverId={work.localCoverId || work.id}
              coverUrl={work.coverUrl}
              pageUrl={work.url}
              title={work.title}
              compact
            />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-900 truncate group-hover:text-violet-700 transition-colors">
              {track.title}
            </div>
            <div className="text-[11px] text-zinc-500 truncate flex items-center gap-1.5">
              <span className="truncate">{work.title}</span>
              <span className="text-zinc-300">·</span>
              <span
                className={`inline-flex items-center gap-0.5 shrink-0 ${
                  isLocalSource ? 'text-emerald-700 font-medium' : 'text-sky-700'
                }`}
              >
                {isLocalSource ? <HardDrive className="w-2.5 h-2.5" /> : <Globe className="w-2.5 h-2.5" />}
                <span>{isLocalSource ? '本地' : '在线'}</span>
              </span>
            </div>
          </div>
        </button>

        {/* Center: Transport + Scrubber */}
        <div className="flex-1 min-w-[220px] flex items-center gap-3">
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onPrevTrack}
              disabled={trackIndex <= 0}
              className="p-1.5 rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-35 transition-colors"
              title="上一轨"
            >
              <SkipBack className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              className="w-8 h-8 rounded-full bg-zinc-900 hover:bg-violet-700 text-white flex items-center justify-center transition-colors shadow-xs"
              title={isPlaying ? '暂停' : '播放'}
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNextTrack}
              disabled={trackIndex >= totalAudioTracks - 1}
              className="p-1.5 rounded-lg text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-35 transition-colors"
              title="下一轨"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 flex items-center gap-2 min-w-0">
            <span className="font-mono-num text-[11px] text-zinc-500 w-11 text-right shrink-0">
              {formatDurationSec(clampedTime)}
            </span>
            <input
              type="range"
              min={0}
              max={safeDuration || 1}
              step={0.5}
              value={safeDuration ? clampedTime : 0}
              disabled={!safeDuration}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="flex-1 accent-violet-600 cursor-pointer h-1.5"
            />
            <span className="font-mono-num text-[11px] text-zinc-400 w-11 shrink-0">
              {formatDurationSec(safeDuration || track.durationSec)}
            </span>
          </div>
        </div>

        {/* Right: Speed, Loop, Sleep Timer, Volume, Open Detail, Close */}
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {cues.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSubtitleDrawer((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors ${
                showSubtitleDrawer
                  ? 'bg-violet-50 border-violet-300 text-violet-800'
                  : 'bg-white border-zinc-200 text-zinc-600 hover:text-zinc-900'
              }`}
              title="展开/收起同步台本"
            >
              <Subtitles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">台本</span>
            </button>
          )}

          {/* Playback Speed */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowSpeedMenu((v) => !v);
                setShowSleepMenu(false);
              }}
              className={`px-2 py-1 rounded-md border font-mono-num text-[11px] font-medium transition-colors ${
                playbackRate !== 1
                  ? 'bg-violet-50 border-violet-300 text-violet-800'
                  : 'bg-white border-zinc-200 text-zinc-600 hover:text-zinc-900'
              }`}
              title="播放倍速"
            >
              {playbackRate}x
            </button>
            {showSpeedMenu && (
              <div className="absolute right-0 bottom-full mb-2 w-24 bg-white border border-zinc-200 rounded-xl shadow-lg p-1 z-40">
                {SPEED_OPTIONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onChangeRate(r);
                      setShowSpeedMenu(false);
                    }}
                    className={`w-full px-2.5 py-1 rounded-lg text-left font-mono-num text-xs transition-colors ${
                      playbackRate === r
                        ? 'bg-violet-600 text-white font-medium'
                        : 'text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    {r.toFixed(r === 1 || r === 0.8 || r === 1.5 ? 1 : 2)}x
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Loop Mode */}
          <button
            type="button"
            onClick={onCycleLoopMode}
            className={`p-1.5 rounded-md border transition-colors ${
              loopMode === 'single'
                ? 'bg-violet-50 border-violet-300 text-violet-700'
                : 'bg-white border-zinc-200 text-zinc-600 hover:text-zinc-900'
            }`}
            title={
              loopMode === 'list'
                ? '当前：顺序连播（点击切换单曲循环）'
                : loopMode === 'single'
                ? '当前：单曲循环（点击切换播完本轨暂停）'
                : '当前：播完本轨暂停（点击切换顺序连播）'
            }
          >
            {loopMode === 'single' ? (
              <Repeat1 className="w-3.5 h-3.5" />
            ) : loopMode === 'list' ? (
              <Repeat className="w-3.5 h-3.5" />
            ) : (
              <ListMusic className="w-3.5 h-3.5" />
            )}
          </button>

          {/* Sleep Timer */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowSleepMenu((v) => !v);
                setShowSpeedMenu(false);
              }}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                sleepLabel
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-white border-zinc-200 text-zinc-600 hover:text-zinc-900'
              }`}
              title="助眠定时停止"
            >
              <Clock className="w-3.5 h-3.5" />
              {sleepLabel && <span className="font-mono-num">{sleepLabel}</span>}
            </button>
            {showSleepMenu && (
              <div className="absolute right-0 bottom-full mb-2 w-32 bg-white border border-zinc-200 rounded-xl shadow-lg p-1.5 space-y-0.5 z-40 text-xs">
                <div className="px-2 py-1 text-[10px] font-medium text-zinc-400 border-b border-zinc-100">
                  助眠定时关闭
                </div>
                {(
                  [
                    { key: 'off', label: '关闭定时' },
                    { key: '15', label: '15 分钟后' },
                    { key: '30', label: '30 分钟后' },
                    { key: '60', label: '60 分钟后' },
                    { key: 'track', label: '播完当前音轨' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      onSetSleepTimer(opt.key);
                      setShowSleepMenu(false);
                    }}
                    className="w-full px-2 py-1.5 rounded-lg text-left text-zinc-700 hover:bg-amber-50 hover:text-amber-900 transition-colors"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Volume */}
          <div className="hidden sm:flex items-center gap-1 pl-1">
            <button
              type="button"
              onClick={onToggleMute}
              className="p-1.5 rounded-md text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
              title={muted ? '取消静音' : '静音'}
            >
              {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              className="w-16 accent-zinc-800 cursor-pointer h-1"
              title={`音量 ${Math.round((muted ? 0 : volume) * 100)}%`}
            />
          </div>

          <button
            type="button"
            onClick={onOpenWorkDetail}
            className="p-1.5 rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
            title="打开作品音轨列表"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClosePlayer}
            className="p-1.5 rounded-md text-zinc-400 hover:bg-rose-50 hover:text-rose-600"
            title="关闭播放器"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
