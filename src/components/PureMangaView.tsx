import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookImage,
  BookmarkPlus,
  Check,
  ChevronDown,
  ClipboardPaste,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  MoveVertical,
  Package,
  Pencil,
  Plus,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trash2,
  Upload,
  User,
  X,
} from 'lucide-react';
import JSZip from 'jszip';
import type { LinkItem, OpenerConfig, PureMangaItem, PureMangaStatus } from '../types';
import {
  cacheRemoteCoverLocally,
  deleteLocalCover,
  fetchRemoteImageObjectUrl,
  getAllLocalCoverIds,
  getCachedLocalCoverUrl,
  invalidateLocalCoverCache,
  loadLocalCoverUrl,
  migrateExistingCoversToWebp,
  saveLocalCoverFromDataUrl,
} from '../utils/coverStorage';
import {
  downloadBlobFile,
  getTauriInvoke,
  isLocalPath,
  openExternalOrLocalLink,
  openLocalWithAction,
  openTauriMangaCleanWindow,
  safeHref,
  subscribeMangaCleanWindowCollect,
  type MangaCleanWindowCollectPayload,
} from '../utils/links';
import { ConfirmDialog } from './WipeConfirmModal';

interface PureMangaViewProps {
  items: PureMangaItem[];
  globalSearchQuery?: string;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onAddItem: (item: PureMangaItem) => void;
  onUpdateItem: (item: PureMangaItem) => void;
  onBatchUpdateItems?: (updater: (prev: PureMangaItem[]) => PureMangaItem[], recordUndo?: boolean) => void;
  onDeleteItem: (id: string) => void;
  onToast: (msg: string) => void;
}

interface PreviewApiResponse {
  ok: boolean;
  url?: string;
  title?: string;
  author?: string;
  imageUrl?: string;
  proxiedImageUrl?: string;
  description?: string;
  siteName?: string;
  error?: string;
}

interface MangaSiteBookmark {
  id: string;
  name: string;
  url: string;
  createdAt: number;
}

interface MangaSiteWorkPreview {
  id: string;
  url: string;
  title: string;
  author?: string;
  coverUrl: string;
  description?: string;
  siteName?: string;
  tags?: string[];
  statusLabel?: string;
  totalCount?: number;
  unit?: string;
}

interface MangaSiteNavLink {
  label: string;
  url: string;
}

interface MangaSiteBrowseResponse {
  ok: boolean;
  siteUrl: string;
  currentUrl: string;
  siteName: string;
  engine: 'mangadex' | 'html';
  supportsSearch: boolean;
  page: number;
  totalPages?: number;
  totalCount?: number;
  hasNextPage: boolean;
  nextPageUrl?: string;
  prevPageUrl?: string;
  works: MangaSiteWorkPreview[];
  navLinks: MangaSiteNavLink[];
  error?: string;
}

interface MangaDownloadChapterItem {
  id: string;
  title: string;
  label: string;
  url: string;
  lang?: string;
  pagesCount?: number;
}

interface MangaDownloadInspectResult {
  ok: boolean;
  url: string;
  title: string;
  engine: string;
  chapters: MangaDownloadChapterItem[];
  images: string[];
  nextPageUrl?: string | null;
  error: string;
}

interface MangaDownloadProgress {
  current: number;
  total: number;
  saved: number;
  failed: number;
  phase?: string;
}

interface MangaDownloadSaveResult {
  filePath: string;
  bytes: number;
  savedCount: number;
  failedCount: number;
}

interface DetectedBrowserExtension {
  id: string;
  name: string;
  version: string;
  manifestVersion: number;
  compatible: boolean;
  compatNote: string;
  sourceBrowser: string;
  sourcePath: string;
  enabled: boolean;
}

interface MangaCleanExtensionsOverview {
  autoSyncBrowserExts: boolean;
  adblockEnabled: boolean;
  disabledIds: string[];
  forceEnabledIds: string[];
  extraDirs: string[];
  stageDir: string;
  extLoadWarning?: string | null;
  extensions: DetectedBrowserExtension[];
}

interface SyncedCookieDomainSummary {
  domain: string;
  count: number;
  updatedAt: number;
}

interface MangaCleanPackPayload {
  url?: string;
  title?: string;
  urls?: string[];
}

const STATUS_OPTIONS: PureMangaStatus[] = ['想看', '追更中', '养肥中', '已看完', '搁置'];
const UNIT_OPTIONS = ['话', '卷', '本', '页'];

const MANGA_SITES_STORAGE_KEY = 'anime_tracker_manga_sites_v1';
const DEFAULT_MANGA_SITES: MangaSiteBookmark[] = [
  { id: 'msite-mangadex', name: 'MangaDex', url: 'https://mangadex.org', createdAt: 1 },
  { id: 'msite-ehentai', name: 'E-Hentai', url: 'https://e-hentai.org', createdAt: 2 },
];

const QUICK_MANGA_SITE_PRESETS: Array<{ name: string; url: string }> = [
  { name: 'MangaDex', url: 'https://mangadex.org' },
  { name: 'E-Hentai', url: 'https://e-hentai.org' },
  { name: 'nhentai', url: 'https://nhentai.net' },
  { name: '绅士漫画 (Wnacg)', url: 'https://www.wnacg.com' },
];

function loadSavedMangaSites(): MangaSiteBookmark[] {
  try {
    const raw = localStorage.getItem(MANGA_SITES_STORAGE_KEY);
    if (!raw) return DEFAULT_MANGA_SITES;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_MANGA_SITES;
    return parsed
      .filter((s) => s && typeof s.url === 'string' && s.url.trim())
      .map((s, idx) => ({
        id: String(s.id || `msite-${idx}-${Date.now()}`),
        name: String(s.name || s.url).trim(),
        url: String(s.url).trim(),
        createdAt: typeof s.createdAt === 'number' ? s.createdAt : idx + 1,
      }));
  } catch {
    return DEFAULT_MANGA_SITES;
  }
}

function normalizeMangaSiteCompareKey(rawUrl: string): string {
  return String(rawUrl || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '')
    .toLowerCase();
}

const MANGA_CARD_HEIGHT_KEY = 'anime_tracker_manga_card_height_v1';
const DEFAULT_MANGA_CARD_HEIGHT = 420;
const MIN_MANGA_CARD_HEIGHT = 280;
const MAX_MANGA_CARD_HEIGHT = 780;

const STATUS_BADGE: Record<PureMangaStatus, { dot: string; badge: string }> = {
  想看: { dot: 'bg-sky-500', badge: 'bg-sky-50/95 text-sky-800 border-sky-200' },
  追更中: { dot: 'bg-rose-500', badge: 'bg-rose-50/95 text-rose-700 border-rose-200' },
  养肥中: { dot: 'bg-amber-500', badge: 'bg-amber-50/95 text-amber-800 border-amber-200' },
  已看完: { dot: 'bg-emerald-500', badge: 'bg-emerald-50/95 text-emerald-800 border-emerald-200' },
  搁置: { dot: 'bg-zinc-400', badge: 'bg-zinc-100/95 text-zinc-600 border-zinc-200' },
};

function clampCardHeight(val: number): number {
  if (!Number.isFinite(val)) return DEFAULT_MANGA_CARD_HEIGHT;
  return Math.max(MIN_MANGA_CARD_HEIGHT, Math.min(MAX_MANGA_CARD_HEIGHT, Math.round(val)));
}

function loadSavedCardHeight(): number {
  try {
    const raw = localStorage.getItem(MANGA_CARD_HEIGHT_KEY);
    if (!raw) return DEFAULT_MANGA_CARD_HEIGHT;
    return clampCardHeight(Number(raw));
  } catch {
    return DEFAULT_MANGA_CARD_HEIGHT;
  }
}

function normalizeCoverUrlInput(src?: string): string {
  const s = String(src || '').trim();
  if (!s) return '';
  if (
    /^data:image\//i.test(s) ||
    /^https?:\/\//i.test(s) ||
    s.startsWith('/api/image-proxy?') ||
    s.startsWith('/api/manga-covers/') ||
    s.startsWith('/assets/')
  ) {
    return s;
  }
  if (s.startsWith('//')) {
    return `https:${s}`;
  }
  if (
    !/^[a-zA-Z]:[\\/]/.test(s) &&
    !s.startsWith('/') &&
    !s.includes(' ') &&
    /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:[/:?#]|$)/.test(s)
  ) {
    return `https://${s}`;
  }
  return s;
}

function isSafeImageSrc(src?: string): boolean {
  const s = normalizeCoverUrlInput(src);
  if (!s) return false;
  if (/^https?:\/\//i.test(s)) return true;
  if (s.startsWith('/api/image-proxy?') || s.startsWith('/api/manga-covers/') || s.startsWith('/assets/')) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[a-zA-Z0-9+/=]+$/i.test(s)) return true;
  return false;
}

function isDataImageUrl(src?: string): boolean {
  return /^data:image\//i.test(String(src || '').trim());
}

function getDataImageKb(src?: string): number {
  const s = String(src || '').trim();
  if (!isDataImageUrl(s)) return 0;
  return Math.max(1, Math.round(s.length / 1024));
}

function compressImageFileToDataUrl(file: File, maxDim = 640, quality = 0.64): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('read failed'));
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('empty result'));
        return;
      }
      if (file.type === 'image/gif') {
        resolve(rawUrl);
        return;
      }
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve(rawUrl);
            return;
          }
          const renderScaled = (limitDim: number, q: number): string => {
            const scale = Math.min(1, limitDim / Math.max(w, h));
            const targetW = Math.max(1, Math.round(w * scale));
            const targetH = Math.max(1, Math.round(h * scale));
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (!ctx) return '';
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'medium';
            ctx.drawImage(img, 0, 0, targetW, targetH);
            const webp = canvas.toDataURL('image/webp', q);
            if (webp.startsWith('data:image/webp')) return webp;
            return canvas.toDataURL('image/jpeg', q);
          };

          let out = renderScaled(maxDim, quality);
          if (!out) {
            resolve(rawUrl);
            return;
          }
          // Adaptive pass for unusually large/detailed images (~42KB binary ≈ 57KB base64)
          if (out.length > 58 * 1024) {
            const pass2 = renderScaled(Math.min(maxDim, 520), Math.min(quality, 0.52));
            if (pass2 && pass2.length < out.length) {
              out = pass2;
            }
          }
          resolve(out.length < rawUrl.length || file.type !== 'image/webp' ? out : rawUrl);
        } catch {
          resolve(rawUrl);
        }
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

function buildImageProxyUrl(imageUrl: string, pageUrl: string): string {
  if (!/^https?:\/\//i.test(imageUrl)) return '';
  const refPart = /^https?:\/\//i.test(pageUrl) ? `&ref=${encodeURIComponent(pageUrl)}` : '';
  return `/api/image-proxy?url=${encodeURIComponent(imageUrl)}${refPart}`;
}

function normalizeInputHttpUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getHostLabel(rawUrl: string): string {
  try {
    return new URL(normalizeInputHttpUrl(rawUrl)).hostname.replace(/^www\./i, '');
  } catch {
    return '网页';
  }
}

function sanitizeExtraLinks(links?: LinkItem[]): LinkItem[] {
  if (!Array.isArray(links)) return [];
  const cleaned: LinkItem[] = [];
  for (const lk of links) {
    const rawUrl = String(lk?.url || '').trim();
    if (!rawUrl) continue;
    if (isLocalPath(rawUrl)) {
      const label = String(lk?.label || '').trim() || '本地文件';
      cleaned.push({ label, url: rawUrl });
      continue;
    }
    const normalized = normalizeInputHttpUrl(rawUrl);
    if (!safeHref(normalized)) continue;
    const label = String(lk?.label || '').trim() || getHostLabel(normalized);
    cleaned.push({ label, url: normalized });
  }
  return cleaned;
}

function sanitizeArchiveSegment(raw: string, fallback = 'manga'): string {
  const cleaned = String(raw || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return (cleaned || fallback).slice(0, 80);
}

function escapeXmlText(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseTags(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean)
    )
  );
}

interface CoverImageProps {
  localCoverId?: string;
  coverUrl: string;
  pageUrl: string;
  title: string;
  cacheVersion?: number;
  className?: string;
  fit?: 'contain' | 'cover';
  onAspectRatio?: (ratio: number) => void;
}

const CoverImage: React.FC<CoverImageProps> = ({
  localCoverId,
  coverUrl,
  pageUrl,
  title,
  cacheVersion = 0,
  className = '',
  fit = 'contain',
  onAspectRatio,
}) => {
  const isTauriEnv = Boolean(getTauriInvoke());
  const initialCached = localCoverId ? getCachedLocalCoverUrl(localCoverId) : '';
  const [localSrc, setLocalSrc] = useState<string>(initialCached);
  const [localChecked, setLocalChecked] = useState<boolean>(!localCoverId || Boolean(initialCached));
  const [tauriProxySrc, setTauriProxySrc] = useState<string>('');
  const [tauriProxyFetching, setTauriProxyFetching] = useState<boolean>(false);
  const [stage, setStage] = useState<'local' | 'direct' | 'proxy' | 'failed'>(
    initialCached ? 'local' : 'direct'
  );

  const normalizedCover = normalizeCoverUrlInput(coverUrl);
  const safeDirect = isSafeImageSrc(normalizedCover) ? normalizedCover : '';
  const isRemoteHttp = /^https?:\/\//i.test(safeDirect);

  useEffect(() => {
    let active = true;
    if (!localCoverId) {
      setLocalSrc('');
      setLocalChecked(true);
      setStage('direct');
      return;
    }

    const memCached = getCachedLocalCoverUrl(localCoverId);
    if (memCached) {
      setLocalSrc(memCached);
      setStage('local');
      setLocalChecked(true);
      return;
    }

    setLocalChecked(false);
    void loadLocalCoverUrl(localCoverId).then((url) => {
      if (!active) return;
      if (url) {
        setLocalSrc(url);
        setStage('local');
      } else {
        setLocalSrc('');
        setStage('direct');
      }
      setLocalChecked(true);
    });

    return () => {
      active = false;
    };
  }, [localCoverId, cacheVersion]);

  useEffect(() => {
    setTauriProxySrc('');
    setTauriProxyFetching(false);
    if (!localSrc && localChecked) {
      setStage('direct');
    }
  }, [safeDirect, pageUrl, localSrc, localChecked, cacheVersion]);

  useEffect(() => {
    if (stage !== 'proxy' || !isTauriEnv || !isRemoteHttp) return;
    let active = true;
    setTauriProxyFetching(true);
    void fetchRemoteImageObjectUrl(safeDirect, pageUrl).then((objUrl) => {
      if (!active) return;
      setTauriProxyFetching(false);
      if (objUrl) {
        setTauriProxySrc(objUrl);
      } else {
        setStage('failed');
      }
    });
    return () => {
      active = false;
    };
  }, [stage, isTauriEnv, isRemoteHttp, safeDirect, pageUrl]);

  const webProxyUrl = useMemo(() => {
    if (isTauriEnv || !isRemoteHttp) return '';
    return buildImageProxyUrl(safeDirect, pageUrl);
  }, [isTauriEnv, isRemoteHttp, safeDirect, pageUrl]);

  const activeSrc =
    stage === 'local'
      ? localSrc
      : stage === 'direct'
      ? safeDirect
      : stage === 'proxy'
      ? isTauriEnv
        ? tauriProxySrc
        : webProxyUrl
      : '';

  if ((localCoverId && !localChecked) || (stage === 'proxy' && isTauriEnv && tauriProxyFetching)) {
    return (
      <div className={`w-full h-full bg-zinc-100 animate-pulse flex items-center justify-center ${className}`}>
        <BookImage className="w-6 h-6 text-zinc-300" />
      </div>
    );
  }

  if (!activeSrc) {
    return (
      <div
        className={`w-full h-full bg-gradient-to-br from-zinc-100 via-stone-100 to-zinc-200/80 flex flex-col items-center justify-center p-4 text-center select-none ${className}`}
      >
        <BookImage className="w-8 h-8 text-zinc-300 mb-2" />
        <span className="font-editorial text-xs font-semibold text-zinc-500 line-clamp-3 leading-relaxed">
          {title || '暂无预览封面'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={title || '漫画预览图'}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          onAspectRatio?.(img.naturalWidth / img.naturalHeight);
        }
      }}
      onError={() => {
        if (stage === 'local') {
          setStage(safeDirect ? 'direct' : 'failed');
        } else if (stage === 'direct' && isRemoteHttp) {
          setStage('proxy');
        } else {
          setStage('failed');
        }
      }}
      className={`w-full h-full ${fit === 'cover' ? 'object-cover' : 'object-contain'} ${className}`}
    />
  );
};

interface PureMangaCardProps {
  item: PureMangaItem;
  safeCardHeight: number;
  isCompactCard: boolean;
  liveRatio?: number;
  cacheVersion: number;
  isCachedLocally: boolean;
  isRefreshingCover?: boolean;
  isLinksMenuOpen: boolean;
  selectedTags?: string[];
  selectedAuthors?: string[];
  onToggleLinksMenu: (id: string) => void;
  onAspectRatio: (id: string, ratio: number) => void;
  onOpenLink: (url: string) => void;
  onToggleFavorite: (item: PureMangaItem) => void;
  onBumpProgress: (item: PureMangaItem) => void;
  onFilterByTag: (tag: string) => void;
  onFilterByAuthor: (author: string) => void;
  onRefreshCover: (item: PureMangaItem) => void;
  onOpenQuickAddLink: (item: PureMangaItem) => void;
  onOpenDownload: (item: PureMangaItem) => void;
  onOpenEdit: (item: PureMangaItem) => void;
  onRequestDelete: (item: PureMangaItem) => void;
}

const PureMangaCard: React.FC<PureMangaCardProps> = ({
  item,
  safeCardHeight,
  isCompactCard,
  liveRatio,
  cacheVersion,
  isCachedLocally,
  isRefreshingCover = false,
  isLinksMenuOpen,
  selectedTags = [],
  selectedAuthors = [],
  onToggleLinksMenu,
  onAspectRatio,
  onOpenLink,
  onToggleFavorite,
  onBumpProgress,
  onFilterByTag,
  onFilterByAuthor,
  onRefreshCover,
  onOpenQuickAddLink,
  onOpenDownload,
  onOpenEdit,
  onRequestDelete,
}) => {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [measuredBodyH, setMeasuredBodyH] = useState<number>(isCompactCard ? 118 : 138);
  const [hasMeasuredBody, setHasMeasuredBody] = useState(false);

  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h > 40) {
        setMeasuredBodyH((prev) => (Math.abs(prev - h) > 1 ? h : prev));
        setHasMeasuredBody(true);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(measure);
    obs.observe(el);
    return () => obs.disconnect();
  }, [item.title, item.author, item.note, item.tags, item.links, isCompactCard, safeCardHeight]);

  const st = STATUS_BADGE[item.status] || STATUS_BADGE['想看'];
  const total = Math.max(1, Number(item.total) || 1);
  const watched = Math.min(total, Math.max(0, Number(item.watched) || 0));
  const pct = Math.round((watched / total) * 100);
  const canPlus = watched < total;
  const extraLinks = useMemo(() => sanitizeExtraLinks(item.links), [item.links]);
  const trimmedAuthor = (item.author || '').trim();
  const hasAuthor = Boolean(trimmedAuthor);
  const isAuthorSelected = hasAuthor && selectedAuthors.includes(trimmedAuthor);
  const hasTags = Boolean(item.tags && item.tags.length > 0);
  const hasNote = Boolean(item.note && !isCompactCard);

  const previewH = Math.max(120, safeCardHeight - measuredBodyH);
  const ratio = liveRatio || item.coverAspectRatio || 0.75;
  const idealWidth = Math.round(previewH * ratio);
  const minW = 152;
  const maxW = 820;
  const dynamicCardWidth = Math.max(minW, Math.min(maxW, idealWidth));
  const isWidthClamped = idealWidth < minW || idealWidth > maxW;

  const primaryLabel = item.siteName?.trim() || getHostLabel(item.url) || '主站';

  return (
    <article
      style={{
        width: `${dynamicCardWidth}px`,
        maxWidth: '100%',
        height: `${safeCardHeight}px`,
      }}
      className="group bg-white border border-zinc-200/90 hover:border-zinc-400 rounded-2xl overflow-hidden flex flex-col shrink-0 transition-[border-color,box-shadow] duration-200 shadow-xs hover:shadow-md"
    >
      {/* Edge-to-edge Full-View Cover Thumbnail with smooth hover zoom */}
      <div
        onClick={() => onOpenLink(item.url)}
        className="relative flex-1 min-h-[120px] w-full bg-zinc-50 border-b border-zinc-100 overflow-hidden cursor-pointer flex items-center justify-center"
      >
        <CoverImage
          localCoverId={item.localCoverId || item.id}
          coverUrl={item.coverUrl}
          pageUrl={item.url}
          title={item.title}
          cacheVersion={cacheVersion}
          fit={hasMeasuredBody && !isWidthClamped ? 'cover' : 'contain'}
          onAspectRatio={(r) => onAspectRatio(item.id, r)}
          className="transition-transform duration-300 ease-out will-change-transform group-hover:scale-[1.06]"
        />

        {/* Top-left Status Badge */}
        <span
          className={`absolute top-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium shadow-xs backdrop-blur-xs ${st.badge}`}
        >
          <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
          {item.status}
        </span>

        {/* Top-right Favorite Toggle */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite(item);
          }}
          className={`absolute top-2 right-2 w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-xs transition-colors ${
            item.favorite
              ? 'bg-amber-400 text-white shadow-xs'
              : 'bg-black/40 text-white/90 hover:bg-black/65'
          }`}
          title={item.favorite ? '取消收藏' : '加入收藏'}
        >
          <Star className={`w-3.5 h-3.5 ${item.favorite ? 'fill-current' : ''}`} />
        </button>

        {/* Bottom-left Site + Local Cache indicator */}
        <div className="pointer-events-none absolute bottom-2 left-2 flex items-center gap-1 max-w-[70%]">
          {item.siteName && (
            <span className="truncate px-2 py-0.5 rounded-md bg-black/50 backdrop-blur-xs text-[10px] font-medium text-white">
              {item.siteName}
            </span>
          )}
          {isCachedLocally && (
            <span
              className="px-1.5 py-0.5 rounded-md bg-emerald-600/80 backdrop-blur-xs text-[9px] font-medium text-white shrink-0"
              title="预览图已独立保存至本地"
            >
              本地封面
            </span>
          )}
        </div>

        {/* Bottom-right Compact Open Link Icon Badge */}
        <span
          className="pointer-events-none absolute bottom-2 right-2 w-6 h-6 rounded-md bg-black/60 backdrop-blur-xs text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
          title={`打开：${primaryLabel}`}
        >
          <ExternalLink className="w-3 h-3" />
        </span>
      </div>

      {/* Card Body */}
      <div
        ref={bodyRef}
        className={`${isCompactCard ? 'p-2.5 gap-1.5' : 'p-3 gap-2'} shrink-0 flex flex-col justify-between bg-white`}
      >
        <div className="space-y-1 min-w-0">
          <h3
            onClick={() => onOpenLink(item.url)}
            className="font-editorial text-[13px] font-bold text-zinc-900 leading-snug cursor-pointer hover:text-pink-700 transition-colors line-clamp-1"
            title={item.title}
          >
            {item.title}
          </h3>

          {hasAuthor && (
            <button
              type="button"
              onClick={() => onFilterByAuthor(trimmedAuthor)}
              className={`max-w-full inline-flex items-center gap-1 text-[11px] rounded px-1 -mx-1 py-0.5 transition-colors truncate ${
                isAuthorSelected
                  ? 'bg-sky-50 text-sky-700 font-medium'
                  : 'text-zinc-500 hover:text-sky-700 hover:bg-sky-50/60'
              }`}
              title={isAuthorSelected ? `取消筛选作者：${trimmedAuthor}` : `按作者筛选：${trimmedAuthor}`}
            >
              <User className={`w-3 h-3 shrink-0 ${isAuthorSelected ? 'text-sky-600' : 'text-zinc-400'}`} />
              <span className="truncate">{trimmedAuthor}</span>
            </button>
          )}

          {hasTags && (
            <div className="flex flex-wrap gap-1 max-h-[22px] overflow-hidden">
              {item.tags.slice(0, 3).map((t) => {
                const isSelected = selectedTags.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => onFilterByTag(t)}
                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] transition-colors ${
                      isSelected
                        ? 'bg-pink-600 text-white font-medium'
                        : 'bg-zinc-100 hover:bg-pink-50 text-zinc-600 hover:text-pink-700'
                    }`}
                  >
                    <Tag className={`w-2.5 h-2.5 ${isSelected ? 'opacity-90' : 'opacity-60'}`} />
                    <span>{t}</span>
                  </button>
                );
              })}
            </div>
          )}

          {hasNote && <p className="text-[11px] text-zinc-500 line-clamp-1">{item.note}</p>}
        </div>

        {/* Progress & Multiple Browsing URLs Footer */}
        <div className="space-y-1.5 pt-1 border-t border-zinc-100">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-mono-num text-zinc-600 font-medium">
              {watched}/{total} {item.unit || '话'}
            </span>
            {canPlus ? (
              <button
                type="button"
                onClick={() => onBumpProgress(item)}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-700 font-medium transition-colors"
                title="已读 +1"
              >
                <Plus className="w-3 h-3 text-emerald-600" />
                <span>1{item.unit || '话'}</span>
              </button>
            ) : (
              <span className="inline-flex items-center gap-0.5 text-emerald-700 font-medium">
                <Check className="w-3 h-3" /> 已读完
              </span>
            )}
          </div>

          <div className="w-full h-1 bg-zinc-100 rounded-full overflow-hidden">
            <div
              className={`h-full transition-all duration-200 ${
                watched >= total ? 'bg-emerald-500' : 'bg-pink-500'
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>

          {/* Simplified Browsing Link Icons & Card Actions */}
          <div className="flex items-center justify-between gap-1 pt-0.5">
            <div className="flex items-center gap-1 min-w-0 relative" data-manga-links-menu>
              <button
                type="button"
                onClick={() => onOpenLink(item.url)}
                className="w-6 h-6 rounded-md bg-zinc-100 hover:bg-pink-50 text-zinc-700 hover:text-pink-700 inline-flex items-center justify-center transition-colors shrink-0"
                title={`打开${extraLinks.length > 0 ? '主站' : ''}：${primaryLabel}`}
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>

              {extraLinks.length > 0 && (
                <button
                  type="button"
                  onClick={() => onToggleLinksMenu(item.id)}
                  className="h-6 px-1.5 rounded-md bg-sky-50/90 hover:bg-sky-100 border border-sky-200/70 text-[10px] font-medium text-sky-800 inline-flex items-center gap-0.5 transition-colors shrink-0"
                  title={`查看全部 ${1 + extraLinks.length} 个浏览网址`}
                >
                  <span>+{extraLinks.length}</span>
                  <ChevronDown className="w-2.5 h-2.5" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenQuickAddLink(item)}
                className="w-5 h-5 rounded border border-dashed border-zinc-300 text-zinc-400 hover:border-pink-400 hover:text-pink-600 inline-flex items-center justify-center transition-colors shrink-0"
                title="快速添加浏览网址"
              >
                <Plus className="w-3 h-3" />
              </button>

              {isLinksMenuOpen && (
                <div className="absolute left-0 bottom-full mb-1.5 z-30 w-56 bg-white border border-zinc-200 rounded-xl shadow-lg p-2 space-y-1">
                  <div className="text-[10px] font-medium text-zinc-400 px-1.5 pb-1 border-b border-zinc-100">
                    全部浏览网址 ({1 + extraLinks.length})
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenLink(item.url);
                      onToggleLinksMenu(item.id);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg hover:bg-pink-50 text-[11px] text-zinc-800 text-left"
                  >
                    <span className="truncate font-medium">主：{primaryLabel}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 text-pink-600" />
                  </button>
                  {extraLinks.map((lk, idx) => (
                    <button
                      key={`${lk.url}-pop-${idx}`}
                      type="button"
                      onClick={() => {
                        onOpenLink(lk.url);
                        onToggleLinksMenu(item.id);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-2 py-1 rounded-lg hover:bg-sky-50 text-[11px] text-zinc-700 text-left"
                    >
                      <span className="truncate">{lk.label}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 text-sky-600" />
                    </button>
                  ))}
                  <div className="pt-1 border-t border-zinc-100">
                    <button
                      type="button"
                      onClick={() => {
                        onToggleLinksMenu(item.id);
                        onOpenQuickAddLink(item);
                      }}
                      className="w-full flex items-center gap-1.5 px-2 py-1 rounded-lg hover:bg-zinc-50 text-[11px] text-pink-700 font-medium text-left"
                    >
                      <Plus className="w-3 h-3 shrink-0" />
                      <span>添加新浏览网址…</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0 text-zinc-400">
              <button
                type="button"
                onClick={() => onOpenDownload(item)}
                className="p-1 hover:text-pink-600 transition-colors"
                title="打包下载到本地 (.cbz/.zip)"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onRefreshCover(item)}
                disabled={isRefreshingCover}
                className="p-1 hover:text-emerald-600 transition-colors disabled:opacity-50"
                title="刷新封面并重存本地"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingCover ? 'animate-spin text-emerald-600' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => onOpenEdit(item)}
                className="p-1 hover:text-sky-600 transition-colors"
                title="编辑信息与网址"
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

export const PureMangaView: React.FC<PureMangaViewProps> = ({
  items,
  globalSearchQuery = '',
  localOpenMode,
  openerCfg,
  onAddItem,
  onUpdateItem,
  onBatchUpdateItems,
  onDeleteItem,
  onToast,
}) => {
  // Quick-add form state
  const [urlInput, setUrlInput] = useState('');
  const [resolvedUrl, setResolvedUrl] = useState('');
  const [extraLinksInput, setExtraLinksInput] = useState<LinkItem[]>([]);
  const [titleInput, setTitleInput] = useState('');
  const [authorInput, setAuthorInput] = useState('');
  const [coverInput, setCoverInput] = useState('');
  const [draftRatio, setDraftRatio] = useState<number>(0.75);
  const [siteNameInput, setSiteNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [statusInput, setStatusInput] = useState<PureMangaStatus>('想看');
  const [unitInput, setUnitInput] = useState('话');
  const [watchedInput, setWatchedInput] = useState(0);
  const [totalInput, setTotalInput] = useState(1);
  const [tagsInput, setTagsInput] = useState('');
  const [noteInput, setNoteInput] = useState('');

  const [isFetching, setIsFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [hasPreviewPanel, setHasPreviewPanel] = useState(false);
  const fetchSeqRef = useRef(0);

  // List filter, sort & custom card height state
  const [statusFilter, setStatusFilter] = useState<'all' | 'favorite' | PureMangaStatus>('all');
  const [authorFilters, setAuthorFilters] = useState<string[]>([]);
  const [authorMenuOpen, setAuthorMenuOpen] = useState(false);
  const [authorSearchQuery, setAuthorSearchQuery] = useState('');
  const authorMenuRef = useRef<HTMLDivElement | null>(null);
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'or' | 'and'>('or');
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const tagMenuRef = useRef<HTMLDivElement | null>(null);
  const [localSearch, setLocalSearch] = useState('');
  const [sortMode, setSortMode] = useState<'createdDesc' | 'updatedDesc' | 'titleAsc'>('createdDesc');

  const [cardHeight, setCardHeight] = useState<number>(loadSavedCardHeight);
  const [heightMenuOpen, setHeightMenuOpen] = useState(false);
  const heightMenuRef = useRef<HTMLDivElement | null>(null);

  // Live aspect ratios detected from loaded images
  const [coverRatios, setCoverRatios] = useState<Record<string, number>>({});
  const [coverVersions, setCoverVersions] = useState<Record<string, number>>({});
  const [cachedCoverIds, setCachedCoverIds] = useState<Set<string>>(() => new Set());
  const [isSyncingCovers, setIsSyncingCovers] = useState(false);
  const [refreshingIds, setRefreshingIds] = useState<Set<string>>(() => new Set());
  const autoCachedIdsRef = useRef<Set<string>>(new Set());

  // More links popover per card
  const [openLinksCardId, setOpenLinksCardId] = useState<string | null>(null);

  // Quick-add extra link modal
  const [quickLinkTarget, setQuickLinkTarget] = useState<PureMangaItem | null>(null);
  const [quickLinkLabel, setQuickLinkLabel] = useState('');
  const [quickLinkUrl, setQuickLinkUrl] = useState('');

  // Edit modal & delete confirmation
  const [editingItem, setEditingItem] = useState<PureMangaItem | null>(null);
  const [editRatio, setEditRatio] = useState<number>(0.75);
  const [editFetching, setEditFetching] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PureMangaItem | null>(null);

  // Saved manga websites & in-app site browser modal
  const [savedSites, setSavedSites] = useState<MangaSiteBookmark[]>(loadSavedMangaSites);
  const [addSiteModalOpen, setAddSiteModalOpen] = useState(false);
  const [siteNameDraft, setSiteNameDraft] = useState('');
  const [siteUrlDraft, setSiteUrlDraft] = useState('');

  const [siteBrowserOpen, setSiteBrowserOpen] = useState(false);
  const [activeSiteId, setActiveSiteId] = useState<string | null>(null);
  const [siteAddressInput, setSiteAddressInput] = useState('');
  const [siteKeywordInput, setSiteKeywordInput] = useState('');
  const [siteAppliedKeyword, setSiteAppliedKeyword] = useState('');
  const [siteOrder, setSiteOrder] = useState('latestUploadedChapter');
  const [siteLoading, setSiteLoading] = useState(false);
  const [siteError, setSiteError] = useState<string | null>(null);
  const [siteData, setSiteData] = useState<MangaSiteBrowseResponse | null>(null);
  const [siteHistory, setSiteHistory] = useState<
    Array<{ url: string; page: number; keyword: string; order: string }>
  >([]);
  const collectingWorkKeysState = useState<Set<string>>(() => new Set());
  const collectingWorkKeys = collectingWorkKeysState[0];
  const setCollectingWorkKeys = collectingWorkKeysState[1];
  const siteBrowseSeqRef = useRef(0);
  const cleanCollectHandlerRef = useRef<(payload: MangaCleanWindowCollectPayload) => Promise<void>>(async () => {});
  const cleanPackHandlerRef = useRef<(payload: MangaCleanPackPayload) => void>(() => {});
  const refreshCookiesHandlerRef = useRef<(savedCount?: number) => Promise<void>>(async () => {});

  // Built-in manga clean window: browser extensions & synced login state (cookies)
  const [cleanExtHelperOpen, setCleanExtHelperOpen] = useState(false);
  const [cleanExtDir, setCleanExtDir] = useState('');
  const [cleanExtPreparing, setCleanExtPreparing] = useState(false);
  const [cleanHelperTab, setCleanHelperTab] = useState<'extensions' | 'cookies'>('extensions');
  const [extOverview, setExtOverview] = useState<MangaCleanExtensionsOverview | null>(null);
  const [extLoading, setExtLoading] = useState(false);
  const [extSaving, setExtSaving] = useState(false);
  const [syncedCookiesSummary, setSyncedCookiesSummary] = useState<SyncedCookieDomainSummary[]>([]);
  const [cookieImportUrl, setCookieImportUrl] = useState('');
  const [cookieImportRaw, setCookieImportRaw] = useState('');
  const [cookieImporting, setCookieImporting] = useState(false);

  // Local manga CBZ/ZIP package downloader modal
  const [downloadTarget, setDownloadTarget] = useState<PureMangaItem | null>(null);
  const [dlUrl, setDlUrl] = useState('');
  const [dlTitle, setDlTitle] = useState('');
  const [dlFormat, setDlFormat] = useState<'cbz' | 'zip'>('cbz');
  const [dlCustomDir, setDlCustomDir] = useState('');
  const [dlFollowNextPages, setDlFollowNextPages] = useState(true);
  const [dlAppendLinkOnSave, setDlAppendLinkOnSave] = useState(true);
  const [dlInspecting, setDlInspecting] = useState(false);
  const [dlInspectError, setDlInspectError] = useState<string | null>(null);
  const [dlInspectData, setDlInspectData] = useState<MangaDownloadInspectResult | null>(null);
  const [dlSelectedChapterIds, setDlSelectedChapterIds] = useState<string[]>([]);
  const [dlManualUrlsText, setDlManualUrlsText] = useState('');
  const [dlPacking, setDlPacking] = useState(false);
  const [dlProgress, setDlProgress] = useState<MangaDownloadProgress | null>(null);
  const [dlResult, setDlResult] = useState<{
    fileName: string;
    filePath?: string;
    bytes: number;
    savedCount: number;
    failedCount: number;
  } | null>(null);

  const isTauriEnv = Boolean(getTauriInvoke());

  useEffect(() => {
    const unsubCollect = subscribeMangaCleanWindowCollect(async (payload) => {
      await cleanCollectHandlerRef.current(payload);
    });

    const invoke = getTauriInvoke();
    const win = window as unknown as {
      __TAURI__?: {
        event?: {
          listen?: (event: string, cb: (ev: { payload?: unknown }) => void) => Promise<() => void>;
        };
      };
    };
    const listenApi = win.__TAURI__?.event?.listen;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    if (invoke && listenApi) {
      void listenApi('manga-clean-window-pack', (ev) => {
        if (!disposed && ev.payload && typeof ev.payload === 'object') {
          cleanPackHandlerRef.current(ev.payload as MangaCleanPackPayload);
        }
      })
        .then((u) => {
          if (disposed) u();
          else unlisteners.push(u);
        })
        .catch(() => {});

      void listenApi('manga-clean-cookies-synced', (ev) => {
        if (!disposed) {
          const p = (ev.payload || {}) as { saved?: number };
          void refreshCookiesHandlerRef.current(p.saved);
        }
      })
        .then((u) => {
          if (disposed) u();
          else unlisteners.push(u);
        })
        .catch(() => {});
    }

    return () => {
      disposed = true;
      unsubCollect();
      for (const u of unlisteners) {
        try {
          u();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  useEffect(() => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    let cancelled = false;
    void (async () => {
      try {
        const [ov, cookies] = await Promise.all([
          invoke('cmd_list_manga_clean_extensions') as Promise<MangaCleanExtensionsOverview>,
          invoke('cmd_get_manga_synced_cookies_summary') as Promise<SyncedCookieDomainSummary[]>,
        ]);
        if (!cancelled) {
          if (ov) setExtOverview(ov);
          if (Array.isArray(cookies)) setSyncedCookiesSummary(cookies);
        }
      } catch {
        // ignore startup check failure
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshCachedCoverIds = async () => {
    const keys = await getAllLocalCoverIds();
    setCachedCoverIds(new Set(keys));
  };

  const itemsCoverSignature = useMemo(
    () => items.map((it) => `${it.id}:${it.localCoverId || ''}`).join('|'),
    [items]
  );

  useEffect(() => {
    void refreshCachedCoverIds();
  }, [itemsCoverSignature]);

  useEffect(() => {
    const handleCoversUpdated = () => {
      void refreshCachedCoverIds();
      setCoverVersions((prev) => {
        const next: Record<string, number> = { ...prev };
        for (const it of items) {
          const cid = it.localCoverId || it.id;
          next[cid] = (next[cid] || 0) + 1;
        }
        return next;
      });
    };
    window.addEventListener('anime-tracker-covers-updated', handleCoversUpdated);
    return () => window.removeEventListener('anime-tracker-covers-updated', handleCoversUpdated);
  }, [items]);

  useEffect(() => {
    const ids = items.map((it) => it.localCoverId || it.id).filter(Boolean);
    if (ids.length === 0) return;
    let cancelled = false;
    void migrateExistingCoversToWebp(ids).then((updatedIds) => {
      if (!cancelled && updatedIds.length > 0) {
        void refreshCachedCoverIds();
        setCoverVersions((prev) => {
          const next = { ...prev };
          for (const cid of updatedIds) {
            next[cid] = (next[cid] || 0) + 1;
          }
          return next;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [itemsCoverSignature]);

  // Background cache any remote http/https coverUrl locally so preview images live offline separately from JSON
  useEffect(() => {
    const toCache = items.filter(
      (it) =>
        /^https?:\/\//i.test(it.coverUrl || '') &&
        !cachedCoverIds.has(it.localCoverId || it.id) &&
        !autoCachedIdsRef.current.has(it.id)
    );
    if (toCache.length === 0) return;

    let cancelled = false;
    void (async () => {
      let newlyCached = false;
      for (const it of toCache) {
        if (cancelled) break;
        autoCachedIdsRef.current.add(it.id);
        const coverId = it.localCoverId || it.id;
        const ok = await cacheRemoteCoverLocally(coverId, it.coverUrl, it.url);
        if (ok) {
          newlyCached = true;
          if (!it.localCoverId && onBatchUpdateItems) {
            onBatchUpdateItems(
              (prev) => prev.map((m) => (m.id === it.id ? { ...m, localCoverId: coverId } : m)),
              false
            );
          }
          setCoverVersions((prev) => ({ ...prev, [coverId]: (prev[coverId] || 0) + 1 }));
        }
      }
      if (!cancelled && newlyCached) {
        await refreshCachedCoverIds();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [items, cachedCoverIds, onBatchUpdateItems]);

  useEffect(() => {
    try {
      localStorage.setItem(MANGA_CARD_HEIGHT_KEY, String(cardHeight));
    } catch {
      // ignore storage quota errors
    }
  }, [cardHeight]);

  useEffect(() => {
    try {
      localStorage.setItem(MANGA_SITES_STORAGE_KEY, JSON.stringify(savedSites));
    } catch {
      // ignore storage quota errors
    }
  }, [savedSites]);

  useEffect(() => {
    if (!heightMenuOpen && !openLinksCardId && !tagMenuOpen && !authorMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (heightMenuOpen && heightMenuRef.current && target && !heightMenuRef.current.contains(target)) {
        setHeightMenuOpen(false);
      }
      if (tagMenuOpen && tagMenuRef.current && target && !tagMenuRef.current.contains(target)) {
        setTagMenuOpen(false);
      }
      if (authorMenuOpen && authorMenuRef.current && target && !authorMenuRef.current.contains(target)) {
        setAuthorMenuOpen(false);
      }
      if (openLinksCardId) {
        const el = target instanceof Element ? target.closest('[data-manga-links-menu]') : null;
        if (!el) setOpenLinksCardId(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [heightMenuOpen, openLinksCardId, tagMenuOpen, authorMenuOpen]);

  const recordCoverRatio = (itemId: string, ratio: number) => {
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    setCoverRatios((prev) => {
      const existing = prev[itemId];
      if (existing && Math.abs(existing - ratio) < 0.01) return prev;
      return { ...prev, [itemId]: ratio };
    });
  };

  const resetDraft = () => {
    fetchSeqRef.current += 1;
    setUrlInput('');
    setResolvedUrl('');
    setExtraLinksInput([]);
    setTitleInput('');
    setAuthorInput('');
    setCoverInput('');
    setDraftRatio(0.75);
    setSiteNameInput('');
    setDescInput('');
    setStatusInput('想看');
    setUnitInput('话');
    setWatchedInput(0);
    setTotalInput(1);
    setTagsInput('');
    setNoteInput('');
    setFetchError(null);
    setIsFetching(false);
    setHasPreviewPanel(false);
  };

  const requestMangaPreview = async (targetUrl: string): Promise<PreviewApiResponse> => {
    const invoke = getTauriInvoke();
    if (invoke) {
      const res = (await invoke('cmd_fetch_manga_preview', { url: targetUrl })) as PreviewApiResponse;
      return res;
    }
    const res = await fetch('/api/manga-preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl }),
    });
    return (await res.json()) as PreviewApiResponse;
  };

  const fetchPreviewFromUrl = async (rawTarget: string, silentIfInvalid = false, keepExistingMeta = false) => {
    const trimmed = rawTarget.trim();
    if (!trimmed) {
      if (!silentIfInvalid) onToast('请先输入漫画网页链接');
      return;
    }

    const normalized = normalizeInputHttpUrl(trimmed);
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        if (!silentIfInvalid) setFetchError('仅支持 http 或 https 网址');
        return;
      }
    } catch {
      if (!silentIfInvalid) setFetchError('请输入有效的网页网址');
      return;
    }

    const seq = ++fetchSeqRef.current;
    setIsFetching(true);
    setFetchError(null);
    setHasPreviewPanel(true);

    try {
      const data = await requestMangaPreview(normalized);
      if (seq !== fetchSeqRef.current) return;

      if (!data || !data.ok) {
        const errMsg = data?.error || '未能自动解析该网页，可手动补充漫画名称与封面链接';
        setFetchError(errMsg);
        if (!keepExistingMeta) {
          setResolvedUrl(data?.url || normalized);
          try {
            const u = new URL(data?.url || normalized);
            if (!siteNameInput) setSiteNameInput(u.hostname.replace(/^www\./i, ''));
          } catch {
            // ignore
          }
        }
        return;
      }

      if (!keepExistingMeta) {
        setResolvedUrl(data.url || normalized);
        setTitleInput(data.title || '');
        setAuthorInput(data.author || '');
        setCoverInput(data.imageUrl || '');
        setSiteNameInput(data.siteName || '');
        setDescInput(data.description || '');
      } else {
        if (!titleInput && data.title) setTitleInput(data.title);
        if (!authorInput && data.author) setAuthorInput(data.author);
        if (data.imageUrl) setCoverInput(data.imageUrl);
        if (!descInput && data.description) setDescInput(data.description);
      }

      if (!data.title && !data.imageUrl) {
        setFetchError('已读取网页，但该页面未提供开放预览图或标题，可手动补充');
      } else if (!data.imageUrl) {
        setFetchError('已获取漫画名称，但该网页未提供预览图，可手动填写图片链接或上传封面');
      } else {
        onToast(`已读取《${data.title || titleInput || '漫画网页'}》预览信息`);
      }
    } catch {
      if (seq !== fetchSeqRef.current) return;
      if (!keepExistingMeta) setResolvedUrl(normalized);
      setFetchError('网络请求失败或服务不可用，您仍可手动填写名称和封面后保存');
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsFetching(false);
      }
    }
  };

  const handlePasteClipAndFetch = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        onToast('剪贴板里暂无文本');
        return;
      }
      setUrlInput(text.trim());
      void fetchPreviewFromUrl(text.trim());
    } catch {
      onToast('无法直接读取剪贴板，请在输入框内 Ctrl+V 粘贴');
    }
  };

  const handleUploadLocalCover = async (file: File, target: 'draft' | 'edit') => {
    if (!file.type.startsWith('image/')) {
      onToast('请选择图片文件');
      return;
    }
    if (file.type === 'image/svg+xml') {
      onToast('出于安全考虑不支持 SVG 封面，请选择 PNG/JPG/WebP');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      onToast('本地封面图片请控制在 8MB 以内');
      return;
    }
    try {
      const res = await compressImageFileToDataUrl(file);
      if (!res || !isSafeImageSrc(res)) {
        onToast('图片读取失败');
        return;
      }
      if (target === 'draft') {
        setCoverInput(res);
      } else if (editingItem) {
        setEditingItem({ ...editingItem, coverUrl: res });
      }
      onToast(`已载入本地图片（约 ${getDataImageKb(res)} KB），保存时将独立存入本地图库`);
    } catch {
      onToast('图片读取失败');
    }
  };

  const handleConfirmAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedExtras = sanitizeExtraLinks(extraLinksInput);
    const rawPrimary = (resolvedUrl || urlInput).trim();
    let finalUrl = rawPrimary ? normalizeInputHttpUrl(rawPrimary) : '';

    if (!finalUrl && cleanedExtras.length > 0) {
      finalUrl = cleanedExtras[0].url;
    }

    if (!finalUrl) {
      onToast('请至少填写一个漫画网页链接');
      return;
    }

    let fallbackHost = '';
    try {
      fallbackHost = new URL(finalUrl).hostname.replace(/^www\./i, '');
    } catch {
      onToast('网页链接格式无效，请检查后重试');
      return;
    }

    const dedupExtras = cleanedExtras.filter((lk) => lk.url !== finalUrl);
    const finalTitle = titleInput.trim() || fallbackHost || '未命名漫画';
    const normalizedCover = normalizeCoverUrlInput(coverInput);
    const rawCover = isSafeImageSrc(normalizedCover) ? normalizedCover : '';
    const isDataCover = isDataImageUrl(rawCover);
    const now = Date.now();
    const id = `pm-${now}-${Math.random().toString(36).slice(2, 7)}`;
    const tot = Math.max(1, Number(totalInput) || 1);
    const wat = Math.min(tot, Math.max(0, Number(watchedInput) || 0));

    // Persist cover separately from JSON:
    // - If uploaded/dataUrl: save binary to local cover storage and leave coverUrl empty in JSON!
    // - If remote http/https: keep light URL reference and cache binary locally in background!
    let localCoverId: string | undefined;
    if (isDataCover) {
      const saved = await saveLocalCoverFromDataUrl(id, rawCover);
      if (saved) {
        localCoverId = id;
        await refreshCachedCoverIds();
      }
    } else if (/^https?:\/\//i.test(rawCover)) {
      localCoverId = id;
      autoCachedIdsRef.current.add(id);
    }

    const newItem: PureMangaItem = {
      id,
      url: finalUrl,
      links: dedupExtras,
      title: finalTitle,
      author: authorInput.trim() || undefined,
      coverUrl: isDataCover ? '' : rawCover,
      localCoverId,
      coverAspectRatio: rawCover && Number.isFinite(draftRatio) ? draftRatio : undefined,
      siteName: siteNameInput.trim() || fallbackHost,
      description: descInput.trim(),
      status: statusInput,
      unit: unitInput || '话',
      watched: wat,
      total: tot,
      tags: parseTags(tagsInput),
      note: noteInput.trim(),
      favorite: false,
      createdAt: now,
      updatedAt: now,
    };

    onAddItem(newItem);
    resetDraft();

    if (!isDataCover && /^https?:\/\//i.test(rawCover)) {
      void cacheRemoteCoverLocally(id, rawCover, finalUrl).then((ok) => {
        setCoverVersions((prev) => ({ ...prev, [id]: (prev[id] || 0) + 1 }));
        if (ok) {
          void refreshCachedCoverIds();
        }
      });
    }
  };

  const handleRefetchForEdit = async () => {
    if (!editingItem) return;
    const target = normalizeInputHttpUrl(editingItem.url);
    if (!target) return;
    setEditFetching(true);
    try {
      const data = await requestMangaPreview(target);
      if (data && data.ok) {
        setEditingItem((prev) =>
          prev
            ? {
                ...prev,
                url: data.url || prev.url,
                title: data.title || prev.title,
                author: data.author || prev.author,
                coverUrl: data.imageUrl || prev.coverUrl,
                siteName: data.siteName || prev.siteName,
                description: data.description || prev.description,
              }
            : prev
        );
        onToast('已重新读取网页预览信息');
      } else {
        onToast(data?.error || '重新读取失败，请手动修改');
      }
    } catch {
      onToast('重新读取失败，请检查网络连接');
    } finally {
      setEditFetching(false);
    }
  };

  const handleRefreshItemCover = async (item: PureMangaItem) => {
    const coverId = item.localCoverId || item.id;
    setRefreshingIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
    invalidateLocalCoverCache(coverId);

    try {
      const normalizedExisting = normalizeCoverUrlInput(item.coverUrl);
      let remoteUrl = /^https?:\/\//i.test(normalizedExisting) ? normalizedExisting : '';
      if (!remoteUrl && !cachedCoverIds.has(coverId) && item.url) {
        try {
          const data = await requestMangaPreview(normalizeInputHttpUrl(item.url));
          if (data && data.ok && data.imageUrl) {
            remoteUrl = data.imageUrl;
            onUpdateItem({
              ...item,
              coverUrl: remoteUrl,
              localCoverId: coverId,
              updatedAt: Date.now(),
            });
          }
        } catch {
          // ignore webpage refetch failure
        }
      }

      if (remoteUrl) {
        const ok = await cacheRemoteCoverLocally(coverId, remoteUrl, item.url, true);
        if (ok && !item.localCoverId) {
          onUpdateItem({ ...item, localCoverId: coverId, updatedAt: Date.now() });
        }
        await refreshCachedCoverIds();
        onToast(ok ? `已刷新并缓存《${item.title}》封面` : `已刷新《${item.title}》显示`);
      } else {
        await refreshCachedCoverIds();
        onToast(`已刷新《${item.title}》本地封面`);
      }
    } finally {
      setCoverVersions((prev) => ({ ...prev, [coverId]: (prev[coverId] || 0) + 1 }));
      setRefreshingIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  };

  const handleRefreshAllCovers = async () => {
    if (items.length === 0) return;
    setIsSyncingCovers(true);
    let okCount = 0;
    const remoteItems = items.filter((it) => /^https?:\/\//i.test(it.coverUrl || ''));
    for (const it of items) {
      const coverId = it.localCoverId || it.id;
      invalidateLocalCoverCache(coverId);
      if (/^https?:\/\//i.test(it.coverUrl || '')) {
        const ok = await cacheRemoteCoverLocally(coverId, it.coverUrl, it.url, true);
        if (ok) okCount += 1;
      }
      setCoverVersions((prev) => ({ ...prev, [coverId]: (prev[coverId] || 0) + 1 }));
    }
    await refreshCachedCoverIds();
    setIsSyncingCovers(false);
    if (remoteItems.length > 0) {
      onToast(`已刷新全部封面（${okCount}/${remoteItems.length} 张网络封面已存至本地）`);
    } else {
      onToast('已刷新全部本地封面显示');
    }
  };

  const handleOpenLocalCoversDir = async () => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    try {
      await invoke('cmd_open_storage_dir');
    } catch {
      onToast('打开本地存储目录失败');
    }
  };

  const allAuthors = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((it) => {
      const a = (it.author || '').trim();
      if (a) counts.set(a, (counts.get(a) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([author, count]) => ({ author, count }))
      .sort((a, b) => b.count - a.count || a.author.localeCompare(b.author, 'zh-CN'));
  }, [items]);

  const filteredAuthorOptions = useMemo(() => {
    const q = authorSearchQuery.trim().toLowerCase();
    if (!q) return allAuthors;
    return allAuthors.filter((item) => item.author.toLowerCase().includes(q));
  }, [allAuthors, authorSearchQuery]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    items.forEach((it) => {
      (it.tags || []).forEach((t) => counts.set(t, (counts.get(t) || 0) + 1));
    });
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN'));
  }, [items]);

  const statusCounts = useMemo(() => {
    const map: Record<'all' | 'favorite' | PureMangaStatus, number> = {
      all: items.length,
      favorite: items.filter((i) => i.favorite).length,
      想看: items.filter((i) => i.status === '想看').length,
      追更中: items.filter((i) => i.status === '追更中').length,
      养肥中: items.filter((i) => i.status === '养肥中').length,
      已看完: items.filter((i) => i.status === '已看完').length,
      搁置: items.filter((i) => i.status === '搁置').length,
    };
    return map;
  }, [items]);

  const localCachedCount = useMemo(
    () => items.filter((it) => cachedCoverIds.has(it.localCoverId || it.id)).length,
    [items, cachedCoverIds]
  );

  const filteredItems = useMemo(() => {
    const kw = (localSearch || globalSearchQuery).trim().toLowerCase();
    const list = items.filter((it) => {
      if (statusFilter === 'favorite' && !it.favorite) return false;
      if (statusFilter !== 'all' && statusFilter !== 'favorite' && it.status !== statusFilter) {
        return false;
      }
      if (authorFilters.length > 0) {
        const itemAuthor = (it.author || '').trim();
        if (!itemAuthor || !authorFilters.includes(itemAuthor)) return false;
      }
      if (tagFilters.length > 0) {
        const itemTags = it.tags || [];
        const matched =
          tagMatchMode === 'and'
            ? tagFilters.every((t) => itemTags.includes(t))
            : tagFilters.some((t) => itemTags.includes(t));
        if (!matched) return false;
      }
      if (kw) {
        const extraHay = (it.links || []).map((l) => `${l.label} ${l.url}`).join(' ');
        const hay = `${it.title} ${it.author || ''} ${it.siteName || ''} ${it.url} ${extraHay} ${it.note || ''} ${it.description || ''} ${(it.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortMode === 'titleAsc') return a.title.localeCompare(b.title, 'zh-CN');
      if (sortMode === 'updatedDesc') return (b.updatedAt || 0) - (a.updatedAt || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  }, [items, statusFilter, authorFilters, tagFilters, tagMatchMode, localSearch, globalSearchQuery, sortMode]);

  const toggleDraftTag = (tag: string) => {
    const cur = parseTags(tagsInput);
    const next = cur.includes(tag) ? cur.filter((t) => t !== tag) : [...cur, tag];
    setTagsInput(next.join(' '));
  };

  const toggleFilterAuthor = (author: string) => {
    const normalized = author.trim();
    if (!normalized) return;
    setAuthorFilters((prev) =>
      prev.includes(normalized) ? prev.filter((a) => a !== normalized) : [...prev, normalized]
    );
  };

  const toggleFilterTag = (tag: string) => {
    setTagFilters((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const resetAllFilters = () => {
    setStatusFilter('all');
    setAuthorFilters([]);
    setTagFilters([]);
    setLocalSearch('');
  };

  const handleOpenLink = (rawUrl: string) => {
    if (isLocalPath(rawUrl)) {
      openExternalOrLocalLink(rawUrl, localOpenMode, openerCfg, onToast);
      return;
    }
    const href = safeHref(rawUrl);
    if (!href) {
      onToast('该条目的链接无效');
      return;
    }
    if (getTauriInvoke()) {
      void openTauriMangaCleanWindow(href, getHostLabel(href) || '漫画阅读', onToast).then((ok) => {
        if (!ok) {
          openExternalOrLocalLink(href, localOpenMode, openerCfg, onToast);
        }
      });
      return;
    }
    openExternalOrLocalLink(href, localOpenMode, openerCfg, onToast);
  };

  const handleBumpProgress = (item: PureMangaItem) => {
    const tot = Math.max(1, Number(item.total) || 1);
    const nextW = Math.min(tot, (Number(item.watched) || 0) + 1);
    const nextStatus: PureMangaStatus = nextW >= tot ? '已看完' : item.status;
    onUpdateItem({
      ...item,
      watched: nextW,
      status: nextStatus,
      updatedAt: Date.now(),
    });
  };

  const handleConfirmQuickAddLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickLinkTarget) return;
    const normalized = normalizeInputHttpUrl(quickLinkUrl);
    if (!normalized || !safeHref(normalized)) {
      onToast('请输入有效的 http 或 https 网址');
      return;
    }
    const label = quickLinkLabel.trim() || getHostLabel(normalized);
    const existing = sanitizeExtraLinks(quickLinkTarget.links);
    if (normalized === quickLinkTarget.url || existing.some((lk) => lk.url === normalized)) {
      onToast('该浏览网址已存在');
      return;
    }
    onUpdateItem({
      ...quickLinkTarget,
      links: [...existing, { label, url: normalized }],
      updatedAt: Date.now(),
    });
    onToast(`已添加浏览网址「${label}」`);
    setQuickLinkTarget(null);
    setQuickLinkLabel('');
    setQuickLinkUrl('');
  };

  const findExistingMangaInLibrary = (w: MangaSiteWorkPreview): PureMangaItem | undefined => {
    const urlKey = normalizeMangaSiteCompareKey(w.url);
    const titleNorm = w.title.trim().toLowerCase();
    return items.find((it) => {
      if (urlKey && it.url && normalizeMangaSiteCompareKey(it.url) === urlKey) return true;
      if (
        urlKey &&
        (it.links || []).some((lk) => lk.url && normalizeMangaSiteCompareKey(lk.url) === urlKey)
      ) {
        return true;
      }
      if (titleNorm && it.title.trim().toLowerCase() === titleNorm) return true;
      return false;
    });
  };

  const fetchMangaSiteBrowse = async (opts: {
    url: string;
    page?: number;
    keyword?: string;
    order?: string;
    pushHistory?: boolean;
  }) => {
    const trimmedUrl = normalizeInputHttpUrl(opts.url);
    if (!trimmedUrl) {
      onToast('请输入有效的漫画网站地址');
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
        },
      ]);
    }

    const pageNum = opts.page ?? 1;
    const kw = (opts.keyword ?? siteAppliedKeyword).trim();
    const ord = opts.order ?? siteOrder;

    const seq = ++siteBrowseSeqRef.current;
    setSiteLoading(true);
    setSiteError(null);
    setSiteAddressInput(trimmedUrl);

    try {
      const invoke = getTauriInvoke();
      let resData: MangaSiteBrowseResponse;
      if (invoke) {
        resData = (await invoke('cmd_browse_manga_site', {
          url: trimmedUrl,
          page: pageNum,
          keyword: kw || null,
          order: ord,
        })) as MangaSiteBrowseResponse;
      } else {
        const res = await fetch('/api/manga-site-browse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: trimmedUrl,
            page: pageNum,
            keyword: kw,
            order: ord,
          }),
        });
        resData = (await res.json()) as MangaSiteBrowseResponse;
      }

      if (seq !== siteBrowseSeqRef.current) return;
      setSiteData(resData);
      if (resData.currentUrl) setSiteAddressInput(resData.currentUrl);
      if (!resData.ok) {
        setSiteError(resData.error || '未能解析该漫画站点内容，可点击右上角在外部浏览器打开');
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

  const loadCleanWindowEnvStatus = async () => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    setExtLoading(true);
    try {
      const [ov, cookies] = await Promise.all([
        invoke('cmd_list_manga_clean_extensions') as Promise<MangaCleanExtensionsOverview>,
        invoke('cmd_get_manga_synced_cookies_summary') as Promise<SyncedCookieDomainSummary[]>,
      ]);
      if (ov) setExtOverview(ov);
      if (Array.isArray(cookies)) setSyncedCookiesSummary(cookies);
      if (!cookieImportUrl.trim()) {
        setCookieImportUrl(savedSites[0]?.url || 'https://mangadex.org');
      }
    } catch (err) {
      onToast(`读取纯净窗扩展与登录态失败：${String(err)}`);
    } finally {
      setExtLoading(false);
    }
  };

  refreshCookiesHandlerRef.current = async (savedCount?: number) => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    try {
      const cookies = (await invoke('cmd_get_manga_synced_cookies_summary')) as SyncedCookieDomainSummary[];
      if (Array.isArray(cookies)) setSyncedCookiesSummary(cookies);
      if (typeof savedCount === 'number' && savedCount > 0) {
        onToast(`已从浏览器同步 ${savedCount} 条网站登录态 Cookie 到软件纯净窗`);
      }
    } catch {
      // ignore
    }
  };

  const handleSaveCleanExtensionsConfig = async (
    autoSyncBrowserExts: boolean,
    adblockEnabled: boolean,
    disabledIds: string[],
    forceEnabledIds: string[],
    extraDirs: string[]
  ) => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    setExtSaving(true);
    try {
      const ov = (await invoke('cmd_save_manga_clean_extensions_cfg', {
        autoSyncBrowserExts,
        adblockEnabled,
        disabledIds,
        forceEnabledIds,
        extraDirs,
      })) as MangaCleanExtensionsOverview;
      setExtOverview(ov);
      onToast('已更新纯漫画纯净浏览设置（新开纯漫画纯净窗立即生效，不影响设置里的浏览器纯净窗）');
    } catch (err) {
      onToast(`保存扩展配置失败：${String(err)}`);
    } finally {
      setExtSaving(false);
    }
  };

  const handleToggleBrowserExt = (ext: DetectedBrowserExtension) => {
    if (!extOverview || extSaving) return;
    if (ext.sourceBrowser === '自定义目录' || ext.compatible) {
      const isDisabled = extOverview.disabledIds.includes(ext.id);
      const nextDisabled = isDisabled
        ? extOverview.disabledIds.filter((id) => id !== ext.id)
        : [...extOverview.disabledIds, ext.id];
      void handleSaveCleanExtensionsConfig(
        extOverview.autoSyncBrowserExts,
        extOverview.adblockEnabled,
        nextDisabled,
        extOverview.forceEnabledIds,
        extOverview.extraDirs
      );
    } else {
      const isForced = extOverview.forceEnabledIds.includes(ext.id);
      const nextForced = isForced
        ? extOverview.forceEnabledIds.filter((id) => id !== ext.id)
        : [...extOverview.forceEnabledIds, ext.id];
      void handleSaveCleanExtensionsConfig(
        extOverview.autoSyncBrowserExts,
        extOverview.adblockEnabled,
        extOverview.disabledIds,
        nextForced,
        extOverview.extraDirs
      );
    }
  };

  const handleAddCustomExtDir = async () => {
    if (!extOverview) return;
    const win = window as unknown as {
      __TAURI__?: {
        dialog?: {
          open?: (opts: { directory?: boolean; multiple?: boolean; title?: string }) => Promise<string | string[] | null>;
        };
      };
    };
    const openDlg = win.__TAURI__?.dialog?.open;
    if (!openDlg) {
      onToast('当前环境不支持目录选择对话框');
      return;
    }
    try {
      const picked = await openDlg({
        directory: true,
        multiple: false,
        title: '选择已解压浏览器扩展目录（包含 manifest.json）',
      });
      if (typeof picked === 'string' && picked.trim()) {
        const cleanDir = picked.trim();
        if (extOverview.extraDirs.includes(cleanDir)) {
          onToast('该扩展目录已在列表中');
          return;
        }
        await handleSaveCleanExtensionsConfig(
          extOverview.autoSyncBrowserExts,
          extOverview.adblockEnabled,
          extOverview.disabledIds,
          extOverview.forceEnabledIds,
          [...extOverview.extraDirs, cleanDir]
        );
      }
    } catch (err) {
      onToast(`选择扩展目录失败：${String(err)}`);
    }
  };

  const handleRemoveCustomExtDir = (sourcePath: string) => {
    if (!extOverview || extSaving) return;
    const nextExtras = extOverview.extraDirs.filter((d) => d.trim() !== sourcePath.trim());
    void handleSaveCleanExtensionsConfig(
      extOverview.autoSyncBrowserExts,
      extOverview.adblockEnabled,
      extOverview.disabledIds,
      extOverview.forceEnabledIds,
      nextExtras
    );
  };

  const handleOpenExtStageDir = async () => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    try {
      await invoke('cmd_open_manga_clean_extensions_dir');
    } catch (err) {
      onToast(`打开扩展暂存目录失败：${String(err)}`);
    }
  };

  const handleImportMangaCookies = async () => {
    const invoke = getTauriInvoke();
    if (!invoke || cookieImporting) return;
    const targetUrl = normalizeInputHttpUrl(cookieImportUrl);
    if (!targetUrl) {
      onToast('请先填写目标网站网址（如 https://mangadex.org）');
      return;
    }
    if (!cookieImportRaw.trim()) {
      onToast('请粘贴浏览器导出的 Cookie JSON 或 Cookie 请求头');
      return;
    }
    setCookieImporting(true);
    try {
      const count = (await invoke('cmd_import_manga_cookies', {
        url: targetUrl,
        rawCookies: cookieImportRaw.trim(),
      })) as number;
      setCookieImportRaw('');
      const cookies = (await invoke('cmd_get_manga_synced_cookies_summary')) as SyncedCookieDomainSummary[];
      if (Array.isArray(cookies)) setSyncedCookiesSummary(cookies);
      onToast(`已写入 ${count} 条登录 Cookie，将在漫画纯净窗自动生效`);
    } catch (err) {
      onToast(`导入登录 Cookie 失败：${String(err)}`);
    } finally {
      setCookieImporting(false);
    }
  };

  const handleClearSyncedCookies = async (domain?: string) => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    try {
      await invoke('cmd_clear_manga_synced_cookies', { domain: domain || null });
      const cookies = (await invoke('cmd_get_manga_synced_cookies_summary')) as SyncedCookieDomainSummary[];
      if (Array.isArray(cookies)) setSyncedCookiesSummary(cookies);
      onToast(domain ? `已清除 ${domain} 的同步登录态` : '已清空所有已同步的浏览器登录 Cookie');
    } catch (err) {
      onToast(`清除登录态失败：${String(err)}`);
    }
  };

  const handlePrepareCleanWindowExtension = async (openDir = true) => {
    const invoke = getTauriInvoke();
    if (!invoke) return;
    setCleanExtPreparing(true);
    try {
      const dir = (await invoke('cmd_prepare_manga_login_sync_extension', { openDir })) as string;
      setCleanExtDir(dir || '');
      if (openDir) {
        onToast('已生成「纯漫画登录态同步助手」目录并打开，可拖入 Edge / Chrome 开发者模式');
      }
    } catch (err) {
      onToast(`生成登录态同步助手失败：${String(err)}`);
    } finally {
      setCleanExtPreparing(false);
    }
  };

  const handleCopyText = (val: string, label: string) => {
    try {
      if (navigator.clipboard) void navigator.clipboard.writeText(val);
      onToast(`已复制${label}：${val}`);
    } catch {
      onToast(`${label}：${val}`);
    }
  };

  const handleOpenSavedSite = (site: MangaSiteBookmark) => {
    if (isTauriEnv) {
      void openTauriMangaCleanWindow(site.url, site.name, onToast).then((ok) => {
        if (ok) return;
        setActiveSiteId(site.id);
        setSiteBrowserOpen(true);
        setSiteHistory([]);
        setSiteKeywordInput('');
        setSiteAppliedKeyword('');
        setSiteOrder('latestUploadedChapter');
        setSiteData(null);
        void fetchMangaSiteBrowse({
          url: site.url,
          page: 1,
          keyword: '',
          order: 'latestUploadedChapter',
          pushHistory: false,
        });
      });
      return;
    }
    setActiveSiteId(site.id);
    setSiteBrowserOpen(true);
    setSiteHistory([]);
    setSiteKeywordInput('');
    setSiteAppliedKeyword('');
    setSiteOrder('latestUploadedChapter');
    setSiteData(null);
    void fetchMangaSiteBrowse({
      url: site.url,
      page: 1,
      keyword: '',
      order: 'latestUploadedChapter',
      pushHistory: false,
    });
  };

  const inspectMangaUrlRaw = async (targetUrl: string): Promise<MangaDownloadInspectResult> => {
    const invoke = getTauriInvoke();
    if (invoke) {
      return (await invoke('cmd_inspect_manga_download', { url: targetUrl })) as MangaDownloadInspectResult;
    }
    const res = await fetch('/api/manga-download-inspect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl }),
    });
    return (await res.json()) as MangaDownloadInspectResult;
  };

  const inspectMangaForDownload = async (rawTargetUrl: string) => {
    const norm = normalizeInputHttpUrl(rawTargetUrl);
    if (!norm || !safeHref(norm) || isLocalPath(rawTargetUrl)) {
      setDlInspectError('请输入有效的 http/https 漫画网页或章节网址');
      return;
    }
    setDlUrl(norm);
    setDlInspecting(true);
    setDlInspectError(null);
    setDlInspectData(null);
    setDlSelectedChapterIds([]);
    try {
      const data = await inspectMangaUrlRaw(norm);
      setDlInspectData(data);
      if (data.title && !dlTitle.trim()) {
        setDlTitle(data.title);
      }
      if (!data.ok) {
        setDlInspectError(data.error || '未能解析该网址的章节或图片');
      } else if (data.chapters.length > 0) {
        setDlSelectedChapterIds([data.chapters[0].id]);
      } else if (data.images.length === 0) {
        setDlInspectError(
          '当前页面未直接检测到章节目录或正片图片，可在下方粘贴图片链接、打包仅封面资料，或在浏览器纯净窗打开后使用浮窗「打包CBZ」。'
        );
      }
    } catch (err) {
      setDlInspectError(err instanceof Error ? err.message : String(err));
    } finally {
      setDlInspecting(false);
    }
  };

  const openDownloadModal = (item: PureMangaItem) => {
    const candidateUrls = [item.url, ...(item.links || []).map((l) => l.url)].filter(
      (u) => u && !isLocalPath(u) && /^https?:\/\//i.test(normalizeInputHttpUrl(u))
    );
    const initialUrl = candidateUrls[0] ? normalizeInputHttpUrl(candidateUrls[0]) : item.url;
    setDownloadTarget(item);
    setDlUrl(initialUrl);
    setDlTitle(item.title || '未命名漫画');
    setDlInspectData(null);
    setDlInspectError(null);
    setDlSelectedChapterIds([]);
    setDlManualUrlsText('');
    setDlProgress(null);
    setDlResult(null);
    if (/^https?:\/\//i.test(initialUrl)) {
      void inspectMangaForDownload(initialUrl);
    }
  };

  const handleBrowseCustomDownloadDir = async () => {
    const win = window as unknown as {
      __TAURI__?: {
        dialog?: {
          open?: (opts: { directory?: boolean; multiple?: boolean; title?: string }) => Promise<string | string[] | null>;
        };
      };
    };
    const openDlg = win.__TAURI__?.dialog?.open;
    if (!openDlg) return;
    try {
      const picked = await openDlg({ directory: true, multiple: false, title: '选择漫画压缩包保存目录' });
      if (typeof picked === 'string' && picked.trim()) {
        setDlCustomDir(picked.trim());
      }
    } catch (err) {
      onToast(`选择目录失败：${String(err)}`);
    }
  };

  const handleStartPackDownload = async (metadataOnly = false) => {
    if (!downloadTarget || dlPacking) return;
    const baseTitle = dlTitle.trim() || downloadTarget.title || '未命名漫画';
    const manualUrls = dlManualUrlsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => /^https?:\/\//i.test(s));

    setDlPacking(true);
    setDlResult(null);
    setDlProgress({ current: 0, total: 1, saved: 0, failed: 0, phase: '正在准备资源列表…' });

    try {
      const chaptersPayload: Array<{ folderName: string; urls: string[] }> = [];
      let directUrls: string[] = [];

      if (!metadataOnly) {
        if (manualUrls.length > 0) {
          directUrls = Array.from(new Set(manualUrls));
        } else if (dlInspectData?.chapters?.length && dlSelectedChapterIds.length > 0) {
          const picked = dlInspectData.chapters.filter((ch) => dlSelectedChapterIds.includes(ch.id));
          for (let i = 0; i < picked.length; i++) {
            const ch = picked[i];
            setDlProgress({
              current: i + 1,
              total: picked.length,
              saved: 0,
              failed: 0,
              phase: `正在解析章节页图 (${i + 1}/${picked.length})：${ch.label}`,
            });
            try {
              const chData = await inspectMangaUrlRaw(ch.url);
              let imgs = [...(chData.images || [])];
              if (dlFollowNextPages && chData.nextPageUrl) {
                const seenPages = new Set<string>([ch.url]);
                let nextUrl: string | null | undefined = chData.nextPageUrl;
                let step = 0;
                while (nextUrl && !seenPages.has(nextUrl) && step < 14) {
                  seenPages.add(nextUrl);
                  step += 1;
                  const pg = await inspectMangaUrlRaw(nextUrl);
                  for (const u of pg.images || []) {
                    if (!imgs.includes(u)) imgs.push(u);
                  }
                  nextUrl = pg.nextPageUrl;
                }
              }
              imgs = Array.from(new Set(imgs));
              if (imgs.length > 0) {
                chaptersPayload.push({
                  folderName: `${String(i + 1).padStart(3, '0')}_${ch.label || ch.title || 'chapter'}`,
                  urls: imgs,
                });
              }
            } catch {
              // skip failed chapter inspection
            }
          }
        } else if (dlInspectData?.images?.length) {
          const seenImg = new Set<string>(dlInspectData.images);
          directUrls = [...dlInspectData.images];
          if (dlFollowNextPages && dlInspectData.nextPageUrl) {
            const seenPages = new Set<string>([dlInspectData.url || dlUrl]);
            let nextUrl: string | null | undefined = dlInspectData.nextPageUrl;
            let step = 0;
            while (nextUrl && !seenPages.has(nextUrl) && step < 14) {
              seenPages.add(nextUrl);
              step += 1;
              setDlProgress({
                current: step,
                total: 15,
                saved: 0,
                failed: 0,
                phase: `正在扫描分页图片（第 ${step + 1} 页）…`,
              });
              try {
                const pg = await inspectMangaUrlRaw(nextUrl);
                for (const u of pg.images || []) {
                  if (!seenImg.has(u)) {
                    seenImg.add(u);
                    directUrls.push(u);
                  }
                }
                nextUrl = pg.nextPageUrl;
              } catch {
                break;
              }
            }
          }
        }

        if (chaptersPayload.length === 0 && directUrls.length === 0) {
          onToast('未获取到可下载的图片链接，请先勾选章节、粘贴图片地址，或点击「仅打包封面与资料」');
          setDlProgress(null);
          return;
        }
      }

      const comicMeta = {
        title: baseTitle,
        author: downloadTarget.author || '',
        summary: downloadTarget.description || '',
        tags: (downloadTarget.tags || []).join(', '),
        url: dlUrl || downloadTarget.url,
      };
      const comicXml = `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo>\n  <Title>${escapeXmlText(
        comicMeta.title
      )}</Title>\n  <Writer>${escapeXmlText(comicMeta.author)}</Writer>\n  <Summary>${escapeXmlText(
        comicMeta.summary
      )}</Summary>\n  <Genre>${escapeXmlText(comicMeta.tags)}</Genre>\n  <Web>${escapeXmlText(
        comicMeta.url
      )}</Web>\n</ComicInfo>\n`;

      const invoke = getTauriInvoke();
      if (invoke) {
        if (metadataOnly && downloadTarget.coverUrl && /^https?:\/\//i.test(downloadTarget.coverUrl)) {
          directUrls = [downloadTarget.coverUrl];
        }
        const totalImages =
          chaptersPayload.reduce((acc, ch) => acc + ch.urls.length, 0) + directUrls.length;
        setDlProgress({
          current: 0,
          total: Math.max(1, totalImages),
          saved: 0,
          failed: 0,
          phase: metadataOnly ? '正在生成 本地漫画资料包…' : `正在下载并打包 ${totalImages} 张图片…`,
        });

        let unlisten: (() => void) | null = null;
        const win = window as unknown as {
          __TAURI__?: {
            event?: {
              listen?: (ev: string, cb: (e: { payload?: unknown }) => void) => Promise<() => void>;
            };
          };
        };
        if (win.__TAURI__?.event?.listen) {
          try {
            unlisten = await win.__TAURI__.event.listen('manga-download-progress', (ev) => {
              const p = ev.payload as Partial<MangaDownloadProgress> | undefined;
              if (p && typeof p.current === 'number') {
                setDlProgress({
                  current: p.current,
                  total: Math.max(1, p.total || totalImages),
                  saved: p.saved || 0,
                  failed: p.failed || 0,
                  phase: `正在打包图片 (${p.current}/${p.total || totalImages})…`,
                });
              }
            });
          } catch {
            // ignore listener error
          }
        }

        try {
          const saveRes = (await invoke('cmd_pack_manga_download', {
            title: baseTitle,
            format: dlFormat,
            referer: dlUrl || downloadTarget.url,
            customDir: dlCustomDir.trim() || null,
            comicMetaJson: JSON.stringify(comicMeta),
            chapters: chaptersPayload,
            directUrls,
          })) as MangaDownloadSaveResult;

          const fileName = saveRes.filePath.split(/[\\/]/).pop() || `${baseTitle}.${dlFormat}`;
          setDlResult({
            fileName,
            filePath: saveRes.filePath,
            bytes: saveRes.bytes,
            savedCount: saveRes.savedCount,
            failedCount: saveRes.failedCount,
          });
          onToast(`打包完成：已保存至 ${saveRes.filePath}`);

          if (dlAppendLinkOnSave && saveRes.filePath) {
            const existing = sanitizeExtraLinks(downloadTarget.links);
            if (!existing.some((lk) => lk.url === saveRes.filePath)) {
              const updatedLinks: LinkItem[] = [
                ...existing,
                { label: `本地${dlFormat.toUpperCase()}`, url: saveRes.filePath },
              ];
              onUpdateItem({
                ...downloadTarget,
                links: updatedLinks,
                updatedAt: Date.now(),
              });
              setDownloadTarget((prev) => (prev ? { ...prev, links: updatedLinks } : prev));
            }
          }
        } finally {
          if (unlisten) {
            try {
              unlisten();
            } catch {
              // ignore
            }
          }
        }
        return;
      }

      // Web browser mode: fetch via /api/manga-download-image and pack with JSZip
      const zip = new JSZip();
      zip.file('ComicInfo.xml', comicXml);

      const tasks: Array<{ name: string; url: string }> = [];
      for (const ch of chaptersPayload) {
        const folder = sanitizeArchiveSegment(ch.folderName, 'chapter');
        ch.urls.forEach((u, idx) => {
          tasks.push({ name: `${folder}/${String(idx + 1).padStart(3, '0')}`, url: u });
        });
      }
      directUrls.forEach((u, idx) => {
        tasks.push({ name: String(idx + 1).padStart(3, '0'), url: u });
      });

      let savedCount = 0;
      let failedCount = 0;

      if (metadataOnly) {
        const cid = downloadTarget.localCoverId || downloadTarget.id;
        const cachedDataUrl = cid ? getCachedLocalCoverUrl(cid) || (await loadLocalCoverUrl(cid)) : '';
        if (cachedDataUrl && cachedDataUrl.startsWith('data:image/')) {
          const base64 = cachedDataUrl.split(',')[1] || '';
          const extMatch = cachedDataUrl.match(/^data:image\/([a-z0-9+]+)/i);
          const ext = extMatch?.[1]?.toLowerCase() === 'jpeg' ? 'jpg' : extMatch?.[1]?.toLowerCase() || 'webp';
          if (base64) {
            zip.file(`000_cover.${ext}`, base64, { base64: true });
            savedCount += 1;
          }
        } else if (downloadTarget.coverUrl && /^https?:\/\//i.test(downloadTarget.coverUrl)) {
          tasks.push({ name: '000_cover', url: downloadTarget.coverUrl });
        }
      }

      for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i];
        setDlProgress({
          current: i + 1,
          total: Math.max(1, tasks.length),
          saved: savedCount,
          failed: failedCount,
          phase: `正在抓取图片 (${i + 1}/${tasks.length})…`,
        });
        try {
          const resp = await fetch('/api/manga-download-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: task.url,
              referer: dlUrl || downloadTarget.url,
            }),
          });
          if (!resp.ok) {
            failedCount += 1;
            continue;
          }
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          const buf = await resp.arrayBuffer();
          if (buf.byteLength < 256) {
            failedCount += 1;
            continue;
          }
          const ext = ct.includes('png')
            ? 'png'
            : ct.includes('webp')
              ? 'webp'
              : ct.includes('gif')
                ? 'gif'
                : 'jpg';
          zip.file(`${task.name}.${ext}`, buf);
          savedCount += 1;
        } catch {
          failedCount += 1;
        }
      }

      if (tasks.length > 0 && savedCount === 0 && !metadataOnly) {
        onToast('未能抓取到有效图片（站点可能限制访问，可尝试浏览器纯净窗悬浮栏「打包CBZ」）');
        return;
      }

      setDlProgress({
        current: tasks.length,
        total: Math.max(1, tasks.length),
        saved: savedCount,
        failed: failedCount,
        phase: '正在生成本地压缩包…',
      });

      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
      const fileName = `${sanitizeArchiveSegment(baseTitle, 'manga')}.${dlFormat}`;
      downloadBlobFile(fileName, blob);
      setDlResult({
        fileName,
        bytes: blob.size,
        savedCount,
        failedCount,
      });
      onToast(`已导出本地压缩包 ${fileName}`);
    } catch (err) {
      onToast(`打包下载失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setDlPacking(false);
    }
  };

  const handleAddSiteBookmark = () => {
    const normUrl = normalizeInputHttpUrl(siteUrlDraft);
    if (!normUrl || !safeHref(normUrl)) {
      onToast('请输入有效的 http 或 https 网站网址');
      return;
    }
    const cleanName = siteNameDraft.trim() || getHostLabel(normUrl);
    const key = normalizeMangaSiteCompareKey(normUrl);
    const existing = savedSites.find((s) => normalizeMangaSiteCompareKey(s.url) === key);
    if (existing) {
      setAddSiteModalOpen(false);
      setSiteNameDraft('');
      setSiteUrlDraft('');
      handleOpenSavedSite(existing);
      onToast(`网站「${existing.name}」已在列表中，已为你打开`);
      return;
    }

    const newSite: MangaSiteBookmark = {
      id: `msite-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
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

  const handleQuickCollectMangaWork = async (work: MangaSiteWorkPreview) => {
    const existing = findExistingMangaInLibrary(work);
    if (existing) {
      onToast(`《${existing.title}》已在纯漫画库中`);
      return;
    }
    const workKey = work.url || work.id;
    if (collectingWorkKeys.has(workKey)) return;

    setCollectingWorkKeys((prev) => new Set(prev).add(workKey));
    try {
      let preview: PreviewApiResponse | null = null;
      if (work.url) {
        try {
          preview = await requestMangaPreview(work.url);
        } catch {
          preview = null;
        }
      }

      const okPreview = preview && preview.ok ? preview : null;
      const finalUrl = normalizeInputHttpUrl(okPreview?.url || work.url);
      if (!finalUrl || !safeHref(finalUrl)) {
        onToast('该作品链接无效，无法收录');
        return;
      }

      const finalTitle = (work.title || okPreview?.title || getHostLabel(finalUrl) || '未命名漫画').trim();
      const finalAuthor = (work.author || okPreview?.author || '').trim() || undefined;
      const finalCoverRaw = normalizeCoverUrlInput(work.coverUrl || okPreview?.imageUrl || '');
      const rawCover = isSafeImageSrc(finalCoverRaw) ? finalCoverRaw : '';
      const finalDesc = (work.description || okPreview?.description || '').trim();
      const finalSiteName = (work.siteName || okPreview?.siteName || siteData?.siteName || getHostLabel(finalUrl)).trim();

      const now = Date.now();
      const id = `pm-${now}-${Math.random().toString(36).slice(2, 7)}`;
      const isDataCover = isDataImageUrl(rawCover);
      let localCoverId: string | undefined;
      if (isDataCover) {
        const saved = await saveLocalCoverFromDataUrl(id, rawCover);
        if (saved) {
          localCoverId = id;
          await refreshCachedCoverIds();
        }
      } else if (/^https?:\/\//i.test(rawCover)) {
        localCoverId = id;
        autoCachedIdsRef.current.add(id);
      }

      const mappedStatus: PureMangaStatus =
        work.statusLabel === '已完结'
          ? '已看完'
          : work.statusLabel === '连载中'
          ? '追更中'
          : '想看';

      const newItem: PureMangaItem = {
        id,
        url: finalUrl,
        links: [],
        title: finalTitle,
        author: finalAuthor,
        coverUrl: isDataCover ? '' : rawCover,
        localCoverId,
        coverAspectRatio: 0.72,
        siteName: finalSiteName,
        description: finalDesc,
        status: mappedStatus,
        unit: work.unit || '话',
        watched: 0,
        total: Math.max(1, work.totalCount || 1),
        tags: (work.tags || []).slice(0, 8),
        note: '',
        favorite: false,
        createdAt: now,
        updatedAt: now,
      };

      onAddItem(newItem);
      onToast(`已一键收录《${finalTitle}》到纯漫画板块`);

      if (!isDataCover && /^https?:\/\//i.test(rawCover)) {
        void cacheRemoteCoverLocally(id, rawCover, finalUrl).then((ok) => {
          setCoverVersions((prev) => ({ ...prev, [id]: (prev[id] || 0) + 1 }));
          if (ok) {
            void refreshCachedCoverIds();
          }
        });
      }
    } finally {
      setCollectingWorkKeys((prev) => {
        const next = new Set(prev);
        next.delete(workKey);
        return next;
      });
    }
  };

  cleanCollectHandlerRef.current = async (payload: MangaCleanWindowCollectPayload) => {
    const finalUrl = normalizeInputHttpUrl(payload.url);
    if (!finalUrl || !safeHref(finalUrl)) {
      onToast('纯净窗口返回的作品链接无效');
      return;
    }

    const pseudoWork: MangaSiteWorkPreview = {
      id: `clean-${Date.now()}`,
      url: finalUrl,
      title: (payload.title || '').trim(),
      author: (payload.author || '').trim() || undefined,
      coverUrl: (payload.coverUrl || '').trim(),
      description: (payload.description || '').trim() || undefined,
      siteName: (payload.siteName || '').trim() || getHostLabel(finalUrl),
      tags: Array.isArray(payload.tags) ? payload.tags : [],
      statusLabel: (payload.statusLabel || '').trim() || undefined,
    };

    const existing = findExistingMangaInLibrary(pseudoWork);
    if (existing) {
      onToast(`《${existing.title}》已在纯漫画库中`);
      return;
    }

    let preview: PreviewApiResponse | null = null;
    if (!pseudoWork.title || (!pseudoWork.coverUrl && !payload.coverDataUrl)) {
      try {
        preview = await requestMangaPreview(finalUrl);
      } catch {
        preview = null;
      }
    }
    const okPreview = preview && preview.ok ? preview : null;

    const finalTitle = (
      pseudoWork.title ||
      okPreview?.title ||
      getHostLabel(finalUrl) ||
      '未命名漫画'
    ).trim();
    const finalAuthor = (pseudoWork.author || okPreview?.author || '').trim() || undefined;
    const rawDataCover =
      payload.coverDataUrl && isDataImageUrl(payload.coverDataUrl) ? payload.coverDataUrl : '';
    const remoteCoverRaw = normalizeCoverUrlInput(pseudoWork.coverUrl || okPreview?.imageUrl || '');
    const remoteCover =
      remoteCoverRaw && !isDataImageUrl(remoteCoverRaw) && isSafeImageSrc(remoteCoverRaw)
        ? remoteCoverRaw
        : '';
    const finalDesc = (pseudoWork.description || okPreview?.description || '').trim();
    const finalSiteName = (
      pseudoWork.siteName ||
      okPreview?.siteName ||
      getHostLabel(finalUrl)
    ).trim();

    const now = Date.now();
    const id = `pm-${now}-${Math.random().toString(36).slice(2, 7)}`;
    let localCoverId: string | undefined;

    if (rawDataCover) {
      const saved = await saveLocalCoverFromDataUrl(id, rawDataCover);
      if (saved) {
        localCoverId = id;
        await refreshCachedCoverIds();
      }
    } else if (remoteCover) {
      localCoverId = id;
      autoCachedIdsRef.current.add(id);
    }

    const mappedStatus: PureMangaStatus =
      pseudoWork.statusLabel === '已完结'
        ? '已看完'
        : pseudoWork.statusLabel === '连载中'
        ? '追更中'
        : '想看';

    const newItem: PureMangaItem = {
      id,
      url: finalUrl,
      links: [],
      title: finalTitle,
      author: finalAuthor,
      coverUrl: remoteCover,
      localCoverId,
      coverAspectRatio: 0.72,
      siteName: finalSiteName,
      description: finalDesc,
      status: mappedStatus,
      unit: '话',
      watched: 0,
      total: 1,
      tags: (pseudoWork.tags || []).slice(0, 8),
      note: '',
      favorite: false,
      createdAt: now,
      updatedAt: now,
    };

    onAddItem(newItem);
    onToast(`已从纯净窗口一键收录《${finalTitle}》到纯漫画板块`);

    if (remoteCover) {
      void cacheRemoteCoverLocally(id, remoteCover, finalUrl).then((ok) => {
        if (ok) {
          setCoverVersions((prev) => ({ ...prev, [id]: (prev[id] || 0) + 1 }));
          void refreshCachedCoverIds();
        }
      });
    }
  };

  cleanPackHandlerRef.current = (payload: MangaCleanPackPayload) => {
    const rawUrl = normalizeInputHttpUrl(payload.url || '');
    if (!rawUrl) return;
    const urlKey = normalizeMangaSiteCompareKey(rawUrl);
    const titleLower = (payload.title || '').trim().toLowerCase();
    const matched = items.find((it) => {
      if (urlKey && it.url && normalizeMangaSiteCompareKey(it.url) === urlKey) return true;
      if (urlKey && (it.links || []).some((lk) => lk.url && normalizeMangaSiteCompareKey(lk.url) === urlKey)) {
        return true;
      }
      if (titleLower && it.title.trim().toLowerCase() === titleLower) return true;
      return false;
    });

    const targetItem: PureMangaItem = matched || {
      id: `pm-pack-${Date.now()}`,
      url: rawUrl,
      links: [],
      title: (payload.title || '').trim() || getHostLabel(rawUrl) || '未命名漫画',
      coverUrl: '',
      siteName: getHostLabel(rawUrl),
      description: '',
      status: '想看',
      unit: '话',
      watched: 0,
      total: 1,
      tags: [],
      note: '',
      favorite: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    const imgUrls = Array.isArray(payload.urls)
      ? payload.urls.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u))
      : [];

    setDownloadTarget(targetItem);
    setDlUrl(rawUrl);
    setDlTitle((payload.title || targetItem.title || '未命名漫画').trim());
    setDlInspectData(null);
    setDlInspectError(null);
    setDlSelectedChapterIds([]);
    setDlManualUrlsText(imgUrls.join('\n'));
    setDlProgress(null);
    setDlResult(null);

    if (imgUrls.length > 0) {
      onToast(`已从纯净窗提取 ${imgUrls.length} 张漫画页图，可直接点击「开始打包下载」`);
    } else {
      void inspectMangaForDownload(rawUrl);
    }
  };

  const handleFillDraftFromSiteWork = (work: MangaSiteWorkPreview) => {
    setSiteBrowserOpen(false);
    setUrlInput(work.url || '');
    setResolvedUrl(work.url || '');
    setTitleInput(work.title || '');
    setAuthorInput(work.author || '');
    setCoverInput(work.coverUrl || '');
    setSiteNameInput(work.siteName || siteData?.siteName || getHostLabel(work.url));
    setDescInput(work.description || '');
    setTagsInput((work.tags || []).slice(0, 8).join(' '));
    setUnitInput(work.unit || '话');
    setTotalInput(Math.max(1, work.totalCount || 1));
    setStatusInput(
      work.statusLabel === '已完结'
        ? '已看完'
        : work.statusLabel === '连载中'
        ? '追更中'
        : '想看'
    );
    setHasPreviewPanel(true);
    if (work.url) {
      void fetchPreviewFromUrl(work.url, true, true);
    }
  };

  const draftPreviewWidth = Math.max(148, Math.min(400, Math.round(208 * (draftRatio || 0.75))));
  const editPreviewWidth = Math.max(130, Math.min(280, Math.round(192 * (editRatio || 0.75))));
  const safeCardHeight = clampCardHeight(cardHeight);
  const isCompactCard = safeCardHeight < 345;

  return (
    <div className="space-y-5 max-w-[1600px] mx-auto">
      {/* Top Quick-Add Pure Manga Block */}
      <section className="bg-white border border-zinc-200/90 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-pink-500 via-rose-500 to-amber-500 text-white flex items-center justify-center shrink-0 shadow-xs">
              <BookImage className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-editorial text-base sm:text-lg font-bold text-zinc-900">
                添加纯漫画区块
              </h2>
              <p className="text-xs text-zinc-500">
                预览图会自动独立保存到本地图库（与 JSON 备份文件分离，不占 JSON 体积），并按画面比例横向铺满显示
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {items.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void handleRefreshAllCovers()}
                  disabled={isSyncingCovers}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-emerald-50/80 border border-emerald-200 rounded-lg text-emerald-800 hover:bg-emerald-100/70 transition-colors"
                  title="刷新所有封面并保存至本地独立图库"
                >
                  <RefreshCw className={`w-3.5 h-3.5 text-emerald-600 ${isSyncingCovers ? 'animate-spin' : ''}`} />
                  <span>刷新封面</span>
                  <span className="font-mono-num text-[11px] text-emerald-700/80">
                    ({localCachedCount}/{items.length})
                  </span>
                </button>
              </>
            )}
            {isTauriEnv && (
              <button
                type="button"
                onClick={() => void handleOpenLocalCoversDir()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-700 hover:bg-zinc-100 transition-colors"
                title="打开本地数据与 manga_covers 独立封面目录"
              >
                <FolderOpen className="w-3.5 h-3.5 text-amber-600" />
                <span>封面目录</span>
              </button>
            )}
            <button
              type="button"
              onClick={handlePasteClipAndFetch}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-700 hover:bg-zinc-100 transition-colors"
              title="从剪贴板读取网址并自动抓取"
            >
              <ClipboardPaste className="w-3.5 h-3.5 text-pink-600" />
              <span>粘贴链接并读取</span>
            </button>
            {!hasPreviewPanel && (
              <button
                type="button"
                onClick={() => setHasPreviewPanel(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-lg text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50 transition-colors"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>手动展开填写</span>
              </button>
            )}
          </div>
        </div>

        {/* URL Input Bar */}
        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
          <div className="relative flex-1 min-w-[220px]">
            <Link2 className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text')?.trim();
                if (pasted && /^https?:\/\//i.test(pasted)) {
                  window.setTimeout(() => {
                    void fetchPreviewFromUrl(pasted, true);
                  }, 10);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void fetchPreviewFromUrl(urlInput);
                }
              }}
              placeholder="填入主漫画网页网址链接（例如 https://...），粘贴或回车自动读取预览图与名称"
              className="w-full pl-9 pr-8 py-2.5 text-xs sm:text-sm bg-zinc-50 border border-zinc-200 rounded-xl focus:outline-none focus:border-pink-400 focus:bg-white transition-colors"
            />
            {urlInput && (
              <button
                type="button"
                onClick={() => setUrlInput('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                title="清空网址"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => void fetchPreviewFromUrl(urlInput)}
            disabled={isFetching}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-medium bg-zinc-900 text-white rounded-xl hover:bg-zinc-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {isFetching ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-pink-300" />
                <span>读取网页中…</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 text-pink-400" />
                <span>读取预览图与名称</span>
              </>
            )}
          </button>
        </div>

        {/* Saved Manga Websites Strip */}
        <div className="flex items-center gap-1.5 flex-wrap pt-0.5 text-xs">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 mr-0.5">
            <Compass className="w-3.5 h-3.5 text-pink-600" />
            <span>常用网站{isTauriEnv ? '（纯净窗 · 自动沿用插件与登录态）' : ''}:</span>
          </span>

          {savedSites.map((site) => (
            <div
              key={site.id}
              className="group/msite inline-flex items-center rounded-lg border border-zinc-200 bg-zinc-50/90 hover:border-pink-300 hover:bg-pink-50/70 transition-colors overflow-hidden"
            >
              <button
                type="button"
                onClick={() => handleOpenSavedSite(site)}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-2 py-1 text-[11px] font-medium text-zinc-700 hover:text-pink-700"
                title={
                  isTauriEnv
                    ? `在软件漫画纯净窗口打开 ${site.name}（${site.url}），自动加载浏览器插件与同步登录态，支持一键收录与打包CBZ`
                    : `站内打开 ${site.name}（${site.url}）浏览作品`
                }
              >
                <Globe className="w-3 h-3 text-pink-500 shrink-0" />
                <span>{site.name}</span>
              </button>
              <button
                type="button"
                onClick={() => handleDeleteSavedSite(site.id)}
                className="pr-1.5 pl-0.5 py-1 text-zinc-400 hover:text-rose-600 opacity-60 group-hover/msite:opacity-100 transition-opacity"
                title={`移除网站「${site.name}」`}
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setAddSiteModalOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-dashed border-zinc-300 hover:border-pink-400 hover:bg-pink-50/50 text-[11px] font-medium text-zinc-600 hover:text-pink-700 transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>添加网站</span>
          </button>

          {isTauriEnv && (
            <button
              type="button"
              onClick={() => {
                setCleanExtHelperOpen(true);
                void loadCleanWindowEnvStatus();
                void handlePrepareCleanWindowExtension(false);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:border-pink-300 hover:bg-pink-50/50 text-[11px] font-medium text-zinc-600 hover:text-pink-700 transition-colors"
              title="管理软件漫画纯净窗的浏览器插件继承与 Cookie 登录态同步"
            >
              <Puzzle className="w-3 h-3 text-pink-600" />
              <span>插件与登录态同步</span>
              {(extOverview || syncedCookiesSummary.length > 0) && (
                <span className="font-mono-num text-[10px] text-zinc-400">
                  ({extOverview ? extOverview.extensions.filter((e) => e.enabled).length : 0}插件/{syncedCookiesSummary.length}站点)
                </span>
              )}
            </button>
          )}
        </div>

        {/* Live Preview & Add Confirmation Form */}
        {hasPreviewPanel && (
          <form
            onSubmit={(e) => void handleConfirmAdd(e)}
            className="border-t border-zinc-100 pt-4 flex flex-col md:flex-row gap-4 items-start"
          >
            {/* Left Full-View Cover Preview Box (Auto-widens to image ratio) */}
            <div className="space-y-2 shrink-0 max-w-full" style={{ width: `${draftPreviewWidth}px` }}>
              <div className="relative h-52 w-full rounded-xl overflow-hidden border border-zinc-200 bg-zinc-50 shadow-xs flex items-center justify-center">
                <CoverImage
                  coverUrl={coverInput}
                  pageUrl={resolvedUrl || urlInput}
                  title={titleInput}
                  fit="cover"
                  onAspectRatio={(r) => setDraftRatio(r)}
                />
                {isFetching && (
                  <div className="absolute inset-0 bg-white/75 backdrop-blur-[1px] flex flex-col items-center justify-center gap-1.5 text-xs text-zinc-600">
                    <Loader2 className="w-5 h-5 animate-spin text-pink-600" />
                    <span>抓取封面中</span>
                  </div>
                )}
              </div>

              <label className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-medium bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-600 hover:bg-zinc-100 cursor-pointer transition-colors">
                <Upload className="w-3 h-3 text-pink-600" />
                <span>上传本地封面</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUploadLocalCover(file, 'draft');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {/* Right Metadata Fields */}
            <div className="space-y-3 flex-1 min-w-0 w-full">
              {fetchError && (
                <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  {fetchError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    漫画名称 <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    placeholder="自动读取网页标题，也可手动修改漫画名称"
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 focus:bg-white font-medium text-zinc-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">作者</label>
                  <input
                    type="text"
                    list="pure-manga-authors-list"
                    value={authorInput}
                    onChange={(e) => setAuthorInput(e.target.value)}
                    placeholder="填写漫画作者 / 画师（选填）"
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 focus:bg-white text-zinc-900"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    预览图片地址（保存时自动本地化，不进 JSON）
                  </label>
                  <div className="relative">
                    <ImageIcon className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={coverInput}
                      onChange={(e) => setCoverInput(e.target.value)}
                      placeholder="https://...（留空则显示文字封面）"
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 focus:bg-white"
                    />
                  </div>
                  {isDataImageUrl(coverInput) && (
                    <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-center justify-between gap-2 flex-wrap">
                      <span>
                        已载入图片（约 <strong className="font-mono-num">{getDataImageKb(coverInput)} KB</strong>），添加后将自动独立存到本地图库，不会写进 JSON
                      </span>
                      <button
                        type="button"
                        onClick={() => setCoverInput('')}
                        className="px-1.5 py-0.5 rounded bg-white border border-emerald-300 text-rose-700 hover:bg-rose-50 shrink-0"
                      >
                        清空
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    主站名称 / 平台
                  </label>
                  <input
                    type="text"
                    value={siteNameInput}
                    onChange={(e) => setSiteNameInput(e.target.value)}
                    placeholder="例如 哔哩哔哩漫画 / MangaDex"
                    className="w-full px-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 focus:bg-white"
                  />
                </div>
              </div>

              {/* Extra / Multiple Browsing URLs */}
              <div className="bg-zinc-50/70 border border-zinc-200/80 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-700">
                    <Globe className="w-3.5 h-3.5 text-pink-600" />
                    更多浏览网址（可添加多个镜像站 / 生肉 / 汉化 / 备用地址）
                  </span>
                  <button
                    type="button"
                    onClick={() => setExtraLinksInput((prev) => [...prev, { label: '', url: '' }])}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-white border border-zinc-200 rounded-md text-zinc-700 hover:border-pink-300 hover:text-pink-700 transition-colors"
                  >
                    <Plus className="w-3 h-3" />
                    <span>添加网址</span>
                  </button>
                </div>

                {extraLinksInput.length === 0 ? (
                  <p className="text-[11px] text-zinc-400">
                    暂无附加网址；如需同时保存多个阅读/镜像链接，点击右上角「添加网址」即可
                  </p>
                ) : (
                  <div className="space-y-2">
                    {extraLinksInput.map((lk, idx) => (
                      <div key={idx} className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
                        <input
                          type="text"
                          value={lk.label}
                          onChange={(e) =>
                            setExtraLinksInput((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item))
                            )
                          }
                          placeholder={`站点名 ${idx + 1}（如 镜像/生肉）`}
                          className="w-32 sm:w-36 px-2.5 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                        />
                        <input
                          type="url"
                          value={lk.url}
                          onChange={(e) =>
                            setExtraLinksInput((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item))
                            )
                          }
                          placeholder="https://..."
                          className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (lk.url.trim()) {
                              void fetchPreviewFromUrl(lk.url, false, true);
                            }
                          }}
                          disabled={!lk.url.trim() || isFetching}
                          className="px-2 py-1.5 text-[11px] bg-white border border-zinc-200 rounded-lg text-zinc-600 hover:text-pink-700 disabled:opacity-40 shrink-0"
                          title="从该备用网址读取封面预览图"
                        >
                          抓封面
                        </button>
                        <button
                          type="button"
                          onClick={() => setExtraLinksInput((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-zinc-400 hover:text-rose-600 shrink-0"
                          title="移除此网址"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">观看状态</label>
                  <select
                    value={statusInput}
                    onChange={(e) => setStatusInput(e.target.value as PureMangaStatus)}
                    className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">已读数量</label>
                  <input
                    type="number"
                    min={0}
                    value={watchedInput}
                    onChange={(e) => setWatchedInput(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">总话 / 卷数</label>
                  <input
                    type="number"
                    min={1}
                    value={totalInput}
                    onChange={(e) => setTotalInput(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-2.5 py-1.5 text-xs font-mono-num bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">计量单位</label>
                  <select
                    value={unitInput}
                    onChange={(e) => setUnitInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    标签（支持多选下方已有标签，或空格/逗号分隔新标签）
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="例如：纯爱 短篇 全彩"
                    className="w-full px-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 focus:bg-white"
                  />
                  {allTags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                      {allTags.map((t) => {
                        const selected = parseTags(tagsInput).includes(t.tag);
                        return (
                          <button
                            key={`draft-tag-${t.tag}`}
                            type="button"
                            onClick={() => toggleDraftTag(t.tag)}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
                              selected
                                ? 'bg-pink-600 text-white border-pink-600 font-medium'
                                : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:border-pink-300 hover:text-pink-700'
                            }`}
                          >
                            {selected && <Check className="w-2.5 h-2.5" />}
                            <span>#{t.tag}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">个人备注</label>
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="记录看点、更新频率或版本说明"
                    className="w-full px-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 focus:bg-white"
                  />
                </div>
              </div>

              {descInput && (
                <p className="text-[11px] text-zinc-500 bg-zinc-50 border border-zinc-100 rounded-lg px-3 py-2 line-clamp-2">
                  网页简介：{descInput}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={resetDraft}
                  className="px-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg text-zinc-600 hover:bg-zinc-50"
                >
                  取消 / 清空
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium bg-pink-600 text-white rounded-lg hover:bg-pink-700 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>确认添加到纯漫画</span>
                </button>
              </div>
            </div>
          </form>
        )}
      </section>

      {/* Filter, Search & Card Height Customizer Bar */}
      <section className="bg-white border border-zinc-200/90 rounded-2xl px-4 py-3 flex items-center justify-between flex-wrap gap-3 shadow-xs">
        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              { key: 'all', label: '全部' },
              { key: 'favorite', label: '收藏' },
              { key: '追更中', label: '追更中' },
              { key: '养肥中', label: '养肥中' },
              { key: '想看', label: '想看' },
              { key: '已看完', label: '已看完' },
              { key: '搁置', label: '搁置' },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.key;
            const cnt = statusCounts[tab.key];
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'bg-zinc-100/80 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                }`}
              >
                {tab.key === 'favorite' && (
                  <Star className={`w-3 h-3 ${active ? 'text-amber-300 fill-amber-300' : 'text-amber-500'}`} />
                )}
                <span>{tab.label}</span>
                <span className={`font-mono-num text-[11px] ${active ? 'text-zinc-300' : 'text-zinc-400'}`}>
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap ml-auto">
          {allAuthors.length > 0 && (
            <div className="relative" ref={authorMenuRef}>
              <button
                type="button"
                onClick={() => setAuthorMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                  authorMenuOpen || authorFilters.length > 0
                    ? 'bg-sky-50/85 border-sky-300 text-sky-900 font-medium'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:border-zinc-300'
                }`}
              >
                <User className="w-3.5 h-3.5 text-sky-600" />
                <span>
                  {authorFilters.length > 0
                    ? `作者 (已选 ${authorFilters.length})`
                    : `全部作者 (${allAuthors.length})`}
                </span>
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </button>

              {authorMenuOpen && (
                <div className="absolute right-0 top-full mt-2 z-40 w-64 bg-white border border-zinc-200 rounded-xl shadow-lg p-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                    <span className="font-semibold text-zinc-900">按作者筛选</span>
                    {authorFilters.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setAuthorFilters([])}
                        className="text-[11px] text-sky-600 hover:text-sky-800"
                      >
                        清空 ({authorFilters.length})
                      </button>
                    )}
                  </div>

                  {allAuthors.length >= 5 && (
                    <div className="relative">
                      <Search className="w-3 h-3 text-zinc-400 absolute left-2 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={authorSearchQuery}
                        onChange={(e) => setAuthorSearchQuery(e.target.value)}
                        placeholder="搜索作者…"
                        className="w-full pl-6 pr-6 py-1 text-[11px] bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-sky-400"
                      />
                      {authorSearchQuery && (
                        <button
                          type="button"
                          onClick={() => setAuthorSearchQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  )}

                  <div className="max-h-52 overflow-y-auto space-y-1 pr-0.5">
                    {filteredAuthorOptions.length === 0 ? (
                      <div className="py-3 text-center text-[11px] text-zinc-400">未找到匹配作者</div>
                    ) : (
                      filteredAuthorOptions.map((item) => {
                        const checked = authorFilters.includes(item.author);
                        return (
                          <button
                            key={`filter-author-${item.author}`}
                            type="button"
                            onClick={() => toggleFilterAuthor(item.author)}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
                              checked ? 'bg-sky-50 text-sky-900 font-medium' : 'hover:bg-zinc-50 text-zinc-700'
                            }`}
                          >
                            <span className="inline-flex items-center gap-2 min-w-0">
                              <span
                                className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                                  checked ? 'bg-sky-600 border-sky-600 text-white' : 'border-zinc-300 bg-white'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5" />}
                              </span>
                              <span className="truncate">{item.author}</span>
                            </span>
                            <span className="font-mono-num text-[11px] text-zinc-400">{item.count}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {allTags.length > 0 && (
            <div className="relative" ref={tagMenuRef}>
              <button
                type="button"
                onClick={() => setTagMenuOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                  tagMenuOpen || tagFilters.length > 0
                    ? 'bg-pink-50/85 border-pink-300 text-pink-900 font-medium'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:border-zinc-300'
                }`}
              >
                <Tag className="w-3.5 h-3.5 text-pink-600" />
                <span>{tagFilters.length > 0 ? `标签 (已选 ${tagFilters.length})` : `全部标签 (${allTags.length})`}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-60" />
              </button>

              {tagMenuOpen && (
                <div className="absolute right-0 top-full mt-2 z-40 w-64 bg-white border border-zinc-200 rounded-xl shadow-lg p-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                    <span className="font-semibold text-zinc-900">多选标签筛选</span>
                    {tagFilters.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setTagFilters([])}
                        className="text-[11px] text-pink-600 hover:text-pink-800"
                      >
                        清空 ({tagFilters.length})
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1 bg-zinc-50 p-1 rounded-lg border border-zinc-100 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setTagMatchMode('or')}
                      className={`flex-1 py-1 rounded-md transition-colors ${
                        tagMatchMode === 'or' ? 'bg-white text-zinc-900 font-medium shadow-xs' : 'text-zinc-500'
                      }`}
                    >
                      满足任一标签
                    </button>
                    <button
                      type="button"
                      onClick={() => setTagMatchMode('and')}
                      className={`flex-1 py-1 rounded-md transition-colors ${
                        tagMatchMode === 'and' ? 'bg-white text-zinc-900 font-medium shadow-xs' : 'text-zinc-500'
                      }`}
                    >
                      同时满足全部
                    </button>
                  </div>

                  <div className="max-h-52 overflow-y-auto space-y-1 pr-0.5">
                    {allTags.map((t) => {
                      const checked = tagFilters.includes(t.tag);
                      return (
                        <button
                          key={`filter-tag-${t.tag}`}
                          type="button"
                          onClick={() => toggleFilterTag(t.tag)}
                          className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-left transition-colors ${
                            checked ? 'bg-pink-50 text-pink-900 font-medium' : 'hover:bg-zinc-50 text-zinc-700'
                          }`}
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <span
                              className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                                checked ? 'bg-pink-600 border-pink-600 text-white' : 'border-zinc-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5" />}
                            </span>
                            <span className="truncate">#{t.tag}</span>
                          </span>
                          <span className="font-mono-num text-[11px] text-zinc-400">{t.count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="筛选漫画名、作者、标签…"
              className="pl-8 pr-6 py-1 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-zinc-400 w-44 sm:w-52"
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
            onChange={(e) => setSortMode(e.target.value as 'createdDesc' | 'updatedDesc' | 'titleAsc')}
            className="px-2.5 py-1 bg-zinc-50 border border-zinc-200 rounded-lg text-xs text-zinc-700 focus:outline-none"
          >
            <option value="createdDesc">最近添加 ↓</option>
            <option value="updatedDesc">最近更新 ↓</option>
            <option value="titleAsc">名称排序 A-Z</option>
          </select>

          {/* Custom Card Height Popover */}
          <div className="relative" ref={heightMenuRef}>
            <button
              type="button"
              onClick={() => setHeightMenuOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                heightMenuOpen || safeCardHeight !== DEFAULT_MANGA_CARD_HEIGHT
                  ? 'bg-pink-50/80 border-pink-300 text-pink-900 font-medium'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:border-zinc-300'
              }`}
              title="自定义漫画卡片高度（横向宽度随图片比例自动拓宽至边界）"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-pink-600" />
              <span>卡片高度</span>
              <span className="font-mono-num text-[11px] text-zinc-500">{safeCardHeight}px</span>
            </button>

            {heightMenuOpen && (
              <div className="absolute right-0 top-full mt-2 z-40 w-[290px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3.5 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                  <span className="font-semibold text-zinc-900">自定义纯漫画卡片高度</span>
                  {safeCardHeight !== DEFAULT_MANGA_CARD_HEIGHT && (
                    <button
                      type="button"
                      onClick={() => setCardHeight(DEFAULT_MANGA_CARD_HEIGHT)}
                      className="inline-flex items-center gap-1 text-[11px] text-pink-600 hover:text-pink-800"
                    >
                      <RotateCcw className="w-3 h-3" /> 恢复默认
                    </button>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-zinc-700 font-medium">
                      <MoveVertical className="w-3.5 h-3.5 text-pink-600" />
                      高度设置
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        min={MIN_MANGA_CARD_HEIGHT}
                        max={MAX_MANGA_CARD_HEIGHT}
                        step={10}
                        value={cardHeight}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          if (Number.isFinite(val)) setCardHeight(val);
                        }}
                        onBlur={() => setCardHeight((h) => clampCardHeight(h))}
                        className="w-16 px-1.5 py-0.5 text-right font-mono-num bg-zinc-50 border border-zinc-200 rounded text-zinc-800 focus:outline-none focus:border-pink-400"
                      />
                      <span className="text-[11px] text-zinc-400">px</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={MIN_MANGA_CARD_HEIGHT}
                    max={MAX_MANGA_CARD_HEIGHT}
                    step={10}
                    value={safeCardHeight}
                    onChange={(e) => setCardHeight(Number(e.target.value))}
                    className="w-full accent-pink-600"
                  />
                </div>

                <div className="pt-1.5 border-t border-zinc-100 space-y-1.5">
                  <div className="text-[11px] text-zinc-400">快速高度预设</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { label: '紧凑', h: 320 },
                        { label: '标准', h: 420 },
                        { label: '大图', h: 540 },
                        { label: '巨幕', h: 660 },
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
                  卡片横向宽度会按实际预览图比例铺满至卡片左右边界，完整显示画面不留白边。
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Pure Manga Gallery */}
      {filteredItems.length === 0 ? (
        <div className="bg-white border border-dashed border-zinc-300 rounded-2xl py-16 px-6 text-center space-y-2">
          <BookImage className="w-10 h-10 text-zinc-300 mx-auto" />
          <p className="text-sm font-medium text-zinc-700">
            {items.length === 0 ? '纯漫画板块暂无条目' : '当前筛选条件下暂无匹配的漫画'}
          </p>
          <p className="text-xs text-zinc-400">
            {items.length === 0
              ? '在上方填入任意漫画网页链接，即可自动抓取完整预览图并独立保存到本地图库'
              : '可尝试切换状态、作者、标签或清空关键词'}
          </p>
          {items.length > 0 && (statusFilter !== 'all' || authorFilters.length > 0 || tagFilters.length > 0 || localSearch.trim()) && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>重置全部筛选</span>
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap gap-4 items-stretch">
          {filteredItems.map((item) => {
            const coverId = item.localCoverId || item.id;
            return (
              <PureMangaCard
                key={item.id}
                item={item}
                safeCardHeight={safeCardHeight}
                isCompactCard={isCompactCard}
                liveRatio={coverRatios[item.id]}
                cacheVersion={coverVersions[coverId] || 0}
                isCachedLocally={cachedCoverIds.has(coverId)}
                isRefreshingCover={refreshingIds.has(item.id)}
                isLinksMenuOpen={openLinksCardId === item.id}
                selectedTags={tagFilters}
                selectedAuthors={authorFilters}
                onToggleLinksMenu={(id) => setOpenLinksCardId((cur) => (cur === id ? null : id))}
                onAspectRatio={recordCoverRatio}
                onOpenLink={handleOpenLink}
                onToggleFavorite={(it) =>
                  onUpdateItem({ ...it, favorite: !it.favorite, updatedAt: Date.now() })
                }
                onBumpProgress={handleBumpProgress}
                onFilterByTag={toggleFilterTag}
                onFilterByAuthor={toggleFilterAuthor}
                onRefreshCover={(it) => void handleRefreshItemCover(it)}
                onOpenQuickAddLink={(it) => {
                  setQuickLinkTarget(it);
                  setQuickLinkLabel('');
                  setQuickLinkUrl('');
                }}
                onOpenDownload={(it) => openDownloadModal(it)}
                onOpenEdit={(it) => {
                  setEditRatio(coverRatios[it.id] || it.coverAspectRatio || 0.75);
                  setEditingItem({
                    ...it,
                    links: sanitizeExtraLinks(it.links),
                  });
                }}
                onRequestDelete={(it) => setPendingDelete(it)}
              />
            );
          })}
        </div>
      )}

      {/* Quick-Add Extra Browsing URL Modal */}
      {quickLinkTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setQuickLinkTarget(null)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-100 flex items-center justify-between">
              <span className="font-semibold text-sm text-zinc-900 truncate">
                为《{quickLinkTarget.title}》添加浏览网址
              </span>
              <button
                type="button"
                onClick={() => setQuickLinkTarget(null)}
                className="p-1 text-zinc-400 hover:text-zinc-800 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmQuickAddLink} className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  站点名称 / 标签（选填，留空自动取域名）
                </label>
                <input
                  type="text"
                  value={quickLinkLabel}
                  onChange={(e) => setQuickLinkLabel(e.target.value)}
                  placeholder="例如：镜像站 / 生肉 / 汉化版"
                  className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  浏览网址 <span className="text-rose-500">*</span>
                </label>
                <input
                  type="url"
                  required
                  autoFocus
                  value={quickLinkUrl}
                  onChange={(e) => setQuickLinkUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full px-3 py-2 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setQuickLinkTarget(null)}
                  className="px-3 py-1.5 bg-white border border-zinc-200 rounded-lg text-zinc-600"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-pink-600 text-white font-medium rounded-lg hover:bg-pink-700"
                >
                  添加网址
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingItem && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setEditingItem(null)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between">
              <span className="font-semibold text-sm text-zinc-900">编辑纯漫画信息</span>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="p-1 text-zinc-400 hover:text-zinc-800 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!editingItem.title.trim()) {
                  onToast('请填写漫画名称');
                  return;
                }
                const primaryRaw = editingItem.url.trim();
                const primaryUrl = isLocalPath(primaryRaw) ? primaryRaw : normalizeInputHttpUrl(primaryRaw);
                if (!primaryUrl || !safeHref(primaryUrl)) {
                  onToast('请填写有效的主浏览网址或本地路径');
                  return;
                }
                const cleanedExtras = sanitizeExtraLinks(editingItem.links).filter(
                  (lk) => lk.url !== primaryUrl
                );
                const total = Math.max(1, Number(editingItem.total) || 1);
                const watched = Math.min(total, Math.max(0, Number(editingItem.watched) || 0));
                const normalizedCover = normalizeCoverUrlInput(editingItem.coverUrl);
                const rawCover = isSafeImageSrc(normalizedCover) ? normalizedCover : '';
                const isDataCover = isDataImageUrl(rawCover);
                const coverId = editingItem.localCoverId || editingItem.id;
                let nextLocalCoverId = editingItem.localCoverId;

                if (isDataCover) {
                  const saved = await saveLocalCoverFromDataUrl(coverId, rawCover);
                  if (saved) {
                    nextLocalCoverId = coverId;
                    setCoverVersions((prev) => ({ ...prev, [coverId]: (prev[coverId] || 0) + 1 }));
                    await refreshCachedCoverIds();
                  }
                } else if (/^https?:\/\//i.test(rawCover)) {
                  nextLocalCoverId = coverId;
                  autoCachedIdsRef.current.add(editingItem.id);
                } else if (!rawCover && !editingItem.localCoverId) {
                  await deleteLocalCover(coverId);
                  nextLocalCoverId = undefined;
                  await refreshCachedCoverIds();
                }

                onUpdateItem({
                  ...editingItem,
                  url: primaryUrl,
                  links: cleanedExtras,
                  title: editingItem.title.trim(),
                  author: (editingItem.author || '').trim() || undefined,
                  coverUrl: isDataCover ? '' : rawCover,
                  localCoverId: nextLocalCoverId,
                  coverAspectRatio:
                    (rawCover || nextLocalCoverId) && Number.isFinite(editRatio) ? editRatio : undefined,
                  watched,
                  total,
                  updatedAt: Date.now(),
                });

                const savedTitle = editingItem.title.trim();
                setEditingItem(null);
                onToast(`已更新《${savedTitle}》`);

                if (!isDataCover && /^https?:\/\//i.test(rawCover)) {
                  void cacheRemoteCoverLocally(coverId, rawCover, primaryUrl, true).then((ok) => {
                    setCoverVersions((prev) => ({ ...prev, [coverId]: (prev[coverId] || 0) + 1 }));
                    if (ok) {
                      void refreshCachedCoverIds();
                    }
                  });
                }
              }}
              className="p-5 space-y-4 max-h-[82vh] overflow-y-auto text-xs"
            >
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                {/* Full-View Adaptive Preview Box */}
                <div className="space-y-2 shrink-0 max-w-full" style={{ width: `${editPreviewWidth}px` }}>
                  <div className="h-48 w-full rounded-xl overflow-hidden border border-zinc-200 bg-zinc-50 flex items-center justify-center">
                    <CoverImage
                      localCoverId={
                        isDataImageUrl(editingItem.coverUrl) ||
                        /^https?:\/\//i.test(normalizeCoverUrlInput(editingItem.coverUrl))
                          ? undefined
                          : editingItem.localCoverId || editingItem.id
                      }
                      coverUrl={editingItem.coverUrl}
                      pageUrl={editingItem.url}
                      title={editingItem.title}
                      cacheVersion={coverVersions[editingItem.localCoverId || editingItem.id] || 0}
                      fit="cover"
                      onAspectRatio={(r) => setEditRatio(r)}
                    />
                  </div>
                  <label className="w-full inline-flex items-center justify-center gap-1 px-2 py-1 text-[11px] bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-600 hover:bg-zinc-100 cursor-pointer">
                    <Upload className="w-3 h-3 text-pink-600" />
                    <span>本地上传封面</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void handleUploadLocalCover(file, 'edit');
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {(editingItem.localCoverId || cachedCoverIds.has(editingItem.id)) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const cid = editingItem.localCoverId || editingItem.id;
                        await deleteLocalCover(cid);
                        setCoverVersions((prev) => ({ ...prev, [cid]: (prev[cid] || 0) + 1 }));
                        await refreshCachedCoverIds();
                        setEditingItem((prev) =>
                          prev ? { ...prev, localCoverId: undefined, coverUrl: '' } : prev
                        );
                        onToast('已清除本地独立封面');
                      }}
                      className="w-full px-2 py-1 text-[11px] bg-white border border-zinc-200 rounded-lg text-zinc-500 hover:text-rose-600 hover:border-rose-200"
                    >
                      清除本地封面
                    </button>
                  )}
                </div>

                <div className="space-y-3 flex-1 min-w-0 w-full">
                  <div>
                    <label className="block text-[11px] font-medium text-zinc-500 mb-1">主浏览网址</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={editingItem.url}
                        onChange={(e) => setEditingItem({ ...editingItem, url: e.target.value })}
                        className="flex-1 px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                      />
                      <button
                        type="button"
                        onClick={() => void handleRefetchForEdit()}
                        disabled={editFetching}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-zinc-100 hover:bg-zinc-200 text-zinc-700 rounded-lg shrink-0"
                        title="重新从网页读取预览图和漫画名称"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${editFetching ? 'animate-spin' : ''}`} />
                        <span>重新抓取</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">漫画名称</label>
                      <input
                        type="text"
                        value={editingItem.title}
                        onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 font-medium text-zinc-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">作者</label>
                      <input
                        type="text"
                        list="pure-manga-authors-list"
                        value={editingItem.author || ''}
                        onChange={(e) => setEditingItem({ ...editingItem, author: e.target.value })}
                        placeholder="选填"
                        className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 text-zinc-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                      预览封面图片链接（自动独立保存到本地图库，不占 JSON 体积）
                    </label>
                    <input
                      type="text"
                      value={editingItem.coverUrl}
                      onChange={(e) => setEditingItem({ ...editingItem, coverUrl: e.target.value })}
                      placeholder={
                        editingItem.localCoverId && !editingItem.coverUrl
                          ? '已独立保存在本地图库（可留空或输入新网址替换）'
                          : 'https://...'
                      }
                      className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                    />
                    {isDataImageUrl(editingItem.coverUrl) && (
                      <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-800 flex items-center justify-between gap-2 flex-wrap">
                        <span>
                          待保存图片（约 <strong className="font-mono-num">{getDataImageKb(editingItem.coverUrl)} KB</strong>），点击保存后将独立存入本地图库，与 JSON 文件分离
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">主站名称</label>
                      <input
                        type="text"
                        value={editingItem.siteName || ''}
                        onChange={(e) => setEditingItem({ ...editingItem, siteName: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">状态</label>
                      <select
                        value={editingItem.status}
                        onChange={(e) =>
                          setEditingItem({ ...editingItem, status: e.target.value as PureMangaStatus })
                        }
                        className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">已读</label>
                      <input
                        type="number"
                        min={0}
                        value={editingItem.watched}
                        onChange={(e) =>
                          setEditingItem({ ...editingItem, watched: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full px-2.5 py-1.5 font-mono-num bg-zinc-50 border border-zinc-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">总计</label>
                      <input
                        type="number"
                        min={1}
                        value={editingItem.total}
                        onChange={(e) =>
                          setEditingItem({ ...editingItem, total: Math.max(1, Number(e.target.value) || 1) })
                        }
                        className="w-full px-2.5 py-1.5 font-mono-num bg-zinc-50 border border-zinc-200 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">单位</label>
                      <select
                        value={editingItem.unit}
                        onChange={(e) => setEditingItem({ ...editingItem, unit: e.target.value })}
                        className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg"
                      >
                        {UNIT_OPTIONS.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              </div>

              {/* Extra Browsing URLs Manager inside Edit Modal */}
              <div className="bg-zinc-50/80 border border-zinc-200/80 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-zinc-700">
                    <Globe className="w-3.5 h-3.5 text-pink-600" />
                    更多浏览网址 ({(editingItem.links || []).length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingItem((prev) =>
                        prev ? { ...prev, links: [...(prev.links || []), { label: '', url: '' }] } : prev
                      )
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-white border border-zinc-200 rounded-md text-zinc-700 hover:border-pink-300 hover:text-pink-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>添加浏览网址</span>
                  </button>
                </div>

                {!editingItem.links || editingItem.links.length === 0 ? (
                  <p className="text-[11px] text-zinc-400">
                    暂无更多浏览网址，点击右上角可添加多个备用/镜像站网址
                  </p>
                ) : (
                  <div className="space-y-2">
                    {editingItem.links.map((lk, idx) => (
                      <div key={idx} className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
                        <input
                          type="text"
                          value={lk.label}
                          onChange={(e) =>
                            setEditingItem((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    links: (prev.links || []).map((item, i) =>
                                      i === idx ? { ...item, label: e.target.value } : item
                                    ),
                                  }
                                : prev
                            )
                          }
                          placeholder="站点名称"
                          className="w-28 sm:w-32 px-2 py-1.5 bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                        />
                        <input
                          type="url"
                          value={lk.url}
                          onChange={(e) =>
                            setEditingItem((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    links: (prev.links || []).map((item, i) =>
                                      i === idx ? { ...item, url: e.target.value } : item
                                    ),
                                  }
                                : prev
                            )
                          }
                          placeholder="https://..."
                          className="flex-1 min-w-[150px] px-2 py-1.5 bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!lk.url.trim()) return;
                            const promotedUrl = normalizeInputHttpUrl(lk.url);
                            const promotedLabel = lk.label.trim() || getHostLabel(promotedUrl);
                            const demotedUrl = editingItem.url;
                            const demotedLabel = editingItem.siteName?.trim() || getHostLabel(demotedUrl);
                            setEditingItem((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    url: promotedUrl,
                                    siteName: promotedLabel,
                                    links: (prev.links || []).map((item, i) =>
                                      i === idx ? { label: demotedLabel, url: demotedUrl } : item
                                    ),
                                  }
                                : prev
                            );
                          }}
                          disabled={!lk.url.trim()}
                          className="px-2 py-1.5 bg-white border border-zinc-200 rounded-lg text-[11px] text-zinc-600 hover:text-pink-700 disabled:opacity-40 shrink-0"
                          title="与当前主网址互换"
                        >
                          设为主站
                        </button>
                        <button
                          type="button"
                          onClick={() => lk.url.trim() && handleOpenLink(lk.url)}
                          disabled={!lk.url.trim()}
                          className="p-1.5 bg-white border border-zinc-200 rounded-lg text-zinc-500 hover:text-sky-600 disabled:opacity-40 shrink-0"
                          title="打开此网址"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingItem((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    links: (prev.links || []).filter((_, i) => i !== idx),
                                  }
                                : prev
                            )
                          }
                          className="p-1.5 text-zinc-400 hover:text-rose-600 shrink-0"
                          title="删除"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  标签（支持多选下方已有标签，或空格/逗号分隔）
                </label>
                <input
                  type="text"
                  value={(editingItem.tags || []).join(' ')}
                  onChange={(e) => setEditingItem({ ...editingItem, tags: parseTags(e.target.value) })}
                  className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                />
                {allTags.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                    {allTags.map((t) => {
                      const curTags = editingItem.tags || [];
                      const selected = curTags.includes(t.tag);
                      return (
                        <button
                          key={`edit-tag-${t.tag}`}
                          type="button"
                          onClick={() => {
                            const nextTags = selected
                              ? curTags.filter((x) => x !== t.tag)
                              : [...curTags, t.tag];
                            setEditingItem({ ...editingItem, tags: nextTags });
                          }}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
                            selected
                              ? 'bg-pink-600 text-white border-pink-600 font-medium'
                              : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:border-pink-300 hover:text-pink-700'
                          }`}
                        >
                          {selected && <Check className="w-2.5 h-2.5" />}
                          <span>#{t.tag}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">备注</label>
                <textarea
                  rows={2}
                  value={editingItem.note}
                  onChange={(e) => setEditingItem({ ...editingItem, note: e.target.value })}
                  className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 resize-none"
                />
              </div>

              <div className="pt-2 border-t border-zinc-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-3.5 py-1.5 bg-white border border-zinc-200 rounded-lg text-zinc-700"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-zinc-900 text-white font-medium rounded-lg hover:bg-zinc-800"
                >
                  保存修改
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除纯漫画条目"
        message={
          pendingDelete
            ? `确定要从纯漫画板块中删除《${pendingDelete.title}》吗？\n删除后可通过快捷键 Ctrl+Z 撤销。`
            : ''
        }
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (!pendingDelete) return;
          onDeleteItem(pendingDelete.id);
          setPendingDelete(null);
        }}
        onCancel={() => setPendingDelete(null)}
      />

      {allAuthors.length > 0 && (
        <datalist id="pure-manga-authors-list">
          {allAuthors.map((a) => (
            <option key={`datalist-author-${a.author}`} value={a.author} />
          ))}
        </datalist>
      )}

      {/* ==================================================================== */}
      {/* Add Manga Website Modal                                              */}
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
                <Compass className="w-4 h-4 text-pink-600" />
                <span>添加常用漫画网站</span>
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
                  placeholder="例如：MangaDex、E-Hentai、我的漫站"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white focus:outline-none focus:border-pink-400"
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
                  placeholder="https://mangadex.org 或任意漫画站首页/分类页"
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 bg-white focus:outline-none focus:border-pink-400"
                />
              </div>

              <div className="pt-1 space-y-1.5">
                <div className="text-[11px] text-zinc-400">快速填入推荐站点</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_MANGA_SITE_PRESETS.map((p) => (
                    <button
                      key={p.url}
                      type="button"
                      onClick={() => {
                        setSiteNameDraft(p.name);
                        setSiteUrlDraft(p.url);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-pink-50 hover:border-pink-300 text-[11px] text-zinc-700 hover:text-pink-700 transition-colors"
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
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-zinc-900 hover:bg-pink-600 text-white transition-colors"
              >
                添加并打开浏览
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* In-App Manga Website Browser & 1-Click Collection Modal              */}
      {/* ==================================================================== */}
      {siteBrowserOpen && (
        <div
          className="fixed inset-0 z-[65] bg-black/55 backdrop-blur-[1px] flex items-center justify-center p-2.5 sm:p-5"
          onClick={() => setSiteBrowserOpen(false)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-6xl h-[90vh] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Header & Site Switcher */}
            <div className="px-4 sm:px-5 py-3 border-b border-zinc-200 bg-zinc-50/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-pink-100 text-pink-700 flex items-center justify-center shrink-0">
                    <Compass className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-editorial font-bold text-sm text-zinc-900 truncate">
                        {siteData?.siteName || '漫画站内浏览器'}
                      </h3>
                      {siteData?.ok && (
                        <span className="px-1.5 py-0.5 rounded bg-pink-50 border border-pink-200 text-[10px] font-medium text-pink-700">
                          {siteData.engine === 'mangadex' ? 'MangaDex API 直连' : '网页智能解析'}
                        </span>
                      )}
                      {typeof siteData?.totalCount === 'number' && (
                        <span className="font-mono-num text-[11px] text-zinc-500">
                          共 {siteData.totalCount.toLocaleString()} 部作品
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
                        key={`modal-msite-${s.id}`}
                        type="button"
                        onClick={() => handleOpenSavedSite(s)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                          isActive
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:border-pink-300 hover:text-pink-700'
                        }`}
                      >
                        {s.name}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => setAddSiteModalOpen(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-zinc-300 bg-white hover:border-pink-400 text-[11px] text-zinc-600 hover:text-pink-700"
                  >
                    <Plus className="w-3 h-3" />
                    <span>添加</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSiteBrowserOpen(false)}
                    className="ml-1 p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/60"
                    title="关闭站内浏览"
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
                    void fetchMangaSiteBrowse({
                      url: prev.url,
                      page: prev.page,
                      keyword: prev.keyword,
                      order: prev.order,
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
                    void fetchMangaSiteBrowse({
                      url: siteAddressInput,
                      page: siteData?.page || 1,
                      pushHistory: false,
                    })
                  }
                  className="p-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100 disabled:opacity-40"
                  title="刷新当前页面"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${siteLoading ? 'animate-spin text-pink-600' : ''}`} />
                </button>

                {/* Editable URL Bar */}
                <div className="relative flex-1 min-w-[200px] flex items-center gap-1">
                  <div className="relative flex-1">
                    <Globe className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={siteAddressInput}
                      onChange={(e) => setSiteAddressInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          void fetchMangaSiteBrowse({
                            url: siteAddressInput,
                            page: 1,
                            pushHistory: true,
                          });
                        }
                      }}
                      placeholder="输入网址直接跳转…"
                      className="w-full pl-8 pr-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs text-zinc-700 focus:outline-none focus:border-pink-400"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void fetchMangaSiteBrowse({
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
                          void fetchMangaSiteBrowse({
                            url: siteData?.siteUrl || siteAddressInput,
                            page: 1,
                            keyword: kw,
                            pushHistory: true,
                          });
                        }
                      }}
                      placeholder="站内搜索漫画/作者/关键词…"
                      className="pl-7 pr-6 py-1.5 bg-white border border-zinc-200 rounded-lg text-xs w-44 sm:w-52 focus:outline-none focus:border-pink-400"
                    />
                    {siteKeywordInput && (
                      <button
                        type="button"
                        onClick={() => {
                          setSiteKeywordInput('');
                          if (siteAppliedKeyword) {
                            setSiteAppliedKeyword('');
                            void fetchMangaSiteBrowse({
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
                      void fetchMangaSiteBrowse({
                        url: siteData?.siteUrl || siteAddressInput,
                        page: 1,
                        keyword: kw,
                        pushHistory: true,
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-pink-600 text-white text-xs font-medium transition-colors shrink-0"
                  >
                    搜索
                  </button>
                </div>

                {/* MangaDex Order Selector */}
                {siteData?.engine === 'mangadex' && (
                  <select
                    value={siteOrder}
                    onChange={(e) => {
                      const nextOrder = e.target.value;
                      setSiteOrder(nextOrder);
                      void fetchMangaSiteBrowse({
                        url: siteData?.siteUrl || siteAddressInput,
                        page: 1,
                        order: nextOrder,
                        pushHistory: false,
                      });
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs text-zinc-700 focus:outline-none"
                  >
                    <option value="latestUploadedChapter">最新更新 ↓</option>
                    <option value="followedCount">最多收藏 ↓</option>
                    <option value="rating">评分最高 ↓</option>
                    <option value="createdAt">最新收录 ↓</option>
                  </select>
                )}

                {isTauriEnv && safeHref(siteAddressInput) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSiteBrowserOpen(false);
                      void openTauriMangaCleanWindow(
                        siteAddressInput,
                        siteData?.siteName || '漫画站点',
                        onToast
                      );
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-xs font-medium shrink-0"
                    title="在软件内置漫画纯净窗口打开（自动沿用浏览器插件与同步登录态）"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>纯净窗打开</span>
                  </button>
                )}

                {safeHref(siteAddressInput) && (
                  <button
                    type="button"
                    onClick={() => handleOpenLink(siteAddressInput)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-xs text-zinc-600 shrink-0"
                    title="在外部浏览器中打开当前网址"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">外部打开</span>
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
                        void fetchMangaSiteBrowse({
                          url: lnk.url,
                          page: 1,
                          keyword: '',
                          pushHistory: true,
                        });
                      }}
                      className="px-2 py-0.5 rounded-md border border-zinc-200 bg-white hover:border-pink-300 hover:text-pink-700 text-zinc-600 whitespace-nowrap transition-colors"
                    >
                      {lnk.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Site Works Grid Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-zinc-50/40">
              {siteLoading ? (
                <div className="h-full min-h-[280px] flex flex-col items-center justify-center gap-3 text-xs text-zinc-500">
                  <Loader2 className="w-7 h-7 animate-spin text-pink-600" />
                  <span>正在读取站内漫画作品列表…</span>
                </div>
              ) : siteError ? (
                <div className="max-w-lg mx-auto my-12 bg-white border border-amber-200 rounded-2xl p-6 text-center space-y-3 text-xs">
                  <div className="text-amber-800 font-medium">{siteError}</div>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        void fetchMangaSiteBrowse({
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
                        onClick={() => handleOpenLink(siteAddressInput)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-700"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>用浏览器打开</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : !siteData || siteData.works.length === 0 ? (
                <div className="max-w-lg mx-auto my-12 bg-white border border-dashed border-zinc-300 rounded-2xl p-8 text-center space-y-2.5 text-xs">
                  <Compass className="w-8 h-8 text-zinc-300 mx-auto" />
                  <div className="font-semibold text-zinc-800">当前页面未提取到漫画作品列表</div>
                  <p className="text-zinc-500 leading-relaxed">
                    若目标站点需要登录、动态脚本渲染或使用了独立分类页，可点击上方「站内板块」跳转分类页，或用系统浏览器打开后复制作品页链接一键解析。
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                  {siteData.works.map((work) => {
                    const existing = findExistingMangaInLibrary(work);
                    const workKey = work.url || work.id;
                    const isCollecting = collectingWorkKeys.has(workKey);

                    return (
                      <article
                        key={`${work.id}-${work.url}`}
                        className={`bg-white border rounded-xl overflow-hidden flex flex-col transition-all hover:shadow-md ${
                          existing ? 'border-emerald-300/90' : 'border-zinc-200/90 hover:border-pink-300'
                        }`}
                      >
                        {/* Cover */}
                        <div
                          onClick={() => work.url && handleOpenLink(work.url)}
                          className="relative aspect-[3/4] w-full bg-zinc-100 border-b border-zinc-100 overflow-hidden cursor-pointer"
                          title="点击在外部打开作品网页"
                        >
                          <CoverImage
                            coverUrl={work.coverUrl}
                            pageUrl={work.url}
                            title={work.title}
                            fit="cover"
                          />

                          {(work.statusLabel || work.totalCount) && (
                            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-xs text-[10px] font-medium text-white">
                              {work.statusLabel || ''}
                              {work.statusLabel && work.totalCount ? ' · ' : ''}
                              {work.totalCount ? `${work.totalCount}${work.unit || '话'}` : ''}
                            </span>
                          )}

                          {existing && (
                            <span className="absolute top-2 right-2 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-600/95 text-[10px] font-medium text-white shadow-xs">
                              <Check className="w-2.5 h-2.5" />
                              <span>已收录</span>
                            </span>
                          )}
                        </div>

                        {/* Info & Collect Actions */}
                        <div className="p-3 flex-1 flex flex-col justify-between gap-2 text-xs">
                          <div className="space-y-1.5">
                            <h4
                              className="font-editorial font-bold text-zinc-900 text-[12.5px] leading-snug line-clamp-2"
                              title={work.title}
                            >
                              {work.title}
                            </h4>

                            {work.author && (
                              <div className="inline-flex items-center gap-1 text-[11px] text-zinc-500 max-w-full truncate">
                                <User className="w-3 h-3 text-zinc-400 shrink-0" />
                                <span className="truncate">{work.author}</span>
                              </div>
                            )}

                            {work.tags && work.tags.length > 0 && (
                              <div className="flex items-center gap-1 flex-wrap max-h-[20px] overflow-hidden">
                                {work.tags.slice(0, 3).map((tg) => (
                                  <span
                                    key={tg}
                                    className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-500 text-[10px] truncate max-w-[90px]"
                                  >
                                    #{tg}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="pt-2 border-t border-zinc-100 flex items-center justify-between gap-1.5">
                            {existing ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSiteBrowserOpen(false);
                                  setEditRatio(
                                    coverRatios[existing.id] || existing.coverAspectRatio || 0.75
                                  );
                                  setEditingItem({
                                    ...existing,
                                    links: sanitizeExtraLinks(existing.links),
                                  });
                                }}
                                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-medium text-[11px] transition-colors"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>已收录 · 编辑</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={isCollecting}
                                onClick={() => void handleQuickCollectMangaWork(work)}
                                className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-pink-600 text-white font-medium text-[11px] transition-colors disabled:opacity-60"
                              >
                                {isCollecting ? (
                                  <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>收录中…</span>
                                  </>
                                ) : (
                                  <>
                                    <BookmarkPlus className="w-3.5 h-3.5 text-pink-300" />
                                    <span>一键收录</span>
                                  </>
                                )}
                              </button>
                            )}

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
                                onClick={() => handleOpenLink(work.url)}
                                className="p-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-500 hover:text-pink-600"
                                title="在外部浏览器打开此漫画"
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
            {siteData && (
              <div className="px-4 sm:px-5 py-2.5 border-t border-zinc-200 bg-white flex items-center justify-between gap-2 text-xs">
                <div className="text-zinc-500 font-mono-num">
                  第 <strong className="text-zinc-900">{siteData.page || 1}</strong> 页
                  {siteData.totalPages ? ` / 共 ${siteData.totalPages} 页` : ''}
                  {siteData.works.length > 0 ? ` · 本页 ${siteData.works.length} 部` : ''}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={
                      siteLoading ||
                      (!siteData.prevPageUrl && (siteData.page || 1) <= 1)
                    }
                    onClick={() => {
                      const prevPage = Math.max(1, (siteData.page || 1) - 1);
                      const nextUrl = siteData.prevPageUrl || siteData.siteUrl || siteAddressInput;
                      void fetchMangaSiteBrowse({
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
                      void fetchMangaSiteBrowse({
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

      {/* Built-in Manga Clean Window: Browser Extensions & Login State Sync Modal */}
      {cleanExtHelperOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setCleanExtHelperOpen(false)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-semibold text-sm text-zinc-900">
                <Puzzle className="w-4 h-4 text-pink-600" />
                <span>纯漫画纯净浏览 · 去广告、扩展与登录态管理</span>
              </div>
              <button
                type="button"
                onClick={() => setCleanExtHelperOpen(false)}
                className="p-1 text-zinc-400 hover:text-zinc-800 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-tab Switcher */}
            <div className="px-5 pt-3 border-b border-zinc-200 bg-zinc-50/70 flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setCleanHelperTab('extensions')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-colors ${
                  cleanHelperTab === 'extensions'
                    ? 'border-pink-600 text-pink-700 bg-white rounded-t-lg'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <Puzzle className="w-3.5 h-3.5" />
                <span>
                  去广告与浏览器插件 ({extOverview ? extOverview.extensions.filter((e) => e.enabled).length : 0})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setCleanHelperTab('cookies')}
                className={`inline-flex items-center gap-1.5 px-3 py-2 border-b-2 font-medium transition-colors ${
                  cleanHelperTab === 'cookies'
                    ? 'border-pink-600 text-pink-700 bg-white rounded-t-lg'
                    : 'border-transparent text-zinc-500 hover:text-zinc-800'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>登录态 / Cookie 同步 ({syncedCookiesSummary.length})</span>
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs text-zinc-700 overflow-y-auto flex-1">
              {cleanHelperTab === 'extensions' ? (
                <>
                  <div className="p-3 rounded-xl bg-emerald-50/80 border border-emerald-200 text-emerald-900 leading-relaxed flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div>
                        <strong>纯漫画纯净浏览独立运行（与「设置 → 浏览器纯净窗」完全隔离互不影响）：</strong>
                      </div>
                      <div className="text-[11px] text-emerald-800/90">
                        ① 现已内置去广告与防弹窗跳转引擎，直接拦截 Hitomi 等站点右下角/右上角「Ad」悬浮弹窗与恶意跳转；② Edge WebView2 仅兼容 <strong>Manifest V3</strong> 扩展（经典 MV2 版 uBlock Origin 因底层 API 被淘汰会无法加载，Brave 自带去广告则是浏览器内置模块而非扩展），建议保持内置去广告开启，或安装 <strong>uBlock Origin Lite (MV3)</strong>。
                      </div>
                    </div>
                  </div>

                  {extOverview?.extLoadWarning && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-relaxed">
                      <strong>扩展加载提示：</strong> {extOverview.extLoadWarning}
                    </div>
                  )}

                  {/* Built-in Adblock Toggle */}
                  <div className="border border-pink-200 rounded-xl p-3 bg-pink-50/50 flex items-center justify-between gap-2 flex-wrap">
                    <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-zinc-900">
                      <input
                        type="checkbox"
                        checked={extOverview?.adblockEnabled ?? true}
                        disabled={extSaving || !extOverview}
                        onChange={(e) => {
                          if (!extOverview) return;
                          void handleSaveCleanExtensionsConfig(
                            extOverview.autoSyncBrowserExts,
                            e.target.checked,
                            extOverview.disabledIds,
                            extOverview.forceEnabledIds,
                            extOverview.extraDirs
                          );
                        }}
                        className="accent-pink-600 w-3.5 h-3.5"
                      />
                      <span>开启纯漫画纯净窗内置去广告与防弹窗（拦截悬浮广告与弹窗跳转）</span>
                    </label>
                    <span className="text-[10px] font-medium text-pink-700 bg-white border border-pink-200 px-2 py-0.5 rounded">
                      推荐开启
                    </span>
                  </div>

                  {/* Master toggle & action bar */}
                  <div className="flex items-center justify-between gap-2 flex-wrap border border-zinc-200 rounded-xl p-3 bg-zinc-50/60">
                    <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-zinc-900">
                      <input
                        type="checkbox"
                        checked={extOverview?.autoSyncBrowserExts ?? true}
                        disabled={extSaving || !extOverview}
                        onChange={(e) => {
                          if (!extOverview) return;
                          void handleSaveCleanExtensionsConfig(
                            e.target.checked,
                            extOverview.adblockEnabled,
                            extOverview.disabledIds,
                            extOverview.forceEnabledIds,
                            extOverview.extraDirs
                          );
                        }}
                        className="accent-pink-600 w-3.5 h-3.5"
                      />
                      <span>自动沿用本机 Edge / Brave / Chrome 兼容扩展</span>
                    </label>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        disabled={extLoading}
                        onClick={() => void loadCleanWindowEnvStatus()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-medium text-zinc-700 disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3 h-3 ${extLoading ? 'animate-spin text-pink-600' : ''}`} />
                        <span>重新扫描</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleAddCustomExtDir()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:border-pink-300 text-[11px] font-medium text-zinc-700 hover:text-pink-700"
                      >
                        <Plus className="w-3 h-3" />
                        <span>添加扩展目录</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenExtStageDir()}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-[11px] font-medium text-zinc-700"
                        title="查看纯漫画纯净窗实际加载的扩展暂存目录，也可直接放入 MV3 扩展文件夹"
                      >
                        <FolderOpen className="w-3 h-3 text-amber-600" />
                        <span>暂存目录</span>
                      </button>
                    </div>
                  </div>

                  {/* Detected extensions list */}
                  {extLoading && !extOverview ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-zinc-500">
                      <Loader2 className="w-4 h-4 animate-spin text-pink-600" />
                      <span>正在扫描 Edge / Brave / Chrome 已安装扩展…</span>
                    </div>
                  ) : !extOverview || extOverview.extensions.length === 0 ? (
                    <div className="p-5 rounded-xl border border-dashed border-zinc-300 text-center text-zinc-500 space-y-1.5">
                      <div>暂未自动检测到 Edge / Brave / Chrome 用户目录中的第三方扩展</div>
                      <div className="text-[11px] text-zinc-400">
                        你可点击上方「添加扩展目录」手动指定 MV3 扩展文件夹，或直接开启上方内置去广告。
                      </div>
                    </div>
                  ) : (
                    <div className="border border-zinc-200 rounded-xl overflow-hidden">
                      <div className="px-3.5 py-2 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between text-[11px] text-zinc-500">
                        <span>
                          已发现 {extOverview.extensions.length} 个扩展（已启用 {extOverview.extensions.filter((e) => e.enabled).length} 个 · 不兼容的 MV2 扩展已自动跳过以防加载失败）
                        </span>
                      </div>
                      <div className="max-h-60 overflow-y-auto divide-y divide-zinc-100">
                        {extOverview.extensions.map((ext) => (
                          <div
                            key={`${ext.sourceBrowser}-${ext.id}`}
                            className="px-3.5 py-2 flex items-center justify-between gap-2 hover:bg-zinc-50/80"
                          >
                            <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ext.enabled}
                                disabled={extSaving || (!extOverview.autoSyncBrowserExts && ext.sourceBrowser !== '自定义目录')}
                                onChange={() => handleToggleBrowserExt(ext)}
                                className="accent-pink-600 shrink-0"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-medium text-zinc-900 truncate">{ext.name}</span>
                                  <span className="font-mono-num text-[10px] text-zinc-400">v{ext.version}</span>
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                                      ext.compatible
                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                        : 'bg-amber-50 text-amber-700 border-amber-200'
                                    }`}
                                  >
                                    {ext.compatible ? `MV${ext.manifestVersion} 兼容` : `MV${ext.manifestVersion} 受限`}
                                  </span>
                                </div>
                                <div className="text-[10px] text-zinc-500 truncate">
                                  来源：{ext.sourceBrowser} · {ext.compatNote}
                                </div>
                              </div>
                            </label>
                            {ext.sourceBrowser === '自定义目录' && (
                              <button
                                type="button"
                                onClick={() => handleRemoveCustomExtDir(ext.sourcePath)}
                                className="p-1 text-zinc-400 hover:text-rose-600 shrink-0"
                                title="移除该自定义扩展目录"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="p-3 rounded-xl bg-sky-50/70 border border-sky-200 text-sky-900 leading-relaxed">
                    <strong>纯漫画纯净窗独立登录态：</strong> ① 直接在纯漫画纯净窗中登录过的网站，会话会持久保存在漫画专用数据目录，下次无需重登；② 如需导入 Edge / Chrome 里<strong>已登录的账号（含 HttpOnly Cookie）</strong>，可使用下方专属同步助手或直接粘贴 Cookie（仅作用于纯漫画纯净窗，不影响设置里的浏览器纯净窗）。
                  </div>

                  {/* Currently Synced Cookie Domains */}
                  <div className="border border-zinc-200 rounded-xl p-3.5 space-y-2.5 bg-white">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900">
                        已同步到纯漫画纯净窗的登录态 ({syncedCookiesSummary.length})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void loadCleanWindowEnvStatus()}
                          className="px-2 py-0.5 rounded border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-[11px] text-zinc-600"
                        >
                          刷新
                        </button>
                        {syncedCookiesSummary.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleClearSyncedCookies()}
                            className="px-2 py-0.5 rounded border border-rose-200 bg-rose-50 hover:bg-rose-100 text-[11px] text-rose-700"
                          >
                            全部清空
                          </button>
                        )}
                      </div>
                    </div>

                    {syncedCookiesSummary.length === 0 ? (
                      <div className="text-[11px] text-zinc-400 py-1">
                        暂未导入外部浏览器 Cookie（可直接在纯漫画纯净窗登录，或通过下方两种方式同步过来）
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {syncedCookiesSummary.map((item) => (
                          <div
                            key={item.domain}
                            className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900"
                          >
                            <span className="font-medium">{item.domain}</span>
                            <span className="font-mono-num text-[10px] text-emerald-700">({item.count}条)</span>
                            <button
                              type="button"
                              onClick={() => void handleClearSyncedCookies(item.domain)}
                              className="text-emerald-700/70 hover:text-rose-600 p-0.5"
                              title={`删除 ${item.domain} 的同步登录态`}
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Option A: One-click Chrome/Edge extension cookie bridge */}
                  <div className="border border-zinc-200 rounded-xl p-3.5 space-y-2.5 bg-zinc-50/50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900">
                        方式一：安装「纯漫画纯净窗 · 登录态同步助手」
                      </span>
                      <button
                        type="button"
                        disabled={cleanExtPreparing}
                        onClick={() => void handlePrepareCleanWindowExtension(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-pink-600 text-white font-medium text-[11px] transition-colors disabled:opacity-60 shrink-0"
                      >
                        {cleanExtPreparing ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <FolderOpen className="w-3 h-3" />
                        )}
                        <span>生成并打开文件夹</span>
                      </button>
                    </div>

                    {cleanExtDir && (
                      <div className="flex items-center gap-2 bg-white border border-zinc-200 rounded-lg px-2.5 py-1.5">
                        <span className="font-mono text-[11px] text-zinc-600 truncate flex-1">{cleanExtDir}</span>
                        <button
                          type="button"
                          onClick={() => handleCopyText(cleanExtDir, '扩展路径')}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-700 shrink-0"
                        >
                          <Copy className="w-3 h-3" />
                          <span>复制</span>
                        </button>
                      </div>
                    )}

                    <ol className="list-decimal list-inside space-y-1 text-[11px] text-zinc-600 leading-relaxed">
                      <li>
                        在浏览器打开
                        <button
                          type="button"
                          onClick={() => handleCopyText('edge://extensions', 'Edge 扩展页地址')}
                          className="mx-1 px-1.5 py-0.5 rounded bg-white border border-zinc-200 hover:border-pink-300 font-mono text-zinc-800"
                        >
                          edge://extensions
                        </button>
                        或
                        <button
                          type="button"
                          onClick={() => handleCopyText('chrome://extensions', 'Chrome 扩展页地址')}
                          className="mx-1 px-1.5 py-0.5 rounded bg-white border border-zinc-200 hover:border-pink-300 font-mono text-zinc-800"
                        >
                          chrome://extensions
                        </button>
                        ，开启「开发者模式」后将上方文件夹拖入（该助手仅手动同步 Cookie，绝不会修改浏览器原窗口）。
                      </li>
                      <li>在浏览器打开已登录的漫画网站标签页，点击工具栏「纯漫画纯净窗 · 登录态同步助手」图标 → 点击「同步当前网站登录态到纯漫画纯净窗」即可。</li>
                    </ol>
                  </div>

                  {/* Option B: Direct Cookie JSON / Header paste */}
                  <div className="border border-zinc-200 rounded-xl p-3.5 space-y-2.5 bg-white">
                    <div className="font-semibold text-zinc-900">
                      方式二：免装扩展，直接粘贴 Cookie 导入
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <input
                        type="url"
                        value={cookieImportUrl}
                        onChange={(e) => setCookieImportUrl(e.target.value)}
                        placeholder="https://mangadex.org"
                        className="flex-1 min-w-[200px] px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs focus:outline-none focus:border-pink-400"
                      />
                      {savedSites.slice(0, 4).map((s) => (
                        <button
                          key={`ck-site-${s.id}`}
                          type="button"
                          onClick={() => setCookieImportUrl(s.url)}
                          className="px-2 py-1 rounded-md border border-zinc-200 bg-zinc-50 hover:border-pink-300 text-[11px] text-zinc-600"
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={cookieImportRaw}
                      onChange={(e) => setCookieImportRaw(e.target.value)}
                      placeholder="粘贴 Cookie-Editor 导出的 JSON 数组，或请求头里的 Cookie 字符串（如 session=xxx; uid=123）"
                      className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg font-mono text-[11px] focus:outline-none focus:border-pink-400"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-400">写入后会自动注入到已开启或新打开的纯漫画纯净窗</span>
                      <button
                        type="button"
                        disabled={cookieImporting}
                        onClick={() => void handleImportMangaCookies()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white font-medium text-[11px] disabled:opacity-50"
                      >
                        {cookieImporting && <Loader2 className="w-3 h-3 animate-spin" />}
                        <span>写入纯漫画纯净窗登录态</span>
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* Quick Launch Footer */}
              {savedSites.length > 0 && (
                <div className="border-t border-zinc-100 pt-3 flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] text-zinc-500">立即测试打开「纯漫画纯净浏览」窗口：</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {savedSites.slice(0, 3).map((s) => (
                      <button
                        key={`clean-test-${s.id}`}
                        type="button"
                        onClick={() => {
                          setCleanExtHelperOpen(false);
                          void openTauriMangaCleanWindow(s.url, s.name, onToast);
                        }}
                        className="px-2 py-1 rounded-md border border-pink-200 bg-pink-50 hover:bg-pink-100 text-[11px] text-pink-700 font-medium"
                      >
                        纯净窗：{s.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pack & Download Manga Locally (.cbz / .zip) Modal */}
      {downloadTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => {
            if (!dlPacking) setDownloadTarget(null);
          }}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between">
              <div className="min-w-0 flex items-center gap-2">
                <Package className="w-4 h-4 text-pink-600 shrink-0" />
                <span className="font-semibold text-sm text-zinc-900 truncate">
                  打包下载到本地：《{downloadTarget.title}》
                </span>
              </div>
              <button
                type="button"
                disabled={dlPacking}
                onClick={() => setDownloadTarget(null)}
                className="p-1 text-zinc-400 hover:text-zinc-800 rounded disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs flex-1">
              {/* Target URL & Quick Switch from Extra Links */}
              <div className="space-y-2">
                <label className="block text-[11px] font-medium text-zinc-500">抓取地址（支持作品页、章节页、画廊页）</label>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    value={dlUrl}
                    onChange={(e) => setDlUrl(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void inspectMangaForDownload(dlUrl);
                      }
                    }}
                    placeholder="https://..."
                    className="flex-1 px-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                  />
                  <button
                    type="button"
                    disabled={dlInspecting || dlPacking}
                    onClick={() => void inspectMangaForDownload(dlUrl)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-pink-600 text-white font-medium shrink-0 disabled:opacity-50"
                  >
                    {dlInspecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>解析章节/页图</span>
                  </button>
                </div>

                {sanitizeExtraLinks(downloadTarget.links).some((l) => !isLocalPath(l.url)) && (
                  <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                    <span className="text-zinc-400">切换链接：</span>
                    {[
                      { label: downloadTarget.siteName || '主站', url: downloadTarget.url },
                      ...sanitizeExtraLinks(downloadTarget.links).filter((l) => !isLocalPath(l.url)),
                    ]
                      .filter((l) => !isLocalPath(l.url))
                      .map((l, i) => (
                        <button
                          key={`dl-lk-${i}`}
                          type="button"
                          onClick={() => void inspectMangaForDownload(l.url)}
                          className={`px-2 py-0.5 rounded border transition-colors ${
                            dlUrl === l.url
                              ? 'bg-pink-50 border-pink-300 text-pink-700 font-medium'
                              : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:border-pink-300'
                          }`}
                        >
                          {l.label}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              {/* Title, Format & Save Dir */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-7">
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">压缩包文件名（不含后缀）</label>
                  <input
                    type="text"
                    value={dlTitle}
                    onChange={(e) => setDlTitle(e.target.value)}
                    className="w-full px-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400 font-medium text-zinc-900"
                  />
                </div>
                <div className="sm:col-span-5">
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">打包格式（含 ComicInfo.xml）</label>
                  <div className="grid grid-cols-2 gap-1.5 bg-zinc-50 p-1 rounded-lg border border-zinc-200">
                    <button
                      type="button"
                      onClick={() => setDlFormat('cbz')}
                      className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                        dlFormat === 'cbz' ? 'bg-white text-pink-700 shadow-xs' : 'text-zinc-500'
                      }`}
                    >
                      .cbz (推荐)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDlFormat('zip')}
                      className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                        dlFormat === 'zip' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500'
                      }`}
                    >
                      .zip 压缩包
                    </button>
                  </div>
                </div>
              </div>

              {isTauriEnv && (
                <div className="flex items-center justify-between gap-2 flex-wrap bg-zinc-50 border border-zinc-200/80 rounded-xl px-3 py-2 text-[11px]">
                  <div className="min-w-0 flex-1">
                    <span className="text-zinc-500">保存位置：</span>
                    <span className="font-mono text-zinc-800 break-all">
                      {dlCustomDir.trim() || '软件数据目录/MangaDownloads（默认）'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {dlCustomDir && (
                      <button
                        type="button"
                        onClick={() => setDlCustomDir('')}
                        className="px-2 py-1 rounded border border-zinc-200 bg-white text-zinc-500 hover:text-zinc-800"
                      >
                        恢复默认
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleBrowseCustomDownloadDir()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 bg-white hover:border-pink-300 text-zinc-700 font-medium"
                    >
                      <FolderOpen className="w-3 h-3 text-pink-600" />
                      <span>选择目录</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Inspect Result */}
              {dlInspecting ? (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-zinc-500 bg-zinc-50 rounded-xl border border-zinc-200">
                  <Loader2 className="w-6 h-6 animate-spin text-pink-600" />
                  <span>正在解析章节列表与页面图片…</span>
                </div>
              ) : (
                <>
                  {dlInspectError && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center justify-between gap-2 flex-wrap">
                      <span className="flex-1 min-w-[200px] leading-relaxed">{dlInspectError}</span>
                      {safeHref(dlUrl) && (
                        <button
                          type="button"
                          onClick={() => handleOpenLink(dlUrl)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 font-medium hover:bg-amber-100 shrink-0"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>浏览器纯净窗打开</span>
                        </button>
                      )}
                    </div>
                  )}

                  {dlInspectData?.ok && dlInspectData.chapters.length > 0 && (
                    <div className="border border-zinc-200 rounded-xl overflow-hidden">
                      <div className="px-3 py-2 bg-zinc-50 border-b border-zinc-200 flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-semibold text-zinc-800">
                          检测到 {dlInspectData.chapters.length} 个章节（已选 {dlSelectedChapterIds.length}）
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setDlSelectedChapterIds(dlInspectData.chapters.map((c) => c.id))
                            }
                            className="px-2 py-0.5 rounded bg-white border border-zinc-200 hover:border-pink-300 text-zinc-700"
                          >
                            全选
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDlSelectedChapterIds(
                                dlInspectData.chapters.slice(0, 5).map((c) => c.id)
                              )
                            }
                            className="px-2 py-0.5 rounded bg-white border border-zinc-200 hover:border-pink-300 text-zinc-700"
                          >
                            前5话
                          </button>
                          <button
                            type="button"
                            onClick={() => setDlSelectedChapterIds([])}
                            className="px-2 py-0.5 rounded bg-white border border-zinc-200 text-zinc-500 hover:text-zinc-800"
                          >
                            清空
                          </button>
                        </div>
                      </div>
                      <div className="max-h-52 overflow-y-auto divide-y divide-zinc-100">
                        {dlInspectData.chapters.map((ch) => {
                          const checked = dlSelectedChapterIds.includes(ch.id);
                          return (
                            <div
                              key={ch.id}
                              className={`px-3 py-1.5 flex items-center justify-between gap-2 ${
                                checked ? 'bg-pink-50/60' : 'hover:bg-zinc-50'
                              }`}
                            >
                              <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setDlSelectedChapterIds((prev) =>
                                      prev.includes(ch.id)
                                        ? prev.filter((id) => id !== ch.id)
                                        : [...prev, ch.id]
                                    )
                                  }
                                  className="accent-pink-600 rounded shrink-0"
                                />
                                <span className="truncate text-zinc-800 font-medium">{ch.label}</span>
                                {ch.lang && (
                                  <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-500 text-[10px] shrink-0">
                                    {ch.lang}
                                  </span>
                                )}
                                {ch.pagesCount ? (
                                  <span className="text-[10px] text-zinc-400 font-mono-num shrink-0">
                                    {ch.pagesCount}P
                                  </span>
                                ) : null}
                              </label>
                              <button
                                type="button"
                                onClick={() => void inspectMangaForDownload(ch.url)}
                                className="px-2 py-0.5 rounded border border-zinc-200 bg-white hover:border-pink-300 text-[10px] text-zinc-600 shrink-0"
                                title="单独查看并下载该话图片"
                              >
                                解析页图
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {dlInspectData?.ok && dlInspectData.images.length > 0 && (
                    <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-emerald-900">
                        已检测到当前页 <strong className="font-mono-num">{dlInspectData.images.length}</strong> 张漫画页图
                        {dlInspectData.nextPageUrl ? '（支持自动追踪后续分页）' : ''}
                      </div>
                      {dlInspectData.nextPageUrl && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-emerald-900 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={dlFollowNextPages}
                            onChange={(e) => setDlFollowNextPages(e.target.checked)}
                            className="accent-emerald-600"
                          />
                          <span>自动连续抓取下一页（最多15页）</span>
                        </label>
                      )}
                    </div>
                  )}
                </>
              )}

              {/* Manual Image URL List Fallback */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-medium text-zinc-500">
                    手动补充 / 指定图片地址（每行一个 http/https 图片链接，留空则按上方解析结果下载）
                  </label>
                </div>
                <textarea
                  rows={2}
                  value={dlManualUrlsText}
                  onChange={(e) => setDlManualUrlsText(e.target.value)}
                  placeholder="https://example.com/001.jpg&#10;https://example.com/002.jpg"
                  className="w-full px-3 py-1.5 text-[11px] font-mono bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-pink-400"
                />
              </div>

              {isTauriEnv && (
                <label className="inline-flex items-center gap-2 text-[11px] text-zinc-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dlAppendLinkOnSave}
                    onChange={(e) => setDlAppendLinkOnSave(e.target.checked)}
                    className="accent-pink-600"
                  />
                  <span>打包保存成功后，自动将本地 {dlFormat.toUpperCase()} 文件路径添加到该漫画卡片链接中</span>
                </label>
              )}

              {/* Live Progress Bar */}
              {dlPacking && dlProgress && (
                <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-700 font-medium">{dlProgress.phase || '正在打包…'}</span>
                    <span className="font-mono-num text-zinc-500">
                      {dlProgress.current}/{dlProgress.total} · 成功 {dlProgress.saved}
                      {dlProgress.failed > 0 ? ` · 失败 ${dlProgress.failed}` : ''}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-zinc-200 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-pink-600 transition-all duration-200"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((dlProgress.current / Math.max(1, dlProgress.total)) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Completed Result */}
              {dlResult && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-semibold text-emerald-900">
                      ✓ 已生成本地漫画包：{dlResult.fileName}
                    </div>
                    <span className="font-mono-num text-[11px] text-emerald-700">
                      {(dlResult.bytes / (1024 * 1024)).toFixed(2)} MB · {dlResult.savedCount} 张图片
                      {dlResult.failedCount > 0 ? `（${dlResult.failedCount} 张跳过）` : ''}
                    </span>
                  </div>
                  {dlResult.filePath && (
                    <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                      <span className="font-mono text-[11px] text-emerald-800 break-all flex-1">
                        {dlResult.filePath}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            openLocalWithAction(dlResult.filePath!, 'reveal', openerCfg, onToast)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-[11px] font-medium"
                        >
                          <FolderOpen className="w-3 h-3" />
                          <span>打开目录</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openLocalWithAction(dlResult.filePath!, 'open', openerCfg, onToast)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-medium"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>立即阅读</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50/70 flex items-center justify-between gap-2 flex-wrap text-xs">
              <button
                type="button"
                disabled={dlPacking}
                onClick={() => void handleStartPackDownload(true)}
                className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-100 text-zinc-700 font-medium disabled:opacity-50"
                title="仅打包本地封面与 ComicInfo.xml 归档"
              >
                仅打包封面与资料
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={dlPacking}
                  onClick={() => setDownloadTarget(null)}
                  className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-600 disabled:opacity-50"
                >
                  关闭
                </button>
                <button
                  type="button"
                  disabled={dlPacking || dlInspecting}
                  onClick={() => void handleStartPackDownload(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-pink-600 hover:bg-pink-700 text-white font-medium disabled:opacity-50 transition-colors"
                >
                  {dlPacking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  <span>{dlPacking ? '打包下载中…' : `开始打包下载 (.${dlFormat})`}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
