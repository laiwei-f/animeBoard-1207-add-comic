import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronDown,
  ClipboardPaste,
  Compass,
  Download,
  ExternalLink,
  Eye,
  FileAudio,
  FileText,
  FolderInput,
  FolderOpen,
  Globe,
  HardDrive,
  Headphones,
  Loader2,
  Mic,
  Minus,
  MoveVertical,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Subtitles,
  Tag,
  Trash2,
  Type,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type {
  AsmrTrackItem,
  AsmrTrackKind,
  OpenerConfig,
  PureAsmrItem,
  PureAsmrStatus,
} from '../types';
import {
  ASMR_SUBTITLE_FONT_PRESETS,
  ASMR_SUBTITLE_MAX_FONT_SIZE,
  ASMR_SUBTITLE_PREFS_EVENT,
  DEFAULT_ASMR_SUBTITLE_PREFS,
  clampAsmrSubtitleFontSize,
  formatBytes,
  formatDurationSec,
  getTrackExtension,
  loadAsmrSubtitlePrefs,
  loadAsmrSubtitleText,
  registerRuntimeTrackBlobUrl,
  resolveAsmrSubtitleFontFamily,
  saveAsmrSubtitlePrefs,
  type AsmrSubtitlePrefs,
} from '../utils/asmr';
import {
  cacheRemoteCoverLocally,
  deleteLocalCover,
  getAllLocalCoverIds,
  saveLocalCoverBlob,
  saveLocalCoverFromDataUrl,
} from '../utils/coverStorage';
import {
  getTauriInvoke,
  openExternalOrLocalLink,
  safeHref,
} from '../utils/links';
import { AsmrCoverThumb } from './AsmrCoverThumb';

interface AsmrViewProps {
  items: PureAsmrItem[];
  globalSearchQuery?: string;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  activeWorkId?: string;
  activeTrackId?: string;
  isPlaying?: boolean;
  externalOpenWorkId?: string | null;
  onClearExternalOpenWorkId?: () => void;
  onAddItem: (item: PureAsmrItem) => void;
  onUpdateItem: (item: PureAsmrItem, recordUndo?: boolean) => void;
  onBatchUpdateItems?: (updater: (prev: PureAsmrItem[]) => PureAsmrItem[], recordUndo?: boolean) => void;
  onDeleteItem: (id: string, deleteLocalFiles?: boolean) => void;
  onPlayTrack: (work: PureAsmrItem, track: AsmrTrackItem) => void;
  onTogglePlay: () => void;
  onToast: (msg: string) => void;
}

interface PreviewTrackPayload {
  id: string;
  title: string;
  folder?: string;
  kind?: string;
  streamUrl?: string;
  downloadUrl?: string;
  totalBytes?: number;
  durationSec?: number;
  mime?: string;
}

interface AsmrPreviewResponse {
  ok: boolean;
  url?: string;
  rjCode?: string;
  title?: string;
  circle?: string;
  voiceActors?: string[];
  coverUrl?: string;
  proxiedCoverUrl?: string;
  description?: string;
  siteName?: string;
  tags?: string[];
  tracks?: PreviewTrackPayload[];
  error?: string;
}

interface AsmrSiteBookmark {
  id: string;
  name: string;
  url: string;
  createdAt: number;
}

interface AsmrSiteWorkPreview {
  id: string;
  url: string;
  rjCode?: string;
  title: string;
  circle?: string;
  voiceActors?: string[];
  coverUrl: string;
  description?: string;
  siteName?: string;
  tags?: string[];
  durationSec?: number;
  hasSubtitle?: boolean;
  rating?: number;
  dlCount?: number;
}

interface AsmrSiteNavLink {
  label: string;
  url: string;
}

interface AsmrSiteBrowseResponse {
  ok: boolean;
  siteUrl: string;
  currentUrl: string;
  siteName: string;
  engine: 'kikoeru' | 'html';
  supportsSearch: boolean;
  page: number;
  totalPages?: number;
  totalCount?: number;
  hasNextPage: boolean;
  nextPageUrl?: string;
  prevPageUrl?: string;
  works: AsmrSiteWorkPreview[];
  navLinks: AsmrSiteNavLink[];
  error?: string;
}

interface AsmrSiteFacetOption {
  label: string;
  query: string;
  count: number;
}

interface AsmrSiteFacetsResponse {
  ok: boolean;
  tags: AsmrSiteFacetOption[];
  circles: AsmrSiteFacetOption[];
  vas: AsmrSiteFacetOption[];
}

interface AsmrSiteMemoryEntry {
  url: string;
  page: number;
  keyword: string;
  order: string;
  subtitleOnly: boolean;
  filterCircle: string;
  filterVas: string[];
  filterTags: string[];
  scrollTop: number;
  updatedAt: number;
}

const ASMR_SITE_MEMORY_KEY = 'anime_tracker_asmr_site_memory_v1';

function loadAsmrSiteMemoryMap(): Record<string, AsmrSiteMemoryEntry> {
  try {
    const raw = localStorage.getItem(ASMR_SITE_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, AsmrSiteMemoryEntry>) : {};
  } catch {
    return {};
  }
}

function saveAsmrSiteMemoryEntry(siteKey: string, entry: AsmrSiteMemoryEntry): void {
  if (!siteKey) return;
  try {
    const map = loadAsmrSiteMemoryMap();
    map[siteKey] = entry;
    localStorage.setItem(ASMR_SITE_MEMORY_KEY, JSON.stringify(map));
  } catch {
    // ignore storage failure
  }
}

const STATUS_OPTIONS: PureAsmrStatus[] = ['想听', '收听中', '已听完', '收藏', '搁置'];

const ASMR_SITES_STORAGE_KEY = 'anime_tracker_asmr_sites_v1';
const DEFAULT_ASMR_SITES: AsmrSiteBookmark[] = [
  { id: 'site-asmr-one', name: 'ASMR.one', url: 'https://asmr.one', createdAt: 1 },
  { id: 'site-asmr-200', name: 'ASMR-200 镜像', url: 'https://www.asmr-200.com', createdAt: 2 },
];

const QUICK_SITE_PRESETS: Array<{ name: string; url: string }> = [
  { name: 'ASMR.one', url: 'https://asmr.one' },
  { name: 'ASMR-200', url: 'https://www.asmr-200.com' },
  { name: 'ASMR-100', url: 'https://www.asmr-100.com' },
  { name: 'DLsite 音声', url: 'https://www.dlsite.com/maniax/fsr/=/work_type_category/audio' },
];

function loadSavedAsmrSites(): AsmrSiteBookmark[] {
  try {
    const raw = localStorage.getItem(ASMR_SITES_STORAGE_KEY);
    if (!raw) return DEFAULT_ASMR_SITES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_ASMR_SITES;
    const cleaned = parsed
      .filter((s) => s && typeof s.url === 'string' && s.url.trim())
      .map((s, idx) => ({
        id: String(s.id || `site-${idx}-${Date.now()}`),
        name: String(s.name || s.url).trim(),
        url: String(s.url).trim(),
        createdAt: typeof s.createdAt === 'number' ? s.createdAt : idx + 1,
      }));
    return cleaned;
  } catch {
    return DEFAULT_ASMR_SITES;
  }
}

function normalizeSiteCompareKey(rawUrl: string): string {
  return String(rawUrl || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

const ASMR_CARD_HEIGHT_KEY = 'anime_tracker_asmr_card_height_v1';
const DEFAULT_ASMR_CARD_HEIGHT = 360;
const MIN_ASMR_CARD_HEIGHT = 240;
const MAX_ASMR_CARD_HEIGHT = 680;

function clampAsmrCardHeight(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_ASMR_CARD_HEIGHT;
  return Math.max(MIN_ASMR_CARD_HEIGHT, Math.min(MAX_ASMR_CARD_HEIGHT, Math.round(val)));
}

function loadSavedAsmrCardHeight(): number {
  try {
    const raw = localStorage.getItem(ASMR_CARD_HEIGHT_KEY);
    if (!raw) return DEFAULT_ASMR_CARD_HEIGHT;
    return clampAsmrCardHeight(Number(raw));
  } catch {
    return DEFAULT_ASMR_CARD_HEIGHT;
  }
}

const STATUS_STYLE: Record<PureAsmrStatus, { dot: string; badge: string }> = {
  想听: { dot: 'bg-sky-500', badge: 'bg-sky-50/95 text-sky-800 border-sky-200' },
  收听中: { dot: 'bg-violet-500', badge: 'bg-violet-50/95 text-violet-800 border-violet-200' },
  已听完: { dot: 'bg-emerald-500', badge: 'bg-emerald-50/95 text-emerald-800 border-emerald-200' },
  收藏: { dot: 'bg-amber-500', badge: 'bg-amber-50/95 text-amber-800 border-amber-200' },
  搁置: { dot: 'bg-zinc-400', badge: 'bg-zinc-100/95 text-zinc-600 border-zinc-200' },
};

function isAsmrFavorited(item: PureAsmrItem): boolean {
  return Boolean(item.favorite || item.status === '收藏');
}

function sanitizeFolderName(raw: string): string {
  return String(raw || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim()
    .slice(0, 72) || 'asmr_work';
}

function parseListInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，、\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

function normalizeUrlInput(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  if (/^https?:\/\//i.test(t)) return t;
  if (/^rj\d{5,10}$/i.test(t)) return `https://asmr.one/work/${t.toUpperCase()}`;
  return `https://${t}`;
}

function normalizeKind(raw?: string, title = ''): AsmrTrackKind {
  const k = (raw || '').toLowerCase();
  if (k === 'audio' || k === 'subtitle' || k === 'archive' || k === 'other') return k;
  const ext = getTrackExtension(title);
  if (['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma'].includes(ext)) return 'audio';
  if (['lrc', 'vtt', 'srt', 'txt', 'ass'].includes(ext)) return 'subtitle';
  if (['zip', 'rar', '7z'].includes(ext)) return 'archive';
  return 'other';
}

function makeTrackId(prefix = 'trk'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function mapPreviewTracks(rawTracks?: PreviewTrackPayload[]): AsmrTrackItem[] {
  if (!Array.isArray(rawTracks)) return [];
  return rawTracks.map((t, idx) => ({
    id: t.id || `trk-${idx + 1}-${Math.random().toString(36).slice(2, 5)}`,
    title: String(t.title || `音轨 ${idx + 1}`).trim(),
    folder: String(t.folder || '').trim(),
    kind: normalizeKind(t.kind, t.title),
    streamUrl: String(t.streamUrl || t.downloadUrl || '').trim(),
    downloadUrl: String(t.downloadUrl || t.streamUrl || '').trim(),
    totalBytes: typeof t.totalBytes === 'number' ? t.totalBytes : undefined,
    durationSec: typeof t.durationSec === 'number' ? t.durationSec : undefined,
    mime: String(t.mime || '').trim() || undefined,
  }));
}

interface AsmrWorkCardProps {
  item: PureAsmrItem;
  safeCardHeight: number;
  isCompactCard: boolean;
  isVeryCompactCard: boolean;
  liveRatio?: number;
  cacheVersion: number;
  isWorkCurrent: boolean;
  isWorkPlaying: boolean;
  isBatchingThis: boolean;
  vaFilters: string[];
  tagFilters: string[];
  circleFilters: string[];
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onAspectRatio: (id: string, ratio: number) => void;
  onOpenDetail: (id: string) => void;
  onToggleFavorite: (item: PureAsmrItem) => void;
  onPlayOrToggle: (item: PureAsmrItem, firstAudioTrack?: AsmrTrackItem) => void;
  onToggleVaFilter: (va: string) => void;
  onToggleTagFilter: (tg: string) => void;
  onToggleCircleFilter: (circle: string) => void;
  onEdit: (item: PureAsmrItem) => void;
  onRequestDelete: (item: PureAsmrItem) => void;
  onToast: (msg: string) => void;
}

const AsmrWorkCard: React.FC<AsmrWorkCardProps> = ({
  item,
  safeCardHeight,
  isCompactCard,
  isVeryCompactCard,
  liveRatio,
  cacheVersion,
  isWorkCurrent,
  isWorkPlaying,
  isBatchingThis,
  vaFilters,
  tagFilters,
  circleFilters,
  localOpenMode,
  openerCfg,
  onAspectRatio,
  onOpenDetail,
  onToggleFavorite,
  onPlayOrToggle,
  onToggleVaFilter,
  onToggleTagFilter,
  onToggleCircleFilter,
  onEdit,
  onRequestDelete,
  onToast,
}) => {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [measuredBodyH, setMeasuredBodyH] = useState<number>(isCompactCard ? 108 : 134);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 40) {
        setMeasuredBodyH((prev) => (Math.abs(prev - h) > 1 ? h : prev));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [
    item.title,
    item.circle,
    item.voiceActors,
    item.tags,
    item.tracks.length,
    isCompactCard,
    isVeryCompactCard,
    safeCardHeight,
  ]);

  const st = STATUS_STYLE[item.status] || STATUS_STYLE['想听'];
  const audioTracks = item.tracks.filter((t) => t.kind === 'audio');
  const subTracks = item.tracks.filter((t) => t.kind === 'subtitle');
  const downloadedAudioCount = audioTracks.filter((t) => Boolean(t.localPath)).length;
  const totalLocalBytes = item.tracks.reduce((acc, t) => acc + (t.downloadedBytes || 0), 0);
  const watchedIdx =
    typeof item.watchedTrackIdx === 'number' &&
    item.watchedTrackIdx >= 0 &&
    item.watchedTrackIdx < audioTracks.length
      ? item.watchedTrackIdx
      : 0;
  const firstAudioTrack = audioTracks[watchedIdx] || audioTracks[0];
  const savedPosSec =
    typeof item.lastPositionSec === 'number' && item.lastPositionSec >= 1
      ? item.lastPositionSec
      : typeof firstAudioTrack?.lastPositionSec === 'number' && firstAudioTrack.lastPositionSec >= 1
      ? firstAudioTrack.lastPositionSec
      : 0;
  const hasResumeProgress = watchedIdx > 0 || savedPosSec >= 1;
  const resumeTooltip = hasResumeProgress
    ? `续播 #${watchedIdx + 1}${savedPosSec >= 1 ? ` · ${formatDurationSec(savedPosSec)}` : ''}`
    : '立即播放';
  const hasCvs = Boolean(item.voiceActors && item.voiceActors.length > 0);
  const hasTags = Boolean(item.tags && item.tags.length > 0);
  const isFavorited = isAsmrFavorited(item);

  const previewH = Math.max(100, safeCardHeight - measuredBodyH);
  const ratio = liveRatio || 4 / 3;
  const idealWidth = Math.round(previewH * ratio);
  const minW = isCompactCard ? 196 : 216;
  const maxW = 780;
  const dynamicCardWidth = Math.max(minW, Math.min(maxW, idealWidth));

  return (
    <article
      style={{
        width: `${dynamicCardWidth}px`,
        maxWidth: '100%',
        height: `${safeCardHeight}px`,
      }}
      className={`group bg-white border rounded-2xl overflow-hidden flex flex-col shrink-0 transition-[border-color,box-shadow] duration-200 shadow-xs hover:shadow-md ${
        isWorkCurrent ? 'border-violet-400 ring-1 ring-violet-200' : 'border-zinc-200/90 hover:border-zinc-400'
      }`}
    >
      {/* Flexible Cover Area scaling proportionally with custom card height */}
      <div
        onClick={() => onOpenDetail(item.id)}
        className="relative flex-1 min-h-[100px] w-full bg-zinc-50 border-b border-zinc-100 overflow-hidden cursor-pointer flex items-center justify-center"
      >
        <AsmrCoverThumb
          localCoverId={item.localCoverId || item.id}
          coverUrl={item.coverUrl}
          pageUrl={item.url}
          title={item.title}
          cacheVersion={cacheVersion}
          compact={isVeryCompactCard}
          fit="cover"
          onAspectRatio={(r) => onAspectRatio(item.id, r)}
          className="transition-transform duration-300 ease-out will-change-transform group-hover:scale-[1.04]"
        />

        {/* Top-left Status Badge */}
        <span
          className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium shadow-xs backdrop-blur-xs ${st.badge}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
          {item.status}
        </span>

        {/* Top-right Favorite Star */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(item);
          }}
          className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-xs transition-colors ${
            isFavorited
              ? 'bg-amber-400 text-white shadow-xs'
              : 'bg-black/40 text-white/90 hover:bg-black/65'
          }`}
          title={isFavorited ? '取消收藏' : '加入收藏'}
        >
          <Star className={`w-3.5 h-3.5 ${isFavorited ? 'fill-current' : ''}`} />
        </button>

        {/* Bottom-left RJ / Local indicator */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 flex items-center gap-1">
          {item.rjCode && (
            <span className="px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-xs font-mono-num text-[10px] font-medium text-white">
              {item.rjCode}
            </span>
          )}
          {downloadedAudioCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-emerald-600/85 backdrop-blur-xs text-[10px] font-medium text-white">
              已本地 {downloadedAudioCount}/{audioTracks.length}
            </span>
          )}
        </div>

        {/* Quick Hover Play Button */}
        {firstAudioTrack && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onPlayOrToggle(item, firstAudioTrack);
            }}
            className={`absolute bottom-2 right-2.5 w-9 h-9 rounded-full flex items-center justify-center shadow-md transition-all ${
              isWorkPlaying
                ? 'bg-violet-600 text-white opacity-100'
                : 'bg-zinc-900/85 hover:bg-violet-600 text-white opacity-0 group-hover:opacity-100'
            }`}
            title={isWorkPlaying ? '暂停播放' : resumeTooltip}
          >
            {isWorkPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
        )}
      </div>

      {/* Card Body */}
      <div
        ref={bodyRef}
        className={`${
          isCompactCard ? 'p-2.5 gap-1.5' : 'p-3.5 gap-2'
        } shrink-0 flex flex-col justify-between bg-white`}
      >
        <div className="space-y-1 min-w-0">
          <h3
            onClick={() => onOpenDetail(item.id)}
            className={`font-editorial text-[13px] font-bold text-zinc-900 leading-snug ${
              isCompactCard ? 'line-clamp-1' : 'line-clamp-2'
            } cursor-pointer hover:text-violet-700 transition-colors`}
            title={item.title}
          >
            {item.title}
          </h3>

          {/* Clickable Circle & CV Multi-Filter Pills */}
          {(item.circle || hasCvs) && (
            <div className="flex items-center gap-1 flex-wrap max-h-[22px] overflow-hidden text-[11px] text-zinc-500">
              {item.circle && (() => {
                const cleanCircle = item.circle.trim();
                const selectedCircle = circleFilters.includes(cleanCircle);
                return (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCircleFilter(cleanCircle);
                    }}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] transition-colors truncate max-w-[120px] ${
                      selectedCircle
                        ? 'bg-emerald-600 text-white font-medium'
                        : 'bg-zinc-100 hover:bg-emerald-50 text-zinc-700 hover:text-emerald-700 font-medium'
                    }`}
                    title={selectedCircle ? `取消筛选社团：${cleanCircle}` : `按社团筛选：${cleanCircle}`}
                  >
                    <Users className={`w-2.5 h-2.5 shrink-0 ${selectedCircle ? 'opacity-90' : 'opacity-60'}`} />
                    <span className="truncate">{cleanCircle}</span>
                  </button>
                );
              })()}
              {item.circle && hasCvs && <span className="text-zinc-300">·</span>}
              {hasCvs &&
                item.voiceActors!.slice(0, 3).map((va) => {
                  const clean = va.trim();
                  const selected = vaFilters.includes(clean);
                  return (
                    <button
                      key={clean}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleVaFilter(clean);
                      }}
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] transition-colors truncate max-w-[110px] ${
                        selected
                          ? 'bg-violet-600 text-white font-medium'
                          : 'bg-zinc-100 hover:bg-violet-50 text-zinc-600 hover:text-violet-700'
                      }`}
                      title={selected ? `取消筛选声优：${clean}` : `添加声优筛选：${clean}`}
                    >
                      <Mic className={`w-2.5 h-2.5 shrink-0 ${selected ? 'opacity-90' : 'opacity-60'}`} />
                      <span className="truncate">{clean}</span>
                    </button>
                  );
                })}
            </div>
          )}

          {/* Clickable Tag Multi-Filter Pills */}
          {hasTags && !isVeryCompactCard && (
            <div className="flex items-center gap-1 flex-wrap max-h-[22px] overflow-hidden">
              {item.tags.slice(0, 4).map((tg) => {
                const clean = tg.trim();
                const selected = tagFilters.includes(clean);
                return (
                  <button
                    key={clean}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleTagFilter(clean);
                    }}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] transition-colors truncate max-w-[100px] ${
                      selected
                        ? 'bg-sky-600 text-white font-medium'
                        : 'bg-zinc-100 hover:bg-sky-50 text-zinc-500 hover:text-sky-700'
                    }`}
                    title={selected ? `取消筛选标签：${clean}` : `添加标签筛选：${clean}`}
                  >
                    <Tag className={`w-2.5 h-2.5 shrink-0 ${selected ? 'opacity-90' : 'opacity-50'}`} />
                    <span className="truncate">{clean}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Tracks & Actions Footer */}
        <div className="pt-1.5 border-t border-zinc-100 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] text-zinc-500 font-mono-num">
            <span className="truncate">
              {audioTracks.length} 音轨
              {subTracks.length > 0 ? ` · ${subTracks.length} 字幕` : ''}
              {!isCompactCard && savedPosSec >= 1 ? ` · ${formatDurationSec(savedPosSec)}` : ''}
            </span>
            <span className="truncate max-w-[110px]">
              {totalLocalBytes > 0
                ? `本地 ${formatBytes(totalLocalBytes)}`
                : item.siteName || '在线资源'}
            </span>
          </div>

          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onPlayOrToggle(item, firstAudioTrack)}
                title={isWorkPlaying ? '暂停播放' : resumeTooltip}
                className={`inline-flex items-center gap-1 ${
                  isCompactCard ? 'px-2 py-1' : 'px-2.5 py-1'
                } rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                  isWorkPlaying
                    ? 'bg-violet-600 text-white'
                    : 'bg-zinc-900 hover:bg-violet-700 text-white'
                }`}
              >
                {isWorkPlaying ? (
                  <>
                    <Pause className="w-3 h-3" />
                    <span>播放中</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3 h-3" />
                    <span>{hasResumeProgress ? `续播 #${watchedIdx + 1}` : '试听'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => onOpenDetail(item.id)}
                className={`inline-flex items-center gap-1 ${
                  isCompactCard ? 'px-2 py-1' : 'px-2.5 py-1'
                } rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] font-medium text-zinc-700 transition-colors whitespace-nowrap`}
              >
                {isBatchingThis ? (
                  <Loader2 className="w-3 h-3 animate-spin text-violet-600" />
                ) : (
                  <Download className="w-3 h-3 text-emerald-600" />
                )}
                <span>{isCompactCard ? '音轨' : '音轨/下载'}</span>
              </button>
            </div>

            <div className="flex items-center gap-0.5 text-zinc-400 shrink-0">
              {item.url && safeHref(item.url) && (
                <button
                  type="button"
                  onClick={() => openExternalOrLocalLink(item.url, localOpenMode, openerCfg, onToast)}
                  className="p-1 hover:text-violet-600 transition-colors"
                  title="打开源网页"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onEdit(item)}
                className="p-1 hover:text-sky-600 transition-colors"
                title="编辑作品信息"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onRequestDelete(item)}
                className="p-1 hover:text-rose-600 transition-colors"
                title="删除"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};

export const AsmrView: React.FC<AsmrViewProps> = ({
  items,
  globalSearchQuery = '',
  localOpenMode,
  openerCfg,
  activeWorkId,
  activeTrackId,
  isPlaying = false,
  externalOpenWorkId,
  onClearExternalOpenWorkId,
  onAddItem,
  onUpdateItem,
  onBatchUpdateItems,
  onDeleteItem,
  onPlayTrack,
  onTogglePlay,
  onToast,
}) => {
  const invoke = getTauriInvoke();
  const isTauriEnv = Boolean(invoke);

  // Quick add & parse state
  const [urlInput, setUrlInput] = useState('');
  const [resolvedUrl, setResolvedUrl] = useState('');
  const [rjInput, setRjInput] = useState('');
  const [titleInput, setTitleInput] = useState('');
  const [circleInput, setCircleInput] = useState('');
  const [vaInput, setVaInput] = useState('');
  const [coverInput, setCoverInput] = useState('');
  const [siteNameInput, setSiteNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [statusInput, setStatusInput] = useState<PureAsmrStatus>('想听');
  const [draftTracks, setDraftTracks] = useState<AsmrTrackItem[]>([]);
  const [hasPreviewPanel, setHasPreviewPanel] = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const fetchSeqRef = useRef(0);

  // Download directory settings modal
  const [dirModalOpen, setDirModalOpen] = useState(false);
  const [asmrDownloadDir, setAsmrDownloadDir] = useState('');
  const [loadingDir, setLoadingDir] = useState(false);

  // Filters, sorting & card height
  const [statusFilter, setStatusFilter] = useState<'all' | 'localOnly' | PureAsmrStatus>('all');
  const [circleFilters, setCircleFilters] = useState<string[]>([]);
  const [circleSearchQuery, setCircleSearchQuery] = useState('');
  const [circleMenuOpen, setCircleMenuOpen] = useState(false);
  const circleMenuRef = useRef<HTMLDivElement | null>(null);
  const [vaFilters, setVaFilters] = useState<string[]>([]);
  const [vaMatchMode, setVaMatchMode] = useState<'or' | 'and'>('or');
  const [vaSearchQuery, setVaSearchQuery] = useState('');
  const [vaMenuOpen, setVaMenuOpen] = useState(false);
  const vaMenuRef = useRef<HTMLDivElement | null>(null);
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'or' | 'and'>('or');
  const [tagSearchQuery, setTagSearchQuery] = useState('');
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const tagMenuRef = useRef<HTMLDivElement | null>(null);
  const [localSearch, setLocalSearch] = useState('');
  const [sortMode, setSortMode] = useState<'updatedDesc' | 'createdDesc' | 'titleAsc'>('updatedDesc');
  const [cardHeight, setCardHeight] = useState<number>(loadSavedAsmrCardHeight);
  const [heightMenuOpen, setHeightMenuOpen] = useState(false);
  const heightMenuRef = useRef<HTMLDivElement | null>(null);

  // Cover cache & live aspect ratio tracking
  const [coverRatios, setCoverRatios] = useState<Record<string, number>>({});
  const [cachedCoverIds, setCachedCoverIds] = useState<Set<string>>(() => new Set());
  const [coverVersions, setCoverVersions] = useState<Record<string, number>>({});
  const [isSyncingCovers, setIsSyncingCovers] = useState(false);

  const recordCoverRatio = (itemId: string, ratio: number) => {
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    setCoverRatios((prev) => {
      const existing = prev[itemId];
      if (existing && Math.abs(existing - ratio) < 0.01) return prev;
      return { ...prev, [itemId]: ratio };
    });
  };

  // Detail modal, download progress, manual track add, subtitle preview
  const [detailWorkId, setDetailWorkId] = useState<string | null>(null);
  const [downloadingTrackIds, setDownloadingTrackIds] = useState<Set<string>>(() => new Set());
  const [batchProgress, setBatchProgress] = useState<{
    workId: string;
    done: number;
    total: number;
    currentTitle: string;
  } | null>(null);
  const cancelBatchRef = useRef(false);

  const [manualTrackOpen, setManualTrackOpen] = useState(false);
  const [manualTrackTitle, setManualTrackTitle] = useState('');
  const [manualTrackUrl, setManualTrackUrl] = useState('');
  const [manualTrackKind, setManualTrackKind] = useState<AsmrTrackKind>('audio');

  const [subPreview, setSubPreview] = useState<{ title: string; text: string } | null>(null);
  const [subPreviewLoading, setSubPreviewLoading] = useState(false);
  const [subtitlePrefs, setSubtitlePrefs] = useState<AsmrSubtitlePrefs>(() => loadAsmrSubtitlePrefs());
  const [showSubPreviewStyle, setShowSubPreviewStyle] = useState(false);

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

  // Edit & Delete modals
  const [editingItem, setEditingItem] = useState<PureAsmrItem | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PureAsmrItem | null>(null);
  const [deleteLocalWithItem, setDeleteLocalWithItem] = useState(false);

  // Saved ASMR websites & In-app Site Browser modal
  const [savedSites, setSavedSites] = useState<AsmrSiteBookmark[]>(loadSavedAsmrSites);
  const [addSiteModalOpen, setAddSiteModalOpen] = useState(false);
  const [siteNameDraft, setSiteNameDraft] = useState('');
  const [siteUrlDraft, setSiteUrlDraft] = useState('');

  const [siteBrowserOpen, setSiteBrowserOpen] = useState(false);
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null);
  const [siteAddressInput, setSiteAddressInput] = useState('');
  const [siteKeywordInput, setSiteKeywordInput] = useState('');
  const [siteAppliedKeyword, setSiteAppliedKeyword] = useState('');
  const [siteOrder, setSiteOrder] = useState('release');
  const [siteSubtitleOnly, setSiteSubtitleOnly] = useState(false);
  const [siteFilterCircle, setSiteFilterCircle] = useState('');
  const [siteFilterVas, setSiteFilterVas] = useState<string[]>([]);
  const [siteFilterTags, setSiteFilterTags] = useState<string[]>([]);
  const [siteCircleMenuOpen, setSiteCircleMenuOpen] = useState(false);
  const [siteCircleSearch, setSiteCircleSearch] = useState('');
  const siteCircleMenuRef = useRef<HTMLDivElement | null>(null);
  const [siteVaMenuOpen, setSiteVaMenuOpen] = useState(false);
  const [siteVaSearch, setSiteVaSearch] = useState('');
  const siteVaMenuRef = useRef<HTMLDivElement | null>(null);
  const [siteTagMenuOpen, setSiteTagMenuOpen] = useState(false);
  const [siteTagSearch, setSiteTagSearch] = useState('');
  const siteTagMenuRef = useRef<HTMLDivElement | null>(null);
  const [siteFacets, setSiteFacets] = useState<AsmrSiteFacetsResponse | null>(null);
  const siteFacetsCacheRef = useRef<Map<string, AsmrSiteFacetsResponse>>(new Map());
  const [siteLoading, setSiteLoading] = useState(false);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [siteData, setSiteData] = useState<AsmrSiteBrowseResponse | null>(null);
  const [siteHistory, setSiteHistory] = useState<
    Array<{
      url: string;
      page: number;
      keyword: string;
      order: string;
      subtitleOnly: boolean;
      filterCircle: string;
      filterVas: string[];
      filterTags: string[];
    }>
  >([]);
  const [collectingWorkKeys, setCollectingWorkKeys] = useState<Set<string>>(() => new Set());
  const [siteWorkDetail, setSiteWorkDetail] = useState<{
    work: AsmrSiteWorkPreview;
    loading: boolean;
    preview: AsmrPreviewResponse | null;
    error: string | null;
  } | null>(null);
  const siteDetailCacheRef = useRef<Map<string, AsmrPreviewResponse>>(new Map());
  const [siteJumpInput, setSiteJumpInput] = useState('');
  const siteBrowseSeqRef = useRef(0);
  const siteListBodyRef = useRef<HTMLDivElement | null>(null);
  const activeSiteRootUrlRef = useRef('');
  const pendingSiteScrollRef = useRef(0);
  const detailReturnScrollRef = useRef(0);
  const scrollSaveTimerRef = useRef<number | null>(null);

  // Keep latest items ref for sequential async batch downloads
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const webDirInputRef = useRef<HTMLInputElement | null>(null);

  const refreshCachedCoverIds = async () => {
    const keys = await getAllLocalCoverIds();
    setCachedCoverIds(new Set(keys));
  };

  useEffect(() => {
    void refreshCachedCoverIds();
  }, [items.length]);

  useEffect(() => {
    if (externalOpenWorkId) {
      setDetailWorkId(externalOpenWorkId);
      onClearExternalOpenWorkId?.();
    }
  }, [externalOpenWorkId, onClearExternalOpenWorkId]);

  useEffect(() => {
    try {
      localStorage.setItem(ASMR_CARD_HEIGHT_KEY, String(clampAsmrCardHeight(cardHeight)));
    } catch {
      // ignore storage failure
    }
  }, [cardHeight]);

  useEffect(() => {
    try {
      localStorage.setItem(ASMR_SITES_STORAGE_KEY, JSON.stringify(savedSites));
    } catch {
      // ignore storage failure
    }
  }, [savedSites]);

  useEffect(() => {
    if (
      !circleMenuOpen &&
      !vaMenuOpen &&
      !tagMenuOpen &&
      !heightMenuOpen &&
      !siteCircleMenuOpen &&
      !siteVaMenuOpen &&
      !siteTagMenuOpen
    ) {
      return;
    }
    const onOutside = (e: MouseEvent) => {
      if (circleMenuOpen && circleMenuRef.current && !circleMenuRef.current.contains(e.target as Node)) {
        setCircleMenuOpen(false);
      }
      if (vaMenuOpen && vaMenuRef.current && !vaMenuRef.current.contains(e.target as Node)) {
        setVaMenuOpen(false);
      }
      if (tagMenuOpen && tagMenuRef.current && !tagMenuRef.current.contains(e.target as Node)) {
        setTagMenuOpen(false);
      }
      if (heightMenuOpen && heightMenuRef.current && !heightMenuRef.current.contains(e.target as Node)) {
        setHeightMenuOpen(false);
      }
      if (siteCircleMenuOpen && siteCircleMenuRef.current && !siteCircleMenuRef.current.contains(e.target as Node)) {
        setSiteCircleMenuOpen(false);
      }
      if (siteVaMenuOpen && siteVaMenuRef.current && !siteVaMenuRef.current.contains(e.target as Node)) {
        setSiteVaMenuOpen(false);
      }
      if (siteTagMenuOpen && siteTagMenuRef.current && !siteTagMenuRef.current.contains(e.target as Node)) {
        setSiteTagMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [
    circleMenuOpen,
    vaMenuOpen,
    tagMenuOpen,
    heightMenuOpen,
    siteCircleMenuOpen,
    siteVaMenuOpen,
    siteTagMenuOpen,
  ]);

  const loadAsmrDownloadDir = async () => {
    if (!invoke) return;
    setLoadingDir(true);
    try {
      const dir = (await invoke('cmd_get_asmr_download_dir')) as string;
      setAsmrDownloadDir(dir || '');
    } catch {
      // ignore
    } finally {
      setLoadingDir(false);
    }
  };

  useEffect(() => {
    if (dirModalOpen && invoke) {
      void loadAsmrDownloadDir();
    }
  }, [dirModalOpen]);

  const detailWork = useMemo(
    () => (detailWorkId ? items.find((it) => it.id === detailWorkId) || null : null),
    [detailWorkId, items]
  );

  // Circles, voice actors & tags aggregation
  const circleStats = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((it) => {
      const clean = (it.circle || '').trim();
      if (clean) m.set(clean, (m.get(clean) || 0) + 1);
    });
    return Array.from(m.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }, [items]);

  const vaStats = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((it) => {
      (it.voiceActors || []).forEach((va) => {
        const clean = va.trim();
        if (clean) m.set(clean, (m.get(clean) || 0) + 1);
      });
    });
    return Array.from(m.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }, [items]);

  const tagStats = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((it) => {
      (it.tags || []).forEach((tg) => {
        const clean = tg.trim();
        if (clean) m.set(clean, (m.get(clean) || 0) + 1);
      });
    });
    return Array.from(m.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }, [items]);

  const toggleCircleFilter = (circle: string) => {
    const clean = circle.trim();
    if (!clean) return;
    setCircleFilters((prev) => (prev.includes(clean) ? prev.filter((x) => x !== clean) : [...prev, clean]));
  };

  const toggleVaFilter = (va: string) => {
    const clean = va.trim();
    if (!clean) return;
    setVaFilters((prev) => (prev.includes(clean) ? prev.filter((x) => x !== clean) : [...prev, clean]));
  };

  const toggleTagFilter = (tg: string) => {
    const clean = tg.trim();
    if (!clean) return;
    setTagFilters((prev) => (prev.includes(clean) ? prev.filter((x) => x !== clean) : [...prev, clean]));
  };

  const resetAllFilters = () => {
    setStatusFilter('all');
    setCircleFilters([]);
    setVaFilters([]);
    setTagFilters([]);
    setLocalSearch('');
  };

  const safeCardHeight = clampAsmrCardHeight(cardHeight);
  const isCompactCard = safeCardHeight <= 290;
  const isVeryCompactCard = safeCardHeight <= 265;
  const hasActiveFilters =
    statusFilter !== 'all' ||
    circleFilters.length > 0 ||
    vaFilters.length > 0 ||
    tagFilters.length > 0 ||
    Boolean(localSearch.trim());

  const filteredCircleOptions = useMemo(() => {
    const q = circleSearchQuery.trim().toLowerCase();
    if (!q) return circleStats;
    return circleStats.filter((c) => c.name.toLowerCase().includes(q));
  }, [circleStats, circleSearchQuery]);

  const filteredVaOptions = useMemo(() => {
    const q = vaSearchQuery.trim().toLowerCase();
    if (!q) return vaStats;
    return vaStats.filter((va) => va.name.toLowerCase().includes(q));
  }, [vaStats, vaSearchQuery]);

  const filteredTagOptions = useMemo(() => {
    const q = tagSearchQuery.trim().toLowerCase();
    if (!q) return tagStats;
    return tagStats.filter((tg) => tg.name.toLowerCase().includes(q));
  }, [tagStats, tagSearchQuery]);

  const displayedItems = useMemo(() => {
    const kw = (localSearch || globalSearchQuery).trim().toLowerCase();
    const list = items.filter((it) => {
      if (statusFilter === 'localOnly') {
        const hasLocal = it.tracks.some((t) => Boolean(t.localPath));
        if (!hasLocal) return false;
      } else if (statusFilter === '收藏') {
        if (!isAsmrFavorited(it)) return false;
      } else if (statusFilter !== 'all' && it.status !== statusFilter) {
        return false;
      }

      if (circleFilters.length > 0) {
        const circleName = (it.circle || '').trim();
        if (!circleName || !circleFilters.includes(circleName)) return false;
      }

      if (vaFilters.length > 0) {
        const vas = (it.voiceActors || []).map((v) => v.trim());
        const matched =
          vaMatchMode === 'and'
            ? vaFilters.every((va) => vas.includes(va))
            : vaFilters.some((va) => vas.includes(va));
        if (!matched) return false;
      }

      if (tagFilters.length > 0) {
        const tgs = (it.tags || []).map((tg) => tg.trim());
        const matched =
          tagMatchMode === 'and'
            ? tagFilters.every((tg) => tgs.includes(tg))
            : tagFilters.some((tg) => tgs.includes(tg));
        if (!matched) return false;
      }

      if (kw) {
        const haystack = [
          it.title,
          it.rjCode || '',
          it.circle || '',
          ...(it.voiceActors || []),
          ...(it.tags || []),
          it.note || '',
          it.url || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(kw)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'titleAsc') return a.title.localeCompare(b.title, 'zh-CN');
      if (sortMode === 'createdDesc') return (b.createdAt || 0) - (a.createdAt || 0);
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }, [
    items,
    statusFilter,
    circleFilters,
    vaFilters,
    vaMatchMode,
    tagFilters,
    tagMatchMode,
    localSearch,
    globalSearchQuery,
    sortMode,
  ]);

  const resetDraft = () => {
    setUrlInput('');
    setResolvedUrl('');
    setRjInput('');
    setTitleInput('');
    setCircleInput('');
    setVaInput('');
    setCoverInput('');
    setSiteNameInput('');
    setDescInput('');
    setTagsInput('');
    setNoteInput('');
    setStatusInput('想听');
    setDraftTracks([]);
    setFetchError(null);
    setHasPreviewPanel(false);
  };

  const runPreviewFetch = async (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) {
      onToast('请先输入 ASMR 网址或 RJ 号');
      return;
    }
    const seq = ++fetchSeqRef.current;
    setIsFetching(true);
    setFetchError(null);
    setHasPreviewPanel(true);

    try {
      let data: AsmrPreviewResponse;
      if (invoke) {
        data = (await invoke('cmd_fetch_asmr_preview', { url: trimmed })) as AsmrPreviewResponse;
      } else {
        const res = await fetch('/api/asmr-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: trimmed }),
        });
        data = (await res.json()) as AsmrPreviewResponse;
      }

      if (seq !== fetchSeqRef.current) return;
      if (!data.ok) {
        setFetchError(data.error || '未能解析网页，可手动补充信息');
        if (!titleInput) setTitleInput(data.rjCode || '');
        if (!resolvedUrl) setResolvedUrl(data.url || normalizeUrlInput(trimmed));
        return;
      }

      setResolvedUrl(data.url || normalizeUrlInput(trimmed));
      setRjInput(data.rjCode || '');
      setTitleInput(data.title || data.rjCode || '未命名音声');
      setCircleInput(data.circle || '');
      setVaInput((data.voiceActors || []).join(', '));
      setCoverInput(data.coverUrl || '');
      setSiteNameInput(data.siteName || '');
      setDescInput(data.description || '');
      setTagsInput((data.tags || []).slice(0, 8).join(', '));
      const mappedTracks = mapPreviewTracks(data.tracks);
      setDraftTracks(mappedTracks);

      const audioCount = mappedTracks.filter((t) => t.kind === 'audio').length;
      const subCount = mappedTracks.filter((t) => t.kind === 'subtitle').length;
      if (audioCount > 0) {
        onToast(`读取成功：共 ${audioCount} 条音轨${subCount > 0 ? `、${subCount} 份字幕` : ''}`);
      } else {
        onToast('已读取作品信息（暂未识别到直连音轨，可保存后手动添加或打开原网页）');
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      const msg = err instanceof Error ? err.message : String(err);
      setFetchError(msg || '请求失败，可检查网络或代理设置');
      setResolvedUrl(normalizeUrlInput(trimmed));
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsFetching(false);
      }
    }
  };

  const handlePasteAndFetch = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        onToast('剪贴板为空');
        return;
      }
      setUrlInput(clip.trim());
      void runPreviewFetch(clip.trim());
    } catch {
      onToast('无法读取剪贴板，请手动粘贴到输入框');
    }
  };

  const handleSaveDraft = async (andDownloadAll = false) => {
    const title = titleInput.trim() || rjInput.trim();
    if (!title) {
      onToast('请填写作品标题');
      return;
    }

    const now = Date.now();
    const id = `asmr-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const rawCover = coverInput.trim();
    const isInlineDataCover = /^data:image\//i.test(rawCover);
    let storedCoverUrl = rawCover;

    if (isInlineDataCover) {
      const saved = await saveLocalCoverFromDataUrl(id, rawCover);
      if (saved) storedCoverUrl = '';
    }

    const folderBase = rjInput.trim()
      ? `${sanitizeFolderName(rjInput.trim())}_${id.slice(-4)}`
      : `${sanitizeFolderName(title)}_${id.slice(-4)}`;

    const newItem: PureAsmrItem = {
      id,
      url: resolvedUrl.trim() || (urlInput.trim() ? normalizeUrlInput(urlInput.trim()) : ''),
      rjCode: rjInput.trim() || undefined,
      title,
      circle: circleInput.trim() || undefined,
      voiceActors: parseListInput(vaInput),
      coverUrl: storedCoverUrl,
      localCoverId: id,
      siteName: siteNameInput.trim() || undefined,
      description: descInput.trim() || undefined,
      status: statusInput,
      localFolder: folderBase,
      tracks: draftTracks,
      tags: parseListInput(tagsInput),
      note: noteInput.trim(),
      favorite: statusInput === '收藏',
      createdAt: now,
      updatedAt: now,
    };

    onAddItem(newItem);
    resetDraft();

    if (/^https?:\/\//i.test(storedCoverUrl)) {
      void cacheRemoteCoverLocally(id, storedCoverUrl, newItem.url).then((ok) => {
        if (ok) void refreshCachedCoverIds();
      });
    }

    if (andDownloadAll && newItem.tracks.length > 0) {
      setDetailWorkId(newItem.id);
      window.setTimeout(() => {
        void handleDownloadAllTracks(newItem.id);
      }, 150);
    }
  };

  const handleImportLocalFolder = async () => {
    const win = window as unknown as {
      __TAURI__?: { dialog?: { open?: (opts: Record<string, unknown>) => Promise<string | null> } };
    };

    if (invoke && win.__TAURI__?.dialog?.open) {
      try {
        const picked = await win.__TAURI__.dialog.open({
          directory: true,
          multiple: false,
          title: '选择本地 ASMR 作品文件夹',
        });
        if (!picked) return;
        const scan = (await invoke('cmd_scan_local_asmr_folder', { dirPath: picked })) as {
          folderPath: string;
          title: string;
          coverPath: string;
          tracks: Array<{
            id: string;
            title: string;
            folder: string;
            kind: string;
            localPath: string;
            downloadedBytes: number;
            mime: string;
          }>;
        };

        if (!scan.tracks || scan.tracks.length === 0) {
          onToast('所选文件夹内未找到音频或字幕文件');
          return;
        }

        const now = Date.now();
        const id = `asmr-${now}-${Math.random().toString(36).slice(2, 6)}`;
        if (scan.coverPath) {
          try {
            const payload = (await invoke('cmd_read_local_image_bytes', {
              imagePath: scan.coverPath,
            })) as { mime: string; data: number[] };
            if (payload?.data?.length) {
              const blob = new Blob([new Uint8Array(payload.data)], {
                type: payload.mime || 'image/jpeg',
              });
              await saveLocalCoverBlob(id, blob);
              void refreshCachedCoverIds();
            }
          } catch {
            // ignore cover read error
          }
        }

        const rjMatch = scan.title.match(/rj\d{5,10}/i);
        const imported: PureAsmrItem = {
          id,
          url: '',
          rjCode: rjMatch ? rjMatch[0].toUpperCase() : undefined,
          title: scan.title || '本地 ASMR 作品',
          coverUrl: '',
          localCoverId: id,
          siteName: '本地导入',
          status: '收听中',
          localFolder: scan.folderPath,
          tracks: scan.tracks.map((t, i) => ({
            id: t.id || `loc-${i + 1}`,
            title: t.title,
            folder: t.folder || '',
            kind: normalizeKind(t.kind, t.title),
            streamUrl: '',
            downloadUrl: '',
            localPath: t.localPath,
            downloadedBytes: t.downloadedBytes,
            totalBytes: t.downloadedBytes,
            mime: t.mime,
          })),
          tags: ['本地导入'],
          note: '',
          createdAt: now,
          updatedAt: now,
        };

        onAddItem(imported);
        setDetailWorkId(imported.id);
        onToast(`已导入本地文件夹「${imported.title}」，共 ${imported.tracks.length} 个文件`);
      } catch (err) {
        onToast(`导入本地文件夹失败：${String(err)}`);
      }
      return;
    }

    webDirInputRef.current?.click();
  };

  const handleWebFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileArr = Array.from(files);
    const now = Date.now();
    const id = `asmr-${now}-${Math.random().toString(36).slice(2, 6)}`;

    const firstRel = (fileArr[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
    const folderTitle = firstRel.includes('/') ? firstRel.split('/')[0] : '本地选取音频';

    let coverFile: File | null = null;
    const tracks: AsmrTrackItem[] = [];

    for (const f of fileArr) {
      const ext = getTrackExtension(f.name);
      if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
        const fl = f.name.toLowerCase();
        if (!coverFile || fl.includes('cover') || fl.includes('front')) {
          coverFile = f;
        }
        continue;
      }
      const kind = normalizeKind(undefined, f.name);
      if (kind !== 'audio' && kind !== 'subtitle') continue;

      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || '';
      const relParts = rel.split('/');
      const subfolder = relParts.length > 2 ? relParts.slice(1, -1).join('/') : '';
      const trkId = makeTrackId('web');
      const objUrl = URL.createObjectURL(f);
      registerRuntimeTrackBlobUrl(trkId, objUrl);

      tracks.push({
        id: trkId,
        title: f.name,
        folder: subfolder,
        kind,
        streamUrl: objUrl,
        downloadUrl: '',
        totalBytes: f.size,
        downloadedBytes: f.size,
        mime: f.type || undefined,
      });
    }

    if (tracks.length === 0) {
      onToast('未检测到支持的音频或字幕文件');
      return;
    }

    if (coverFile) {
      await saveLocalCoverBlob(id, coverFile);
      void refreshCachedCoverIds();
    }

    const rjMatch = folderTitle.match(/rj\d{5,10}/i);
    const item: PureAsmrItem = {
      id,
      url: '',
      rjCode: rjMatch ? rjMatch[0].toUpperCase() : undefined,
      title: folderTitle,
      coverUrl: '',
      localCoverId: id,
      siteName: '本地导入(当前会话)',
      status: '收听中',
      tracks,
      tags: ['本地音频'],
      note: '浏览器模式下本地音频仅在当前会话有效；桌面 .exe 版支持永久路径绑定与本地下载目录管理',
      createdAt: now,
      updatedAt: now,
    };

    onAddItem(item);
    setDetailWorkId(item.id);
    onToast(`已加载 ${tracks.length} 个本地音轨/字幕`);
  };

  const handleDownloadSingleTrack = async (workId: string, trackId: string): Promise<boolean> => {
    const currentWork = itemsRef.current.find((w) => w.id === workId);
    if (!currentWork) return false;
    const track = currentWork.tracks.find((t) => t.id === trackId);
    if (!track) return false;
    const targetUrl = (track.downloadUrl || track.streamUrl || '').trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      onToast('该音轨缺少有效的远程下载链接');
      return false;
    }

    if (!invoke) {
      const refPart = /^https?:\/\//i.test(currentWork.url)
        ? `&ref=${encodeURIComponent(currentWork.url)}`
        : '';
      const a = document.createElement('a');
      a.href = `/api/asmr-media-proxy?url=${encodeURIComponent(targetUrl)}${refPart}&download=1&filename=${encodeURIComponent(
        track.title
      )}`;
      a.download = track.title;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onToast(`已触发浏览器下载「${track.title}」（桌面 .exe 版支持直接写入指定管理目录）`);
      return true;
    }

    const itemFolder =
      currentWork.localFolder && !/^[a-zA-Z]:[\\/]/.test(currentWork.localFolder) && !currentWork.localFolder.startsWith('/')
        ? currentWork.localFolder
        : currentWork.rjCode
        ? `${sanitizeFolderName(currentWork.rjCode)}_${currentWork.id.slice(-4)}`
        : `${sanitizeFolderName(currentWork.title)}_${currentWork.id.slice(-4)}`;

    setDownloadingTrackIds((prev) => new Set(prev).add(trackId));
    try {
      const res = (await invoke('cmd_download_asmr_track', {
        itemFolder,
        relFolder: track.folder || null,
        fileName: track.title,
        url: targetUrl,
        referer: currentWork.url || null,
      })) as { localPath: string; bytes: number; mime: string };

      const updater = (prevList: PureAsmrItem[]) =>
        prevList.map((w) => {
          if (w.id !== workId) return w;
          return {
            ...w,
            localFolder: w.localFolder || itemFolder,
            updatedAt: Date.now(),
            tracks: w.tracks.map((t) =>
              t.id === trackId
                ? {
                    ...t,
                    localPath: res.localPath,
                    downloadedBytes: res.bytes,
                    totalBytes: t.totalBytes || res.bytes,
                    mime: t.mime || res.mime,
                  }
                : t
            ),
          };
        });

      if (onBatchUpdateItems) {
        onBatchUpdateItems(updater, false);
      } else {
        const latest = itemsRef.current.find((w) => w.id === workId);
        if (latest) {
          onUpdateItem(updater([latest])[0], false);
        }
      }
      return true;
    } catch (err) {
      onToast(`下载「${track.title}」失败：${String(err)}`);
      return false;
    } finally {
      setDownloadingTrackIds((prev) => {
        const next = new Set(prev);
        next.delete(trackId);
        return next;
      });
    }
  };

  const handleDownloadAllTracks = async (workId: string) => {
    const work = itemsRef.current.find((w) => w.id === workId);
    if (!work) return;
    const pending = work.tracks.filter(
      (t) =>
        (t.kind === 'audio' || t.kind === 'subtitle' || t.kind === 'archive') &&
        !t.localPath &&
        /^https?:\/\//i.test(t.downloadUrl || t.streamUrl || '')
    );

    if (pending.length === 0) {
      onToast('该作品的所有可下载音轨与字幕已全部保存在本地');
      return;
    }

    if (!invoke) {
      onToast('浏览器模式下逐个触发下载；推荐使用桌面 .exe 版以队列批量保存并管理本地目录');
      await handleDownloadSingleTrack(workId, pending[0].id);
      return;
    }

    cancelBatchRef.current = false;
    let successCount = 0;

    for (let i = 0; i < pending.length; i++) {
      if (cancelBatchRef.current) {
        onToast(`已停止批量下载（已完成 ${successCount}/${pending.length}）`);
        break;
      }
      const trk = pending[i];
      setBatchProgress({
        workId,
        done: i,
        total: pending.length,
        currentTitle: trk.title,
      });
      const ok = await handleDownloadSingleTrack(workId, trk.id);
      if (ok) successCount++;
    }

    setBatchProgress(null);
    if (!cancelBatchRef.current) {
      onToast(`下载完成：成功保存 ${successCount}/${pending.length} 个文件到本地`);
    }
  };

  const handleOpenAsmrDir = async (subpath?: string) => {
    if (!invoke) {
      onToast('浏览器模式无本地管理目录；文件会保存到浏览器默认下载位置');
      return;
    }
    try {
      await invoke('cmd_open_asmr_dir', { subpath: subpath || null });
    } catch (err) {
      onToast(`打开下载目录失败：${String(err)}`);
    }
  };

  const handleChangeAsmrDir = async () => {
    const win = window as unknown as {
      __TAURI__?: { dialog?: { open?: (opts: Record<string, unknown>) => Promise<string | null> } };
    };
    if (!invoke || !win.__TAURI__?.dialog?.open) return;
    try {
      const picked = await win.__TAURI__.dialog.open({
        directory: true,
        multiple: false,
        defaultPath: asmrDownloadDir || undefined,
        title: '选择新的 ASMR 本地下载目录',
      });
      if (!picked) return;
      const updated = (await invoke('cmd_change_asmr_download_dir', { newDir: picked })) as string;
      setAsmrDownloadDir(updated);
      onToast(`ASMR 下载目录已修改至：${updated}`);
    } catch (err) {
      onToast(`修改下载目录失败：${String(err)}`);
    }
  };

  const handleRevealTrackFile = async (localPath: string) => {
    if (!invoke) return;
    try {
      await invoke('cmd_open_local_target', {
        path: localPath,
        action: 'reveal',
        exe: '',
      });
    } catch (err) {
      onToast(`定位本地文件失败：${String(err)}`);
    }
  };

  const handlePreviewSubtitle = async (work: PureAsmrItem, track: AsmrTrackItem) => {
    setSubPreviewLoading(true);
    try {
      const text = await loadAsmrSubtitleText(track, work.url);
      setSubPreview({ title: track.title, text: text || '（字幕文件内容为空）' });
    } catch (err) {
      onToast(`读取字幕失败：${String(err)}`);
    } finally {
      setSubPreviewLoading(false);
    }
  };

  const handleSyncAllCovers = async () => {
    const missing = items.filter((it) => {
      const cid = it.localCoverId || it.id;
      return !cachedCoverIds.has(cid) && /^https?:\/\//i.test(it.coverUrl);
    });
    if (missing.length === 0) {
      onToast('全部作品封面均已缓存在本地');
      return;
    }
    setIsSyncingCovers(true);
    let okCount = 0;
    for (const it of missing) {
      const cid = it.localCoverId || it.id;
      const ok = await cacheRemoteCoverLocally(cid, it.coverUrl, it.url);
      if (ok) {
        okCount++;
        setCoverVersions((prev) => ({ ...prev, [cid]: (prev[cid] || 0) + 1 }));
      }
    }
    await refreshCachedCoverIds();
    setIsSyncingCovers(false);
    onToast(`封面本地化完成：成功 ${okCount}/${missing.length} 张`);
  };

  const handleAddManualTrackToDetail = () => {
    if (!detailWork) return;
    const url = manualTrackUrl.trim();
    const title = manualTrackTitle.trim();
    if (!url || !title) {
      onToast('请填写音轨/字幕名称与链接');
      return;
    }
    const normalized = normalizeUrlInput(url);
    const kind = normalizeKind(manualTrackKind, title);
    const newTrk: AsmrTrackItem = {
      id: makeTrackId('man'),
      title,
      folder: '',
      kind,
      streamUrl: normalized,
      downloadUrl: normalized,
    };
    onUpdateItem({
      ...detailWork,
      tracks: [...detailWork.tracks, newTrk],
      updatedAt: Date.now(),
    });
    setManualTrackTitle('');
    setManualTrackUrl('');
    setManualTrackOpen(false);
    onToast(`已添加「${title}」`);
  };

  const handleUploadDraftCover = async (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCoverInput(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Lookup existing item by RJ code or normalized URL to detect already-collected works
  const findExistingWorkInLibrary = (w: AsmrSiteWorkPreview): PureAsmrItem | undefined => {
    const rjUpper = (w.rjCode || '').trim().toUpperCase();
    const urlKey = normalizeSiteCompareKey(w.url);
    return items.find((it) => {
      if (rjUpper && (it.rjCode || '').trim().toUpperCase() === rjUpper) return true;
      if (urlKey && it.url && normalizeSiteCompareKey(it.url) === urlKey) return true;
      return false;
    });
  };

  const persistSiteMemory = (overrides?: Partial<AsmrSiteMemoryEntry>) => {
    const rootKey = normalizeSiteCompareKey(
      activeSiteRootUrlRef.current || siteData?.siteUrl || siteAddressInput
    );
    if (!rootKey) return;
    const prev = loadAsmrSiteMemoryMap()[rootKey];
    const scrollVal =
      typeof overrides?.scrollTop === 'number'
        ? overrides.scrollTop
        : siteListBodyRef.current?.scrollTop ?? prev?.scrollTop ?? 0;
    saveAsmrSiteMemoryEntry(rootKey, {
      url: overrides?.url ?? (siteData?.currentUrl || siteAddressInput || activeSiteRootUrlRef.current),
      page: overrides?.page ?? (siteData?.page || prev?.page || 1),
      keyword: overrides?.keyword ?? siteAppliedKeyword,
      order: overrides?.order ?? siteOrder,
      subtitleOnly: overrides?.subtitleOnly ?? siteSubtitleOnly,
      filterCircle: overrides?.filterCircle ?? siteFilterCircle,
      filterVas: overrides?.filterVas ?? siteFilterVas,
      filterTags: overrides?.filterTags ?? siteFilterTags,
      scrollTop: Math.max(0, Math.round(scrollVal)),
      updatedAt: Date.now(),
    });
  };

  useEffect(() => {
    if (!siteBrowserOpen || siteLoading || !siteData || siteWorkDetail) return;
    const targetTop = pendingSiteScrollRef.current;
    if (targetTop <= 0) return;
    pendingSiteScrollRef.current = 0;
    const raf = window.requestAnimationFrame(() => {
      if (siteListBodyRef.current) {
        siteListBodyRef.current.scrollTop = targetTop;
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [siteBrowserOpen, siteLoading, siteData, siteWorkDetail]);

  const loadSiteFacets = async (targetUrl: string): Promise<AsmrSiteFacetsResponse | null> => {
    const key = normalizeSiteCompareKey(targetUrl);
    if (!key) return null;
    const cached = siteFacetsCacheRef.current.get(key);
    if (cached) {
      setSiteFacets(cached);
      return cached;
    }
    try {
      let data: AsmrSiteFacetsResponse | null = null;
      if (invoke) {
        data = (await invoke('cmd_fetch_asmr_site_facets', { url: targetUrl })) as AsmrSiteFacetsResponse;
      } else {
        const res = await fetch('/api/asmr-site-facets', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl }),
        });
        data = (await res.json()) as AsmrSiteFacetsResponse;
      }
      if (data && data.ok) {
        siteFacetsCacheRef.current.set(key, data);
        setSiteFacets(data);
        return data;
      }
    } catch {
      // ignore facets failure
    }
    return null;
  };

  const resolveFacetQueryToken = (labelOrQuery: string, list?: AsmrSiteFacetOption[]): string => {
    const clean = labelOrQuery.trim();
    if (!clean) return '';
    const hit = list?.find((f) => f.label === clean || f.query === clean);
    return (hit?.query || clean).trim();
  };

  const composeSiteBrowseQuery = (
    kw: string,
    circle: string,
    vas: string[],
    tags: string[],
    facets?: AsmrSiteFacetsResponse | null
  ): string => {
    const parts: string[] = [];
    if (kw.trim()) parts.push(kw.trim());
    const cq = resolveFacetQueryToken(circle, facets?.circles);
    if (cq) parts.push(`$circle:${cq}$`);
    for (const v of vas) {
      const vq = resolveFacetQueryToken(v, facets?.vas);
      if (vq) parts.push(`$va:${vq}$`);
    }
    for (const t of tags) {
      const tq = resolveFacetQueryToken(t, facets?.tags);
      if (tq) parts.push(`$tag:${tq}$`);
    }
    return parts.join(' ').trim();
  };

  const fetchSiteBrowse = async (opts: {
    url: string;
    page?: number;
    keyword?: string;
    order?: string;
    subtitleOnly?: boolean;
    filterCircle?: string;
    filterVas?: string[];
    filterTags?: string[];
    pushHistory?: boolean;
    preserveScrollTop?: number;
  }) => {
    const trimmedUrl = normalizeUrlInput(opts.url);
    if (!trimmedUrl) {
      onToast('请输入有效的网站地址');
      return;
    }

    if (opts.pushHistory && siteData?.currentUrl) {
      setSiteHistory((prev) => [
        ...prev.slice(-14),
        {
          url: siteData.currentUrl,
          page: siteData.page || 1,
          keyword: siteAppliedKeyword,
          order: siteOrder,
          subtitleOnly: siteSubtitleOnly,
          filterCircle: siteFilterCircle,
          filterVas: siteFilterVas,
          filterTags: siteFilterTags,
        },
      ]);
    }

    const pageNum = opts.page ?? 1;
    const kw = (opts.keyword ?? siteAppliedKeyword).trim();
    const ord = opts.order ?? siteOrder;
    const subOnly = opts.subtitleOnly ?? siteSubtitleOnly;
    const fCircle = (opts.filterCircle ?? siteFilterCircle).trim();
    const fVas = opts.filterVas ?? siteFilterVas;
    const fTags = opts.filterTags ?? siteFilterTags;

    pendingSiteScrollRef.current = typeof opts.preserveScrollTop === 'number' ? opts.preserveScrollTop : 0;
    if (typeof opts.preserveScrollTop !== 'number' && siteListBodyRef.current) {
      siteListBodyRef.current.scrollTop = 0;
    }

    setSiteWorkDetail(null);
    const seq = ++siteBrowseSeqRef.current;
    setSiteLoading(true);
    setSiteError(null);
    setSiteAddressInput(trimmedUrl);

    try {
      let activeFacets = siteFacets;
      if (!activeFacets && fTags.length > 0) {
        activeFacets = await loadSiteFacets(trimmedUrl);
      }
      const composedKeyword = composeSiteBrowseQuery(kw, fCircle, fVas, fTags, activeFacets);

      let resData: AsmrSiteBrowseResponse;
      if (invoke) {
        resData = (await invoke('cmd_browse_asmr_site', {
          url: trimmedUrl,
          page: pageNum,
          keyword: composedKeyword || null,
          order: ord,
          sort: 'desc',
          subtitleOnly: subOnly,
        })) as AsmrSiteBrowseResponse;
      } else {
        const res = await fetch('/api/asmr-site-browse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: trimmedUrl,
            page: pageNum,
            keyword: composedKeyword,
            order: ord,
            sort: 'desc',
            subtitleOnly: subOnly,
          }),
        });
        resData = (await res.json()) as AsmrSiteBrowseResponse;
      }

      if (seq !== siteBrowseSeqRef.current) return;
      setSiteData(resData);
      if (resData.currentUrl) setSiteAddressInput(resData.currentUrl);
      if (!resData.ok) {
        setSiteError(resData.error || '未能解析该站点内容，可点击右上角在系统浏览器打开');
      } else {
        persistSiteMemory({
          url: resData.currentUrl || trimmedUrl,
          page: resData.page || pageNum,
          keyword: kw,
          order: ord,
          subtitleOnly: subOnly,
          filterCircle: fCircle,
          filterVas: fVas,
          filterTags: fTags,
          scrollTop: typeof opts.preserveScrollTop === 'number' ? opts.preserveScrollTop : 0,
        });
      }
    } catch (err) {
      if (seq !== siteBrowseSeqRef.current) return;
      setSiteError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === siteBrowseSeqRef.current) {
        setSiteLoading(false);
      }
    }
  };

  const handleOpenSavedSite = (site: AsmrSiteBookmark) => {
    setActiveSiteId(site.id);
    activeSiteRootUrlRef.current = site.url;
    setSiteBrowserOpen(true);
    setSiteHistory([]);
    setSiteWorkDetail(null);
    setSiteCircleMenuOpen(false);
    setSiteVaMenuOpen(false);
    setSiteTagMenuOpen(false);

    const memKey = normalizeSiteCompareKey(site.url);
    const mem = loadAsmrSiteMemoryMap()[memKey];
    const restKw = mem?.keyword || '';
    const restOrder = mem?.order || 'release';
    const restSub = Boolean(mem?.subtitleOnly);
    const restCircle = mem?.filterCircle || '';
    const restVas = Array.isArray(mem?.filterVas) ? mem.filterVas : [];
    const restTags = Array.isArray(mem?.filterTags) ? mem.filterTags : [];
    const restPage = mem && mem.page > 0 ? mem.page : 1;
    const restScroll = mem && mem.scrollTop > 0 ? mem.scrollTop : 0;

    setSiteKeywordInput(restKw);
    setSiteAppliedKeyword(restKw);
    setSiteOrder(restOrder);
    setSiteSubtitleOnly(restSub);
    setSiteFilterCircle(restCircle);
    setSiteFilterVas(restVas);
    setSiteFilterTags(restTags);
    setSiteJumpInput('');
    setSiteData(null);
    setSiteFacets(null);

    void loadSiteFacets(site.url);
    void fetchSiteBrowse({
      url: mem?.url || site.url,
      page: restPage,
      keyword: restKw,
      order: restOrder,
      subtitleOnly: restSub,
      filterCircle: restCircle,
      filterVas: restVas,
      filterTags: restTags,
      pushHistory: false,
      preserveScrollTop: restScroll,
    });
  };

  const handleAddSiteBookmark = () => {
    const normUrl = normalizeUrlInput(siteUrlDraft);
    if (!normUrl) {
      onToast('请输入要添加的 ASMR 网站网址');
      return;
    }
    let fallbackName = normUrl;
    try {
      fallbackName = new URL(normUrl).hostname.replace(/^www\./i, '');
    } catch {
      // keep raw
    }
    const cleanName = siteNameDraft.trim() || fallbackName;
    const key = normalizeSiteCompareKey(normUrl);
    const existing = savedSites.find((s) => normalizeSiteCompareKey(s.url) === key);
    if (existing) {
      setAddSiteModalOpen(false);
      setSiteNameDraft('');
      setSiteUrlDraft('');
      handleOpenSavedSite(existing);
      onToast(`站点「${existing.name}」已在列表中，已为你打开`);
      return;
    }

    const newSite: AsmrSiteBookmark = {
      id: `site-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      url: normUrl,
      createdAt: Date.now(),
    };
    setSavedSites((prev) => [...prev, newSite]);
    setAddSiteModalOpen(false);
    setSiteNameDraft('');
    setSiteUrlDraft('');
    onToast(`已添加网站「${cleanName}」，点击即可站内浏览`);
    handleOpenSavedSite(newSite);
  };

  const handleDeleteSavedSite = (siteId: string) => {
    setSavedSites((prev) => prev.filter((s) => s.id !== siteId));
    if (activeSiteId === siteId) setActiveSiteId(null);
  };

  const handleQuickCollectSiteWork = async (work: AsmrSiteWorkPreview) => {
    const existing = findExistingWorkInLibrary(work);
    if (existing) {
      onToast(`「${existing.title}」已在收录库中`);
      return;
    }
    const workKey = work.rjCode || work.url || work.id;
    if (collectingWorkKeys.has(workKey)) return;

    setCollectingWorkKeys((prev) => new Set(prev).add(workKey));
    try {
      const targetQuery = work.url || work.rjCode || '';
      let preview: AsmrPreviewResponse | null = null;
      if (targetQuery) {
        try {
          if (invoke) {
            preview = (await invoke('cmd_fetch_asmr_preview', {
              url: targetQuery,
            })) as AsmrPreviewResponse;
          } else {
            const res = await fetch('/api/asmr-preview', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ url: targetQuery }),
            });
            preview = (await res.json()) as AsmrPreviewResponse;
          }
        } catch {
          preview = null;
        }
      }

      const now = Date.now();
      const id = `asmr-${now}-${Math.random().toString(36).slice(2, 6)}`;
      const okPreview = preview && preview.ok ? preview : null;

      const finalTitle = (okPreview?.title || work.title || work.rjCode || '未命名音声').trim();
      const finalRj = (okPreview?.rjCode || work.rjCode || '').trim() || undefined;
      const finalUrl = (okPreview?.url || work.url || '').trim();
      const finalCircle = (okPreview?.circle || work.circle || '').trim() || undefined;
      const finalVas =
        okPreview?.voiceActors && okPreview.voiceActors.length > 0
          ? okPreview.voiceActors
          : work.voiceActors || [];
      const finalTags =
        okPreview?.tags && okPreview.tags.length > 0
          ? okPreview.tags.slice(0, 10)
          : (work.tags || []).slice(0, 10);
      const finalCover = (okPreview?.coverUrl || work.coverUrl || '').trim();
      const finalDesc = (okPreview?.description || work.description || '').trim() || undefined;
      const finalSiteName = (okPreview?.siteName || work.siteName || siteData?.siteName || '').trim() || undefined;
      const mappedTracks = mapPreviewTracks(okPreview?.tracks);

      const folderBase = finalRj
        ? `${sanitizeFolderName(finalRj)}_${id.slice(-4)}`
        : `${sanitizeFolderName(finalTitle)}_${id.slice(-4)}`;

      const newItem: PureAsmrItem = {
        id,
        url: finalUrl,
        rjCode: finalRj,
        title: finalTitle,
        circle: finalCircle,
        voiceActors: finalVas,
        coverUrl: finalCover,
        localCoverId: id,
        siteName: finalSiteName,
        description: finalDesc,
        status: '想听',
        localFolder: folderBase,
        tracks: mappedTracks,
        tags: finalTags,
        note: '',
        favorite: false,
        createdAt: now,
        updatedAt: now,
      };

      onAddItem(newItem);

      if (/^https?:\/\//i.test(finalCover)) {
        void cacheRemoteCoverLocally(id, finalCover, finalUrl).then((ok) => {
          if (ok) {
            setCoverVersions((prev) => ({ ...prev, [id]: (prev[id] || 0) + 1 }));
            void refreshCachedCoverIds();
          }
        });
      }

      const audioCount = mappedTracks.filter((t) => t.kind === 'audio').length;
      if (audioCount > 0) {
        onToast(`已一键收录「${finalTitle}」（共 ${audioCount} 条音轨）`);
      } else {
        onToast(`已收录「${finalTitle}」（暂未解析出直连音轨，可在详情页补充）`);
      }
    } finally {
      setCollectingWorkKeys((prev) => {
        const next = new Set(prev);
        next.delete(workKey);
        return next;
      });
    }
  };

  const handleFillDraftFromSiteWork = (work: AsmrSiteWorkPreview) => {
    setSiteBrowserOpen(false);
    setUrlInput(work.url || work.rjCode || '');
    setResolvedUrl(work.url || '');
    setRjInput(work.rjCode || '');
    setTitleInput(work.title || '');
    setCircleInput(work.circle || '');
    setVaInput((work.voiceActors || []).join(', '));
    setCoverInput(work.coverUrl || '');
    setSiteNameInput(work.siteName || siteData?.siteName || '');
    setDescInput(work.description || '');
    setTagsInput((work.tags || []).slice(0, 8).join(', '));
    setHasPreviewPanel(true);
    if (work.url || work.rjCode) {
      void runPreviewFetch(work.url || work.rjCode || '');
    }
  };

  const applySiteFacetFilters = (next: {
    filterCircle?: string;
    filterVas?: string[];
    filterTags?: string[];
  }) => {
    const nextCircle = next.filterCircle !== undefined ? next.filterCircle : siteFilterCircle;
    const nextVas = next.filterVas !== undefined ? next.filterVas : siteFilterVas;
    const nextTags = next.filterTags !== undefined ? next.filterTags : siteFilterTags;
    setSiteFilterCircle(nextCircle);
    setSiteFilterVas(nextVas);
    setSiteFilterTags(nextTags);
    setSiteWorkDetail(null);

    const targetBase = siteData?.siteUrl || activeSiteRootUrlRef.current || siteAddressInput;
    if (siteData?.engine === 'kikoeru') {
      void fetchSiteBrowse({
        url: targetBase,
        page: 1,
        filterCircle: nextCircle,
        filterVas: nextVas,
        filterTags: nextTags,
        pushHistory: true,
      });
    } else {
      persistSiteMemory({
        filterCircle: nextCircle,
        filterVas: nextVas,
        filterTags: nextTags,
      });
    }
  };

  const handleOpenSiteWorkDetail = async (work: AsmrSiteWorkPreview) => {
    detailReturnScrollRef.current = siteListBodyRef.current?.scrollTop ?? 0;
    persistSiteMemory({ scrollTop: detailReturnScrollRef.current });

    const cacheKey = work.rjCode || work.url || work.id;
    const cached = siteDetailCacheRef.current.get(cacheKey);
    if (cached) {
      setSiteWorkDetail({ work, loading: false, preview: cached, error: null });
      return;
    }

    setSiteWorkDetail({ work, loading: true, preview: null, error: null });
    const targetQuery = work.url || work.rjCode || '';
    if (!targetQuery) {
      setSiteWorkDetail({ work, loading: false, preview: null, error: '该条目缺少详细链接' });
      return;
    }
    try {
      let data: AsmrPreviewResponse;
      if (invoke) {
        data = (await invoke('cmd_fetch_asmr_preview', { url: targetQuery })) as AsmrPreviewResponse;
      } else {
        const res = await fetch('/api/asmr-preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetQuery }),
        });
        data = (await res.json()) as AsmrPreviewResponse;
      }
      if (data.ok) {
        siteDetailCacheRef.current.set(cacheKey, data);
      }
      setSiteWorkDetail((cur) => {
        if (!cur || (cur.work.rjCode || cur.work.url || cur.work.id) !== cacheKey) return cur;
        return {
          work,
          loading: false,
          preview: data,
          error: data.ok ? null : data.error || '未能解析更多详情',
        };
      });
    } catch (err) {
      setSiteWorkDetail((cur) => {
        if (!cur || (cur.work.rjCode || cur.work.url || cur.work.id) !== cacheKey) return cur;
        return {
          work,
          loading: false,
          preview: null,
          error: err instanceof Error ? err.message : String(err),
        };
      });
    }
  };

  const closeSiteWorkDetail = () => {
    setSiteWorkDetail(null);
    const restoreTop = detailReturnScrollRef.current;
    window.requestAnimationFrame(() => {
      if (siteListBodyRef.current) {
        siteListBodyRef.current.scrollTop = restoreTop;
      }
    });
  };

  const buildPreviewPlayableItem = (
    work: AsmrSiteWorkPreview,
    preview: AsmrPreviewResponse | null
  ): PureAsmrItem => {
    const tempId = `site-preview-${work.rjCode || work.id}`;
    const mappedTracks = mapPreviewTracks(preview?.tracks);
    return {
      id: tempId,
      url: preview?.url || work.url,
      rjCode: preview?.rjCode || work.rjCode,
      title: preview?.title || work.title,
      circle: preview?.circle || work.circle,
      voiceActors: preview?.voiceActors && preview.voiceActors.length > 0 ? preview.voiceActors : work.voiceActors || [],
      coverUrl: preview?.coverUrl || work.coverUrl,
      siteName: preview?.siteName || work.siteName || siteData?.siteName,
      description: preview?.description || work.description,
      status: '想听',
      tracks: mappedTracks,
      tags: preview?.tags && preview.tags.length > 0 ? preview.tags : work.tags || [],
      note: '',
      favorite: false,
      createdAt: 0,
      updatedAt: 0,
    };
  };

  const siteFacetOptions = useMemo(() => {
    const circleMap = new Map<string, AsmrSiteFacetOption>();
    const vaMap = new Map<string, AsmrSiteFacetOption>();
    const tagMap = new Map<string, AsmrSiteFacetOption>();

    for (const f of siteFacets?.circles || []) circleMap.set(f.label, f);
    for (const f of siteFacets?.vas || []) vaMap.set(f.label, f);
    for (const f of siteFacets?.tags || []) tagMap.set(f.label, f);

    for (const w of siteData?.works || []) {
      const c = (w.circle || '').trim();
      if (c && !circleMap.has(c)) circleMap.set(c, { label: c, query: c, count: 0 });
      for (const va of w.voiceActors || []) {
        const v = va.trim();
        if (v && !vaMap.has(v)) vaMap.set(v, { label: v, query: v, count: 0 });
      }
      for (const tg of w.tags || []) {
        const t = tg.trim();
        if (t && !tagMap.has(t)) tagMap.set(t, { label: t, query: t, count: 0 });
      }
    }

    return {
      circles: Array.from(circleMap.values()),
      vas: Array.from(vaMap.values()),
      tags: Array.from(tagMap.values()),
    };
  }, [siteFacets, siteData?.works]);

  const displayedSiteWorks = useMemo(() => {
    const works = siteData?.works || [];
    if (!siteFilterCircle && siteFilterVas.length === 0 && siteFilterTags.length === 0) {
      return works;
    }
    if (siteData?.engine === 'kikoeru') {
      return works;
    }
    return works.filter((w) => {
      if (siteFilterCircle && (w.circle || '').trim() !== siteFilterCircle) return false;
      if (siteFilterVas.length > 0) {
        const wVas = (w.voiceActors || []).map((v) => v.trim());
        if (!siteFilterVas.every((v) => wVas.includes(v))) return false;
      }
      if (siteFilterTags.length > 0) {
        const wTags = (w.tags || []).map((t) => t.trim());
        if (!siteFilterTags.every((t) => wTags.includes(t))) return false;
      }
      return true;
    });
  }, [siteData?.works, siteData?.engine, siteFilterCircle, siteFilterVas, siteFilterTags]);

  // Group tracks by folder inside Detail Modal
  const groupedDetailTracks = useMemo(() => {
    if (!detailWork) return [];
    const groups = new Map<string, AsmrTrackItem[]>();
    for (const t of detailWork.tracks) {
      const key = t.folder?.trim() || '根目录';
      const arr = groups.get(key) || [];
      arr.push(t);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [detailWork]);

  return (
    <div className="space-y-5 pb-8">
      {/* Hidden Web Folder Picker */}
      <input
        ref={webDirInputRef}
        type="file"
        multiple
        webkitdirectory=""
        className="hidden"
        onChange={(e) => {
          void handleWebFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />

      {/* Quick URL / RJ Parser & Action Header Card */}
      <section className="bg-white border border-zinc-200/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-violet-50 border border-violet-200/80 flex items-center justify-center text-violet-600 shrink-0">
              <Headphones className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-editorial text-base font-bold text-zinc-900 leading-tight">
                ASMR 音声库与本地下载中心
              </h2>
              <p className="text-[11px] text-zinc-500">
                粘贴网页链接或 RJ 号读取音轨、字幕与封面，支持在线试听与离线下载至本地目录
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void handleImportLocalFolder()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:border-violet-300 hover:bg-violet-50/50 text-xs font-medium text-zinc-700 transition-colors"
            >
              <FolderInput className="w-3.5 h-3.5 text-violet-600" />
              <span>导入本地文件夹</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setHasPreviewPanel((v) => !v);
                setFetchError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-medium text-zinc-700 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 text-emerald-600" />
              <span>手动录入</span>
            </button>

            <button
              type="button"
              onClick={() => setDirModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:border-sky-300 hover:bg-sky-50/60 text-xs font-medium text-zinc-700 transition-colors"
            >
              <FolderOpen className="w-3.5 h-3.5 text-sky-600" />
              <span>下载目录</span>
            </button>
          </div>
        </div>

        {/* URL / RJ Input Bar */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <div className="relative flex-1 min-w-[220px]">
            <Globe className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void runPreviewFetch(urlInput);
              }}
              placeholder="输入 ASMR 网页地址（如 asmr.one/work/RJ...）或直接输入 RJ 号（如 RJ01234567）…"
              className="w-full pl-9 pr-8 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:border-violet-400 focus:bg-white transition-colors"
            />
            {urlInput && (
              <button
                type="button"
                onClick={() => setUrlInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handlePasteAndFetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-xs font-medium text-zinc-700 transition-colors shrink-0 disabled:opacity-50"
            title="从剪贴板粘贴网址或 RJ 号并立即读取"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-violet-600" />
            <span>粘贴并读取</span>
          </button>

          <button
            type="button"
            onClick={() => void runPreviewFetch(urlInput)}
            disabled={isFetching}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-violet-700 text-white text-xs font-medium transition-colors shrink-0 disabled:opacity-60"
          >
            {isFetching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-violet-300" />}
            <span>{isFetching ? '正在解析…' : '读取内容'}</span>
          </button>
        </div>

        {/* Saved ASMR Websites Strip */}
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5 text-xs">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 mr-0.5">
            <Compass className="w-3.5 h-3.5 text-violet-600" />
            <span>常用网站:</span>
          </span>

          {savedSites.map((site) => (
            <div
              key={site.id}
              className="group/site inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-50/90 hover:border-violet-300 hover:bg-violet-50/70 transition-colors overflow-hidden"
            >
              <button
                type="button"
                onClick={() => handleOpenSavedSite(site)}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1 text-[11px] font-medium text-zinc-700 hover:text-violet-800"
                title={`站内打开 ${site.name}（${site.url}）浏览作品`}
              >
                <Globe className="w-3 h-3 text-violet-500 shrink-0" />
                <span>{site.name}</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSavedSite(site.id)}
                className="pr-1.5 pl-0.5 py-1 text-zinc-400 hover:text-rose-600 opacity-60 group-hover/site:opacity-100 transition-opacity"
                title={`移除网站「${site.name}」`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setAddSiteModalOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-zinc-300 hover:border-violet-400 hover:bg-violet-50/50 text-[11px] font-medium text-zinc-600 hover:text-violet-700 transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>添加网站</span>
          </button>
        </div>

        {/* Parsed Preview & Save Panel */}
        {hasPreviewPanel && (
          <div className="pt-3 border-t border-zinc-100 space-y-3">
            {fetchError && (
              <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                {fetchError}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-[150px_1fr] gap-4">
              {/* Cover Preview */}
              <div className="space-y-2">
                <div className="aspect-[4/3] w-full rounded-xl overflow-hidden border border-zinc-200 bg-zinc-50">
                  <AsmrCoverThumb
                    coverUrl={coverInput}
                    pageUrl={resolvedUrl}
                    title={titleInput || rjInput}
                  />
                </div>
                <label className="w-full inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] font-medium text-zinc-700 cursor-pointer transition-colors">
                  <Upload className="w-3 h-3" />
                  <span>上传本地封面</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleUploadDraftCover(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>

              {/* Metadata Inputs */}
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-zinc-500 mb-1">作品标题 *</label>
                    <input
                      type="text"
                      value={titleInput}
                      onChange={(e) => setTitleInput(e.target.value)}
                      placeholder="作品名称"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">RJ 编号 / 标识</label>
                    <input
                      type="text"
                      value={rjInput}
                      onChange={(e) => setRjInput(e.target.value)}
                      placeholder="例如 RJ01234567"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white font-mono-num focus:outline-none focus:border-violet-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">社团 / 制作方</label>
                    <input
                      type="text"
                      value={circleInput}
                      onChange={(e) => setCircleInput(e.target.value)}
                      placeholder="社团名"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">声优 CV（逗号分隔）</label>
                    <input
                      type="text"
                      value={vaInput}
                      onChange={(e) => setVaInput(e.target.value)}
                      placeholder="如 凉花みなせ, 上坂すみれ"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">收藏状态</label>
                    <select
                      value={statusInput}
                      onChange={(e) => setStatusInput(e.target.value as PureAsmrStatus)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">标签（逗号分隔）</label>
                    <input
                      type="text"
                      value={tagsInput}
                      onChange={(e) => setTagsInput(e.target.value)}
                      placeholder="助眠, 耳かき, 治愈"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">封面链接（可选）</label>
                    <input
                      type="text"
                      value={coverInput}
                      onChange={(e) => setCoverInput(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                    />
                  </div>
                </div>

                {/* Detected Tracks Preview Summary */}
                <div className="flex items-center justify-between flex-wrap gap-2 bg-zinc-50 border border-zinc-200/80 rounded-xl px-3 py-2">
                  <div className="text-xs text-zinc-600 flex items-center gap-2 flex-wrap">
                    <FileAudio className="w-4 h-4 text-violet-600 shrink-0" />
                    {draftTracks.length > 0 ? (
                      <span>
                        已解析 <strong className="font-mono-num text-zinc-900">{draftTracks.filter((t) => t.kind === 'audio').length}</strong> 条音轨
                        {draftTracks.some((t) => t.kind === 'subtitle') && (
                          <> · <strong className="font-mono-num text-zinc-900">{draftTracks.filter((t) => t.kind === 'subtitle').length}</strong> 份字幕</>
                        )}
                        {draftTracks.some((t) => t.totalBytes) && (
                          <> · 总计 <span className="font-mono-num">{formatBytes(draftTracks.reduce((acc, t) => acc + (t.totalBytes || 0), 0))}</span></>
                        )}
                      </span>
                    ) : (
                      <span className="text-zinc-400">暂未识别到音轨文件（保存后可在作品详情页手动添加或绑定本地文件）</span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={resetDraft}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSaveDraft(false)}
                      className="px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white font-medium"
                    >
                      保存至 ASMR 库
                    </button>
                    {draftTracks.length > 0 && isTauriEnv && (
                      <button
                        type="button"
                        onClick={() => void handleSaveDraft(true)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-medium"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>保存并全部下载到本地</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Filter & Toolbar Row */}
      <section className="space-y-2.5 text-xs">
        <div className="flex items-center justify-between flex-wrap gap-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="inline-flex items-center bg-white border border-zinc-200 rounded-lg p-0.5 flex-wrap">
              {(
                [
                  { key: 'all', label: `全部 (${items.length})` },
                  ...STATUS_OPTIONS.map((st) => ({
                    key: st,
                    label: `${st} (${items.filter((i) => (st === '收藏' ? isAsmrFavorited(i) : i.status === st)).length})`,
                  })),
                  {
                    key: 'localOnly',
                    label: `已下载本地 (${items.filter((i) => i.tracks.some((t) => Boolean(t.localPath))).length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    statusFilter === tab.key
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Circle Multi-select Popover */}
            <div className="relative" ref={circleMenuRef}>
              <button
                type="button"
                onClick={() => setCircleMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  circleFilters.length > 0 || circleMenuOpen
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900 font-medium'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                }`}
                title="支持多选社团筛选作品"
              >
                <Users className={`w-3.5 h-3.5 ${circleFilters.length > 0 ? 'text-emerald-600' : 'text-zinc-400'}`} />
                <span>
                  {circleFilters.length === 0
                    ? `全部社团 (${circleStats.length})`
                    : circleFilters.length === 1
                    ? `社团: ${circleFilters[0]}`
                    : `社团: 已选 ${circleFilters.length} 个`}
                </span>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              {circleMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 z-40 w-[280px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2">
                    <span className="font-semibold text-zinc-900">
                      社团多选筛选 {circleFilters.length > 0 && `(${circleFilters.length})`}
                    </span>
                    {circleFilters.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCircleFilters([])}
                        className="text-[11px] text-rose-600 hover:text-rose-800"
                      >
                        清空 ({circleFilters.length})
                      </button>
                    )}
                  </div>

                  {circleStats.length > 5 && (
                    <input
                      type="text"
                      value={circleSearchQuery}
                      onChange={(e) => setCircleSearchQuery(e.target.value)}
                      placeholder="搜索社团名称…"
                      className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs focus:outline-none focus:border-emerald-400"
                    />
                  )}

                  {circleStats.length === 0 ? (
                    <p className="text-[11px] text-zinc-400 py-3 text-center">暂无社团数据（可在编辑作品中补充）</p>
                  ) : filteredCircleOptions.length === 0 ? (
                    <p className="text-[11px] text-zinc-400 py-3 text-center">未找到匹配的社团</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                      {filteredCircleOptions.map((c) => {
                        const checked = circleFilters.includes(c.name);
                        return (
                          <button
                            key={c.name}
                            type="button"
                            onClick={() => toggleCircleFilter(c.name)}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
                              checked ? 'bg-emerald-50 text-emerald-900 font-medium' : 'text-zinc-700 hover:bg-zinc-50'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <span
                                className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  checked ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-zinc-300 bg-white'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="truncate">{c.name}</span>
                            </span>
                            <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">{c.count} 部</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* CV Multi-select Popover */}
            <div className="relative" ref={vaMenuRef}>
              <button
                type="button"
                onClick={() => setVaMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  vaFilters.length > 0 || vaMenuOpen
                    ? 'bg-violet-50 border-violet-300 text-violet-900 font-medium'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                }`}
                title="支持多选声优筛选作品（可切换匹配任一 / 同时参演）"
              >
                <Mic className={`w-3.5 h-3.5 ${vaFilters.length > 0 ? 'text-violet-600' : 'text-zinc-400'}`} />
                <span>
                  {vaFilters.length === 0
                    ? `全部声优 (${vaStats.length})`
                    : vaFilters.length === 1
                    ? `声优: ${vaFilters[0]}`
                    : `声优: 已选 ${vaFilters.length} 人${vaMatchMode === 'and' ? '(同台)' : ''}`}
                </span>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              {vaMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 z-40 w-[280px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2">
                    <span className="font-semibold text-zinc-900">
                      声优多选筛选 {vaFilters.length > 0 && `(${vaFilters.length})`}
                    </span>
                    {vaFilters.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setVaFilters([])}
                        className="text-[11px] text-rose-600 hover:text-rose-800"
                      >
                        清空 ({vaFilters.length})
                      </button>
                    )}
                  </div>

                  {vaStats.length > 0 && (
                    <div className="flex items-center justify-between gap-1 bg-zinc-50 p-1 rounded-lg border border-zinc-100 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setVaMatchMode('or')}
                        className={`flex-1 py-1 rounded-md transition-colors ${
                          vaMatchMode === 'or' ? 'bg-white text-violet-700 font-medium shadow-xs' : 'text-zinc-500'
                        }`}
                      >
                        满足任一 CV
                      </button>
                      <button
                        type="button"
                        onClick={() => setVaMatchMode('and')}
                        className={`flex-1 py-1 rounded-md transition-colors ${
                          vaMatchMode === 'and' ? 'bg-white text-violet-700 font-medium shadow-xs' : 'text-zinc-500'
                        }`}
                      >
                        同时参演全部
                      </button>
                    </div>
                  )}

                  {vaStats.length > 5 && (
                    <input
                      type="text"
                      value={vaSearchQuery}
                      onChange={(e) => setVaSearchQuery(e.target.value)}
                      placeholder="搜索声优姓名…"
                      className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs focus:outline-none focus:border-violet-400"
                    />
                  )}

                  {vaStats.length === 0 ? (
                    <p className="text-[11px] text-zinc-400 py-3 text-center">暂无声优数据（可在编辑作品中补充）</p>
                  ) : filteredVaOptions.length === 0 ? (
                    <p className="text-[11px] text-zinc-400 py-3 text-center">未找到匹配的声优</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                      {filteredVaOptions.map((va) => {
                        const checked = vaFilters.includes(va.name);
                        return (
                          <button
                            key={va.name}
                            type="button"
                            onClick={() => toggleVaFilter(va.name)}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
                              checked ? 'bg-violet-50 text-violet-900 font-medium' : 'text-zinc-700 hover:bg-zinc-50'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <span
                                className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  checked ? 'bg-violet-600 border-violet-600 text-white' : 'border-zinc-300 bg-white'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="truncate">{va.name}</span>
                            </span>
                            <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">{va.count} 部</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Tag Multi-select Popover */}
            <div className="relative" ref={tagMenuRef}>
              <button
                type="button"
                onClick={() => setTagMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  tagFilters.length > 0 || tagMenuOpen
                    ? 'bg-sky-50 border-sky-300 text-sky-900 font-medium'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                }`}
                title="支持多选标签筛选作品（可切换满足任一 / 同时满足）"
              >
                <Tag className={`w-3.5 h-3.5 ${tagFilters.length > 0 ? 'text-sky-600' : 'text-zinc-400'}`} />
                <span>
                  {tagFilters.length === 0
                    ? `全部标签 (${tagStats.length})`
                    : tagFilters.length === 1
                    ? `标签: ${tagFilters[0]}`
                    : `标签: 已选 ${tagFilters.length} 个${tagMatchMode === 'and' ? '(全含)' : ''}`}
                </span>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </button>

              {tagMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 z-40 w-[280px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2">
                    <span className="font-semibold text-zinc-900">
                      标签多选筛选 {tagFilters.length > 0 && `(${tagFilters.length})`}
                    </span>
                    {tagFilters.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setTagFilters([])}
                        className="text-[11px] text-rose-600 hover:text-rose-800"
                      >
                        清空 ({tagFilters.length})
                      </button>
                    )}
                  </div>

                  {tagStats.length > 0 && (
                    <div className="flex items-center justify-between gap-1 bg-zinc-50 p-1 rounded-lg border border-zinc-100 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setTagMatchMode('or')}
                        className={`flex-1 py-1 rounded-md transition-colors ${
                          tagMatchMode === 'or' ? 'bg-white text-sky-700 font-medium shadow-xs' : 'text-zinc-500'
                        }`}
                      >
                        满足任一标签
                      </button>
                      <button
                        type="button"
                        onClick={() => setTagMatchMode('and')}
                        className={`flex-1 py-1 rounded-md transition-colors ${
                          tagMatchMode === 'and' ? 'bg-white text-sky-700 font-medium shadow-xs' : 'text-zinc-500'
                        }`}
                      >
                        同时包含全部
                      </button>
                    </div>
                  )}

                  {tagStats.length > 5 && (
                    <input
                      type="text"
                      value={tagSearchQuery}
                      onChange={(e) => setTagSearchQuery(e.target.value)}
                      placeholder="搜索标签…"
                      className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs focus:outline-none focus:border-sky-400"
                    />
                  )}

                  {tagStats.length === 0 ? (
                    <p className="text-[11px] text-zinc-400 py-3 text-center">暂无标签数据（可在编辑作品中添加）</p>
                  ) : filteredTagOptions.length === 0 ? (
                    <p className="text-[11px] text-zinc-400 py-3 text-center">未找到匹配的标签</p>
                  ) : (
                    <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                      {filteredTagOptions.map((tg) => {
                        const checked = tagFilters.includes(tg.name);
                        return (
                          <button
                            key={tg.name}
                            type="button"
                            onClick={() => toggleTagFilter(tg.name)}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
                              checked ? 'bg-sky-50 text-sky-900 font-medium' : 'text-zinc-700 hover:bg-zinc-50'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <span
                                className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  checked ? 'bg-sky-600 border-sky-600 text-white' : 'border-zinc-300 bg-white'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="truncate">#{tg.name}</span>
                            </span>
                            <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">{tg.count} 部</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] text-rose-600 hover:bg-rose-50 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>
                  重置筛选 ({displayedItems.length}/{items.length})
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto flex-wrap">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="筛选作品、RJ号、社团、CV…"
                className="pl-7 pr-6 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs focus:outline-none focus:border-violet-400 w-44"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => setLocalSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as 'updatedDesc' | 'createdDesc' | 'titleAsc')}
              className="px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg text-zinc-700 focus:outline-none"
            >
              <option value="updatedDesc">最近更新 ↓</option>
              <option value="createdDesc">收录时间 ↓</option>
              <option value="titleAsc">标题 A-Z</option>
            </select>

            {/* Custom ASMR Card Height Popover */}
            <div className="relative" ref={heightMenuRef}>
              <button
                type="button"
                onClick={() => setHeightMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                  heightMenuOpen || safeCardHeight !== DEFAULT_ASMR_CARD_HEIGHT
                    ? 'bg-violet-50/85 border-violet-300 text-violet-900 font-medium'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                }`}
                title="自定义 ASMR 卡片高度"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-violet-600" />
                <span>卡片高度</span>
                <span className="font-mono-num text-[11px] text-zinc-500">{safeCardHeight}px</span>
              </button>

              {heightMenuOpen && (
                <div className="absolute right-0 top-full mt-1.5 z-40 w-[290px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3.5 space-y-3 text-xs">
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                    <span className="font-semibold text-zinc-900">自定义 ASMR 卡片高度</span>
                    {safeCardHeight !== DEFAULT_ASMR_CARD_HEIGHT && (
                      <button
                        type="button"
                        onClick={() => setCardHeight(DEFAULT_ASMR_CARD_HEIGHT)}
                        className="inline-flex items-center gap-1 text-[11px] text-violet-600 hover:text-violet-800"
                      >
                        <RotateCcw className="w-3 h-3" /> 恢复默认
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-zinc-700 font-medium">
                        <MoveVertical className="w-3.5 h-3.5 text-violet-600" />
                        高度设置
                      </span>
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          min={MIN_ASMR_CARD_HEIGHT}
                          max={MAX_ASMR_CARD_HEIGHT}
                          step={10}
                          value={cardHeight}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (Number.isFinite(val)) setCardHeight(val);
                          }}
                          onBlur={() => setCardHeight((h) => clampAsmrCardHeight(h))}
                          className="w-16 px-1.5 py-0.5 text-right font-mono-num bg-zinc-50 border border-zinc-200 rounded text-zinc-800 focus:outline-none focus:border-violet-400"
                        />
                        <span className="text-[11px] text-zinc-400">px</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={MIN_ASMR_CARD_HEIGHT}
                      max={MAX_ASMR_CARD_HEIGHT}
                      step={10}
                      value={safeCardHeight}
                      onChange={(e) => setCardHeight(Number(e.target.value))}
                      className="w-full accent-violet-600"
                    />
                  </div>

                  <div className="pt-1.5 border-t border-zinc-100 space-y-1.5">
                    <div className="text-[11px] text-zinc-400">快速高度预设</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { label: '紧凑', h: 270 },
                          { label: '标准', h: 360 },
                          { label: '大图', h: 460 },
                          { label: '巨幕', h: 580 },
                        ] as const
                      ).map((preset) => {
                        const active = safeCardHeight === preset.h;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() => setCardHeight(preset.h)}
                            className={`px-2 py-1 rounded-md border text-[11px] flex items-center justify-between transition-colors ${
                              active
                                ? 'bg-zinc-900 text-white border-zinc-900'
                                : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                            }`}
                          >
                            <span>{preset.label}</span>
                            <span className={`font-mono-num ${active ? 'text-zinc-300' : 'text-zinc-400'}`}>
                              {preset.h}px
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <p className="text-[11px] text-zinc-400 leading-relaxed pt-1 border-t border-zinc-100">
                    卡片横向宽度会按实际封面比例铺满至卡片左右边界，完整显示画面不留白边。
                  </p>
                </div>
              )}
            </div>

            {items.length > 0 && (
              <button
                type="button"
                onClick={() => void handleSyncAllCovers()}
                disabled={isSyncingCovers}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-600 disabled:opacity-50"
                title="将尚未缓存的远程封面图保存到本地，离线也能稳定显示"
              >
                {isSyncingCovers ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5 text-emerald-600" />}
                <span>补全本地封面</span>
              </button>
            )}
          </div>
        </div>

        {/* Active Multi-Select Filter Chips */}
        {(circleFilters.length > 0 || vaFilters.length > 0 || tagFilters.length > 0) && (
          <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
            {circleFilters.map((c) => (
              <button
                key={`chip-circle-${c}`}
                type="button"
                onClick={() => toggleCircleFilter(c)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-medium hover:bg-emerald-700 transition-colors"
                title={`点击移除社团筛选：${c}`}
              >
                <Users className="w-2.5 h-2.5" />
                <span>{c}</span>
                <X className="w-3 h-3 opacity-80" />
              </button>
            ))}

            {vaFilters.length > 1 && (
              <button
                type="button"
                onClick={() => setVaMatchMode((m) => (m === 'or' ? 'and' : 'or'))}
                className="px-2 py-0.5 rounded-md border border-violet-200 bg-violet-50 text-[11px] font-medium text-violet-700 hover:bg-violet-100 transition-colors"
                title="点击切换声优匹配逻辑"
              >
                CV：{vaMatchMode === 'and' ? '同时参演' : '任一匹配'}
              </button>
            )}
            {vaFilters.map((va) => (
              <button
                key={`chip-va-${va}`}
                type="button"
                onClick={() => toggleVaFilter(va)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-600 text-white text-[11px] font-medium hover:bg-violet-700 transition-colors"
                title={`点击移除声优筛选：${va}`}
              >
                <Mic className="w-2.5 h-2.5" />
                <span>{va}</span>
                <X className="w-3 h-3 opacity-80" />
              </button>
            ))}

            {tagFilters.length > 1 && (
              <button
                type="button"
                onClick={() => setTagMatchMode((m) => (m === 'or' ? 'and' : 'or'))}
                className="px-2 py-0.5 rounded-md border border-sky-200 bg-sky-50 text-[11px] font-medium text-sky-700 hover:bg-sky-100 transition-colors"
                title="点击切换标签匹配逻辑"
              >
                标签：{tagMatchMode === 'and' ? '同时包含' : '任一匹配'}
              </button>
            )}
            {tagFilters.map((tg) => (
              <button
                key={`chip-tg-${tg}`}
                type="button"
                onClick={() => toggleTagFilter(tg)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-600 text-white text-[11px] font-medium hover:bg-sky-700 transition-colors"
                title={`点击移除标签筛选：${tg}`}
              >
                <Tag className="w-2.5 h-2.5" />
                <span>{tg}</span>
                <X className="w-3 h-3 opacity-80" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Empty State or Cards Grid */}
      {displayedItems.length === 0 ? (
        <div className="bg-white border border-dashed border-zinc-300 rounded-2xl py-16 px-6 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-violet-50 border border-violet-100 mx-auto flex items-center justify-center text-violet-500">
            <Headphones className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-editorial text-sm font-bold text-zinc-800">
              {items.length === 0 ? '还没有收录任何 ASMR 作品' : '当前筛选条件下没有匹配的作品'}
            </h3>
            <p className="text-xs text-zinc-500 max-w-md mx-auto leading-relaxed">
              {items.length === 0
                ? '上方可粘贴 ASMR 作品网址（如 asmr.one 链接）或输入 RJ 号自动读取封面、声优、音轨与字幕，也可直接导入电脑里已有的本地音频文件夹。'
                : '可尝试切换状态、社团、声优、标签或清空搜索关键词。'}
            </p>
          </div>
          {items.length > 0 && hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置全部筛选</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-4 items-stretch">
          {displayedItems.map((item) => (
            <AsmrWorkCard
              key={item.id}
              item={item}
              safeCardHeight={safeCardHeight}
              isCompactCard={isCompactCard}
              isVeryCompactCard={isVeryCompactCard}
              liveRatio={coverRatios[item.id]}
              cacheVersion={coverVersions[item.localCoverId || item.id] || 0}
              isWorkCurrent={activeWorkId === item.id}
              isWorkPlaying={activeWorkId === item.id && isPlaying}
              isBatchingThis={batchProgress?.workId === item.id}
              vaFilters={vaFilters}
              tagFilters={tagFilters}
              circleFilters={circleFilters}
              localOpenMode={localOpenMode}
              openerCfg={openerCfg}
              onAspectRatio={recordCoverRatio}
              onOpenDetail={(id) => setDetailWorkId(id)}
              onToggleFavorite={(it) => {
                const nextFav = !isAsmrFavorited(it);
                onUpdateItem({
                  ...it,
                  favorite: nextFav,
                  status: !nextFav && it.status === '收藏' ? '想听' : it.status,
                  updatedAt: Date.now(),
                });
              }}
              onPlayOrToggle={(it, firstAudioTrack) => {
                if (firstAudioTrack) {
                  if (activeWorkId === it.id) onTogglePlay();
                  else onPlayTrack(it, firstAudioTrack);
                } else {
                  setDetailWorkId(it.id);
                }
              }}
              onToggleVaFilter={toggleVaFilter}
              onToggleTagFilter={toggleTagFilter}
              onToggleCircleFilter={toggleCircleFilter}
              onEdit={(it) => setEditingItem({ ...it })}
              onRequestDelete={(it) => {
                setPendingDelete(it);
                setDeleteLocalWithItem(false);
              }}
              onToast={onToast}
            />
          ))}
        </div>
      )}

      {/* ==================================================================== */}
      {/* Track List, Download & Detail Modal                                  */}
      {/* ==================================================================== */}
      {detailWork && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-3 sm:p-5"
          onClick={() => setDetailWorkId(null)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-4xl max-h-[90vh] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between gap-3 bg-zinc-50/70">
              <div className="flex items-center gap-2 min-w-0">
                <Headphones className="w-4 h-4 text-violet-600 shrink-0" />
                <span className="font-editorial font-bold text-sm text-zinc-900 truncate">
                  {detailWork.title}
                </span>
                {detailWork.rjCode && (
                  <span className="px-2 py-0.5 rounded bg-zinc-200/80 font-mono-num text-[11px] font-medium text-zinc-700 shrink-0">
                    {detailWork.rjCode}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailWorkId(null)}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/60"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Top Info Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-4">
                <div className="aspect-[4/3] w-full rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100">
                  <AsmrCoverThumb
                    localCoverId={detailWork.localCoverId || detailWork.id}
                    coverUrl={detailWork.coverUrl}
                    pageUrl={detailWork.url}
                    title={detailWork.title}
                    cacheVersion={coverVersions[detailWork.localCoverId || detailWork.id] || 0}
                  />
                </div>

                <div className="space-y-2.5 text-xs min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-zinc-600">
                      {detailWork.circle && (
                        <>
                          社团：<strong className="text-zinc-900">{detailWork.circle}</strong>
                        </>
                      )}
                      {detailWork.voiceActors && detailWork.voiceActors.length > 0 && (
                        <span className="ml-3">
                          CV：<strong className="text-zinc-900">{detailWork.voiceActors.join('、')}</strong>
                        </span>
                      )}
                    </div>
                    <select
                      value={detailWork.status}
                      onChange={(e) => {
                        const nextStatus = e.target.value as PureAsmrStatus;
                        onUpdateItem({
                          ...detailWork,
                          status: nextStatus,
                          favorite:
                            nextStatus === '收藏'
                              ? true
                              : detailWork.status === '收藏'
                              ? false
                              : detailWork.favorite,
                          updatedAt: Date.now(),
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg border border-zinc-200 bg-white font-medium text-zinc-700"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          状态：{st}
                        </option>
                      ))}
                    </select>
                  </div>

                  {detailWork.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {detailWork.tags.map((t) => (
                        <span
                          key={t}
                          className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-600 text-[11px]"
                        >
                          {t}
                        </span>
                      ))}
                    </div>
                  )}

                  {detailWork.description && (
                    <p className="text-zinc-500 leading-relaxed line-clamp-3">{detailWork.description}</p>
                  )}

                  {detailWork.note && (
                    <div className="px-3 py-1.5 rounded-lg bg-amber-50/70 border border-amber-200/70 text-amber-900">
                      备注：{detailWork.note}
                    </div>
                  )}

                  {/* Batch Download & Folder Action Bar */}
                  <div className="pt-1 flex items-center gap-2 flex-wrap">
                    {batchProgress?.workId === detailWork.id ? (
                      <button
                        type="button"
                        onClick={() => {
                          cancelBatchRef.current = true;
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium"
                      >
                        <Square className="w-3 h-3 fill-current" />
                        <span>
                          停止下载 ({batchProgress.done}/{batchProgress.total})
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleDownloadAllTracks(detailWork.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-medium transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>一键下载全部音轨与字幕</span>
                      </button>
                    )}

                    {isTauriEnv && (
                      <button
                        type="button"
                        onClick={() => void handleOpenAsmrDir(detailWork.localFolder)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-sky-600" />
                        <span>打开本地文件夹</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setManualTrackOpen((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium"
                    >
                      <Plus className="w-3.5 h-3.5 text-emerald-600" />
                      <span>添加音轨/字幕链接</span>
                    </button>

                    {detailWork.url && safeHref(detailWork.url) && (
                      <button
                        type="button"
                        onClick={() =>
                          openExternalOrLocalLink(
                            detailWork.url,
                            localOpenMode,
                            openerCfg,
                            onToast
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>打开原网页</span>
                      </button>
                    )}
                  </div>

                  {batchProgress?.workId === detailWork.id && (
                    <div className="bg-violet-50 border border-violet-200 rounded-xl px-3 py-2 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-violet-900">
                        <span className="truncate font-medium">正在下载：{batchProgress.currentTitle}</span>
                        <span className="font-mono-num shrink-0">
                          {batchProgress.done}/{batchProgress.total}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-violet-200 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-violet-600 transition-all duration-300"
                          style={{
                            width: `${Math.round(((batchProgress.done + 0.3) / Math.max(1, batchProgress.total)) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Manual Add Track Form */}
              {manualTrackOpen && (
                <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 flex items-end gap-2 flex-wrap text-xs">
                  <div className="flex-1 min-w-[160px]">
                    <label className="block text-[11px] text-zinc-500 mb-1">文件名称（建议含扩展名如 .mp3/.lrc）</label>
                    <input
                      type="text"
                      value={manualTrackTitle}
                      onChange={(e) => setManualTrackTitle(e.target.value)}
                      placeholder="01_耳かき.mp3"
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white"
                    />
                  </div>
                  <div className="flex-[2] min-w-[220px]">
                    <label className="block text-[11px] text-zinc-500 mb-1">直链地址 (http/https)</label>
                    <input
                      type="text"
                      value={manualTrackUrl}
                      onChange={(e) => setManualTrackUrl(e.target.value)}
                      placeholder="https://..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-500 mb-1">类型</label>
                    <select
                      value={manualTrackKind}
                      onChange={(e) => setManualTrackKind(e.target.value as AsmrTrackKind)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white"
                    >
                      <option value="audio">音频</option>
                      <option value="subtitle">字幕 (.lrc/.vtt)</option>
                      <option value="archive">压缩包</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddManualTrackToDetail}
                    className="px-3.5 py-1.5 rounded-lg bg-zinc-900 text-white font-medium"
                  >
                    确认添加
                  </button>
                </div>
              )}

              {/* Grouped Track List */}
              {detailWork.tracks.length === 0 ? (
                <div className="py-10 text-center text-xs text-zinc-400 border border-dashed border-zinc-200 rounded-xl">
                  当前作品尚无音轨列表，可点击上方「添加音轨/字幕链接」补充直链。
                </div>
              ) : (
                <div className="space-y-4">
                  {groupedDetailTracks.map(([folderName, groupTracks]) => (
                    <div key={folderName} className="border border-zinc-200 rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between text-xs font-medium text-zinc-700">
                        <span className="inline-flex items-center gap-1.5 truncate">
                          <FolderOpen className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <span className="truncate">{folderName}</span>
                        </span>
                        <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">
                          {groupTracks.length} 项
                        </span>
                      </div>

                      <div className="divide-y divide-zinc-100">
                        {groupTracks.map((trk, idx) => {
                          const isAudio = trk.kind === 'audio';
                          const isSub = trk.kind === 'subtitle';
                          const isThisPlaying =
                            activeWorkId === detailWork.id && activeTrackId === trk.id && isPlaying;
                          const isThisCurrent =
                            activeWorkId === detailWork.id && activeTrackId === trk.id;
                          const isDownloadingThis = downloadingTrackIds.has(trk.id);
                          const extLabel = getTrackExtension(trk.title).toUpperCase();
                          const sizeLabel = formatBytes(trk.downloadedBytes || trk.totalBytes);

                          return (
                            <div
                              key={trk.id}
                              className={`px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs transition-colors ${
                                isThisCurrent ? 'bg-violet-50/75' : 'hover:bg-zinc-50/80'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                <span className="font-mono-num text-[11px] text-zinc-400 w-5 text-right shrink-0">
                                  {idx + 1}
                                </span>
                                {isAudio ? (
                                  <FileAudio
                                    className={`w-4 h-4 shrink-0 ${
                                      isThisCurrent ? 'text-violet-600' : 'text-zinc-400'
                                    }`}
                                  />
                                ) : isSub ? (
                                  <Subtitles className="w-4 h-4 shrink-0 text-sky-500" />
                                ) : (
                                  <FileText className="w-4 h-4 shrink-0 text-zinc-400" />
                                )}

                                <div className="min-w-0 flex-1">
                                  <div
                                    className={`truncate font-medium ${
                                      isThisCurrent ? 'text-violet-900' : 'text-zinc-800'
                                    }`}
                                    title={trk.title}
                                  >
                                    {trk.title}
                                  </div>
                                  <div className="text-[11px] text-zinc-400 font-mono-num flex items-center gap-1.5 flex-wrap">
                                    {extLabel && <span>{extLabel}</span>}
                                    {trk.durationSec ? (
                                      <>
                                        <span>·</span>
                                        <span>{formatDurationSec(trk.durationSec)}</span>
                                      </>
                                    ) : null}
                                    {isAudio && typeof trk.lastPositionSec === 'number' && trk.lastPositionSec >= 1 && (
                                      <>
                                        <span>·</span>
                                        <span className="text-violet-600 font-medium">
                                          已播 {formatDurationSec(trk.lastPositionSec)}
                                        </span>
                                      </>
                                    )}
                                    {sizeLabel && (
                                      <>
                                        <span>·</span>
                                        <span>{sizeLabel}</span>
                                      </>
                                    )}
                                    <span>·</span>
                                    {trk.localPath ? (
                                      <span className="inline-flex items-center gap-0.5 text-emerald-700 font-medium">
                                        <HardDrive className="w-2.5 h-2.5" /> 已本地保存
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-0.5 text-zinc-400">
                                        <Globe className="w-2.5 h-2.5" /> 在线
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {isAudio && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (isThisCurrent) onTogglePlay();
                                      else onPlayTrack(detailWork, trk);
                                    }}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-medium transition-colors ${
                                      isThisPlaying
                                        ? 'bg-violet-600 text-white'
                                        : 'bg-zinc-900 hover:bg-violet-700 text-white'
                                    }`}
                                  >
                                    {isThisPlaying ? (
                                      <>
                                        <Pause className="w-3 h-3" />
                                        <span>暂停</span>
                                      </>
                                    ) : (
                                      <>
                                        <Play className="w-3 h-3" />
                                        <span>
                                          {typeof trk.lastPositionSec === 'number' && trk.lastPositionSec >= 1
                                            ? '续播'
                                            : '播放'}
                                        </span>
                                      </>
                                    )}
                                  </button>
                                )}

                                {isSub && (
                                  <button
                                    type="button"
                                    onClick={() => void handlePreviewSubtitle(detailWork, trk)}
                                    disabled={subPreviewLoading}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 font-medium"
                                  >
                                    <Subtitles className="w-3 h-3" />
                                    <span>查看台本</span>
                                  </button>
                                )}

                                {trk.localPath && isTauriEnv ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleRevealTrackFile(trk.localPath!)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-medium"
                                    title="在资源管理器中定位该文件"
                                  >
                                    <Check className="w-3 h-3" />
                                    <span>定位</span>
                                  </button>
                                ) : /^https?:\/\//i.test(trk.downloadUrl || trk.streamUrl || '') ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleDownloadSingleTrack(detailWork.id, trk.id)}
                                    disabled={isDownloadingThis}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 font-medium disabled:opacity-50"
                                  >
                                    {isDownloadingThis ? (
                                      <Loader2 className="w-3 h-3 animate-spin text-violet-600" />
                                    ) : (
                                      <Download className="w-3 h-3 text-emerald-600" />
                                    )}
                                    <span>{isDownloadingThis ? '下载中' : '下载'}</span>
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Subtitle Text Viewer Modal */}
      {subPreview && (
        <div
          className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4"
          onClick={() => setSubPreview(null)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-2xl max-h-[82vh] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-200 flex items-center justify-between gap-2 text-xs font-semibold text-zinc-900">
              <span className="truncate">{subPreview.title}</span>
              <div className="flex items-center gap-1.5 shrink-0 font-normal">
                <button
                  type="button"
                  onClick={() => setShowSubPreviewStyle((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] border transition-colors ${
                    showSubPreviewStyle
                      ? 'bg-zinc-900 border-zinc-900 text-white'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  <Type className="w-3 h-3" />
                  <span>字体 · {subtitlePrefs.fontSize}px</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubPreview(null)}
                  className="p-1 text-zinc-400 hover:text-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {showSubPreviewStyle && (
              <div className="px-4 py-2.5 bg-zinc-50 border-b border-zinc-200 space-y-2 text-[11px]">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-zinc-500 font-medium">字体：</span>
                  {ASMR_SUBTITLE_FONT_PRESETS.map((preset) => (
                    <button
                      key={preset.key}
                      type="button"
                      onClick={() =>
                        setSubtitlePrefs(saveAsmrSubtitlePrefs({ ...subtitlePrefs, fontKey: preset.key }))
                      }
                      className={`px-2 py-0.5 rounded-md border transition-colors ${
                        subtitlePrefs.fontKey === preset.key
                          ? 'bg-violet-600 border-violet-600 text-white font-medium'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                  {subtitlePrefs.fontKey === 'custom' && (
                    <input
                      type="text"
                      value={subtitlePrefs.customFont}
                      onChange={(e) =>
                        setSubtitlePrefs(
                          saveAsmrSubtitlePrefs({ ...subtitlePrefs, customFont: e.target.value })
                        )
                      }
                      placeholder="输入系统字体名，如 霞鹜文楷, Yu Mincho"
                      className="flex-1 min-w-[160px] px-2 py-0.5 rounded-md border border-zinc-300 bg-white text-zinc-800 focus:outline-none focus:border-violet-500"
                    />
                  )}
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-zinc-500 font-medium">字号：</span>
                  <button
                    type="button"
                    onClick={() =>
                      setSubtitlePrefs(
                        saveAsmrSubtitlePrefs({
                          ...subtitlePrefs,
                          fontSize: clampAsmrSubtitleFontSize(subtitlePrefs.fontSize - 1),
                        })
                      )
                    }
                    className="p-1 rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100"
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
                      setSubtitlePrefs(
                        saveAsmrSubtitlePrefs({
                          ...subtitlePrefs,
                          fontSize: clampAsmrSubtitleFontSize(Number(e.target.value)),
                        })
                      )
                    }
                    className="w-28 accent-violet-600 cursor-pointer h-1"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setSubtitlePrefs(
                        saveAsmrSubtitlePrefs({
                          ...subtitlePrefs,
                          fontSize: clampAsmrSubtitleFontSize(subtitlePrefs.fontSize + 1),
                        })
                      )
                    }
                    className="p-1 rounded border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <span className="font-mono-num font-semibold text-zinc-800">
                    {subtitlePrefs.fontSize}px
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSubtitlePrefs(saveAsmrSubtitlePrefs({ ...DEFAULT_ASMR_SUBTITLE_PREFS }))
                    }
                    className="ml-auto inline-flex items-center gap-1 px-2 py-0.5 rounded border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>重置</span>
                  </button>
                </div>
              </div>
            )}

            <pre
              className="p-4 text-zinc-700 whitespace-pre-wrap overflow-y-auto flex-1"
              style={{
                fontFamily: resolveAsmrSubtitleFontFamily(subtitlePrefs),
                fontSize: `${subtitlePrefs.fontSize}px`,
                lineHeight: subtitlePrefs.lineHeight,
              }}
            >
              {subPreview.text}
            </pre>
          </div>
        </div>
      )}

      {/* ASMR Download Directory Settings Modal */}
      {dirModalOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-center justify-center p-4"
          onClick={() => setDirModalOpen(false)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between font-semibold text-sm text-zinc-900">
              <span>ASMR 下载目录设置</span>
              <button
                type="button"
                onClick={() => setDirModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-zinc-600">
              {isTauriEnv ? (
                <>
                  <p>离线下载的音轨与字幕会按作品子目录保存至下方路径（独立于番剧 JSON 数据，不占用备份大小）：</p>
                  <div className="p-2.5 rounded-xl bg-zinc-50 border border-zinc-200 font-mono-num text-zinc-800 break-all">
                    {loadingDir ? '读取中…' : asmrDownloadDir || '默认存储目录下的 asmr_library'}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleChangeAsmrDir()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white font-medium"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>更换下载位置（如大容量盘符）</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleOpenAsmrDir()}
                      className="px-3 py-2 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 font-medium"
                    >
                      打开目录
                    </button>
                  </div>
                </>
              ) : (
                <p className="leading-relaxed">
                  当前处于浏览器网页预览模式，点击下载会通过本地安全代理触发浏览器默认下载；打包为桌面端 <code className="font-mono-num">.exe</code> 后支持指定独立大容量目录、断点续传下载与本地无损音轨极速流式播放。
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Metadata Modal */}
      {editingItem && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-center justify-center p-4"
          onClick={() => setEditingItem(null)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between font-semibold text-sm text-zinc-900">
              <span>编辑 ASMR 作品信息</span>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="text-zinc-400 hover:text-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">作品标题</label>
                <input
                  type="text"
                  value={editingItem.title}
                  onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">RJ 编号</label>
                  <input
                    type="text"
                    value={editingItem.rjCode || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, rjCode: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">状态</label>
                  <select
                    value={editingItem.status}
                    onChange={(e) => {
                      const nextStatus = e.target.value as PureAsmrStatus;
                      setEditingItem({
                        ...editingItem,
                        status: nextStatus,
                        favorite:
                          nextStatus === '收藏'
                            ? true
                            : editingItem.status === '收藏'
                            ? false
                            : editingItem.favorite,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">社团名</label>
                  <input
                    type="text"
                    value={editingItem.circle || ''}
                    onChange={(e) => setEditingItem({ ...editingItem, circle: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">声优 CV（逗号分隔）</label>
                  <input
                    type="text"
                    value={(editingItem.voiceActors || []).join(', ')}
                    onChange={(e) =>
                      setEditingItem({ ...editingItem, voiceActors: parseListInput(e.target.value) })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">标签（逗号分隔）</label>
                <input
                  type="text"
                  value={(editingItem.tags || []).join(', ')}
                  onChange={(e) =>
                    setEditingItem({ ...editingItem, tags: parseListInput(e.target.value) })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">源网页链接</label>
                <input
                  type="text"
                  value={editingItem.url}
                  onChange={(e) => setEditingItem({ ...editingItem, url: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">封面图片链接</label>
                <input
                  type="text"
                  value={editingItem.coverUrl}
                  onChange={(e) => setEditingItem({ ...editingItem, coverUrl: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">备注心得</label>
                <textarea
                  rows={2}
                  value={editingItem.note}
                  onChange={(e) => setEditingItem({ ...editingItem, note: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 bg-white text-zinc-700"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const updated: PureAsmrItem = {
                    ...editingItem,
                    title: editingItem.title.trim() || '未命名作品',
                    updatedAt: Date.now(),
                  };
                  onUpdateItem(updated, true);
                  if (/^https?:\/\//i.test(updated.coverUrl)) {
                    const cid = updated.localCoverId || updated.id;
                    void cacheRemoteCoverLocally(cid, updated.coverUrl, updated.url, true).then((ok) => {
                      if (ok) {
                        setCoverVersions((prev) => ({ ...prev, [cid]: (prev[cid] || 0) + 1 }));
                        void refreshCachedCoverIds();
                      }
                    });
                  }
                  setEditingItem(null);
                  onToast('已保存作品修改');
                }}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-zinc-900 text-white hover:bg-zinc-800"
              >
                保存修改
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Dialog */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 flex items-center justify-center p-4"
          onClick={() => setPendingDelete(null)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 font-semibold text-sm text-zinc-900">
              删除 ASMR 作品确认
            </div>
            <div className="p-5 space-y-3 text-xs text-zinc-600">
              <p>确定要从 ASMR 列表中移除「{pendingDelete.title}」吗？</p>
              {isTauriEnv && pendingDelete.tracks.some((t) => Boolean(t.localPath)) && (
                <label className="flex items-start gap-2 p-2.5 rounded-xl bg-rose-50/70 border border-rose-200 text-rose-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deleteLocalWithItem}
                    onChange={(e) => setDeleteLocalWithItem(e.target.checked)}
                    className="mt-0.5 rounded border-rose-300"
                  />
                  <span>
                    同时删除软件下载目录中保存的本地音频与字幕文件（仅删除内置下载目录内文件，不会误删外部导入的原文件夹）
                  </span>
                </label>
              )}
            </div>
            <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="px-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg text-zinc-700"
              >
                取消
              </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = pendingDelete;
                    setPendingDelete(null);
                    if (detailWorkId === target.id) setDetailWorkId(null);
                    void deleteLocalCover(target.localCoverId || target.id);
                    onDeleteItem(target.id, deleteLocalWithItem);
                  }}
                  className="px-3.5 py-1.5 text-xs font-medium bg-rose-600 hover:bg-rose-700 text-white rounded-lg"
                >
                  确认删除
                </button>
              </div>
            </div>
          </div>
        )}

      {/* ==================================================================== */}
      {/* Add ASMR Website Modal                                               */}
      {/* ==================================================================== */}
      {addSiteModalOpen && (
        <div
          className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setAddSiteModalOpen(false)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between">
              <div className="flex items-center gap-2 font-semibold text-sm text-zinc-900">
                <Compass className="w-4 h-4 text-violet-600" />
                <span>添加常用 ASMR 网站</span>
              </div>
              <button
                type="button"
                onClick={() => setAddSiteModalOpen(false)}
                className="text-zinc-400 hover:text-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">网站名称</label>
                <input
                  type="text"
                  value={siteNameDraft}
                  onChange={(e) => setSiteNameDraft(e.target.value)}
                  placeholder="例如：ASMR.one、DLsite、我的音声站"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">网站网址 *</label>
                <input
                  type="text"
                  value={siteUrlDraft}
                  onChange={(e) => setSiteUrlDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAddSiteBookmark();
                  }}
                  placeholder="https://asmr.one 或任意 ASMR 网页地址"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white focus:outline-none focus:border-violet-400"
                />
              </div>

              <div className="pt-1 space-y-1.5">
                <div className="text-[11px] text-zinc-400">快速填入推荐站点</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_SITE_PRESETS.map((p) => (
                    <button
                      key={p.url}
                      type="button"
                      onClick={() => {
                        setSiteNameDraft(p.name);
                        setSiteUrlDraft(p.url);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-violet-50 hover:border-violet-300 text-[11px] text-zinc-700 hover:text-violet-800 transition-colors"
                    >
                      + {p.name}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddSiteModalOpen(false)}
                className="px-3 py-1.5 text-xs rounded-lg border border-zinc-200 bg-white text-zinc-700"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleAddSiteBookmark}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-violet-700 text-white transition-colors"
              >
                添加并打开浏览
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* In-App ASMR Website Browser & 1-Click Collection Modal               */}
      {/* ==================================================================== */}
      {siteBrowserOpen && (
        <div
          className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-2.5 sm:p-5"
          onClick={() => {
            persistSiteMemory();
            setSiteBrowserOpen(false);
          }}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-6xl h-[90vh] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Header & Site Switcher */}
            <div className="px-4 sm:px-5 py-3 border-b border-zinc-200 bg-zinc-50/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                    <Compass className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-editorial font-bold text-sm text-zinc-900 truncate">
                        {siteData?.siteName || 'ASMR 站内浏览器'}
                      </h3>
                      {siteData?.ok && (
                        <span className="px-1.5 py-0.5 rounded bg-violet-50 border border-violet-200 text-[10px] font-medium text-violet-700">
                          {siteData.engine === 'kikoeru' ? 'Kikoeru API 直连' : '网页智能解析'}
                        </span>
                      )}
                      {typeof siteData?.totalCount === 'number' && (
                        <span className="font-mono-num text-[11px] text-zinc-500">
                          共 {siteData.totalCount.toLocaleString()} 部作品
                        </span>
                      )}
                      {siteData && (siteData.page || 1) > 1 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10px] font-medium text-emerald-700 font-mono-num">
                          已记忆第 {siteData.page} 页
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Quick Saved Site Pills inside Browser */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {savedSites.map((s) => {
                    const isActive = activeSiteId === s.id;
                    return (
                      <button
                        key={`modal-site-${s.id}`}
                        type="button"
                        onClick={() => handleOpenSavedSite(s)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                          isActive
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-violet-300 hover:text-violet-700'
                        }`}
                      >
                        {s.name}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setAddSiteModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-zinc-300 bg-white hover:border-violet-400 text-[11px] text-zinc-600 hover:text-violet-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>添加</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      persistSiteMemory();
                      setSiteBrowserOpen(false);
                    }}
                    className="ml-1 p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/60"
                    title="关闭站内浏览（会自动记忆当前页码位置）"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Navigation & Search Controls */}
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={siteHistory.length === 0 || siteLoading}
                  onClick={() => {
                    const prev = siteHistory[siteHistory.length - 1];
                    if (!prev) return;
                    setSiteHistory((h) => h.slice(0, -1));
                    setSiteKeywordInput(prev.keyword);
                    setSiteAppliedKeyword(prev.keyword);
                    setSiteOrder(prev.order);
                    setSiteSubtitleOnly(prev.subtitleOnly);
                    setSiteFilterCircle(prev.filterCircle);
                    setSiteFilterVas(prev.filterVas);
                    setSiteFilterTags(prev.filterTags);
                    void fetchSiteBrowse({
                      url: prev.url,
                      page: prev.page,
                      keyword: prev.keyword,
                      order: prev.order,
                      subtitleOnly: prev.subtitleOnly,
                      filterCircle: prev.filterCircle,
                      filterVas: prev.filterVas,
                      filterTags: prev.filterTags,
                      pushHistory: false,
                    });
                  }}
                  className="p-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 disabled:opacity-40"
                  title="返回上一页浏览记录"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  disabled={siteLoading || !siteAddressInput.trim()}
                  onClick={() =>
                    void fetchSiteBrowse({
                      url: siteAddressInput,
                      page: siteData?.page || 1,
                      pushHistory: false,
                      preserveScrollTop: siteListBodyRef.current?.scrollTop ?? 0,
                    })
                  }
                  className="p-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 disabled:opacity-40"
                  title="刷新当前页面"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${siteLoading ? 'animate-spin text-violet-600' : ''}`} />
                </button>

                {/* Editable URL Bar */}
                <div className="relative flex-1 min-w-[180px] flex items-center gap-1">
                  <div className="relative flex-1">
                    <Globe className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={siteAddressInput}
                      onChange={(e) => setSiteAddressInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void fetchSiteBrowse({
                            url: siteAddressInput,
                            page: 1,
                            pushHistory: true,
                          });
                        }
                      }}
                      placeholder="输入网址直接跳转…"
                      className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs text-zinc-700 focus:outline-none focus:border-violet-400"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void fetchSiteBrowse({
                        url: siteAddressInput,
                        page: 1,
                        pushHistory: true,
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-700 shrink-0"
                  >
                    访问
                  </button>
                </div>

                {/* Keyword Search inside Site */}
                <div className="flex items-center gap-1">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={siteKeywordInput}
                      onChange={(e) => setSiteKeywordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const kw = siteKeywordInput.trim();
                          setSiteAppliedKeyword(kw);
                          void fetchSiteBrowse({
                            url: siteData?.siteUrl || siteAddressInput,
                            page: 1,
                            keyword: kw,
                            pushHistory: true,
                          });
                        }
                      }}
                      placeholder="关键词 / RJ号…"
                      className="pl-7 pr-6 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs w-40 sm:w-44 focus:outline-none focus:border-violet-400"
                    />
                    {siteKeywordInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setSiteKeywordInput('');
                          if (siteAppliedKeyword) {
                            setSiteAppliedKeyword('');
                            void fetchSiteBrowse({
                              url: siteData?.siteUrl || siteAddressInput,
                              page: 1,
                              keyword: '',
                              pushHistory: false,
                            });
                          }
                        }}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const kw = siteKeywordInput.trim();
                      setSiteAppliedKeyword(kw);
                      void fetchSiteBrowse({
                        url: siteData?.siteUrl || siteAddressInput,
                        page: 1,
                        keyword: kw,
                        pushHistory: true,
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-violet-700 text-white text-xs font-medium transition-colors shrink-0"
                  >
                    搜索
                  </button>
                </div>

                {/* Kikoeru Order & Subtitle Filter */}
                {siteData?.engine === 'kikoeru' && (
                  <>
                    <select
                      value={siteOrder}
                      onChange={(e) => {
                        const nextOrder = e.target.value;
                        setSiteOrder(nextOrder);
                        void fetchSiteBrowse({
                          url: siteData?.siteUrl || siteAddressInput,
                          page: 1,
                          order: nextOrder,
                          pushHistory: false,
                        });
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs text-zinc-700 focus:outline-none"
                    >
                      <option value="release">最新发布 ↓</option>
                      <option value="dl_count">热门下载 ↓</option>
                      <option value="rate_average_2dec">评分最高 ↓</option>
                      <option value="create_date">站内收录 ↓</option>
                      <option value="review_count">评论最多 ↓</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => {
                        const nextSub = !siteSubtitleOnly;
                        setSiteSubtitleOnly(nextSub);
                        void fetchSiteBrowse({
                          url: siteData?.siteUrl || siteAddressInput,
                          page: 1,
                          subtitleOnly: nextSub,
                          pushHistory: false,
                        });
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                        siteSubtitleOnly
                          ? 'bg-sky-600 border-sky-600 text-white'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:border-sky-300'
                      }`}
                    >
                      <Subtitles className="w-3.5 h-3.5" />
                      <span>带字幕</span>
                    </button>
                  </>
                )}

                {safeHref(siteAddressInput) && (
                  <button
                    type="button"
                    onClick={() =>
                      openExternalOrLocalLink(siteAddressInput, localOpenMode, openerCfg, onToast)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs text-zinc-600 shrink-0"
                    title="在系统浏览器中打开当前网址"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">外部打开</span>
                  </button>
                )}
              </div>

              {/* Site Facet Filters: Circle, Voice Actor & Tag */}
              <div className="flex items-center gap-1.5 flex-wrap text-xs">
                {/* Circle Dropdown */}
                <div className="relative" ref={siteCircleMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setSiteCircleMenuOpen((v) => !v);
                      setSiteVaMenuOpen(false);
                      setSiteTagMenuOpen(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors ${
                      siteFilterCircle
                        ? 'bg-amber-50 border-amber-300 text-amber-800 font-medium'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 text-amber-600" />
                    <span className="max-w-[120px] truncate">
                      {siteFilterCircle ? `社团: ${siteFilterCircle}` : '社团筛选'}
                    </span>
                    <ChevronDown className="w-3 h-3 opacity-60" />
                  </button>
                  {siteCircleMenuOpen && (
                    <div className="absolute left-0 top-full mt-1.5 z-40 w-64 bg-white border border-zinc-200 rounded-xl shadow-xl p-2 space-y-1.5">
                      <div className="relative">
                        <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={siteCircleSearch}
                          onChange={(e) => setSiteCircleSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && siteCircleSearch.trim()) {
                              applySiteFacetFilters({ filterCircle: siteCircleSearch.trim() });
                              setSiteCircleMenuOpen(false);
                            }
                          }}
                          placeholder="搜索社团名（回车直接筛选）…"
                          className="w-full pl-6 pr-2 py-1 text-[11px] bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-amber-400"
                        />
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-0.5">
                        {siteCircleSearch.trim() &&
                          !siteFacetOptions.circles.some(
                            (c) => c.label.toLowerCase() === siteCircleSearch.trim().toLowerCase()
                          ) && (
                            <button
                              type="button"
                              onClick={() => {
                                applySiteFacetFilters({ filterCircle: siteCircleSearch.trim() });
                                setSiteCircleMenuOpen(false);
                              }}
                              className="w-full text-left px-2 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-[11px] text-amber-800 font-medium"
                            >
                              按社团「{siteCircleSearch.trim()}」筛选
                            </button>
                          )}
                        {siteFacetOptions.circles
                          .filter(
                            (c) =>
                              !siteCircleSearch.trim() ||
                              c.label.toLowerCase().includes(siteCircleSearch.trim().toLowerCase())
                          )
                          .slice(0, 120)
                          .map((c) => {
                            const selected = siteFilterCircle === c.label;
                            return (
                              <button
                                key={c.label}
                                type="button"
                                onClick={() => {
                                  applySiteFacetFilters({ filterCircle: selected ? '' : c.label });
                                  setSiteCircleMenuOpen(false);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-[11px] text-left transition-colors ${
                                  selected
                                    ? 'bg-amber-600 text-white font-medium'
                                    : 'hover:bg-zinc-100 text-zinc-700'
                                }`}
                              >
                                <span className="truncate">{c.label}</span>
                                {c.count > 0 && (
                                  <span className={`font-mono-num text-[10px] ${selected ? 'text-amber-100' : 'text-zinc-400'}`}>
                                    {c.count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Voice Actor Multi-Select Dropdown */}
                <div className="relative" ref={siteVaMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setSiteVaMenuOpen((v) => !v);
                      setSiteCircleMenuOpen(false);
                      setSiteTagMenuOpen(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors ${
                      siteFilterVas.length > 0
                        ? 'bg-violet-50 border-violet-300 text-violet-800 font-medium'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5 text-violet-600" />
                    <span>
                      {siteFilterVas.length > 0 ? `声优 (${siteFilterVas.length})` : '声优筛选'}
                    </span>
                    <ChevronDown className="w-3 h-3 opacity-60" />
                  </button>
                  {siteVaMenuOpen && (
                    <div className="absolute left-0 top-full mt-1.5 z-40 w-64 bg-white border border-zinc-200 rounded-xl shadow-xl p-2 space-y-1.5">
                      <div className="relative">
                        <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={siteVaSearch}
                          onChange={(e) => setSiteVaSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && siteVaSearch.trim()) {
                              const val = siteVaSearch.trim();
                              if (!siteFilterVas.includes(val)) {
                                applySiteFacetFilters({ filterVas: [...siteFilterVas, val] });
                              }
                              setSiteVaSearch('');
                            }
                          }}
                          placeholder="搜索声优名（回车直接添加）…"
                          className="w-full pl-6 pr-2 py-1 text-[11px] bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-violet-400"
                        />
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-0.5">
                        {siteVaSearch.trim() &&
                          !siteFacetOptions.vas.some(
                            (v) => v.label.toLowerCase() === siteVaSearch.trim().toLowerCase()
                          ) && (
                            <button
                              type="button"
                              onClick={() => {
                                const val = siteVaSearch.trim();
                                if (!siteFilterVas.includes(val)) {
                                  applySiteFacetFilters({ filterVas: [...siteFilterVas, val] });
                                }
                                setSiteVaSearch('');
                              }}
                              className="w-full text-left px-2 py-1.5 rounded-lg bg-violet-50 hover:bg-violet-100 text-[11px] text-violet-800 font-medium"
                            >
                              按声优「{siteVaSearch.trim()}」筛选
                            </button>
                          )}
                        {siteFacetOptions.vas
                          .filter(
                            (v) =>
                              !siteVaSearch.trim() ||
                              v.label.toLowerCase().includes(siteVaSearch.trim().toLowerCase())
                          )
                          .slice(0, 120)
                          .map((v) => {
                            const selected = siteFilterVas.includes(v.label);
                            return (
                              <button
                                key={v.label}
                                type="button"
                                onClick={() => {
                                  const nextVas = selected
                                    ? siteFilterVas.filter((x) => x !== v.label)
                                    : [...siteFilterVas, v.label];
                                  applySiteFacetFilters({ filterVas: nextVas });
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-[11px] text-left transition-colors ${
                                  selected
                                    ? 'bg-violet-600 text-white font-medium'
                                    : 'hover:bg-zinc-100 text-zinc-700'
                                }`}
                              >
                                <span className="truncate flex items-center gap-1">
                                  {selected && <Check className="w-3 h-3 shrink-0" />}
                                  <span className="truncate">{v.label}</span>
                                </span>
                                {v.count > 0 && (
                                  <span className={`font-mono-num text-[10px] ${selected ? 'text-violet-100' : 'text-zinc-400'}`}>
                                    {v.count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Tag Multi-Select Dropdown */}
                <div className="relative" ref={siteTagMenuRef}>
                  <button
                    type="button"
                    onClick={() => {
                      setSiteTagMenuOpen((v) => !v);
                      setSiteCircleMenuOpen(false);
                      setSiteVaMenuOpen(false);
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors ${
                      siteFilterTags.length > 0
                        ? 'bg-sky-50 border-sky-300 text-sky-800 font-medium'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5 text-sky-600" />
                    <span>
                      {siteFilterTags.length > 0 ? `标签 (${siteFilterTags.length})` : '标签筛选'}
                    </span>
                    <ChevronDown className="w-3 h-3 opacity-60" />
                  </button>
                  {siteTagMenuOpen && (
                    <div className="absolute left-0 top-full mt-1.5 z-40 w-64 bg-white border border-zinc-200 rounded-xl shadow-xl p-2 space-y-1.5">
                      <div className="relative">
                        <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={siteTagSearch}
                          onChange={(e) => setSiteTagSearch(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && siteTagSearch.trim()) {
                              const val = siteTagSearch.trim();
                              if (!siteFilterTags.includes(val)) {
                                applySiteFacetFilters({ filterTags: [...siteFilterTags, val] });
                              }
                              setSiteTagSearch('');
                            }
                          }}
                          placeholder="搜索标签名（回车直接添加）…"
                          className="w-full pl-6 pr-2 py-1 text-[11px] bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-sky-400"
                        />
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-0.5">
                        {siteTagSearch.trim() &&
                          !siteFacetOptions.tags.some(
                            (t) =>
                              t.label.toLowerCase() === siteTagSearch.trim().toLowerCase() ||
                              t.query.toLowerCase() === siteTagSearch.trim().toLowerCase()
                          ) && (
                            <button
                              type="button"
                              onClick={() => {
                                const val = siteTagSearch.trim();
                                if (!siteFilterTags.includes(val)) {
                                  applySiteFacetFilters({ filterTags: [...siteFilterTags, val] });
                                }
                                setSiteTagSearch('');
                              }}
                              className="w-full text-left px-2 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-[11px] text-sky-800 font-medium"
                            >
                              按标签「{siteTagSearch.trim()}」筛选
                            </button>
                          )}
                        {siteFacetOptions.tags
                          .filter((t) => {
                            const q = siteTagSearch.trim().toLowerCase();
                            return !q || t.label.toLowerCase().includes(q) || t.query.toLowerCase().includes(q);
                          })
                          .slice(0, 150)
                          .map((t) => {
                            const selected = siteFilterTags.includes(t.label);
                            return (
                              <button
                                key={`${t.label}-${t.query}`}
                                type="button"
                                onClick={() => {
                                  const nextTags = selected
                                    ? siteFilterTags.filter((x) => x !== t.label)
                                    : [...siteFilterTags, t.label];
                                  applySiteFacetFilters({ filterTags: nextTags });
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg text-[11px] text-left transition-colors ${
                                  selected
                                    ? 'bg-sky-600 text-white font-medium'
                                    : 'hover:bg-zinc-100 text-zinc-700'
                                }`}
                              >
                                <span className="truncate flex items-center gap-1">
                                  {selected && <Check className="w-3 h-3 shrink-0" />}
                                  <span className="truncate">{t.label}</span>
                                </span>
                                {t.count > 0 && (
                                  <span className={`font-mono-num text-[10px] ${selected ? 'text-sky-100' : 'text-zinc-400'}`}>
                                    {t.count}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Selected Facet Chips */}
                {siteFilterCircle && (
                  <button
                    type="button"
                    onClick={() => applySiteFacetFilters({ filterCircle: '' })}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-medium hover:bg-amber-200"
                    title="点击移除该社团筛选"
                  >
                    <Users className="w-2.5 h-2.5" />
                    <span>{siteFilterCircle}</span>
                    <X className="w-3 h-3" />
                  </button>
                )}

                {siteFilterVas.map((va) => (
                  <button
                    key={`chip-va-${va}`}
                    type="button"
                    onClick={() =>
                      applySiteFacetFilters({
                        filterVas: siteFilterVas.filter((x) => x !== va),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 text-[11px] font-medium hover:bg-violet-200"
                    title="点击移除该声优筛选"
                  >
                    <Mic className="w-2.5 h-2.5" />
                    <span>{va}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}

                {siteFilterTags.map((tg) => (
                  <button
                    key={`chip-tag-${tg}`}
                    type="button"
                    onClick={() =>
                      applySiteFacetFilters({
                        filterTags: siteFilterTags.filter((x) => x !== tg),
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-100 text-sky-800 text-[11px] font-medium hover:bg-sky-200"
                    title="点击移除该标签筛选"
                  >
                    <Tag className="w-2.5 h-2.5" />
                    <span>{tg}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))}

                {(siteFilterCircle || siteFilterVas.length > 0 || siteFilterTags.length > 0) && (
                  <button
                    type="button"
                    onClick={() =>
                      applySiteFacetFilters({
                        filterCircle: '',
                        filterVas: [],
                        filterTags: [],
                      })
                    }
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>清空筛选</span>
                  </button>
                )}
              </div>

              {/* Extracted HTML Site Nav Links */}
              {siteData?.navLinks && siteData.navLinks.length > 0 && (
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
                  <span className="text-zinc-400 shrink-0">站内板块:</span>
                  {siteData.navLinks.map((lnk) => (
                    <button
                      key={lnk.url}
                      type="button"
                      onClick={() => {
                        setSiteKeywordInput('');
                        setSiteAppliedKeyword('');
                        void fetchSiteBrowse({
                          url: lnk.url,
                          page: 1,
                          keyword: '',
                          pushHistory: true,
                        });
                      }}
                      className="px-2 py-0.5 rounded-md border border-zinc-200 bg-white hover:border-violet-300 hover:text-violet-700 text-zinc-600 whitespace-nowrap transition-colors"
                    >
                      {lnk.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Body: either Nested Work Detail View or Works Grid */}
            <div
              ref={siteListBodyRef}
              onScroll={() => {
                if (siteWorkDetail) return;
                if (scrollSaveTimerRef.current) {
                  window.clearTimeout(scrollSaveTimerRef.current);
                }
                scrollSaveTimerRef.current = window.setTimeout(() => {
                  persistSiteMemory();
                }, 220);
              }}
              className="flex-1 overflow-y-auto p-4 sm:p-5 bg-zinc-50/40 relative"
            >
              {siteWorkDetail ? (
                (() => {
                  const detailW = siteWorkDetail.work;
                  const pv = siteWorkDetail.preview;
                  const mergedTitle = pv?.title || detailW.title;
                  const mergedRj = pv?.rjCode || detailW.rjCode;
                  const mergedCircle = pv?.circle || detailW.circle;
                  const mergedVas =
                    pv?.voiceActors && pv.voiceActors.length > 0
                      ? pv.voiceActors
                      : detailW.voiceActors || [];
                  const mergedTags =
                    pv?.tags && pv.tags.length > 0 ? pv.tags : detailW.tags || [];
                  const mergedDesc = pv?.description || detailW.description;
                  const mergedCover = pv?.coverUrl || detailW.coverUrl;
                  const mergedUrl = pv?.url || detailW.url;
                  const playableWork = buildPreviewPlayableItem(detailW, pv);
                  const existing = findExistingWorkInLibrary(detailW);
                  const workKey = mergedRj || mergedUrl || detailW.id;
                  const isCollecting = collectingWorkKeys.has(workKey);
                  const audioTracks = playableWork.tracks.filter((t) => t.kind === 'audio');
                  const subTracks = playableWork.tracks.filter((t) => t.kind === 'subtitle');

                  return (
                    <div className="max-w-4xl mx-auto space-y-4">
                      {/* Detail Back Bar */}
                      <div className="flex items-center justify-between gap-2 flex-wrap bg-white border border-zinc-200 rounded-xl px-4 py-2.5 shadow-xs">
                        <button
                          type="button"
                          onClick={closeSiteWorkDetail}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs font-medium text-zinc-800 transition-colors"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>返回作品列表</span>
                        </button>

                        <div className="flex items-center gap-2 flex-wrap">
                          {existing ? (
                            <button
                              type="button"
                              onClick={() => {
                                persistSiteMemory();
                                setSiteBrowserOpen(false);
                                setDetailWorkId(existing.id);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-medium text-xs"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>已收录 · 打开本地详情</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={isCollecting}
                              onClick={() => void handleQuickCollectSiteWork(detailW)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-violet-700 text-white font-medium text-xs transition-colors disabled:opacity-60"
                            >
                              {isCollecting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <BookmarkPlus className="w-3.5 h-3.5 text-violet-300" />
                              )}
                              <span>{isCollecting ? '收录中…' : '一键收录到 ASMR 库'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleFillDraftFromSiteWork(detailW)}
                            className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-xs text-zinc-700"
                          >
                            填充表单微调
                          </button>

                          {mergedUrl && safeHref(mergedUrl) && (
                            <button
                              type="button"
                              onClick={() =>
                                openExternalOrLocalLink(mergedUrl, localOpenMode, openerCfg, onToast)
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-xs text-zinc-600"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>原网页</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Cover + Meta Card */}
                      <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-xs grid grid-cols-1 md:grid-cols-[260px_1fr] gap-5">
                        <div className="aspect-[4/3] md:aspect-[3/4] rounded-xl overflow-hidden bg-zinc-100 border border-zinc-200">
                          <AsmrCoverThumb
                            coverUrl={mergedCover}
                            pageUrl={mergedUrl}
                            title={mergedTitle}
                            fit="cover"
                          />
                        </div>

                        <div className="space-y-3 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap text-[11px]">
                            {mergedRj && (
                              <span className="px-2 py-0.5 rounded bg-zinc-900 text-white font-mono-num font-medium">
                                {mergedRj}
                              </span>
                            )}
                            {detailW.hasSubtitle && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-700 font-medium">
                                <Subtitles className="w-3 h-3" />
                                <span>带字幕</span>
                              </span>
                            )}
                            {typeof detailW.durationSec === 'number' && detailW.durationSec > 0 && (
                              <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono-num">
                                时长 {formatDurationSec(detailW.durationSec)}
                              </span>
                            )}
                            {typeof detailW.rating === 'number' && detailW.rating > 0 && (
                              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-mono-num">
                                <Star className="w-3 h-3 fill-amber-400 text-amber-500" />
                                <span>{detailW.rating.toFixed(2)}</span>
                              </span>
                            )}
                          </div>

                          <h4 className="font-editorial font-bold text-base sm:text-lg text-zinc-900 leading-snug">
                            {mergedTitle}
                          </h4>

                          {mergedCircle && (
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                              <span className="text-zinc-400">社团:</span>
                              <button
                                type="button"
                                onClick={() => applySiteFacetFilters({ filterCircle: mergedCircle })}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 font-medium transition-colors"
                                title={`点击按社团「${mergedCircle}」筛选作品`}
                              >
                                <Users className="w-3 h-3" />
                                <span>{mergedCircle}</span>
                              </button>
                            </div>
                          )}

                          {mergedVas.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                              <span className="text-zinc-400">声优:</span>
                              {mergedVas.map((va) => (
                                <button
                                  key={`detail-va-${va}`}
                                  type="button"
                                  onClick={() => {
                                    const nextVas = siteFilterVas.includes(va)
                                      ? siteFilterVas
                                      : [...siteFilterVas, va];
                                    applySiteFacetFilters({ filterVas: nextVas });
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 hover:bg-violet-100 border border-violet-200 text-violet-700 font-medium transition-colors"
                                  title={`点击按声优「${va}」筛选作品`}
                                >
                                  <Mic className="w-3 h-3" />
                                  <span>{va}</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {mergedTags.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                              <span className="text-zinc-400 text-xs">标签:</span>
                              {mergedTags.map((tg) => (
                                <button
                                  key={`detail-tag-${tg}`}
                                  type="button"
                                  onClick={() => {
                                    const nextTags = siteFilterTags.includes(tg)
                                      ? siteFilterTags
                                      : [...siteFilterTags, tg];
                                    applySiteFacetFilters({ filterTags: nextTags });
                                  }}
                                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-zinc-100 hover:bg-sky-100 text-zinc-700 hover:text-sky-800 transition-colors"
                                  title={`点击按标签「${tg}」筛选作品`}
                                >
                                  <Tag className="w-2.5 h-2.5 opacity-60" />
                                  <span>{tg}</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {mergedDesc && (
                            <p className="text-xs text-zinc-600 leading-relaxed whitespace-pre-wrap pt-1 border-t border-zinc-100 max-h-40 overflow-y-auto">
                              {mergedDesc}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Tracks & Subtitles Preview Section */}
                      <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800">
                            <FileAudio className="w-4 h-4 text-violet-600" />
                            <span>
                              作品音轨与字幕清单
                              {!siteWorkDetail.loading &&
                                ` (${audioTracks.length} 音轨${
                                  subTracks.length > 0 ? ` · ${subTracks.length} 字幕` : ''
                                })`}
                            </span>
                          </div>
                          {audioTracks.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (activeWorkId === playableWork.id) onTogglePlay();
                                else onPlayTrack(playableWork, audioTracks[0]);
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-violet-600 hover:bg-violet-700 text-white text-xs font-medium"
                            >
                              {activeWorkId === playableWork.id && isPlaying ? (
                                <Pause className="w-3.5 h-3.5" />
                              ) : (
                                <Play className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {activeWorkId === playableWork.id && isPlaying
                                  ? '暂停试听'
                                  : '从头试听'}
                              </span>
                            </button>
                          )}
                        </div>

                        {siteWorkDetail.loading ? (
                          <div className="py-8 flex items-center justify-center gap-2 text-xs text-zinc-500">
                            <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
                            <span>正在解析音轨目录与作品详情…</span>
                          </div>
                        ) : siteWorkDetail.error ? (
                          <div className="py-4 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-4">
                            {siteWorkDetail.error}
                          </div>
                        ) : playableWork.tracks.length === 0 ? (
                          <div className="py-6 text-center text-xs text-zinc-400">
                            暂未提取到直连音轨文件，可点击上方「原网页」前往原站查看
                          </div>
                        ) : (
                          <div className="divide-y divide-zinc-100 border border-zinc-100 rounded-xl overflow-hidden max-h-[340px] overflow-y-auto">
                            {playableWork.tracks.map((trk) => {
                              const isAudio = trk.kind === 'audio';
                              const isSub = trk.kind === 'subtitle';
                              const isThisCurrent =
                                activeWorkId === playableWork.id && activeTrackId === trk.id;
                              const isThisPlaying = isThisCurrent && isPlaying;
                              return (
                                <div
                                  key={trk.id}
                                  className={`px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                                    isThisCurrent ? 'bg-violet-50/70' : 'hover:bg-zinc-50'
                                  }`}
                                >
                                  <div className="min-w-0 flex items-center gap-2">
                                    {isAudio ? (
                                      <FileAudio className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                                    ) : isSub ? (
                                      <Subtitles className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                                    ) : (
                                      <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                    )}
                                    <div className="min-w-0">
                                      <div className="truncate font-medium text-zinc-800">
                                        {trk.folder ? `${trk.folder} / ` : ''}
                                        {trk.title}
                                      </div>
                                      <div className="text-[10.5px] text-zinc-400 font-mono-num">
                                        {typeof trk.durationSec === 'number' && trk.durationSec > 0
                                          ? formatDurationSec(trk.durationSec)
                                          : isSub
                                          ? '同步台本/字幕'
                                          : '文件'}
                                        {typeof trk.totalBytes === 'number' && trk.totalBytes > 0
                                          ? ` · ${formatBytes(trk.totalBytes)}`
                                          : ''}
                                      </div>
                                    </div>
                                  </div>

                                  {isAudio && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (isThisCurrent) onTogglePlay();
                                        else onPlayTrack(playableWork, trk);
                                      }}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium shrink-0 transition-colors ${
                                        isThisPlaying
                                          ? 'bg-violet-600 text-white'
                                          : 'bg-zinc-900 hover:bg-violet-700 text-white'
                                      }`}
                                    >
                                      {isThisPlaying ? (
                                        <>
                                          <Pause className="w-3 h-3" />
                                          <span>暂停</span>
                                        </>
                                      ) : (
                                        <>
                                          <Play className="w-3 h-3" />
                                          <span>试听</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
              ) : siteLoading ? (
                <div className="h-full min-h-[280px] flex flex-col items-center justify-center gap-3 text-xs text-zinc-500">
                  <Loader2 className="w-7 h-7 animate-spin text-violet-600" />
                  <span>正在读取站内 ASMR 作品列表…</span>
                </div>
              ) : siteError ? (
                <div className="max-w-lg mx-auto my-12 bg-white border border-amber-200 rounded-2xl p-6 text-center space-y-3 text-xs">
                  <div className="text-amber-800 font-medium">{siteError}</div>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void fetchSiteBrowse({
                          url: siteAddressInput,
                          page: siteData?.page || 1,
                          pushHistory: false,
                        })
                      }
                      className="px-3.5 py-1.5 rounded-lg bg-zinc-900 text-white font-medium"
                    >
                      重试加载
                    </button>
                    {safeHref(siteAddressInput) && (
                      <button
                        type="button"
                        onClick={() =>
                          openExternalOrLocalLink(siteAddressInput, localOpenMode, openerCfg, onToast)
                        }
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>用浏览器打开</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : !siteData || displayedSiteWorks.length === 0 ? (
                <div className="max-w-lg mx-auto my-12 bg-white border border-dashed border-zinc-300 rounded-2xl p-8 text-center space-y-2.5 text-xs">
                  <Compass className="w-8 h-8 text-zinc-300 mx-auto" />
                  <div className="font-semibold text-zinc-800">
                    {siteData && siteData.works.length > 0
                      ? '当前筛选条件下没有匹配的作品'
                      : '当前页面未提取到 ASMR 作品列表'}
                  </div>
                  <p className="text-zinc-500 leading-relaxed">
                    {siteData && siteData.works.length > 0
                      ? '可点击上方「清空筛选」恢复显示，或更换社团、声优、标签关键词。'
                      : '若目标站点需要登录、动态脚本渲染或使用了独立分类页，可点击上方「站内板块」跳转分类页，或用系统浏览器打开后复制作品页链接一键解析。'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                  {displayedSiteWorks.map((work) => {
                    const existing = findExistingWorkInLibrary(work);
                    const workKey = work.rjCode || work.url || work.id;
                    const isCollecting = collectingWorkKeys.has(workKey);

                    return (
                      <article
                        key={`${work.id}-${work.url}`}
                        className={`bg-white border rounded-xl overflow-hidden flex flex-col transition-all hover:shadow-md ${
                          existing ? 'border-emerald-300/90' : 'border-zinc-200/90 hover:border-violet-300'
                        }`}
                      >
                        {/* Cover (Click to open Card Detail) */}
                        <div
                          onClick={() => void handleOpenSiteWorkDetail(work)}
                          className="relative aspect-[4/3] w-full bg-zinc-100 border-b border-zinc-100 overflow-hidden cursor-pointer group/cover"
                          title="点击进入卡片内部查看详情、音轨与试听"
                        >
                          <AsmrCoverThumb
                            coverUrl={work.coverUrl}
                            pageUrl={work.url}
                            title={work.title}
                            fit="cover"
                          />

                          {work.hasSubtitle && (
                            <span className="absolute top-2 left-2 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-sky-600/90 backdrop-blur-xs text-[10px] font-medium text-white">
                              <Subtitles className="w-2.5 h-2.5" />
                              <span>字幕</span>
                            </span>
                          )}

                          {existing && (
                            <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-600/95 text-[10px] font-medium text-white shadow-xs">
                              <Check className="w-2.5 h-2.5" />
                              <span>已收录</span>
                            </span>
                          )}

                          <div className="absolute bottom-1.5 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
                            {work.rjCode ? (
                              <span className="px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-xs font-mono-num text-[10px] font-medium text-white">
                                {work.rjCode}
                              </span>
                            ) : (
                              <span />
                            )}
                            {typeof work.durationSec === 'number' && work.durationSec > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-black/65 backdrop-blur-xs font-mono-num text-[10px] text-white">
                                {formatDurationSec(work.durationSec)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Info & Collect Actions */}
                        <div className="p-3 flex-1 flex flex-col justify-between gap-2 text-xs">
                          <div className="space-y-1.5">
                            <h4
                              onClick={() => void handleOpenSiteWorkDetail(work)}
                              className="font-editorial font-bold text-zinc-900 hover:text-violet-700 text-[12.5px] leading-snug line-clamp-2 cursor-pointer transition-colors"
                              title="点击进入卡片内部查看详情"
                            >
                              {work.title}
                            </h4>

                            {(work.circle || (work.voiceActors && work.voiceActors.length > 0)) && (
                              <div className="flex items-center gap-1 flex-wrap text-[10.5px] text-zinc-500 max-h-[20px] overflow-hidden">
                                {work.circle && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      applySiteFacetFilters({
                                        filterCircle:
                                          siteFilterCircle === work.circle ? '' : work.circle || '',
                                      })
                                    }
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded font-medium truncate max-w-[115px] transition-colors ${
                                      siteFilterCircle === work.circle
                                        ? 'bg-amber-600 text-white'
                                        : 'bg-zinc-100 hover:bg-amber-100 text-zinc-700 hover:text-amber-800'
                                    }`}
                                    title={`点击按社团「${work.circle}」筛选`}
                                  >
                                    <Users className="w-2.5 h-2.5 opacity-60 shrink-0" />
                                    <span className="truncate">{work.circle}</span>
                                  </button>
                                )}
                                {work.voiceActors?.slice(0, 2).map((va) => {
                                  const vaSelected = siteFilterVas.includes(va);
                                  return (
                                    <button
                                      key={va}
                                      type="button"
                                      onClick={() =>
                                        applySiteFacetFilters({
                                          filterVas: vaSelected
                                            ? siteFilterVas.filter((x) => x !== va)
                                            : [...siteFilterVas, va],
                                        })
                                      }
                                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded truncate max-w-[95px] transition-colors ${
                                        vaSelected
                                          ? 'bg-violet-600 text-white'
                                          : 'bg-violet-50 hover:bg-violet-100 text-violet-700'
                                      }`}
                                      title={`点击按声优「${va}」筛选`}
                                    >
                                      <Mic className="w-2.5 h-2.5 opacity-70 shrink-0" />
                                      <span className="truncate">{va}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {work.tags && work.tags.length > 0 && (
                              <div className="flex items-center gap-1 flex-wrap max-h-[20px] overflow-hidden">
                                {work.tags.slice(0, 3).map((tg) => {
                                  const tgSelected = siteFilterTags.includes(tg);
                                  return (
                                    <button
                                      key={tg}
                                      type="button"
                                      onClick={() =>
                                        applySiteFacetFilters({
                                          filterTags: tgSelected
                                            ? siteFilterTags.filter((x) => x !== tg)
                                            : [...siteFilterTags, tg],
                                        })
                                      }
                                      className={`px-1.5 py-0.5 rounded text-[10px] truncate max-w-[85px] transition-colors ${
                                        tgSelected
                                          ? 'bg-sky-600 text-white'
                                          : 'bg-zinc-100 hover:bg-sky-100 text-zinc-500 hover:text-sky-700'
                                      }`}
                                      title={`点击按标签「${tg}」筛选`}
                                    >
                                      {tg}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-1">
                            {existing ? (
                              <button
                                type="button"
                                onClick={() => {
                                  persistSiteMemory();
                                  setSiteBrowserOpen(false);
                                  setDetailWorkId(existing.id);
                                }}
                                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-medium text-[11px] transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>已收录 · 查看</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isCollecting}
                                onClick={() => void handleQuickCollectSiteWork(work)}
                                className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-900 hover:bg-violet-700 text-white font-medium text-[11px] transition-colors disabled:opacity-60"
                              >
                                {isCollecting ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>收录中…</span>
                                  </>
                                ) : (
                                  <>
                                    <BookmarkPlus className="w-3.5 h-3.5 text-violet-300" />
                                    <span>一键收录</span>
                                  </>
                                )}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => void handleOpenSiteWorkDetail(work)}
                              className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-violet-50 hover:border-violet-300 text-zinc-700 hover:text-violet-700 text-[11px]"
                              title="进入卡片内部查看详情、音轨与试听"
                            >
                              <Eye className="w-3 h-3" />
                              <span>详情</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => handleFillDraftFromSiteWork(work)}
                              className="px-2 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-600 text-[11px]"
                              title="填充到表单微调后保存"
                            >
                              编辑
                            </button>

                            {work.url && safeHref(work.url) && (
                              <button
                                type="button"
                                onClick={() =>
                                  openExternalOrLocalLink(work.url, localOpenMode, openerCfg, onToast)
                                }
                                className="p-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-500 hover:text-violet-600"
                                title="在外部浏览器打开此作品"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pagination Footer */}
            {siteData && !siteWorkDetail && (
              <div className="px-4 sm:px-5 py-2.5 border-t border-zinc-200 bg-white flex items-center justify-between gap-2 flex-wrap text-xs">
                <div className="text-zinc-500 font-mono-num flex items-center gap-2 flex-wrap">
                  <span>
                    第 <strong className="text-zinc-900">{siteData.page || 1}</strong> 页
                    {siteData.totalPages ? ` / 共 ${siteData.totalPages} 页` : ''}
                    {displayedSiteWorks.length > 0 ? ` · 本页 ${displayedSiteWorks.length} 部` : ''}
                  </span>
                  {(siteData.page || 1) > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        void fetchSiteBrowse({
                          url: siteData.siteUrl || activeSiteRootUrlRef.current || siteAddressInput,
                          page: 1,
                          pushHistory: true,
                        })
                      }
                      className="px-2 py-0.5 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-600 text-[11px] font-sans"
                    >
                      回到第 1 页
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {siteData.engine === 'kikoeru' && (
                    <div className="hidden sm:flex items-center gap-1 mr-1">
                      <input
                        type="number"
                        min={1}
                        max={siteData.totalPages || 500}
                        value={siteJumpInput}
                        onChange={(e) => setSiteJumpInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const targetP = Math.max(1, Number(siteJumpInput) || 1);
                            setSiteJumpInput('');
                            void fetchSiteBrowse({
                              url: siteData.siteUrl || siteAddressInput,
                              page: targetP,
                              pushHistory: false,
                            });
                          }
                        }}
                        placeholder="页码"
                        className="w-14 px-2 py-1 rounded-lg border border-zinc-200 text-[11px] text-center font-mono-num focus:outline-none focus:border-violet-400"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const targetP = Math.max(1, Number(siteJumpInput) || 1);
                          setSiteJumpInput('');
                          void fetchSiteBrowse({
                            url: siteData.siteUrl || siteAddressInput,
                            page: targetP,
                            pushHistory: false,
                          });
                        }}
                        className="px-2 py-1 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] text-zinc-700"
                      >
                        跳转
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      siteLoading ||
                      (!siteData.prevPageUrl && (siteData.page || 1) <= 1)
                    }
                    onClick={() => {
                      const prevPage = Math.max(1, (siteData.page || 1) - 1);
                      const nextUrl = siteData.prevPageUrl || siteData.siteUrl || siteAddressInput;
                      void fetchSiteBrowse({
                        url: nextUrl,
                        page: prevPage,
                        pushHistory: false,
                      });
                    }}
                    className="px-3 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 disabled:opacity-40"
                  >
                    上一页
                  </button>
                  <button
                    type="button"
                    disabled={
                      siteLoading ||
                      (!siteData.hasNextPage && !siteData.nextPageUrl)
                    }
                    onClick={() => {
                      const nextPage = (siteData.page || 1) + 1;
                      const nextUrl = siteData.nextPageUrl || siteData.siteUrl || siteAddressInput;
                      void fetchSiteBrowse({
                        url: nextUrl,
                        page: nextPage,
                        pushHistory: false,
                      });
                    }}
                    className="px-3 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 disabled:opacity-40"
                  >
                    下一页
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
