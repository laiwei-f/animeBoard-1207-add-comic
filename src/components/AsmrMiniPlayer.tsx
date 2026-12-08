import React, { useMemo, useState } from 'react';
import {
  Clock,
  Globe,
  HardDrive,
  ListMusic,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  SkipForward,
  Subtitles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AsmrTrackItem, PureAsmrItem } from '../types';
import { formatDurationSec, type SubtitleCue } from '../utils/asmr';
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
  const [showSubtitleDrawer, setShowSubtitleDrawer] = useState(false);
  const [showSleepMenu, setShowSleepMenu] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const clampedTime = Math.min(safeDuration || Number.MAX_SAFE_INTEGER, Math.max(0, currentTime));
  const isLocalSource = Boolean(track.localPath);

  const activeCueIndex = useMemo(() => {
    if (!activeCue || cues.length === 0) return -1;
    return cues.indexOf(activeCue);
  }, [cues, activeCue]);

  const sleepLabel = useMemo(() => {
    if (sleepStopAfterTrack) return '播完本轨';
    if (typeof sleepRemainingSec === 'number' && sleepRemainingSec > 0) {
      return formatDurationSec(sleepRemainingSec);
    }
    return '';
  }, [sleepRemainingSec, sleepStopAfterTrack]);

  return (
    <div className="shrink-0 bg-white/95 backdrop-blur-md border-t border-zinc-200/90 shadow-[0_-4px_20px_-6px_rgba(0,0,0,0.08)] z-30 relative">
      {/* Expandable Full Subtitle Drawer */}
      {showSubtitleDrawer && cues.length > 0 && (
        <div className="absolute bottom-full left-0 right-0 bg-white/98 border-t border-zinc-200 shadow-xl px-4 sm:px-6 py-3 max-h-60 overflow-y-auto">
          <div className="max-w-4xl mx-auto space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-500 pb-1.5 border-b border-zinc-100">
              <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700">
                <Subtitles className="w-3.5 h-3.5 text-violet-600" />
                <span>同步台本 / 字幕：{subtitleTitle || '已匹配字幕'}</span>
              </span>
              <button
                type="button"
                onClick={() => setShowSubtitleDrawer(false)}
                className="text-zinc-400 hover:text-zinc-800"
              >
                收起
              </button>
            </div>
            <div className="space-y-1">
              {cues.map((cue, idx) => {
                const isCur = idx === activeCueIndex;
                return (
                  <button
                    key={`${cue.timeSec}-${idx}`}
                    type="button"
                    onClick={() => onSeek(cue.timeSec)}
                    className={`w-full text-left flex items-baseline gap-3 px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      isCur
                        ? 'bg-violet-50 text-violet-900 font-medium'
                        : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900'
                    }`}
                  >
                    <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">
                      {formatDurationSec(cue.timeSec)}
                    </span>
                    <span className="leading-relaxed">{cue.text}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Live Single-Line Synced Subtitle Strip */}
      {(activeCue || cues.length > 0) && (
        <div className="bg-violet-50/70 border-b border-violet-100 px-4 py-1 flex items-center justify-center gap-2 text-xs">
          <Subtitles className="w-3.5 h-3.5 text-violet-500 shrink-0" />
          <button
            type="button"
            onClick={() => setShowSubtitleDrawer((v) => !v)}
            className="text-violet-950 font-medium truncate hover:underline text-center max-w-3xl"
            title="点击展开/收起完整同步台本"
          >
            {activeCue ? activeCue.text : '已加载同步字幕（等待下一句对白…）'}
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
