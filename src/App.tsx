import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlignJustify,
  BookImage,
  Calendar as CalendarIcon,
  CalendarDays,
  Check,
  ChevronDown,
  FolderTree,
  Headphones,
  LayoutGrid,
  Library,
  Maximize2,
  Menu,
  Mic,
  Minimize2,
  MoveHorizontal,
  MoveVertical,
  Network,
  PanelLeftOpen,
  PanelRightOpen,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import { AnimeFormModal, type AnimeFormInitialPreset } from './components/AnimeFormModal';
import { AsmrMiniPlayer, type AsmrLoopMode } from './components/AsmrMiniPlayer';
import { AsmrView } from './components/AsmrView';
import { BookshelfView } from './components/BookshelfView';
import { CacheCleanModal } from './components/CacheCleanModal';
import { CalendarModal } from './components/CalendarModal';
import { GridCardView } from './components/GridCardView';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import { LocalOpenSettingsModal } from './components/LocalOpenSettingsModal';
import { PureMangaView } from './components/PureMangaView';
import { SeriesMindMapView } from './components/SeriesMindMapView';
import { SeriesShelfModal } from './components/SeriesShelfModal';
import { SeriesSourceEditorModal } from './components/SeriesSourceEditorModal';
import { Sidebar } from './components/Sidebar';
import { TableViews } from './components/TableViews';
import { ConfirmDialog, WipeConfirmModal } from './components/WipeConfirmModal';
import { PlayerProvider } from './context/PlayerContext';
import type {
  AnimeItem,
  AsmrTrackItem,
  CalendarEvent,
  EnrichedAnime,
  EntryKindFilter,
  EpisodeInfo,
  ExtraEpisodeDetail,
  FilterStatus,
  OpenerConfig,
  PureAsmrItem,
  PureMangaItem,
  SeriesSource,
  SortMode,
  TrackerStore,
  ViewMode,
  VolKind,
} from './types';
import {
  findActiveSubtitleCue,
  findMatchingSubtitleTrack,
  loadAsmrSubtitleText,
  parseSubtitleCues,
  resolveAsmrPlayableAudioUrl,
  type SubtitleCue,
} from './utils/asmr';
import {
  deleteLocalCover,
  getAllLocalCoverIds,
  isDataImageUrl,
  loadLocalCoverRecord,
  saveLocalCoverBlob,
  saveLocalCoverFromDataUrl,
} from './utils/coverStorage';
import { formatDate, getNowFormatted } from './utils/date';
import {
  downloadBlobFile,
  downloadTextFile,
  getTauriInvoke,
  LOCAL_OPEN_KEY,
  loadOpenerConfig,
  OPENER_KEY,
} from './utils/links';
import {
  checkAllDoneStatus,
  computeAnimeMetrics,
  isMediaOnlyFormat,
  recalcWatchedEpFromParts,
  resolveLineageInfo,
  sortItemsForGrid,
} from './utils/metrics';
import {
  addSourceVolumeNote,
  bumpSourceKindWatched,
  deleteSourceVolumeNote,
  normalizeVolumes,
  parseSeriesLevels,
  toggleSourceVolumeRead,
} from './utils/series';
import {
  flushAndPersistStoreToDisk,
  flushPendingStoreWrite,
  getDefaultAnimeList,
  getDefaultCalendarEvents,
  getDefaultPureAsmrList,
  getDefaultPureMangaList,
  getDefaultSeriesSources,
  idbGet,
  idbPut,
  loadInitialStore,
  scheduleWriteStore,
  STORAGE_KEY,
  wipeAllDataStorage,
  writeStoreNow,
} from './utils/storage';

const NOTIF_STORAGE_KEY = 'anime_tracker_notif_enabled_v1';
const LEFT_PANEL_STORAGE_KEY = 'anime_tracker_left_panel_open_v1';
const RIGHT_PANEL_STORAGE_KEY = 'anime_tracker_right_panel_open_v1';
const CARD_SIZE_STORAGE_KEY = 'anime_tracker_card_size_v1';
const DEFAULT_CARD_WIDTH = 270;
const DEFAULT_CARD_HEIGHT = 310;

interface ImportCandidate {
  animeList: AnimeItem[];
  seriesSources: SeriesSource[];
  calendarEvents: CalendarEvent[];
  pureMangaList: PureMangaItem[];
  pureAsmrList: PureAsmrItem[];
  covers?: Array<{ coverId: string; blob: Blob }>;
}

export default function App() {
  const initialStore = useMemo(() => loadInitialStore(), []);
  const [animeList, setAnimeList] = useState<AnimeItem[]>(initialStore.animeList);
  const [seriesSources, setSeriesSources] = useState<SeriesSource[]>(initialStore.seriesSources);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>(initialStore.calendarEvents);
  const [pureMangaList, setPureMangaList] = useState<PureMangaItem[]>(initialStore.pureMangaList || []);
  const [pureAsmrList, setPureAsmrList] = useState<PureAsmrItem[]>(initialStore.pureAsmrList || []);
  const [undoStack, setUndoStack] = useState<TrackerStore[]>([]);

  // Workspace navigation & filter states
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const lastBoardViewRef = useRef<Exclude<ViewMode, 'manga' | 'asmr'>>('grid');
  useEffect(() => {
    if (viewMode !== 'manga' && viewMode !== 'asmr') {
      lastBoardViewRef.current = viewMode;
    }
  }, [viewMode]);
  const [sortBy, setSortBy] = useState<SortMode>('updatedDesc');
  const [currentFilter, setCurrentFilter] = useState<FilterStatus>('all');
  const [entryKindFilter, setEntryKindFilter] = useState<EntryKindFilter>('all');
  const [seriesFilter, setSeriesFilter] = useState<string>('all');
  const [voiceActorFilters, setVoiceActorFilters] = useState<string[]>([]);
  const [voiceActorMatchMode, setVoiceActorMatchMode] = useState<'or' | 'and'>('or');
  const [vaMenuOpen, setVaMenuOpen] = useState(false);
  const [vaSearchQuery, setVaSearchQuery] = useState('');
  const vaMenuRef = useRef<HTMLDivElement | null>(null);
  const [yearFilters, setYearFilters] = useState<string[]>([]);
  const [yearMenuOpen, setYearMenuOpen] = useState(false);
  const yearMenuRef = useRef<HTMLDivElement | null>(null);
  const [seriesOnly, setSeriesOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [verticalShowcase, setVerticalShowcase] = useState(false);
  const [cardScale, setCardScale] = useState(32);
  const [cardWidth, setCardWidth] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(CARD_SIZE_STORAGE_KEY);
      if (!raw) return DEFAULT_CARD_WIDTH;
      const parsed = JSON.parse(raw) as { width?: number };
      const w = Number(parsed?.width);
      return Number.isFinite(w) ? Math.max(180, Math.min(640, Math.round(w))) : DEFAULT_CARD_WIDTH;
    } catch {
      return DEFAULT_CARD_WIDTH;
    }
  });
  const [cardHeight, setCardHeight] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(CARD_SIZE_STORAGE_KEY);
      if (!raw) return DEFAULT_CARD_HEIGHT;
      const parsed = JSON.parse(raw) as { height?: number };
      const h = Number(parsed?.height);
      return Number.isFinite(h) ? Math.max(200, Math.min(640, Math.round(h))) : DEFAULT_CARD_HEIGHT;
    } catch {
      return DEFAULT_CARD_HEIGHT;
    }
  });
  const [cardSizeMenuOpen, setCardSizeMenuOpen] = useState(false);
  const cardSizeMenuRef = useRef<HTMLDivElement | null>(null);

  // Selection & Inspector states
  const [selectedId, setSelectedId] = useState<string>(initialStore.animeList[0]?.id || '');
  const [locatedAnimeId, setLocatedAnimeId] = useState<string>('');
  const [locateRequest, setLocateRequest] = useState<{ id: string; seq: number } | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('overview');
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [leftSidebarOpen, setLeftSidebarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(LEFT_PANEL_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [rightInspectorOpen, setRightInspectorOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem(RIGHT_PANEL_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(LEFT_PANEL_STORAGE_KEY, leftSidebarOpen ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [leftSidebarOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(RIGHT_PANEL_STORAGE_KEY, rightInspectorOpen ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [rightInspectorOpen]);

  useEffect(() => {
    try {
      localStorage.setItem(
        CARD_SIZE_STORAGE_KEY,
        JSON.stringify({ width: cardWidth, height: cardHeight })
      );
    } catch {
      // ignore storage errors
    }
  }, [cardWidth, cardHeight]);

  useEffect(() => {
    if (!cardSizeMenuOpen && !vaMenuOpen && !yearMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (cardSizeMenuOpen && cardSizeMenuRef.current && !cardSizeMenuRef.current.contains(e.target as Node)) {
        setCardSizeMenuOpen(false);
      }
      if (vaMenuOpen && vaMenuRef.current && !vaMenuRef.current.contains(e.target as Node)) {
        setVaMenuOpen(false);
      }
      if (yearMenuOpen && yearMenuRef.current && !yearMenuRef.current.contains(e.target as Node)) {
        setYearMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [cardSizeMenuOpen, vaMenuOpen, yearMenuOpen]);

  const toggleVoiceActorFilter = useCallback((va: string) => {
    setVoiceActorFilters((prev) =>
      prev.includes(va) ? prev.filter((x) => x !== va) : [...prev, va]
    );
  }, []);

  const toggleYearFilter = useCallback((year: string) => {
    setYearFilters((prev) =>
      prev.includes(year) ? prev.filter((x) => x !== year) : [...prev, year]
    );
  }, []);

  // Clock & Notifications
  const [nowFormatted, setNowFormatted] = useState<string>(getNowFormatted());
  const [tickVersion, setTickVersion] = useState(0);
  const [notifEnabled, setNotifEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTIF_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const notifiedKeysRef = useRef<Set<string>>(new Set());

  // Local Opener Settings
  const [localOpenMode, setLocalOpenMode] = useState<string>(() => {
    try {
      return localStorage.getItem(LOCAL_OPEN_KEY) || 'app';
    } catch {
      return 'app';
    }
  });
  const [openerCfg, setOpenerCfg] = useState<OpenerConfig>(() => loadOpenerConfig());

  // Modals
  const [formPreset, setFormPreset] = useState<AnimeFormInitialPreset | null>(null);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [shelfInitialDetailId, setShelfInitialDetailId] = useState<string | null>(null);
  const [shelfInitialPreviewAnimeId, setShelfInitialPreviewAnimeId] = useState<string | null>(null);
  const [sourceEditorState, setSourceEditorState] = useState<{
    open: boolean;
    seriesScope: string | null;
    editSourceId: string | null;
  }>({ open: false, seriesScope: null, editSourceId: null });
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [isAppFullscreen, setIsAppFullscreen] = useState(false);
  const [localSettingsOpen, setLocalSettingsOpen] = useState(false);
  const [cacheCleanOpen, setCacheCleanOpen] = useState(false);
  const [wipeOpen, setWipeOpen] = useState(false);

  // In-App Confirmations & Import Prompt
  const [pendingDeleteItem, setPendingDeleteItem] = useState<EnrichedAnime | null>(null);
  const [pendingResetDemo, setPendingResetDemo] = useState(false);
  const [importCandidate, setImportCandidate] = useState<ImportCandidate | null>(null);

  // Toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const storeSnapshotRef = useRef({
    animeList,
    seriesSources,
    calendarEvents,
    pureMangaList,
    pureAsmrList,
  });
  storeSnapshotRef.current = {
    animeList,
    seriesSources,
    calendarEvents,
    pureMangaList,
    pureAsmrList,
  };
  const flushAsmrPlaybackProgressRef = useRef<() => void>(() => undefined);

  // Persist helper (debounced to avoid blocking UI on rapid edits, flushed on unload)
  const commitStore = useCallback(
    (
      nextAnime: AnimeItem[],
      nextSources: SeriesSource[],
      nextEvents: CalendarEvent[],
      recordUndo = true,
      nextPureManga: PureMangaItem[] = storeSnapshotRef.current.pureMangaList,
      nextPureAsmr: PureAsmrItem[] = storeSnapshotRef.current.pureAsmrList
    ) => {
      const snap = storeSnapshotRef.current;
      if (recordUndo) {
        setUndoStack((prev) => [
          ...prev.slice(-14),
          {
            animeList: snap.animeList,
            seriesSources: snap.seriesSources,
            calendarEvents: snap.calendarEvents,
            pureMangaList: snap.pureMangaList,
            pureAsmrList: snap.pureAsmrList,
          },
        ]);
      }
      storeSnapshotRef.current = {
        animeList: nextAnime,
        seriesSources: nextSources,
        calendarEvents: nextEvents,
        pureMangaList: nextPureManga,
        pureAsmrList: nextPureAsmr,
      };
      setAnimeList(nextAnime);
      setSeriesSources(nextSources);
      setCalendarEvents(nextEvents);
      setPureMangaList(nextPureManga);
      setPureAsmrList(nextPureAsmr);
      scheduleWriteStore({
        animeList: nextAnime,
        seriesSources: nextSources,
        calendarEvents: nextEvents,
        pureMangaList: nextPureManga,
        pureAsmrList: nextPureAsmr,
      });
    },
    []
  );

  // Flush pending debounced writes before page hide or close
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushAsmrPlaybackProgressRef.current();
        flushPendingStoreWrite();
      }
    };
    const handleUnload = () => {
      flushAsmrPlaybackProgressRef.current();
      flushPendingStoreWrite();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('beforeunload', handleUnload);
      flushPendingStoreWrite();
    };
  }, []);

  // Async restore from IndexedDB / Tauri disk if newer (or on first boot of isolated WebView2Data)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let diskStore: TrackerStore | null = null;
        let hasLocalCache = false;
        try {
          hasLocalCache = Boolean(
            localStorage.getItem(STORAGE_KEY) || localStorage.getItem(`${STORAGE_KEY}_meta`)
          );
        } catch {
          hasLocalCache = false;
        }

        const invoke = getTauriInvoke();
        if (invoke) {
          const rawDisk = (await invoke('cmd_load_data')) as string | null;
          if (rawDisk) {
            const parsed = JSON.parse(rawDisk) as TrackerStore;
            if (parsed && Array.isArray(parsed.animeList)) diskStore = parsed;
          }
        }

        if (active && diskStore && !hasLocalCache) {
          const nextAnime = diskStore.animeList;
          const nextSources = diskStore.seriesSources || [];
          const nextEvents = diskStore.calendarEvents || [];
          const nextPureManga = Array.isArray(diskStore.pureMangaList) ? diskStore.pureMangaList : [];
          const nextPureAsmr = Array.isArray(diskStore.pureAsmrList) ? diskStore.pureAsmrList : [];
          setAnimeList(nextAnime);
          setSeriesSources(nextSources);
          setCalendarEvents(nextEvents);
          setPureMangaList(nextPureManga);
          setPureAsmrList(nextPureAsmr);
          try {
            const serialized = JSON.stringify({
              animeList: nextAnime,
              seriesSources: nextSources,
              calendarEvents: nextEvents,
              pureMangaList: nextPureManga,
              pureAsmrList: nextPureAsmr,
              savedAt: diskStore.savedAt || Date.now(),
            });
            try {
              localStorage.setItem(STORAGE_KEY, serialized);
            } catch {
              // ignore quota
            }
            void idbPut(STORAGE_KEY, serialized);
          } catch {
            // ignore cache sync errors
          }
          return;
        }

        let best: TrackerStore | null = diskStore;
        const idbRaw = await idbGet(STORAGE_KEY);
        if (idbRaw && typeof idbRaw === 'string') {
          const parsedIdb = JSON.parse(idbRaw) as TrackerStore;
          if (parsedIdb && Array.isArray(parsedIdb.animeList)) {
            if (!best || (parsedIdb.savedAt || 0) > (best.savedAt || 0)) {
              best = parsedIdb;
            }
          }
        }
        const localSavedAt = initialStore.savedAt || 0;
        if (
          active &&
          best &&
          (best.savedAt || 0) > localSavedAt &&
          (best.animeList.length > 0 ||
            (best.pureMangaList && best.pureMangaList.length > 0) ||
            (best.pureAsmrList && best.pureAsmrList.length > 0))
        ) {
          setAnimeList(best.animeList);
          setSeriesSources(best.seriesSources || []);
          setCalendarEvents(best.calendarEvents || []);
          setPureMangaList(Array.isArray(best.pureMangaList) ? best.pureMangaList : []);
          setPureAsmrList(Array.isArray(best.pureAsmrList) ? best.pureAsmrList : []);
        }
      } catch {
        // Ignore async restore failures cleanly
      }
    })();
    return () => {
      active = false;
    };
  }, [initialStore.savedAt]);

  // Globally migrate any inline data:image/... covers out of JSON store into separate local cover storage
  // (Runs even before opening the Pure Manga / ASMR tab, and after async IDB/Tauri restore or JSON import)
  const migratingCoverIdsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const mangaCandidates = pureMangaList.filter(
      (it) => isDataImageUrl(it.coverUrl) && !migratingCoverIdsRef.current.has(it.id)
    );
    const asmrCandidates = pureAsmrList.filter(
      (it) => isDataImageUrl(it.coverUrl) && !migratingCoverIdsRef.current.has(it.id)
    );
    if (mangaCandidates.length === 0 && asmrCandidates.length === 0) return;

    mangaCandidates.forEach((it) => migratingCoverIdsRef.current.add(it.id));
    asmrCandidates.forEach((it) => migratingCoverIdsRef.current.add(it.id));
    let cancelled = false;

    void (async () => {
      const migratedMangaMap = new Map<string, string>();
      for (const it of mangaCandidates) {
        const coverId = it.localCoverId || it.id;
        const ok = await saveLocalCoverFromDataUrl(coverId, it.coverUrl);
        if (ok) migratedMangaMap.set(it.id, coverId);
      }
      const migratedAsmrMap = new Map<string, string>();
      for (const it of asmrCandidates) {
        const coverId = it.localCoverId || it.id;
        const ok = await saveLocalCoverFromDataUrl(coverId, it.coverUrl);
        if (ok) migratedAsmrMap.set(it.id, coverId);
      }
      if (cancelled || (migratedMangaMap.size === 0 && migratedAsmrMap.size === 0)) return;

      let nextMangaSnapshot = pureMangaList;
      let nextAsmrSnapshot = pureAsmrList;
      let anyChanged = false;

      if (migratedMangaMap.size > 0) {
        nextMangaSnapshot = pureMangaList.map((m) => {
          const cid = migratedMangaMap.get(m.id);
          if (!cid || !isDataImageUrl(m.coverUrl)) return m;
          anyChanged = true;
          return { ...m, localCoverId: m.localCoverId || cid, coverUrl: '', updatedAt: Date.now() };
        });
        setPureMangaList(nextMangaSnapshot);
      }

      if (migratedAsmrMap.size > 0) {
        nextAsmrSnapshot = pureAsmrList.map((a) => {
          const cid = migratedAsmrMap.get(a.id);
          if (!cid || !isDataImageUrl(a.coverUrl)) return a;
          anyChanged = true;
          return { ...a, localCoverId: a.localCoverId || cid, coverUrl: '', updatedAt: Date.now() };
        });
        setPureAsmrList(nextAsmrSnapshot);
      }

      if (anyChanged) {
        scheduleWriteStore({
          animeList,
          seriesSources,
          calendarEvents,
          pureMangaList: nextMangaSnapshot,
          pureAsmrList: nextAsmrSnapshot,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pureMangaList, pureAsmrList, animeList, seriesSources, calendarEvents]);

  // Undo action
  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setAnimeList(last.animeList);
      setSeriesSources(last.seriesSources);
      setCalendarEvents(last.calendarEvents);
      setPureMangaList(last.pureMangaList || []);
      setPureAsmrList(last.pureAsmrList || []);
      void writeStoreNow(last);
      showToast('已撤销上一步操作');
      return prev.slice(0, -1);
    });
  }, [showToast]);

  // Main program fullscreen toggle (supports Tauri desktop .exe and browser fullscreen)
  const toggleAppFullscreen = useCallback(async () => {
    const invoke = getTauriInvoke();
    if (invoke) {
      try {
        const next = await invoke('cmd_toggle_fullscreen');
        setIsAppFullscreen(Boolean(next));
        return;
      } catch {
        // Fallback to browser fullscreen API below
      }
    }
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsAppFullscreen(true);
      } else {
        await document.exitFullscreen();
        setIsAppFullscreen(false);
      }
    } catch {
      showToast('当前环境不支持全屏切换');
    }
  }, [showToast]);

  useEffect(() => {
    const invoke = getTauriInvoke();
    if (invoke) {
      invoke('cmd_is_fullscreen')
        .then((val) => setIsAppFullscreen(Boolean(val)))
        .catch(() => undefined);
    }
    const onFsChange = () => {
      if (!getTauriInvoke()) {
        setIsAppFullscreen(Boolean(document.fullscreenElement));
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Keyboard shortcuts: F11 fullscreen, Ctrl+Z undo, / focus search, Escape closes top-most modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F11') {
        e.preventDefault();
        void toggleAppFullscreen();
        return;
      }

      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        handleUndo();
        return;
      }

      if (e.key === '/' && !inInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
        return;
      }

      if (e.key === 'Escape') {
        if (pendingDeleteItem) setPendingDeleteItem(null);
        else if (pendingResetDemo) setPendingResetDemo(false);
        else if (importCandidate) setImportCandidate(null);
        else if (wipeOpen) setWipeOpen(false);
        else if (localSettingsOpen) setLocalSettingsOpen(false);
        else if (sourceEditorState.open)
          setSourceEditorState({ open: false, seriesScope: null, editSourceId: null });
        else if (formPreset) setFormPreset(null);
        else if (calendarOpen) setCalendarOpen(false);
        else if (shelfOpen) setShelfOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    handleUndo,
    toggleAppFullscreen,
    pendingDeleteItem,
    pendingResetDemo,
    importCandidate,
    wipeOpen,
    localSettingsOpen,
    sourceEditorState.open,
    formPreset,
    calendarOpen,
    shelfOpen,
  ]);

  // Live clock + notification tick (every 30s; only recalculate airing metrics on minute change & if airing items exist)
  const hasOngoingAiringRef = useRef(false);
  useEffect(() => {
    hasOngoingAiringRef.current = animeList.some(
      (a) => !a.isCompleted && !isMediaOnlyFormat(a.mediaFormat)
    );
  }, [animeList]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nextNow = getNowFormatted();
      setNowFormatted((prev) => {
        if (prev === nextNow) return prev;
        if (hasOngoingAiringRef.current) {
          setTickVersion((v) => v + 1);
        }
        return nextNow;
      });
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  // Derived Enriched Data
  const sourceMap = useMemo(() => new Map(seriesSources.map((s) => [s.id, s])), [seriesSources]);

  const enrichedAll = useMemo(() => {
    void tickVersion;
    const list = animeList.map((item) => computeAnimeMetrics(item, sourceMap));
    resolveLineageInfo(list);
    return list;
  }, [animeList, sourceMap, tickVersion]);

  // Notification check
  useEffect(() => {
    if (!notifEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const todayStr = formatDate(new Date());
    enrichedAll.forEach((item) => {
      if (item.isUpdatingToday && item.todayUpdateAiredNow) {
        const key = `${todayStr}:${item.id}:${item.todayUpdateLabel}`;
        if (!notifiedKeysRef.current.has(key)) {
          notifiedKeysRef.current.add(key);
          try {
            new Notification(`追番更新提醒：${item.title}`, {
              body: `今日已更新 ${item.todayUpdateLabel} (${item.todayUpdateTime})`,
            });
          } catch {
            // Ignore notification errors in sandboxed frames
          }
        }
      }
    });
  }, [notifEnabled, enrichedAll]);

  const handleToggleNotif = async () => {
    if (notifEnabled) {
      setNotifEnabled(false);
      localStorage.setItem(NOTIF_STORAGE_KEY, '0');
      showToast('已关闭桌面更新提醒');
      return;
    }
    if (typeof Notification === 'undefined') {
      showToast('当前浏览器环境不支持桌面通知');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setNotifEnabled(true);
      localStorage.setItem(NOTIF_STORAGE_KEY, '1');
      showToast('已开启开播桌面提醒');
    } else {
      showToast('未授予浏览器通知权限');
    }
  };

  // Counts & Series Statistics
  const seriesCountsMap = useMemo(() => {
    const m = new Map<string, number>();
    enrichedAll.forEach((a) => {
      if (a.seriesName) m.set(a.seriesName, (m.get(a.seriesName) || 0) + 1);
    });
    return m;
  }, [enrichedAll]);

  const stats = useMemo(() => {
    return {
      all: enrichedAll.length,
      today: enrichedAll.filter((x) => x.isUpdatingToday).length,
      fattening: enrichedAll.filter((x) => x.status === '养肥中').length,
      watching: enrichedAll.filter((x) => x.status === '追更中').length,
      ready: enrichedAll.filter((x) => x.isReadyToBinge).length,
      finished: enrichedAll.filter((x) => x.status === '已看完').length,
      paused: enrichedAll.filter((x) => x.status === '搁置').length,
      main: enrichedAll.filter((x) => x.entryKind === 'main').length,
      spinoff: enrichedAll.filter((x) => x.entryKind === 'spinoff').length,
      subSpinoff: enrichedAll.filter((x) => x.entryKind === 'sub_spinoff').length,
      movie: enrichedAll.filter((x) => x.entryKind === 'movie').length,
      mediaOnly: enrichedAll.filter((x) => x.isMediaOnly).length,
      seriesCount: enrichedAll.filter((x) => x.seriesName && (seriesCountsMap.get(x.seriesName) || 0) > 1).length,
      sourceCount: seriesSources.length,
      calendarCount: calendarEvents.length,
      pureManga: pureMangaList.length,
      pureAsmr: pureAsmrList.length,
    };
  }, [
    enrichedAll,
    seriesCountsMap,
    seriesSources.length,
    calendarEvents.length,
    pureMangaList.length,
    pureAsmrList.length,
  ]);

  const todayUpdatingItems = useMemo(() => enrichedAll.filter((x) => x.isUpdatingToday), [enrichedAll]);

  const allSeriesNames = useMemo(
    () => Array.from(new Set(enrichedAll.map((a) => a.seriesName).filter(Boolean))).sort(),
    [enrichedAll]
  );

  const voiceActorStats = useMemo(() => {
    const counts = new Map<string, number>();
    enrichedAll.forEach((a) => {
      a.voiceActors.forEach((va) => {
        counts.set(va, (counts.get(va) || 0) + 1);
      });
    });
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'zh-CN'));
  }, [enrichedAll]);

  const yearStats = useMemo(() => {
    const counts = new Map<string, number>();
    enrichedAll.forEach((a) => {
      const y = a.groupYear || '未指定年份';
      counts.set(y, (counts.get(y) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([year, count]) => ({ year, count }))
      .sort((a, b) => {
        if (a.year === '未指定年份') return 1;
        if (b.year === '未指定年份') return -1;
        return parseInt(b.year, 10) - parseInt(a.year, 10);
      });
  }, [enrichedAll]);

  // Filtered & Sorted Items
  const displayedItems = useMemo(() => {
    const kw = searchQuery.trim().toLowerCase();
    const list = enrichedAll.filter((item) => {
      if (currentFilter === 'today' && !item.isUpdatingToday) return false;
      if (currentFilter === '可开宰' && !item.isReadyToBinge) return false;
      if (
        (currentFilter === '养肥中' ||
          currentFilter === '追更中' ||
          currentFilter === '已看完' ||
          currentFilter === '搁置') &&
        item.status !== currentFilter
      ) {
        return false;
      }

      if (entryKindFilter === 'main' && item.entryKind !== 'main') return false;
      if (entryKindFilter === 'spinoff' && item.entryKind !== 'spinoff') return false;
      if (entryKindFilter === 'sub_spinoff' && item.entryKind !== 'sub_spinoff') return false;
      if (entryKindFilter === 'movie' && item.entryKind !== 'movie') return false;
      if (entryKindFilter === 'media_only' && !item.isMediaOnly) return false;
      if (entryKindFilter === 'all_spinoff' && item.entryKind !== 'spinoff' && item.entryKind !== 'sub_spinoff') {
        return false;
      }

      if (seriesFilter !== 'all') {
        const lvl = parseSeriesLevels(item.seriesName);
        if (item.seriesName !== seriesFilter && lvl.parent !== seriesFilter) return false;
      }

      if (voiceActorFilters.length > 0) {
        const matched =
          voiceActorMatchMode === 'and'
            ? voiceActorFilters.every((va) => item.voiceActors.includes(va))
            : voiceActorFilters.some((va) => item.voiceActors.includes(va));
        if (!matched) return false;
      }

      if (yearFilters.length > 0 && !yearFilters.includes(item.groupYear || '未指定年份')) {
        return false;
      }

      if (seriesOnly && (!item.seriesName || (seriesCountsMap.get(item.seriesName) || 0) < 2)) {
        return false;
      }

      if (kw && !(item.searchHaystack || '').includes(kw)) {
        return false;
      }

      return true;
    });

    if (viewMode === 'grid' || viewMode === 'bookshelf') {
      return sortItemsForGrid(list, sortBy);
    }

    return [...list].sort((a, b) => {
      if (sortBy === 'stockDesc') return b.stockEp - a.stockEp;
      if (sortBy === 'endDateAsc') return a.endDateTime.getTime() - b.endDateTime.getTime();
      if (sortBy === 'storyOrderAsc') {
        const oa = a.storyOrder !== null ? a.storyOrder : 999999;
        const ob = b.storyOrder !== null ? b.storyOrder : 999999;
        if (oa !== ob) return oa - ob;
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  }, [
    enrichedAll,
    currentFilter,
    entryKindFilter,
    seriesFilter,
    voiceActorFilters,
    voiceActorMatchMode,
    yearFilters,
    seriesOnly,
    searchQuery,
    sortBy,
    viewMode,
    seriesCountsMap,
  ]);

  const selectedItem = useMemo(
    () => enrichedAll.find((x) => x.id === selectedId) || displayedItems[0] || enrichedAll[0] || null,
    [enrichedAll, displayedItems, selectedId]
  );

  const handleLocateAnimeInBoard = useCallback(
    (animeId: string, openInspector = false) => {
      const target = enrichedAll.find((x) => x.id === animeId);
      if (!target) return;
      if (viewMode === 'manga' || viewMode === 'asmr') {
        setViewMode(lastBoardViewRef.current);
      }
      setSelectedId(animeId);
      if (openInspector) {
        setRightInspectorOpen(true);
        setMobileInspectorOpen(true);
      } else {
        setMobileInspectorOpen(false);
      }
      const isVisible = displayedItems.some((x) => x.id === animeId);
      if (!isVisible) {
        setCurrentFilter('all');
        setEntryKindFilter('all');
        setSeriesFilter('all');
        setVoiceActorFilters([]);
        setYearFilters([]);
        setSeriesOnly(false);
        setSearchQuery('');
        showToast(`已重置筛选并跳转定位「${target.title}」`);
      } else {
        showToast(openInspector ? `已跳转至「${target.title}」` : `已锁定定位「${target.title}」`);
      }
      setLocateRequest({ id: animeId, seq: Date.now() });
    },
    [enrichedAll, displayedItems, viewMode, showToast]
  );

  useEffect(() => {
    if (!locateRequest?.id) return;
    let clearTimer: number | undefined;
    let retryTimer: number | undefined;

    const tryScroll = (allowRetry: boolean) => {
      const selector = `[data-anime-card-id="${locateRequest.id}"], [data-anime-row-id="${locateRequest.id}"]`;
      const el = document.querySelector(selector) as HTMLElement | null;
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      } else if (allowRetry) {
        retryTimer = window.setTimeout(() => tryScroll(false), 160);
      }
    };

    const scrollTimer = window.setTimeout(() => {
      tryScroll(true);
      setLocatedAnimeId(locateRequest.id);
      clearTimer = window.setTimeout(() => {
        setLocatedAnimeId((cur) => (cur === locateRequest.id ? '' : cur));
      }, 2400);
    }, 80);

    return () => {
      window.clearTimeout(scrollTimer);
      if (retryTimer) window.clearTimeout(retryTimer);
      if (clearTimer) window.clearTimeout(clearTimer);
    };
  }, [locateRequest]);

  // Item Mutation Actions
  const mutateAnime = useCallback(
    (id: string, updater: (item: AnimeItem, metrics: EnrichedAnime) => AnimeItem) => {
      const target = animeList.find((x) => x.id === id);
      if (!target) return;
      const metrics = computeAnimeMetrics(target, sourceMap);
      const updated = checkAllDoneStatus({ ...updater(target, metrics), updatedAt: Date.now() });
      const next = animeList.map((x) => (x.id === id ? updated : x));
      commitStore(next, seriesSources, calendarEvents);
    },
    [animeList, seriesSources, calendarEvents, sourceMap, commitStore]
  );

  const handlePlusMain = (id: string) => {
    mutateAnime(id, (it, m) => {
      if (it.seasonParts && it.seasonParts.length > 0) {
        const firstSegTot = m.progressTracks[0]?.total || it.totalEp;
        const curFirst = Number(it.firstSegWatchedEp ?? it.watchedEp) || 0;
        return recalcWatchedEpFromParts({ ...it, firstSegWatchedEp: Math.min(firstSegTot, curFirst + 1) });
      }
      return { ...it, watchedEp: Math.min(it.totalEp, (Number(it.watchedEp) || 0) + 1) };
    });
  };

  const handleCatchUpMain = (id: string) => {
    mutateAnime(id, (it, m) => {
      if (it.seasonParts && it.seasonParts.length > 0) {
        const firstSegAired = m.progressTracks[0]?.aired || 0;
        return recalcWatchedEpFromParts({ ...it, firstSegWatchedEp: firstSegAired });
      }
      return { ...it, watchedEp: Math.max(it.watchedEp, m.airedEp) };
    });
  };

  const handlePlusPart = (id: string, partIdx: number) => {
    mutateAnime(id, (it) => {
      const parts = (it.seasonParts || []).map((p, i) =>
        i === partIdx - 1 ? { ...p, watchedCount: Math.min(p.epCount, (Number(p.watchedCount) || 0) + 1) } : p
      );
      return recalcWatchedEpFromParts({ ...it, seasonParts: parts });
    });
  };

  const handleCatchUpPart = (id: string, partIdx: number) => {
    mutateAnime(id, (it, m) => {
      const tr = m.progressTracks.find((t) => t.partIdx === partIdx);
      const parts = (it.seasonParts || []).map((p, i) =>
        i === partIdx - 1 && tr ? { ...p, watchedCount: Math.max(p.watchedCount, tr.aired) } : p
      );
      return recalcWatchedEpFromParts({ ...it, seasonParts: parts });
    });
  };

  const handlePlusTrackType = (id: string, trackType: string) => {
    mutateAnime(id, (it, m) => {
      const exList = [...(it.extraEpisodes || [])];
      const match = m.extraEpisodes.find((ex) => ex.type === trackType && ex.watched < ex.airedCount);
      if (match && exList[match.idx]) {
        exList[match.idx] = { ...exList[match.idx], watched: Math.min(match.count, match.watched + 1) };
      }
      return { ...it, extraEpisodes: exList };
    });
  };

  const handleFinishTrackType = (id: string, trackType: string) => {
    mutateAnime(id, (it, m) => {
      const exList = [...(it.extraEpisodes || [])];
      m.extraEpisodes.forEach((ex) => {
        if (ex.type === trackType && exList[ex.idx]) {
          exList[ex.idx] = { ...exList[ex.idx], watched: Math.max(ex.watched, ex.airedCount) };
        }
      });
      return { ...it, extraEpisodes: exList };
    });
  };

  const handleToggleExtra = (id: string, exIdx: number) => {
    mutateAnime(id, (it) => {
      const exList = [...(it.extraEpisodes || [])];
      const ex = exList[exIdx];
      if (!ex) return it;
      const cnt = Math.max(1, Number(ex.count) || 1);
      const curW = Math.max(0, Number(ex.watched) || 0);
      exList[exIdx] = { ...ex, watched: curW >= cnt ? 0 : curW + 1 };
      return { ...it, extraEpisodes: exList };
    });
  };

  const handlePlusLit = (id: string, litKey: 'primary' | 'manga') => {
    mutateAnime(id, (it) => {
      if (litKey === 'manga') {
        const tot = Math.max(1, Number(it.litMangaTotalCount) || 1);
        return { ...it, litMangaWatchedCount: Math.min(tot, (Number(it.litMangaWatchedCount) || 0) + 1) };
      }
      const tot = Math.max(1, Number(it.litTotalCount) || 1);
      const nextW = Math.min(tot, (Number(it.litWatchedCount) || 0) + 1);
      return { ...it, litWatchedCount: nextW, watchedEp: nextW };
    });
  };

  const handleFinishLit = (id: string, litKey: 'primary' | 'manga') => {
    mutateAnime(id, (it) => {
      if (litKey === 'manga') {
        const tot = Math.max(1, Number(it.litMangaTotalCount) || 1);
        return { ...it, litMangaWatchedCount: tot };
      }
      const tot = Math.max(1, Number(it.litTotalCount) || 1);
      return { ...it, litWatchedCount: tot, watchedEp: tot };
    });
  };

  const handleSetWatchedEp = (id: string, nextWatched: number) => {
    mutateAnime(id, (it) => {
      const clamped = Math.min(it.totalEp, Math.max(0, nextWatched));
      return { ...it, watchedEp: clamped, firstSegWatchedEp: clamped };
    });
  };

  const handleUpdateEpisodeInfo = (
    animeId: string,
    epNo: number,
    updater: (prev: EpisodeInfo) => EpisodeInfo
  ) => {
    mutateAnime(animeId, (it) => {
      const list = Array.isArray(it.episodes) ? [...it.episodes] : [];
      const idx = list.findIndex((e) => Number(e.epNo) === epNo);
      const base: EpisodeInfo =
        idx >= 0 ? list[idx] : { epNo, title: '', intro: '', links: [], notes: [] };
      const updated = updater(base);
      if (idx >= 0) list[idx] = updated;
      else list.push(updated);
      return { ...it, episodes: list };
    });
  };

  const handleSetExtraWatched = (animeId: string, extraIdx: number, nextWatched: number) => {
    mutateAnime(animeId, (it) => {
      const exList = [...(it.extraEpisodes || [])];
      const ex = exList[extraIdx];
      if (!ex) return it;
      const cnt = Math.max(1, Number(ex.count) || 1);
      const clamped = Math.min(cnt, Math.max(0, nextWatched));
      exList[extraIdx] = { ...ex, watched: clamped };
      return { ...it, extraEpisodes: exList };
    });
  };

  const handleUpdateExtraEpisodeDetail = (
    animeId: string,
    extraIdx: number,
    subIdx: number,
    updater: (prev: ExtraEpisodeDetail) => ExtraEpisodeDetail
  ) => {
    mutateAnime(animeId, (it) => {
      const exList = [...(it.extraEpisodes || [])];
      const ex = exList[extraIdx];
      if (!ex) return it;
      const cnt = Math.max(1, Number(ex.count) || 1);
      const curDetails = { ...(ex.episodeDetails || {}) };
      const existing = curDetails[subIdx];
      const base: ExtraEpisodeDetail = existing || {
        title: cnt === 1 && subIdx === 0 ? String(ex.title || '') : '',
        intro: '',
        links: [],
        notes: [],
      };
      const updated = updater(base);
      curDetails[subIdx] = updated;
      exList[extraIdx] = {
        ...ex,
        ...(cnt === 1 && subIdx === 0 ? { title: updated.title } : {}),
        episodeDetails: curDetails,
      };
      return { ...it, extraEpisodes: exList };
    });
  };

  // Series Source Mutations
  const handlePlusSourceKind = (srcId: string, kind: VolKind) => {
    const nextSources = seriesSources.map((s) => (s.id === srcId ? bumpSourceKindWatched(s, kind) : s));
    commitStore(animeList, nextSources, calendarEvents);
  };

  const handleToggleVolumeRead = (srcId: string, kind: VolKind, volNo: number) => {
    const nextSources = seriesSources.map((s) => (s.id === srcId ? toggleSourceVolumeRead(s, kind, volNo) : s));
    commitStore(animeList, nextSources, calendarEvents);
  };

  const handleAddVolumeNote = (srcId: string, kind: VolKind, volNo: number, noteText: string) => {
    const nextSources = seriesSources.map((s) => (s.id === srcId ? addSourceVolumeNote(s, kind, volNo, noteText) : s));
    commitStore(animeList, nextSources, calendarEvents);
  };

  const handleDeleteVolumeNote = (srcId: string, kind: VolKind, volNo: number, noteIdx: number) => {
    const nextSources = seriesSources.map((s) =>
      s.id === srcId ? deleteSourceVolumeNote(s, kind, volNo, noteIdx) : s
    );
    commitStore(animeList, nextSources, calendarEvents);
  };

  const handleMoveSource = (srcId: string, dir: -1 | 1) => {
    const idx = seriesSources.findIndex((s) => s.id === srcId);
    if (idx < 0) return;
    const curParent = parseSeriesLevels(seriesSources[idx].seriesName).parent;
    let swapIdx = idx + dir;
    while (swapIdx >= 0 && swapIdx < seriesSources.length) {
      if (parseSeriesLevels(seriesSources[swapIdx].seriesName).parent === curParent) break;
      swapIdx += dir;
    }
    if (swapIdx < 0 || swapIdx >= seriesSources.length) return;
    const copy = [...seriesSources];
    [copy[idx], copy[swapIdx]] = [copy[swapIdx], copy[idx]];
    commitStore(animeList, copy, calendarEvents);
  };

  const handleJumpSource = (sourceId: string, sourceTitle: string, animeId?: string) => {
    const found =
      seriesSources.find((s) => s.id === sourceId) ||
      seriesSources.find((s) => s.title === sourceTitle) ||
      null;
    setShelfInitialDetailId(found ? found.id : null);
    setShelfInitialPreviewAnimeId(animeId || null);
    setShelfOpen(true);
  };

  // Export & Import Backup (pure JSON + optional full ZIP archive with local cover images)
  const buildBackupPayload = async () => {
    let exportPureManga = pureMangaList;
    let exportPureAsmr = pureAsmrList;
    const inlineMangaCovers = pureMangaList.filter((m) => isDataImageUrl(m.coverUrl));
    const inlineAsmrCovers = pureAsmrList.filter((a) => isDataImageUrl(a.coverUrl));

    if (inlineMangaCovers.length > 0 || inlineAsmrCovers.length > 0) {
      const migratedMangaMap = new Map<string, string>();
      for (const it of inlineMangaCovers) {
        const coverId = it.localCoverId || it.id;
        const ok = await saveLocalCoverFromDataUrl(coverId, it.coverUrl);
        if (ok) migratedMangaMap.set(it.id, coverId);
      }
      const migratedAsmrMap = new Map<string, string>();
      for (const it of inlineAsmrCovers) {
        const coverId = it.localCoverId || it.id;
        const ok = await saveLocalCoverFromDataUrl(coverId, it.coverUrl);
        if (ok) migratedAsmrMap.set(it.id, coverId);
      }

      if (migratedMangaMap.size > 0) {
        exportPureManga = pureMangaList.map((m) => {
          if (!isDataImageUrl(m.coverUrl)) return m;
          const cid = migratedMangaMap.get(m.id);
          return { ...m, localCoverId: cid || m.localCoverId, coverUrl: '' };
        });
        setPureMangaList(exportPureManga);
      }
      if (migratedAsmrMap.size > 0) {
        exportPureAsmr = pureAsmrList.map((a) => {
          if (!isDataImageUrl(a.coverUrl)) return a;
          const cid = migratedAsmrMap.get(a.id);
          return { ...a, localCoverId: cid || a.localCoverId, coverUrl: '' };
        });
        setPureAsmrList(exportPureAsmr);
      }

      if (migratedMangaMap.size > 0 || migratedAsmrMap.size > 0) {
        writeStoreNow({
          animeList,
          seriesSources,
          calendarEvents,
          pureMangaList: exportPureManga,
          pureAsmrList: exportPureAsmr,
        });
      }
    }

    const sanitizedPureManga = exportPureManga.map((m) =>
      isDataImageUrl(m.coverUrl) ? { ...m, coverUrl: '' } : m
    );
    const sanitizedPureAsmr = exportPureAsmr.map((a) =>
      isDataImageUrl(a.coverUrl) ? { ...a, coverUrl: '' } : a
    );

    const payload = {
      version: 12,
      exportedAt: new Date().toISOString(),
      seriesSources,
      animeList,
      calendarEvents,
      pureMangaList: sanitizedPureManga,
      pureAsmrList: sanitizedPureAsmr,
    };
    const jsonText = JSON.stringify(payload, null, 2);
    const sizeKb = Math.max(1, Math.round(new Blob([jsonText]).size / 1024));
    return { jsonText, sanitizedPureManga, sanitizedPureAsmr, sizeKb };
  };

  const handleExport = async () => {
    const { jsonText, sizeKb } = await buildBackupPayload();
    downloadTextFile(`追番养肥看板备份_${formatDate(new Date())}.json`, jsonText);
    showToast(`已导出纯数据 JSON 备份（约 ${sizeKb} KB，封面图已独立保存）`);
  };

  const handleExportZip = async () => {
    try {
      showToast('正在打包完整备份压缩包...');
      const dateStr = formatDate(new Date());
      const { jsonText, sanitizedPureManga, sanitizedPureAsmr } = await buildBackupPayload();

      const zip = new JSZip();
      zip.file(`追番养肥看板备份_${dateStr}.json`, jsonText);

      const idbCoverIds = await getAllLocalCoverIds();
      const coverIdSet = new Set<string>(idbCoverIds);
      for (const manga of sanitizedPureManga) {
        const cid = manga.localCoverId || manga.id;
        if (cid) coverIdSet.add(cid);
      }
      for (const asmr of sanitizedPureAsmr) {
        const cid = asmr.localCoverId || asmr.id;
        if (cid) coverIdSet.add(cid);
      }

      const coversFolder = zip.folder('manga_covers');
      let packedCount = 0;
      for (const cid of Array.from(coverIdSet)) {
        const rec = await loadLocalCoverRecord(cid);
        if (rec && rec.blob.size > 0 && coversFolder) {
          coversFolder.file(`${cid}.${rec.ext}`, rec.blob);
          packedCount++;
        }
      }

      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      const sizeText =
        zipBlob.size >= 1024 * 1024
          ? `${(zipBlob.size / (1024 * 1024)).toFixed(2)} MB`
          : `${Math.max(1, Math.round(zipBlob.size / 1024))} KB`;

      downloadBlobFile(`追番养肥看板完整备份_${dateStr}.zip`, zipBlob);
      showToast(`已导出完整压缩包（含 JSON 数据与 ${packedCount} 张封面图，约 ${sizeText}）`);
    } catch {
      showToast('完整备份压缩包打包失败，请稍后重试');
    }
  };

  const parseBackupJsonObject = (rawText: string) => {
    const parsed = JSON.parse(rawText || '{}');
    const nextAnime: AnimeItem[] = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.animeList)
      ? parsed.animeList
      : [];
    const nextSources: SeriesSource[] = Array.isArray(parsed.seriesSources) ? parsed.seriesSources : [];
    const nextEvents: CalendarEvent[] = Array.isArray(parsed.calendarEvents) ? parsed.calendarEvents : [];
    const nextPureManga: PureMangaItem[] = Array.isArray(parsed.pureMangaList) ? parsed.pureMangaList : [];
    const nextPureAsmr: PureAsmrItem[] = Array.isArray(parsed.pureAsmrList) ? parsed.pureAsmrList : [];
    return { nextAnime, nextSources, nextEvents, nextPureManga, nextPureAsmr };
  };

  const handleImportFile = async (file: File) => {
    const isZipFile = /\.zip$/i.test(file.name) || file.type.includes('zip');
    if (isZipFile) {
      try {
        const zip = await JSZip.loadAsync(file);
        const entries = Object.values(zip.files).filter(
          (entry) => !entry.dir && !entry.name.startsWith('__MACOSX/')
        );

        const jsonEntries = entries.filter((entry) => /\.json$/i.test(entry.name));
        jsonEntries.sort((a, b) => a.name.split('/').length - b.name.split('/').length);
        const primaryJson = jsonEntries[0];
        if (!primaryJson) {
          showToast('压缩包中未找到 JSON 备份文件');
          return;
        }

        const rawJson = await primaryJson.async('text');
        const { nextAnime, nextSources, nextEvents, nextPureManga, nextPureAsmr } =
          parseBackupJsonObject(rawJson);

        const mimeByExt: Record<string, string> = {
          webp: 'image/webp',
          png: 'image/png',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          gif: 'image/gif',
          avif: 'image/avif',
        };
        const covers: Array<{ coverId: string; blob: Blob }> = [];

        for (const entry of entries) {
          const match = entry.name.match(/(?:^|\/)manga_covers\/([^/]+)\.(webp|png|jpe?g|gif|avif)$/i);
          if (!match) continue;
          const coverId = match[1];
          const ext = match[2].toLowerCase();
          const rawBlob = await entry.async('blob');
          if (rawBlob.size === 0) continue;
          const mime = mimeByExt[ext] || 'image/webp';
          covers.push({
            coverId,
            blob: new Blob([rawBlob], { type: mime }),
          });
        }

        if (
          nextAnime.length === 0 &&
          nextSources.length === 0 &&
          nextEvents.length === 0 &&
          nextPureManga.length === 0 &&
          nextPureAsmr.length === 0 &&
          covers.length === 0
        ) {
          showToast('压缩包中未检测到有效备份数据');
          return;
        }

        setImportCandidate({
          animeList: nextAnime,
          seriesSources: nextSources,
          calendarEvents: nextEvents,
          pureMangaList: nextPureManga,
          pureAsmrList: nextPureAsmr,
          covers,
        });
      } catch {
        showToast('压缩包解析失败，请确认是否为有效的备份 .zip 文件');
      }
      return;
    }

    try {
      const rawText = await file.text();
      const { nextAnime, nextSources, nextEvents, nextPureManga, nextPureAsmr } =
        parseBackupJsonObject(rawText);
      if (
        nextAnime.length === 0 &&
        nextSources.length === 0 &&
        nextEvents.length === 0 &&
        nextPureManga.length === 0 &&
        nextPureAsmr.length === 0
      ) {
        showToast('备份文件中未检测到有效数据');
        return;
      }
      setImportCandidate({
        animeList: nextAnime,
        seriesSources: nextSources,
        calendarEvents: nextEvents,
        pureMangaList: nextPureManga,
        pureAsmrList: nextPureAsmr,
      });
    } catch {
      showToast('备份文件解析失败，请确认是否为有效的 JSON 或 ZIP 文件');
    }
  };

  const applyImport = async (mode: 'merge' | 'overwrite') => {
    if (!importCandidate) return;
    const candidate = importCandidate;
    setImportCandidate(null);

    if (mode === 'overwrite') {
      commitStore(
        candidate.animeList,
        candidate.seriesSources,
        candidate.calendarEvents,
        true,
        candidate.pureMangaList,
        candidate.pureAsmrList
      );
      setSelectedId(candidate.animeList[0]?.id || '');
    } else {
      const aMap = new Map(animeList.map((a) => [a.id, a]));
      candidate.animeList.forEach((a) => aMap.set(a.id, a));
      const sMap = new Map(seriesSources.map((s) => [s.id, s]));
      candidate.seriesSources.forEach((s) =>
        sMap.set(s.id, { ...s, volumes: normalizeVolumes(s.volumes) })
      );
      const eMap = new Map(calendarEvents.map((e) => [e.id, e]));
      candidate.calendarEvents.forEach((e) => eMap.set(e.id, e));
      const mMap = new Map(pureMangaList.map((m) => [m.id, m]));
      candidate.pureMangaList.forEach((m) => mMap.set(m.id, m));
      const asmrMap = new Map(pureAsmrList.map((a) => [a.id, a]));
      candidate.pureAsmrList.forEach((a) => asmrMap.set(a.id, a));
      commitStore(
        Array.from(aMap.values()),
        Array.from(sMap.values()),
        Array.from(eMap.values()),
        true,
        Array.from(mMap.values()),
        Array.from(asmrMap.values())
      );
    }

    let restoredCovers = 0;
    const coversToRestore = candidate.covers || [];
    if (coversToRestore.length > 0) {
      const batchSize = 6;
      for (let i = 0; i < coversToRestore.length; i += batchSize) {
        const batch = coversToRestore.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map((c) => saveLocalCoverBlob(c.coverId, c.blob))
        );
        restoredCovers += results.filter(Boolean).length;
      }
      window.dispatchEvent(new Event('anime-tracker-covers-updated'));
    }

    const coverSuffix = restoredCovers > 0 ? `，已恢复 ${restoredCovers} 张本地封面` : '';
    const asmrCount = candidate.pureAsmrList.length;
    const asmrSuffix = asmrCount > 0 ? `、${asmrCount} 部 ASMR` : '';
    if (mode === 'overwrite') {
      showToast(
        `已覆盖导入 ${candidate.animeList.length} 部番剧、${candidate.pureMangaList.length} 部纯漫画${asmrSuffix}${coverSuffix}`
      );
    } else {
      showToast(
        `已合并导入 ${candidate.animeList.length} 部番剧、${candidate.pureMangaList.length} 部纯漫画${asmrSuffix}${coverSuffix}`
      );
    }
  };

  const handleAddPureManga = useCallback(
    (item: PureMangaItem) => {
      const next = [item, ...pureMangaList];
      commitStore(animeList, seriesSources, calendarEvents, true, next, pureAsmrList);
      showToast(`已添加纯漫画《${item.title}》`);
    },
    [animeList, seriesSources, calendarEvents, pureMangaList, pureAsmrList, commitStore, showToast]
  );

  const handleUpdatePureManga = useCallback(
    (updated: PureMangaItem) => {
      const next = pureMangaList.map((m) => (m.id === updated.id ? updated : m));
      commitStore(animeList, seriesSources, calendarEvents, true, next, pureAsmrList);
    },
    [animeList, seriesSources, calendarEvents, pureMangaList, pureAsmrList, commitStore]
  );

  const handleBatchUpdatePureManga = useCallback(
    (updater: (prev: PureMangaItem[]) => PureMangaItem[], recordUndo = false) => {
      const next = updater(pureMangaList);
      commitStore(animeList, seriesSources, calendarEvents, recordUndo, next, pureAsmrList);
    },
    [animeList, seriesSources, calendarEvents, pureMangaList, pureAsmrList, commitStore]
  );

  const handleDeletePureManga = useCallback(
    (id: string) => {
      const target = pureMangaList.find((m) => m.id === id);
      const next = pureMangaList.filter((m) => m.id !== id);
      commitStore(animeList, seriesSources, calendarEvents, true, next, pureAsmrList);
      if (target) {
        void deleteLocalCover(target.localCoverId || target.id);
        showToast(`已删除《${target.title}》`);
      }
    },
    [animeList, seriesSources, calendarEvents, pureMangaList, pureAsmrList, commitStore, showToast]
  );

  // ASMR CRUD & Global Persistent Audio Player State
  const asmrAudioRef = useRef<HTMLAudioElement | null>(null);
  const asmrPlaySeqRef = useRef(0);
  const asmrActiveRef = useRef<{ workId: string; trackId: string } | null>(null);
  const asmrPendingResumeRef = useRef<{ seq: number; trackId: string; targetSec: number } | null>(null);
  const asmrSwappingSrcRef = useRef(false);
  const asmrLastProgressPersistAtRef = useRef(0);

  const [asmrExternalOpenWorkId, setAsmrExternalOpenWorkId] = useState<string | null>(null);
  const [asmrActive, setAsmrActive] = useState<{ workId: string; trackId: string } | null>(null);
  asmrActiveRef.current = asmrActive;
  const [asmrPlaying, setAsmrPlaying] = useState(false);
  const [asmrLoading, setAsmrLoading] = useState(false);
  const [asmrCurrentTime, setAsmrCurrentTime] = useState(0);
  const [asmrDuration, setAsmrDuration] = useState(0);
  const [asmrVolume, setAsmrVolume] = useState(0.85);
  const [asmrMuted, setAsmrMuted] = useState(false);
  const [asmrPlaybackRate, setAsmrPlaybackRate] = useState(1.0);
  const [asmrLoopMode, setAsmrLoopMode] = useState<AsmrLoopMode>('list');
  const [asmrSleepRemainingSec, setAsmrSleepRemainingSec] = useState<number | null>(null);
  const [asmrSleepStopAfterTrack, setAsmrSleepStopAfterTrack] = useState(false);
  const [asmrCues, setAsmrCues] = useState<SubtitleCue[]>([]);
  const [asmrSubtitleTitle, setAsmrSubtitleTitle] = useState('');

  const updatePureAsmrQuietly = useCallback((updater: (prev: PureAsmrItem[]) => PureAsmrItem[]) => {
    const snap = storeSnapshotRef.current;
    const nextPureAsmr = updater(snap.pureAsmrList);
    if (nextPureAsmr === snap.pureAsmrList) return;
    storeSnapshotRef.current = { ...snap, pureAsmrList: nextPureAsmr };
    setPureAsmrList(nextPureAsmr);
    scheduleWriteStore({
      animeList: snap.animeList,
      seriesSources: snap.seriesSources,
      calendarEvents: snap.calendarEvents,
      pureMangaList: snap.pureMangaList,
      pureAsmrList: nextPureAsmr,
    });
  }, []);

  const persistAsmrTrackPosition = useCallback(
    (workId: string, trackId: string, positionSec: number) => {
      const safePos = Math.max(0, Number.isFinite(positionSec) ? Math.round(positionSec * 10) / 10 : 0);
      updatePureAsmrQuietly((prev) => {
        let changed = false;
        const next = prev.map((w) => {
          if (w.id !== workId) return w;
          const audioTracks = w.tracks.filter((t) => t.kind === 'audio');
          const idx = audioTracks.findIndex((t) => t.id === trackId);
          const nextIdx = idx >= 0 ? idx : w.watchedTrackIdx;
          const prevTrackPos = w.tracks.find((t) => t.id === trackId)?.lastPositionSec || 0;
          if (
            Math.abs((w.lastPositionSec || 0) - safePos) < 0.4 &&
            Math.abs(prevTrackPos - safePos) < 0.4 &&
            w.watchedTrackIdx === nextIdx
          ) {
            return w;
          }
          changed = true;
          return {
            ...w,
            watchedTrackIdx: nextIdx,
            lastPositionSec: safePos,
            tracks: w.tracks.map((t) => (t.id === trackId ? { ...t, lastPositionSec: safePos } : t)),
          };
        });
        return changed ? next : prev;
      });
    },
    [updatePureAsmrQuietly]
  );

  const getCapturableCurrentAsmrSec = useCallback((target: { workId: string; trackId: string }): number | null => {
    const pending = asmrPendingResumeRef.current;
    if (pending && pending.trackId === target.trackId) {
      return pending.targetSec;
    }
    const audio = asmrAudioRef.current;
    if (!audio) return null;
    const cur = audio.currentTime;
    if (!Number.isFinite(cur) || cur < 0) return null;
    return cur;
  }, []);

  flushAsmrPlaybackProgressRef.current = () => {
    const active = asmrActiveRef.current;
    if (!active) return;
    const sec = getCapturableCurrentAsmrSec(active);
    if (sec !== null) {
      persistAsmrTrackPosition(active.workId, active.trackId, sec);
    }
  };

  const activeAsmrWork = useMemo(
    () => (asmrActive ? pureAsmrList.find((w) => w.id === asmrActive.workId) || null : null),
    [asmrActive, pureAsmrList]
  );

  const activeAsmrAudioTracks = useMemo(
    () => (activeAsmrWork ? activeAsmrWork.tracks.filter((t) => t.kind === 'audio') : []),
    [activeAsmrWork]
  );

  const activeAsmrTrack = useMemo(
    () =>
      activeAsmrWork && asmrActive
        ? activeAsmrWork.tracks.find((t) => t.id === asmrActive.trackId) || null
        : null,
    [activeAsmrWork, asmrActive]
  );

  const activeAsmrTrackIdx = useMemo(() => {
    if (!activeAsmrTrack) return -1;
    return activeAsmrAudioTracks.findIndex((t) => t.id === activeAsmrTrack.id);
  }, [activeAsmrAudioTracks, activeAsmrTrack]);

  const activeAsmrCue = useMemo(
    () => findActiveSubtitleCue(asmrCues, asmrCurrentTime),
    [asmrCues, asmrCurrentTime]
  );

  const handleCloseAsmrPlayer = useCallback(() => {
    const prevActive = asmrActiveRef.current;
    if (prevActive) {
      const sec = getCapturableCurrentAsmrSec(prevActive);
      if (sec !== null) {
        persistAsmrTrackPosition(prevActive.workId, prevActive.trackId, sec);
      }
    }
    asmrPlaySeqRef.current += 1;
    asmrPendingResumeRef.current = null;
    asmrSwappingSrcRef.current = true;
    const audio = asmrAudioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    asmrSwappingSrcRef.current = false;
    asmrActiveRef.current = null;
    setAsmrActive(null);
    setAsmrPlaying(false);
    setAsmrLoading(false);
    setAsmrCurrentTime(0);
    setAsmrDuration(0);
    setAsmrSleepRemainingSec(null);
    setAsmrSleepStopAfterTrack(false);
    setAsmrCues([]);
    setAsmrSubtitleTitle('');
  }, [getCapturableCurrentAsmrSec, persistAsmrTrackPosition]);

  const handleAddAsmr = useCallback(
    (item: PureAsmrItem) => {
      const snap = storeSnapshotRef.current;
      const next = [item, ...snap.pureAsmrList];
      commitStore(snap.animeList, snap.seriesSources, snap.calendarEvents, true, snap.pureMangaList, next);
      showToast(`已添加 ASMR《${item.title}》`);
    },
    [commitStore, showToast]
  );

  const handleUpdateAsmr = useCallback(
    (updated: PureAsmrItem, recordUndo = true) => {
      const snap = storeSnapshotRef.current;
      const next = snap.pureAsmrList.map((a) => (a.id === updated.id ? updated : a));
      commitStore(snap.animeList, snap.seriesSources, snap.calendarEvents, recordUndo, snap.pureMangaList, next);
    },
    [commitStore]
  );

  const handleBatchUpdateAsmr = useCallback(
    (updater: (prev: PureAsmrItem[]) => PureAsmrItem[], recordUndo = false) => {
      const snap = storeSnapshotRef.current;
      const next = updater(snap.pureAsmrList);
      commitStore(snap.animeList, snap.seriesSources, snap.calendarEvents, recordUndo, snap.pureMangaList, next);
    },
    [commitStore]
  );

  const handleDeleteAsmr = useCallback(
    (id: string, deleteLocalFiles = false) => {
      const target = pureAsmrList.find((a) => a.id === id);
      if (asmrActive?.workId === id) {
        handleCloseAsmrPlayer();
      }
      const next = pureAsmrList.filter((a) => a.id !== id);
      commitStore(animeList, seriesSources, calendarEvents, true, pureMangaList, next);
      if (target) {
        void deleteLocalCover(target.localCoverId || target.id);
        if (deleteLocalFiles) {
          const invoke = getTauriInvoke();
          if (invoke) {
            const localPaths = target.tracks
              .map((t) => t.localPath || '')
              .filter(Boolean);
            void invoke('cmd_delete_asmr_files', {
              itemFolder: target.localFolder || null,
              localPaths: localPaths.length > 0 ? localPaths : null,
            }).catch(() => undefined);
          }
        }
        showToast(deleteLocalFiles ? `已删除《${target.title}》及本地下载文件` : `已删除《${target.title}》`);
      }
    },
    [
      animeList,
      seriesSources,
      calendarEvents,
      pureMangaList,
      pureAsmrList,
      asmrActive,
      handleCloseAsmrPlayer,
      commitStore,
      showToast,
    ]
  );

  const startPlayAsmrTrack = useCallback(
    async (work: PureAsmrItem, track: AsmrTrackItem, options?: { resetPosition?: boolean }) => {
      const seq = ++asmrPlaySeqRef.current;
      const audio = asmrAudioRef.current;
      if (!audio) return;

      // Capture & persist the outgoing card/track position BEFORE swapping audio src
      const prevActive = asmrActiveRef.current;
      const prevCaptureSec =
        prevActive && (prevActive.workId !== work.id || prevActive.trackId !== track.id)
          ? getCapturableCurrentAsmrSec(prevActive)
          : null;

      // Always read the latest work/track snapshot in case progress was updated recently
      const freshWork = storeSnapshotRef.current.pureAsmrList.find((w) => w.id === work.id) || work;
      const freshTrack = freshWork.tracks.find((t) => t.id === track.id) || track;
      const audioTracks = freshWork.tracks.filter((t) => t.kind === 'audio');
      const idx = audioTracks.findIndex((t) => t.id === freshTrack.id);

      let resumeSec = 0;
      if (!options?.resetPosition) {
        const workMatchesTrack =
          idx >= 0 &&
          ((typeof freshWork.watchedTrackIdx === 'number' && freshWork.watchedTrackIdx === idx) ||
            (freshWork.watchedTrackIdx === undefined && idx === 0));
        const candidateSec =
          (workMatchesTrack && typeof freshWork.lastPositionSec === 'number'
            ? freshWork.lastPositionSec
            : undefined) ??
          (typeof freshTrack.lastPositionSec === 'number' ? freshTrack.lastPositionSec : 0);

        const knownDuration = freshTrack.durationSec || 0;
        if (
          Number.isFinite(candidateSec) &&
          candidateSec >= 0.5 &&
          (!knownDuration || candidateSec < knownDuration - 1.5)
        ) {
          resumeSec = Math.round(candidateSec * 10) / 10;
        }
      }

      // Atomically save outgoing track progress AND update incoming work's active track index/status
      updatePureAsmrQuietly((prev) =>
        prev.map((w) => {
          let updated = w;
          if (prevActive && prevCaptureSec !== null && w.id === prevActive.workId) {
            const safePrevSec = Math.max(0, Math.round(prevCaptureSec * 10) / 10);
            const prevAudioIdx = updated.tracks
              .filter((t) => t.kind === 'audio')
              .findIndex((t) => t.id === prevActive.trackId);
            updated = {
              ...updated,
              watchedTrackIdx: prevAudioIdx >= 0 ? prevAudioIdx : updated.watchedTrackIdx,
              lastPositionSec: safePrevSec,
              tracks: updated.tracks.map((t) =>
                t.id === prevActive.trackId ? { ...t, lastPositionSec: safePrevSec } : t
              ),
            };
          }
          if (w.id === freshWork.id) {
            const nextStatus = updated.status === '想听' ? '收听中' : updated.status;
            const nextIdx = idx >= 0 ? idx : updated.watchedTrackIdx;
            updated = {
              ...updated,
              watchedTrackIdx: nextIdx,
              lastPositionSec: resumeSec,
              status: nextStatus,
              tracks: options?.resetPosition
                ? updated.tracks.map((t) => (t.id === freshTrack.id ? { ...t, lastPositionSec: 0 } : t))
                : updated.tracks,
              updatedAt: Date.now(),
            };
          }
          return updated;
        })
      );

      asmrPendingResumeRef.current =
        resumeSec >= 0.5 ? { seq, trackId: freshTrack.id, targetSec: resumeSec } : null;
      asmrLastProgressPersistAtRef.current = Date.now();
      asmrActiveRef.current = { workId: freshWork.id, trackId: freshTrack.id };
      setAsmrLoading(true);
      setAsmrActive({ workId: freshWork.id, trackId: freshTrack.id });
      setAsmrCurrentTime(resumeSec);
      setAsmrDuration(freshTrack.durationSec || 0);
      setAsmrCues([]);
      setAsmrSubtitleTitle('');

      try {
        const playableUrl = await resolveAsmrPlayableAudioUrl(freshTrack, freshWork.url);
        if (seq !== asmrPlaySeqRef.current) return;
        if (!playableUrl) {
          asmrPendingResumeRef.current = null;
          setAsmrLoading(false);
          setAsmrPlaying(false);
          showToast('该音轨暂无可播放来源，请先下载到本地或编辑补充链接');
          return;
        }

        asmrSwappingSrcRef.current = true;
        audio.src = playableUrl;
        audio.volume = asmrVolume;
        audio.muted = asmrMuted;
        audio.playbackRate = asmrPlaybackRate;
        audio.load();
        asmrSwappingSrcRef.current = false;

        if (resumeSec >= 0.5 && audio.readyState >= 1) {
          const d = audio.duration;
          const target = Number.isFinite(d) && d > 0 && resumeSec >= d - 1.5 ? 0 : resumeSec;
          audio.currentTime = target;
          setAsmrCurrentTime(target);
          asmrPendingResumeRef.current = null;
        }

        try {
          await audio.play();
          if (seq === asmrPlaySeqRef.current) {
            if (asmrPendingResumeRef.current && asmrPendingResumeRef.current.seq === seq && audio.readyState >= 1) {
              const d = audio.duration;
              const rawTarget = asmrPendingResumeRef.current.targetSec;
              const target = Number.isFinite(d) && d > 0 && rawTarget >= d - 1.5 ? 0 : rawTarget;
              audio.currentTime = target;
              setAsmrCurrentTime(target);
              asmrPendingResumeRef.current = null;
            }
            setAsmrPlaying(true);
            setAsmrLoading(false);
          }
        } catch {
          if (seq === asmrPlaySeqRef.current) {
            setAsmrPlaying(false);
            setAsmrLoading(false);
            showToast('音频播放未能启动，可尝试先下载到本地后播放');
          }
        }

        const matchedSub = findMatchingSubtitleTrack(freshWork.tracks, freshTrack);
        if (matchedSub) {
          try {
            const subRaw = await loadAsmrSubtitleText(matchedSub, freshWork.url);
            if (seq === asmrPlaySeqRef.current) {
              const parsed = parseSubtitleCues(subRaw);
              if (parsed.length > 0) {
                setAsmrCues(parsed);
                setAsmrSubtitleTitle(matchedSub.title);
              }
            }
          } catch {
            // ignore subtitle load failure
          }
        }
      } catch (err) {
        if (seq === asmrPlaySeqRef.current) {
          asmrSwappingSrcRef.current = false;
          asmrPendingResumeRef.current = null;
          setAsmrLoading(false);
          setAsmrPlaying(false);
          showToast(`音频加载失败：${String(err)}`);
        }
      }
    },
    [
      asmrVolume,
      asmrMuted,
      asmrPlaybackRate,
      getCapturableCurrentAsmrSec,
      updatePureAsmrQuietly,
      showToast,
    ]
  );

  const handleToggleAsmrPlay = useCallback(() => {
    const audio = asmrAudioRef.current;
    if (!audio || !activeAsmrTrack) return;
    if (audio.paused) {
      void audio
        .play()
        .then(() => setAsmrPlaying(true))
        .catch(() => showToast('播放音频失败'));
    } else {
      audio.pause();
      setAsmrPlaying(false);
    }
  }, [activeAsmrTrack, showToast]);

  const handlePrevAsmrTrack = useCallback(() => {
    if (!activeAsmrWork || activeAsmrTrackIdx <= 0) return;
    const prev = activeAsmrAudioTracks[activeAsmrTrackIdx - 1];
    if (prev) void startPlayAsmrTrack(activeAsmrWork, prev, { resetPosition: true });
  }, [activeAsmrWork, activeAsmrAudioTracks, activeAsmrTrackIdx, startPlayAsmrTrack]);

  const handleNextAsmrTrack = useCallback(() => {
    if (!activeAsmrWork || activeAsmrTrackIdx < 0 || activeAsmrTrackIdx >= activeAsmrAudioTracks.length - 1) {
      return;
    }
    const next = activeAsmrAudioTracks[activeAsmrTrackIdx + 1];
    if (next) void startPlayAsmrTrack(activeAsmrWork, next, { resetPosition: true });
  }, [activeAsmrWork, activeAsmrAudioTracks, activeAsmrTrackIdx, startPlayAsmrTrack]);

  const handleSeekAsmr = useCallback(
    (sec: number) => {
      const audio = asmrAudioRef.current;
      if (!audio) return;
      const safeSec = Math.max(0, Number.isFinite(sec) ? sec : 0);
      asmrPendingResumeRef.current = null;
      audio.currentTime = safeSec;
      setAsmrCurrentTime(safeSec);
      const active = asmrActiveRef.current;
      if (active) {
        persistAsmrTrackPosition(active.workId, active.trackId, safeSec);
      }
    },
    [persistAsmrTrackPosition]
  );

  const handleChangeAsmrVolume = useCallback((vol: number) => {
    const clamped = Math.min(1, Math.max(0, vol));
    setAsmrVolume(clamped);
    setAsmrMuted(clamped === 0);
    if (asmrAudioRef.current) {
      asmrAudioRef.current.volume = clamped;
      asmrAudioRef.current.muted = clamped === 0;
    }
  }, []);

  const handleToggleAsmrMute = useCallback(() => {
    setAsmrMuted((prev) => {
      const next = !prev;
      if (asmrAudioRef.current) asmrAudioRef.current.muted = next;
      return next;
    });
  }, []);

  const handleChangeAsmrRate = useCallback((rate: number) => {
    setAsmrPlaybackRate(rate);
    if (asmrAudioRef.current) {
      asmrAudioRef.current.playbackRate = rate;
    }
  }, []);

  const handleCycleAsmrLoopMode = useCallback(() => {
    setAsmrLoopMode((prev) =>
      prev === 'list' ? 'single' : prev === 'single' ? 'stop_after_track' : 'list'
    );
  }, []);

  const handleSetAsmrSleepTimer = useCallback(
    (mode: 'off' | '15' | '30' | '60' | 'track') => {
      if (mode === 'off') {
        setAsmrSleepRemainingSec(null);
        setAsmrSleepStopAfterTrack(false);
        showToast('已关闭助眠定时');
      } else if (mode === 'track') {
        setAsmrSleepRemainingSec(null);
        setAsmrSleepStopAfterTrack(true);
        showToast('将在播完当前音轨后自动停止');
      } else {
        const mins = Number(mode);
        setAsmrSleepStopAfterTrack(false);
        setAsmrSleepRemainingSec(mins * 60);
        showToast(`已设置 ${mins} 分钟助眠定时关闭`);
      }
    },
    [showToast]
  );

  // Sleep countdown ticker
  useEffect(() => {
    if (asmrSleepRemainingSec === null || asmrSleepRemainingSec <= 0 || !asmrPlaying) return;
    const timer = window.setInterval(() => {
      setAsmrSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          if (asmrAudioRef.current) asmrAudioRef.current.pause();
          setAsmrPlaying(false);
          showToast('助眠定时结束，已自动暂停播放');
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [asmrSleepRemainingSec, asmrPlaying, showToast]);

  const handleAsmrAudioEnded = useCallback(() => {
    const audio = asmrAudioRef.current;
    const finished = asmrActiveRef.current;
    if (finished) {
      persistAsmrTrackPosition(finished.workId, finished.trackId, 0);
    }
    if (asmrSleepStopAfterTrack) {
      setAsmrSleepStopAfterTrack(false);
      setAsmrPlaying(false);
      showToast('已播完本轨，助眠定时自动停止');
      return;
    }
    if (asmrLoopMode === 'single' && audio) {
      audio.currentTime = 0;
      void audio.play().then(() => setAsmrPlaying(true)).catch(() => setAsmrPlaying(false));
      return;
    }
    if (asmrLoopMode === 'stop_after_track') {
      setAsmrPlaying(false);
      return;
    }
    if (activeAsmrWork && activeAsmrTrackIdx >= 0 && activeAsmrTrackIdx < activeAsmrAudioTracks.length - 1) {
      const next = activeAsmrAudioTracks[activeAsmrTrackIdx + 1];
      if (next) {
        void startPlayAsmrTrack(activeAsmrWork, next, { resetPosition: true });
        return;
      }
    }
    setAsmrPlaying(false);
  }, [
    asmrSleepStopAfterTrack,
    asmrLoopMode,
    activeAsmrWork,
    activeAsmrTrackIdx,
    activeAsmrAudioTracks,
    persistAsmrTrackPosition,
    startPlayAsmrTrack,
    showToast,
  ]);

  const handleSaveAnime = (savedItem: AnimeItem, newSourcesToAdd: SeriesSource[]) => {
    const nextSources = newSourcesToAdd.length > 0 ? [...seriesSources, ...newSourcesToAdd] : seriesSources;
    const exists = animeList.some((x) => x.id === savedItem.id);
    const nextAnime = exists
      ? animeList.map((x) => (x.id === savedItem.id ? savedItem : x))
      : [savedItem, ...animeList];
    commitStore(nextAnime, nextSources, calendarEvents);
    setSelectedId(savedItem.id);
    showToast(exists ? `已更新「${savedItem.title}」` : `已添加「${savedItem.title}」`);
  };

  return (
    <PlayerProvider localOpenMode={localOpenMode} openerCfg={openerCfg} onToast={showToast}>
      <div className="h-screen w-screen overflow-hidden bg-[#f8f8f7] text-zinc-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      {leftSidebarOpen && (
        <div className="hidden lg:flex h-full">
          <Sidebar
            stats={stats}
            activeViewMode={viewMode}
            currentFilter={currentFilter}
            onSelectFilter={(f) => {
              if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
              setCurrentFilter(f);
              setSeriesFilter('all');
            }}
            entryKindFilter={entryKindFilter}
            onSelectEntryKind={(k) => {
              if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
              setEntryKindFilter(k);
            }}
            seriesOnly={seriesOnly}
            onToggleSeriesOnly={() => {
              if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
              setSeriesOnly((v) => !v);
            }}
            voiceActors={voiceActorStats}
            voiceActorFilters={voiceActorFilters}
            voiceActorMatchMode={voiceActorMatchMode}
            onToggleVoiceActor={(va) => {
              if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
              toggleVoiceActorFilter(va);
            }}
            onChangeVoiceActorMatchMode={setVoiceActorMatchMode}
            onClearVoiceActors={() => setVoiceActorFilters([])}
            years={yearStats}
            yearFilters={yearFilters}
            onToggleYear={(y) => {
              if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
              toggleYearFilter(y);
            }}
            onClearYears={() => setYearFilters([])}
            onSelectPureManga={() => setViewMode('manga')}
            onSelectAsmr={() => setViewMode('asmr')}
            onOpenShelf={() => {
              setShelfInitialDetailId(null);
              setShelfOpen(true);
            }}
            onOpenCalendar={() => setCalendarOpen(true)}
            onOpenSourceManager={() =>
              setSourceEditorState({ open: true, seriesScope: null, editSourceId: null })
            }
            onOpenLocalSettings={() => setLocalSettingsOpen(true)}
            onOpenCacheClean={() => setCacheCleanOpen(true)}
            onExport={() => void handleExport()}
            onExportZip={() => void handleExportZip()}
            onImportFile={(file) => void handleImportFile(file)}
            onUndo={handleUndo}
            canUndo={undoStack.length > 0}
            onResetDemo={() => setPendingResetDemo(true)}
            onOpenWipeModal={() => setWipeOpen(true)}
            onRefreshSync={() => {
              setNowFormatted(getNowFormatted());
              setTickVersion((v) => v + 1);
              showToast('已刷新当前时间与播映排期');
            }}
            onCollapseSidebar={() => setLeftSidebarOpen(false)}
            onToast={showToast}
          />
        </div>
      )}

      {/* Mobile Sidebar Drawer */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 lg:hidden flex"
          onClick={() => setMobileSidebarOpen(false)}
        >
          <div onClick={(e) => e.stopPropagation()} className="h-full">
            <Sidebar
              stats={stats}
              activeViewMode={viewMode}
              currentFilter={currentFilter}
              onSelectFilter={(f) => {
                if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
                setCurrentFilter(f);
                setMobileSidebarOpen(false);
              }}
              entryKindFilter={entryKindFilter}
              onSelectEntryKind={(k) => {
                if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
                setEntryKindFilter(k);
                setMobileSidebarOpen(false);
              }}
              seriesOnly={seriesOnly}
              onToggleSeriesOnly={() => {
                if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
                setSeriesOnly((v) => !v);
              }}
              voiceActors={voiceActorStats}
              voiceActorFilters={voiceActorFilters}
              voiceActorMatchMode={voiceActorMatchMode}
              onToggleVoiceActor={(va) => {
                if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
                toggleVoiceActorFilter(va);
              }}
              onChangeVoiceActorMatchMode={setVoiceActorMatchMode}
              onClearVoiceActors={() => setVoiceActorFilters([])}
              years={yearStats}
              yearFilters={yearFilters}
              onToggleYear={(y) => {
                if (viewMode === 'manga' || viewMode === 'asmr') setViewMode('grid');
                toggleYearFilter(y);
              }}
              onClearYears={() => setYearFilters([])}
              onSelectPureManga={() => {
                setViewMode('manga');
                setMobileSidebarOpen(false);
              }}
              onSelectAsmr={() => {
                setViewMode('asmr');
                setMobileSidebarOpen(false);
              }}
              onOpenShelf={() => {
                setMobileSidebarOpen(false);
                setShelfInitialDetailId(null);
                setShelfOpen(true);
              }}
              onOpenCalendar={() => {
                setMobileSidebarOpen(false);
                setCalendarOpen(true);
              }}
              onOpenSourceManager={() => {
                setMobileSidebarOpen(false);
                setSourceEditorState({ open: true, seriesScope: null, editSourceId: null });
              }}
              onOpenLocalSettings={() => {
                setMobileSidebarOpen(false);
                setLocalSettingsOpen(true);
              }}
              onOpenCacheClean={() => {
                setMobileSidebarOpen(false);
                setCacheCleanOpen(true);
              }}
              onExport={() => void handleExport()}
              onExportZip={() => void handleExportZip()}
              onImportFile={(file) => void handleImportFile(file)}
              onUndo={handleUndo}
              canUndo={undoStack.length > 0}
              onResetDemo={() => setPendingResetDemo(true)}
              onOpenWipeModal={() => setWipeOpen(true)}
              onRefreshSync={() => {
                setNowFormatted(getNowFormatted());
                setTickVersion((v) => v + 1);
                showToast('已刷新当前时间与播映排期');
              }}
              onCollapseSidebar={() => setMobileSidebarOpen(false)}
              onToast={showToast}
            />
          </div>
        </div>
      )}

      {/* Center Workspace Column (matching Anyway.Fonts center stage) */}
      <main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-[#f8f8f7]">
        {/* Top Utility & Editorial Header Bar */}
        <header className="bg-white border-b border-zinc-200/90 px-4 sm:px-6 pt-3.5 pb-3 space-y-3 shrink-0">
          {/* Top Bar Row 1: Mobile Menu + Search Input + Today's Update Quick Strip + Clock + Primary Add CTA */}
          <div className="flex items-center gap-3 flex-wrap lg:flex-nowrap">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-50"
              aria-label="打开菜单"
            >
              <Menu className="w-4 h-4" />
            </button>

            {!leftSidebarOpen && (
              <button
                type="button"
                onClick={() => setLeftSidebarOpen(true)}
                className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-lg text-zinc-700 hover:border-indigo-300 hover:bg-indigo-50/60 transition-colors whitespace-nowrap shrink-0"
                title="展开左侧分类栏"
              >
                <PanelLeftOpen className="w-3.5 h-3.5 text-indigo-600" />
                <span>分类栏</span>
              </button>
            )}

            {/* Search Input matching top-left "搜索字体" */}
            <div className="relative flex-1 min-w-[200px] lg:max-w-[290px]">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索番剧、系列、声优、改编原作… (/)"
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-lg focus:outline-none focus:border-zinc-400 focus:bg-white transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-800"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Today Update Quick Preview Bar (mirrors the editorial specimen strip next to search in screenshot) */}
            <div className="hidden xl:flex flex-1 min-w-0 items-center gap-2 px-3 py-1.5 bg-zinc-50/90 border border-zinc-200/80 rounded-lg overflow-hidden">
              <span className="text-[11px] font-medium text-zinc-500 shrink-0 inline-flex items-center gap-1">
                <Sparkles className={`w-3.5 h-3.5 ${todayUpdatingItems.length > 0 ? 'text-rose-500' : 'text-amber-500/70'}`} />
                今日更新
              </span>
              {todayUpdatingItems.length === 0 ? (
                <span className="text-xs text-zinc-400 truncate">今日暂无新播集数，可点选卡片查看囤积进度</span>
              ) : (
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar text-xs">
                  {todayUpdatingItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => {
                        if (viewMode === 'manga' || viewMode === 'asmr') {
                          setViewMode(lastBoardViewRef.current);
                        }
                        setSelectedId(it.id);
                        setInspectorTab('overview');
                        setRightInspectorOpen(true);
                        setMobileInspectorOpen(true);
                      }}
                      className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-zinc-200 hover:border-rose-400 text-zinc-800 transition-colors"
                    >
                      <span className="font-medium truncate max-w-[130px]">{it.title}</span>
                      <span className="font-mono-num text-[11px] text-rose-600">{it.todayUpdateTime}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2 ml-auto shrink-0">
              <span className="hidden sm:inline text-[11px] font-mono-num text-zinc-400">{nowFormatted}</span>
              <button
                type="button"
                onClick={() => setCalendarOpen(true)}
                className="lg:hidden p-2 rounded-lg border border-zinc-200 text-teal-600 hover:bg-teal-50"
                title="追番日历"
              >
                <CalendarIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setFormPreset({ mode: 'create' })}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" /> 新增番剧 / 外传
              </button>
              <button
                type="button"
                onClick={() => void toggleAppFullscreen()}
                className={`p-1.5 rounded-lg border transition-colors shrink-0 ${
                  isAppFullscreen
                    ? 'bg-indigo-50 border-indigo-300 text-indigo-700 hover:bg-indigo-100'
                    : 'bg-white border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:border-zinc-300'
                }`}
                title={isAppFullscreen ? '退出全屏 (F11)' : '程序全屏显示 (F11)'}
                aria-label={isAppFullscreen ? '退出全屏' : '程序全屏显示'}
              >
                {isAppFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              </button>
              {!rightInspectorOpen && viewMode !== 'manga' && viewMode !== 'asmr' && (
                <button
                  type="button"
                  onClick={() => setRightInspectorOpen(true)}
                  className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-lg text-zinc-700 hover:border-sky-300 hover:bg-sky-50/60 transition-colors whitespace-nowrap shrink-0"
                  title="展开右侧详细信息"
                >
                  <PanelRightOpen className="w-3.5 h-3.5 text-sky-600" />
                  <span>详情</span>
                </button>
              )}
            </div>
          </div>

          {/* Top Bar Row 2: View Switcher + Sort/Series Filters + Typography Showcase Scale Controls */}
          <div className="flex items-center justify-between flex-wrap gap-3 text-xs">
            <div className="flex items-center gap-2 flex-wrap">
              {/* View Mode Switcher */}
              <div className="inline-flex items-center bg-zinc-100 p-0.5 rounded-lg border border-zinc-200/70">
                {(
                  [
                    { id: 'grid', label: '卡片网格', icon: LayoutGrid, color: 'text-indigo-600' },
                    { id: 'bookshelf', label: '弧形书架', icon: Library, color: 'text-rose-600' },
                    { id: 'mindmap', label: '思维导图', icon: Network, color: 'text-violet-600' },
                    { id: 'year', label: '年份分区', icon: AlignJustify, color: 'text-amber-600' },
                    { id: 'series', label: '系列聚合树', icon: FolderTree, color: 'text-emerald-600' },
                    { id: 'manga', label: '纯漫画', icon: BookImage, color: 'text-pink-600' },
                    { id: 'asmr', label: 'ASMR', icon: Headphones, color: 'text-violet-600' },
                  ] as const
                ).map((v) => {
                  const IconComp = v.icon;
                  const active = viewMode === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setViewMode(v.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                        active ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-500 hover:text-zinc-900'
                      }`}
                    >
                      <IconComp className={`w-3.5 h-3.5 ${active ? v.color : 'text-zinc-400'}`} />
                      <span>{v.label}</span>
                    </button>
                  );
                })}
              </div>

              {viewMode !== 'manga' && viewMode !== 'asmr' && (
                <>
              {/* Series Dropdown */}
              <select
                value={seriesFilter}
                onChange={(e) => setSeriesFilter(e.target.value)}
                className="px-2.5 py-1 bg-white border border-zinc-200 rounded-lg text-zinc-700 focus:outline-none max-w-[170px]"
              >
                <option value="all">全部系列 ({allSeriesNames.length})</option>
                {allSeriesNames.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              {/* Multi-Select Voice Actor Popover */}
              <div className="relative" ref={vaMenuRef}>
                <button
                  type="button"
                  onClick={() => setVaMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                    voiceActorFilters.length > 0 || vaMenuOpen
                      ? 'border-sky-400 bg-sky-50/70 text-sky-900 font-medium'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                  }`}
                  title="支持多选声优筛选番剧"
                >
                  <Mic className={`w-3.5 h-3.5 ${voiceActorFilters.length > 0 ? 'text-sky-600' : 'text-zinc-400'}`} />
                  <span>
                    {voiceActorFilters.length === 0
                      ? `全部声优 (${voiceActorStats.length})`
                      : voiceActorFilters.length === 1
                      ? `声优: ${voiceActorFilters[0]}`
                      : `声优: 已选 ${voiceActorFilters.length} 人${voiceActorMatchMode === 'and' ? '(同台)' : ''}`}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                </button>

                {vaMenuOpen && (
                  <div className="absolute left-0 top-full mt-2 z-40 w-[290px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2">
                      <span className="font-semibold text-zinc-900">
                        声优多选筛选 {voiceActorFilters.length > 0 && `(${voiceActorFilters.length})`}
                      </span>
                      {voiceActorFilters.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setVoiceActorFilters([])}
                          className="text-[11px] text-rose-600 hover:text-rose-800"
                        >
                          清空已选
                        </button>
                      )}
                    </div>

                    {voiceActorFilters.length >= 2 && (
                      <div className="flex items-center justify-between bg-zinc-50 border border-zinc-200/80 rounded-lg px-2.5 py-1.5">
                        <span className="text-[11px] text-zinc-500">多人匹配逻辑</span>
                        <div className="inline-flex items-center bg-zinc-200/70 rounded-md p-0.5">
                          <button
                            type="button"
                            onClick={() => setVoiceActorMatchMode('or')}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                              voiceActorMatchMode === 'or' ? 'bg-white text-sky-700 shadow-xs' : 'text-zinc-600'
                            }`}
                          >
                            匹配任一
                          </button>
                          <button
                            type="button"
                            onClick={() => setVoiceActorMatchMode('and')}
                            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                              voiceActorMatchMode === 'and' ? 'bg-white text-sky-700 shadow-xs' : 'text-zinc-600'
                            }`}
                          >
                            同时参演
                          </button>
                        </div>
                      </div>
                    )}

                    {voiceActorStats.length > 6 && (
                      <input
                        type="text"
                        value={vaSearchQuery}
                        onChange={(e) => setVaSearchQuery(e.target.value)}
                        placeholder="搜索声优姓名…"
                        className="w-full px-2.5 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-xs focus:outline-none focus:border-sky-400"
                      />
                    )}

                    {voiceActorStats.length === 0 ? (
                      <p className="text-[11px] text-zinc-400 py-3 text-center">
                        暂无声优标签（可在编辑番剧中添加）
                      </p>
                    ) : (
                      <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                        {voiceActorStats
                          .filter(
                            (va) =>
                              !vaSearchQuery.trim() ||
                              va.name.toLowerCase().includes(vaSearchQuery.trim().toLowerCase())
                          )
                          .map((va) => {
                            const checked = voiceActorFilters.includes(va.name);
                            return (
                              <button
                                key={va.name}
                                type="button"
                                onClick={() => toggleVoiceActorFilter(va.name)}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                                  checked
                                    ? 'bg-sky-50 text-sky-900 font-medium'
                                    : 'text-zinc-700 hover:bg-zinc-50'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 min-w-0">
                                  <span
                                    className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                      checked
                                        ? 'bg-sky-600 border-sky-600 text-white'
                                        : 'border-zinc-300 bg-white'
                                    }`}
                                  >
                                    {checked && <Check className="w-3 h-3" />}
                                  </span>
                                  <span className="truncate">{va.name}</span>
                                </span>
                                <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">
                                  {va.count} 部
                                </span>
                              </button>
                            );
                          })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Multi-Select Year Popover */}
              <div className="relative" ref={yearMenuRef}>
                <button
                  type="button"
                  onClick={() => setYearMenuOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                    yearFilters.length > 0 || yearMenuOpen
                      ? 'border-indigo-400 bg-indigo-50/70 text-indigo-900 font-medium'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                  }`}
                  title="支持多选年份筛选番剧"
                >
                  <CalendarDays
                    className={`w-3.5 h-3.5 ${yearFilters.length > 0 ? 'text-indigo-600' : 'text-zinc-400'}`}
                  />
                  <span>
                    {yearFilters.length === 0
                      ? `全部年份 (${yearStats.length})`
                      : yearFilters.length === 1
                      ? `年份: ${yearFilters[0]}`
                      : `年份: 已选 ${yearFilters.length} 个`}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-60" />
                </button>

                {yearMenuOpen && (
                  <div className="absolute left-0 top-full mt-2 z-40 w-[250px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2 border-b border-zinc-100 pb-2">
                      <span className="font-semibold text-zinc-900">
                        年份多选筛选 {yearFilters.length > 0 && `(${yearFilters.length})`}
                      </span>
                      {yearFilters.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setYearFilters([])}
                          className="text-[11px] text-rose-600 hover:text-rose-800"
                        >
                          清空已选
                        </button>
                      )}
                    </div>

                    {yearStats.length === 0 ? (
                      <p className="text-[11px] text-zinc-400 py-3 text-center">暂无年份数据</p>
                    ) : (
                      <div className="max-h-56 overflow-y-auto space-y-1 pr-0.5">
                        {yearStats.map((y) => {
                          const checked = yearFilters.includes(y.year);
                          return (
                            <button
                              key={y.year}
                              type="button"
                              onClick={() => toggleYearFilter(y.year)}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-colors ${
                                checked
                                  ? 'bg-indigo-50 text-indigo-900 font-medium'
                                  : 'text-zinc-700 hover:bg-zinc-50'
                              }`}
                            >
                              <span className="inline-flex items-center gap-2 min-w-0">
                                <span
                                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                    checked
                                      ? 'bg-indigo-600 border-indigo-600 text-white'
                                      : 'border-zinc-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" />}
                                </span>
                                <span className="font-mono-num truncate">{y.year}</span>
                              </span>
                              <span className="font-mono-num text-[11px] text-zinc-400 shrink-0">
                                {y.count} 部
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Sort Dropdown */}
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortMode)}
                className="px-2.5 py-1 bg-white border border-zinc-200 rounded-lg text-zinc-700 focus:outline-none"
              >
                <option value="updatedDesc">最近更新 ↓</option>
                <option value="storyOrderAsc">观看顺序 ↑</option>
                <option value="endDateAsc">预计完结 ↑</option>
                <option value="stockDesc">囤积集数 ↓</option>
              </select>

              {(currentFilter !== 'all' ||
                entryKindFilter !== 'all' ||
                seriesFilter !== 'all' ||
                voiceActorFilters.length > 0 ||
                yearFilters.length > 0 ||
                seriesOnly ||
                searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setCurrentFilter('all');
                    setEntryKindFilter('all');
                    setSeriesFilter('all');
                    setVoiceActorFilters([]);
                    setYearFilters([]);
                    setSeriesOnly(false);
                    setSearchQuery('');
                  }}
                  className="px-2 py-1 text-[11px] text-red-600 hover:bg-red-50 rounded-md"
                >
                  重置筛选 ({displayedItems.length}/{enrichedAll.length})
                </button>
              )}
                </>
              )}
            </div>

            {/* Right Controls: Vertical/Horizontal Showcase + Aa Slider + Custom Card Width/Height */}
            {viewMode === 'grid' && (
              <div className="flex items-center gap-3 text-zinc-600 flex-wrap">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={verticalShowcase}
                    onChange={(e) => setVerticalShowcase(e.target.checked)}
                    className="rounded border-zinc-300"
                  />
                  <span>竖排描述样式</span>
                </label>

                <div className="hidden sm:flex items-center gap-2">
                  <span className="font-editorial text-sm text-zinc-500">Aa</span>
                  <input
                    type="range"
                    min={18}
                    max={48}
                    value={cardScale}
                    onChange={(e) => setCardScale(Number(e.target.value))}
                    className="w-20 accent-zinc-900"
                  />
                  <span className="font-mono-num text-[11px] text-zinc-400 w-8">{cardScale}px</span>
                </div>

                {/* Custom Card Width & Height Popover */}
                <div className="relative" ref={cardSizeMenuRef}>
                  <button
                    type="button"
                    onClick={() => setCardSizeMenuOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                      cardSizeMenuOpen || cardWidth !== DEFAULT_CARD_WIDTH || cardHeight !== DEFAULT_CARD_HEIGHT
                        ? 'bg-indigo-50/70 border-indigo-300 text-indigo-800 font-medium'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-300'
                    }`}
                    title="自定义卡片宽度与高度"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
                    <span>卡片宽高</span>
                    <span className="font-mono-num text-[11px] text-zinc-500">
                      {cardWidth}×{cardHeight}
                    </span>
                  </button>

                  {cardSizeMenuOpen && (
                    <div className="absolute right-0 top-full mt-2 z-40 w-[290px] bg-white border border-zinc-200 rounded-xl shadow-lg p-3.5 space-y-3 text-xs">
                      <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                        <span className="font-semibold text-zinc-900">自定义卡片尺寸</span>
                        {(cardWidth !== DEFAULT_CARD_WIDTH || cardHeight !== DEFAULT_CARD_HEIGHT) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCardWidth(DEFAULT_CARD_WIDTH);
                              setCardHeight(DEFAULT_CARD_HEIGHT);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:text-indigo-800"
                          >
                            <RotateCcw className="w-3 h-3" /> 恢复默认
                          </button>
                        )}
                      </div>

                      {/* Width Slider + Exact Numeric Input */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-zinc-700 font-medium">
                            <MoveHorizontal className="w-3.5 h-3.5 text-sky-600" />
                            宽度
                          </span>
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min={180}
                              max={640}
                              step={10}
                              value={cardWidth}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (Number.isFinite(val)) setCardWidth(val);
                              }}
                              onBlur={() =>
                                setCardWidth((w) => Math.max(180, Math.min(640, Math.round(w || DEFAULT_CARD_WIDTH))))
                              }
                              className="w-16 px-1.5 py-0.5 text-right font-mono-num bg-zinc-50 border border-zinc-200 rounded text-zinc-800 focus:outline-none focus:border-sky-400"
                            />
                            <span className="text-[11px] text-zinc-400">px</span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={180}
                          max={560}
                          step={10}
                          value={Math.min(560, Math.max(180, cardWidth))}
                          onChange={(e) => setCardWidth(Number(e.target.value))}
                          className="w-full accent-sky-600"
                        />
                      </div>

                      {/* Height Slider + Exact Numeric Input */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-zinc-700 font-medium">
                            <MoveVertical className="w-3.5 h-3.5 text-emerald-600" />
                            高度
                          </span>
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min={200}
                              max={640}
                              step={10}
                              value={cardHeight}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                if (Number.isFinite(val)) setCardHeight(val);
                              }}
                              onBlur={() =>
                                setCardHeight((h) => Math.max(200, Math.min(640, Math.round(h || DEFAULT_CARD_HEIGHT))))
                              }
                              className="w-16 px-1.5 py-0.5 text-right font-mono-num bg-zinc-50 border border-zinc-200 rounded text-zinc-800 focus:outline-none focus:border-emerald-400"
                            />
                            <span className="text-[11px] text-zinc-400">px</span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={200}
                          max={560}
                          step={10}
                          value={Math.min(560, Math.max(200, cardHeight))}
                          onChange={(e) => setCardHeight(Number(e.target.value))}
                          className="w-full accent-emerald-600"
                        />
                      </div>

                      {/* Quick Presets */}
                      <div className="pt-1.5 border-t border-zinc-100">
                        <div className="text-[11px] text-zinc-400 mb-1.5">快速比例预设</div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { label: '紧凑', w: 210, h: 230 },
                              { label: '标准', w: 270, h: 310 },
                              { label: '宽幅', w: 360, h: 290 },
                              { label: '竖长', w: 240, h: 400 },
                            ] as const
                          ).map((preset) => {
                            const active = cardWidth === preset.w && cardHeight === preset.h;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => {
                                  setCardWidth(preset.w);
                                  setCardHeight(preset.h);
                                }}
                                className={`px-2 py-1 rounded-md border text-[11px] flex items-center justify-between transition-colors ${
                                  active
                                    ? 'bg-zinc-900 text-white border-zinc-900'
                                    : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                                }`}
                              >
                                <span>{preset.label}</span>
                                <span className={`font-mono-num ${active ? 'text-zinc-300' : 'text-zinc-400'}`}>
                                  {preset.w}×{preset.h}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Scrollable Content Stage */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {viewMode === 'manga' ? (
            <PureMangaView
              items={pureMangaList}
              globalSearchQuery={searchQuery}
              localOpenMode={localOpenMode}
              openerCfg={openerCfg}
              onAddItem={handleAddPureManga}
              onUpdateItem={handleUpdatePureManga}
              onBatchUpdateItems={handleBatchUpdatePureManga}
              onDeleteItem={handleDeletePureManga}
              onToast={showToast}
            />
          ) : viewMode === 'asmr' ? (
            <AsmrView
              items={pureAsmrList}
              globalSearchQuery={searchQuery}
              localOpenMode={localOpenMode}
              openerCfg={openerCfg}
              activeWorkId={asmrActive?.workId}
              activeTrackId={asmrActive?.trackId}
              isPlaying={asmrPlaying}
              externalOpenWorkId={asmrExternalOpenWorkId}
              onClearExternalOpenWorkId={() => setAsmrExternalOpenWorkId(null)}
              onAddItem={handleAddAsmr}
              onUpdateItem={handleUpdateAsmr}
              onBatchUpdateItems={handleBatchUpdateAsmr}
              onDeleteItem={handleDeleteAsmr}
              onPlayTrack={(work, track) => void startPlayAsmrTrack(work, track)}
              onTogglePlay={handleToggleAsmrPlay}
              onToast={showToast}
            />
          ) : displayedItems.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-16 text-zinc-400 space-y-3">
              <p className="text-sm">当前筛选条件下暂无符合的作品</p>
              <button
                type="button"
                onClick={() => setFormPreset({ mode: 'create' })}
                className="px-4 py-2 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800"
              >
                + 新增第一部作品
              </button>
            </div>
          ) : viewMode === 'grid' ? (
            <GridCardView
              items={displayedItems}
              selectedId={selectedItem?.id || ''}
              locatedId={locatedAnimeId}
              locateRequest={locateRequest}
              onSelect={(id) => {
                setSelectedId(id);
                setRightInspectorOpen(true);
                setMobileInspectorOpen(true);
              }}
              onOpenDetail={(id) => {
                setSelectedId(id);
                setRightInspectorOpen(true);
                setMobileInspectorOpen(true);
              }}
              onEdit={(item) => setFormPreset({ mode: 'edit', item })}
              onPlusMain={handlePlusMain}
              onPlusLit={handlePlusLit}
              verticalShowcase={verticalShowcase}
              cardScale={cardScale}
              cardWidth={cardWidth}
              cardHeight={cardHeight}
            />
          ) : viewMode === 'bookshelf' ? (
            <BookshelfView
              items={displayedItems}
              selectedId={selectedItem?.id || ''}
              locatedId={locatedAnimeId}
              onSelect={(id) => setSelectedId(id)}
              onOpenDetail={(id) => {
                setSelectedId(id);
                setRightInspectorOpen(true);
                setMobileInspectorOpen(true);
              }}
              onEdit={(item) => setFormPreset({ mode: 'edit', item })}
              onPlusMain={handlePlusMain}
              onPlusLit={handlePlusLit}
              localOpenMode={localOpenMode}
              openerCfg={openerCfg}
              onToast={showToast}
            />
          ) : viewMode === 'mindmap' ? (
            <SeriesMindMapView
              items={displayedItems}
              seriesSources={seriesSources}
              selectedId={selectedItem?.id || ''}
              locatedId={locatedAnimeId}
              seriesFilter={seriesFilter}
              localOpenMode={localOpenMode}
              openerCfg={openerCfg}
              onSelect={(id) => setSelectedId(id)}
              onOpenDetail={(id) => {
                setSelectedId(id);
                setRightInspectorOpen(true);
                setMobileInspectorOpen(true);
              }}
              onEdit={(item) => setFormPreset({ mode: 'edit', item })}
              onAddSubSpinoff={(item) =>
                setFormPreset({
                  mode: 'create',
                  presetSeriesName: item.seriesName || item.title,
                  presetParentAnimeId: item.id,
                  presetEntryKind: item.entryKind === 'spinoff' ? 'sub_spinoff' : 'spinoff',
                })
              }
              onAddPart={(sName) =>
                setFormPreset({
                  mode: 'create',
                  presetSeriesName: sName,
                  presetEntryKind: 'main',
                })
              }
              onPlusMain={handlePlusMain}
              onPlusLit={handlePlusLit}
              onOpenSeriesSourceModal={(sName) =>
                setSourceEditorState({ open: true, seriesScope: sName, editSourceId: null })
              }
              onJumpSource={handleJumpSource}
              onToast={showToast}
            />
          ) : (
            <TableViews
              viewMode={viewMode}
              items={displayedItems}
              seriesSources={seriesSources}
              sortBy={sortBy}
              selectedId={selectedItem?.id || ''}
              locatedId={locatedAnimeId}
              locateRequest={locateRequest}
              nowFormatted={nowFormatted}
              localOpenMode={localOpenMode}
              openerCfg={openerCfg}
              onSelect={(id, openEpTab) => {
                setSelectedId(id);
                if (openEpTab) {
                  setInspectorTab('episodes');
                }
                setRightInspectorOpen(true);
                setMobileInspectorOpen(true);
              }}
              onEdit={(item) => setFormPreset({ mode: 'edit', item })}
              onDelete={(item) => setPendingDeleteItem(item)}
              onAddSubSpinoff={(item) =>
                setFormPreset({
                  mode: 'create',
                  presetSeriesName: item.seriesName || item.title,
                  presetParentAnimeId: item.id,
                  presetEntryKind: item.entryKind === 'spinoff' ? 'sub_spinoff' : 'spinoff',
                })
              }
              onAddPart={(sName) =>
                setFormPreset({
                  mode: 'create',
                  presetSeriesName: sName,
                  presetEntryKind: 'main',
                })
              }
              onFilterBySeries={(sName) => setSeriesFilter(sName)}
              onPlusMain={handlePlusMain}
              onCatchUpMain={handleCatchUpMain}
              onPlusPart={handlePlusPart}
              onCatchUpPart={handleCatchUpPart}
              onPlusTrackType={handlePlusTrackType}
              onFinishTrackType={handleFinishTrackType}
              onPlusLit={handlePlusLit}
              onFinishLit={handleFinishLit}
              onOpenSeriesSourceModal={(sName) =>
                setSourceEditorState({ open: true, seriesScope: sName, editSourceId: null })
              }
              onToast={showToast}
            />
          )}
        </div>

        {/* Hidden Global ASMR Audio Element (keeps playing across tabs) */}
        <audio
          ref={asmrAudioRef}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const audioEl = e.currentTarget;
            const d = audioEl.duration;
            if (Number.isFinite(d) && d > 0) setAsmrDuration(d);
            const pending = asmrPendingResumeRef.current;
            if (pending && pending.seq === asmrPlaySeqRef.current) {
              const target =
                Number.isFinite(d) && d > 0 && pending.targetSec >= d - 1.5 ? 0 : pending.targetSec;
              audioEl.currentTime = target;
              setAsmrCurrentTime(target);
              asmrPendingResumeRef.current = null;
            }
            setAsmrLoading(false);
          }}
          onTimeUpdate={(e) => {
            const audioEl = e.currentTarget;
            const pending = asmrPendingResumeRef.current;
            if (pending && pending.seq === asmrPlaySeqRef.current) {
              return;
            }
            const cur = audioEl.currentTime || 0;
            setAsmrCurrentTime(cur);
            const active = asmrActiveRef.current;
            const now = Date.now();
            if (active && cur >= 0.5 && now - asmrLastProgressPersistAtRef.current >= 3000) {
              asmrLastProgressPersistAtRef.current = now;
              persistAsmrTrackPosition(active.workId, active.trackId, cur);
            }
          }}
          onWaiting={() => setAsmrLoading(true)}
          onCanPlay={(e) => {
            const audioEl = e.currentTarget;
            const pending = asmrPendingResumeRef.current;
            if (pending && pending.seq === asmrPlaySeqRef.current) {
              const d = audioEl.duration;
              const target =
                Number.isFinite(d) && d > 0 && pending.targetSec >= d - 1.5 ? 0 : pending.targetSec;
              audioEl.currentTime = target;
              setAsmrCurrentTime(target);
              asmrPendingResumeRef.current = null;
            }
            setAsmrLoading(false);
          }}
          onPlay={() => setAsmrPlaying(true)}
          onPause={(e) => {
            setAsmrPlaying(false);
            if (asmrSwappingSrcRef.current) return;
            const pending = asmrPendingResumeRef.current;
            if (pending && pending.seq === asmrPlaySeqRef.current) return;
            const active = asmrActiveRef.current;
            if (active && !e.currentTarget.ended) {
              persistAsmrTrackPosition(active.workId, active.trackId, e.currentTarget.currentTime || 0);
            }
          }}
          onEnded={handleAsmrAudioEnded}
          onError={() => {
            asmrPendingResumeRef.current = null;
            setAsmrLoading(false);
            setAsmrPlaying(false);
          }}
        />

        {/* Persistent Bottom ASMR Mini-Player */}
        {activeAsmrWork && activeAsmrTrack && (
          <AsmrMiniPlayer
            work={activeAsmrWork}
            track={activeAsmrTrack}
            trackIndex={Math.max(0, activeAsmrTrackIdx)}
            totalAudioTracks={activeAsmrAudioTracks.length}
            isPlaying={asmrPlaying}
            isLoading={asmrLoading}
            currentTime={asmrCurrentTime}
            duration={asmrDuration}
            volume={asmrVolume}
            muted={asmrMuted}
            playbackRate={asmrPlaybackRate}
            loopMode={asmrLoopMode}
            sleepRemainingSec={asmrSleepRemainingSec}
            sleepStopAfterTrack={asmrSleepStopAfterTrack}
            cues={asmrCues}
            activeCue={activeAsmrCue}
            subtitleTitle={asmrSubtitleTitle}
            onTogglePlay={handleToggleAsmrPlay}
            onPrevTrack={handlePrevAsmrTrack}
            onNextTrack={handleNextAsmrTrack}
            onSeek={handleSeekAsmr}
            onChangeVolume={handleChangeAsmrVolume}
            onToggleMute={handleToggleAsmrMute}
            onChangeRate={handleChangeAsmrRate}
            onCycleLoopMode={handleCycleAsmrLoopMode}
            onSetSleepTimer={handleSetAsmrSleepTimer}
            onOpenWorkDetail={() => {
              setViewMode('asmr');
              setAsmrExternalOpenWorkId(activeAsmrWork.id);
            }}
            onClosePlayer={handleCloseAsmrPlayer}
          />
        )}
      </main>

      {/* Desktop Right Inspector Column */}
      {rightInspectorOpen && viewMode !== 'manga' && viewMode !== 'asmr' && (
        <div className="hidden lg:flex h-full">
          <InspectorPanel
            item={selectedItem}
            seriesSources={seriesSources}
            activeTab={selectedItem?.isMediaOnly && inspectorTab === 'episodes' ? 'overview' : inspectorTab}
            onTabChange={setInspectorTab}
            localOpenMode={localOpenMode}
            openerCfg={openerCfg}
            onEdit={(item) => setFormPreset({ mode: 'edit', item })}
            onDelete={(item) => setPendingDeleteItem(item)}
            onAddSubSpinoff={(item) =>
              setFormPreset({
                mode: 'create',
                presetSeriesName: item.seriesName || item.title,
                presetParentAnimeId: item.id,
                presetEntryKind: item.entryKind === 'spinoff' ? 'sub_spinoff' : 'spinoff',
              })
            }
            onAddPart={(sName) =>
              setFormPreset({
                mode: 'create',
                presetSeriesName: sName,
                presetEntryKind: 'main',
              })
            }
            onSelectAnime={(id) => setSelectedId(id)}
            onPlusMain={handlePlusMain}
            onCatchUpMain={handleCatchUpMain}
            onPlusPart={handlePlusPart}
            onCatchUpPart={handleCatchUpPart}
            onPlusTrackType={handlePlusTrackType}
            onFinishTrackType={handleFinishTrackType}
            onToggleExtra={handleToggleExtra}
            onPlusLit={handlePlusLit}
            onFinishLit={handleFinishLit}
            onSetWatchedEp={handleSetWatchedEp}
            onUpdateEpisodeInfo={handleUpdateEpisodeInfo}
            onSetExtraWatched={handleSetExtraWatched}
            onUpdateExtraEpisodeDetail={handleUpdateExtraEpisodeDetail}
            onJumpSource={handleJumpSource}
            onLocateInBoard={handleLocateAnimeInBoard}
            selectedVoiceActors={voiceActorFilters}
            onFilterByVoiceActor={(va) => {
              const exists = voiceActorFilters.includes(va);
              toggleVoiceActorFilter(va);
              showToast(exists ? `已取消筛选声优「${va}」` : `已加入声优筛选「${va}」`);
            }}
            onCollapse={() => setRightInspectorOpen(false)}
            onToast={showToast}
          />
        </div>
      )}

      {/* Mobile Inspector Slide-Over */}
      {mobileInspectorOpen && selectedItem && (
        <div
          className="fixed inset-0 z-50 bg-black/40 lg:hidden flex justify-end"
          onClick={() => setMobileInspectorOpen(false)}
        >
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[420px] h-full bg-white">
            <InspectorPanel
              item={selectedItem}
              seriesSources={seriesSources}
              activeTab={selectedItem.isMediaOnly && inspectorTab === 'episodes' ? 'overview' : inspectorTab}
              onTabChange={setInspectorTab}
              localOpenMode={localOpenMode}
              openerCfg={openerCfg}
              onEdit={(item) => setFormPreset({ mode: 'edit', item })}
              onDelete={(item) => setPendingDeleteItem(item)}
              onAddSubSpinoff={(item) =>
                setFormPreset({
                  mode: 'create',
                  presetSeriesName: item.seriesName || item.title,
                  presetParentAnimeId: item.id,
                  presetEntryKind: item.entryKind === 'spinoff' ? 'sub_spinoff' : 'spinoff',
                })
              }
              onAddPart={(sName) =>
                setFormPreset({
                  mode: 'create',
                  presetSeriesName: sName,
                  presetEntryKind: 'main',
                })
              }
              onSelectAnime={(id) => setSelectedId(id)}
              onPlusMain={handlePlusMain}
              onCatchUpMain={handleCatchUpMain}
              onPlusPart={handlePlusPart}
              onCatchUpPart={handleCatchUpPart}
              onPlusTrackType={handlePlusTrackType}
              onFinishTrackType={handleFinishTrackType}
              onToggleExtra={handleToggleExtra}
              onPlusLit={handlePlusLit}
              onFinishLit={handleFinishLit}
              onSetWatchedEp={handleSetWatchedEp}
              onUpdateEpisodeInfo={handleUpdateEpisodeInfo}
              onSetExtraWatched={handleSetExtraWatched}
              onUpdateExtraEpisodeDetail={handleUpdateExtraEpisodeDetail}
              onJumpSource={handleJumpSource}
              onLocateInBoard={handleLocateAnimeInBoard}
              selectedVoiceActors={voiceActorFilters}
              onFilterByVoiceActor={(va) => {
                const exists = voiceActorFilters.includes(va);
                toggleVoiceActorFilter(va);
                setMobileInspectorOpen(false);
                showToast(exists ? `已取消筛选声优「${va}」` : `已加入声优筛选「${va}」`);
              }}
              onCollapse={() => setMobileInspectorOpen(false)}
              onToast={showToast}
            />
          </div>
        </div>
      )}

      {/* Modals */}
      <AnimeFormModal
        open={Boolean(formPreset)}
        onClose={() => setFormPreset(null)}
        preset={formPreset}
        animeList={animeList}
        seriesSources={seriesSources}
        onSave={handleSaveAnime}
        onToast={showToast}
      />

      <SeriesShelfModal
        open={shelfOpen}
        onClose={() => {
          setShelfOpen(false);
          setShelfInitialDetailId(null);
          setShelfInitialPreviewAnimeId(null);
        }}
        seriesSources={seriesSources}
        animeList={animeList}
        initialDetailSourceId={shelfInitialDetailId}
        initialPreviewAnimeId={shelfInitialPreviewAnimeId}
        localOpenMode={localOpenMode}
        openerCfg={openerCfg}
        onPlusSourceKind={handlePlusSourceKind}
        onToggleVolumeRead={handleToggleVolumeRead}
        onAddVolumeNote={handleAddVolumeNote}
        onDeleteVolumeNote={handleDeleteVolumeNote}
        onMoveSource={handleMoveSource}
        onOpenEditor={(seriesScope, editSourceId) =>
          setSourceEditorState({ open: true, seriesScope, editSourceId })
        }
        onFilterBoardBySeries={(sName) => {
          if (viewMode === 'manga' || viewMode === 'asmr') {
            setViewMode(lastBoardViewRef.current);
          }
          setSeriesFilter(sName);
        }}
        onJumpAnimeOnBoard={(animeId) => handleLocateAnimeInBoard(animeId, true)}
        onToast={showToast}
      />

      <SeriesSourceEditorModal
        open={sourceEditorState.open}
        onClose={() => setSourceEditorState({ open: false, seriesScope: null, editSourceId: null })}
        seriesSources={seriesSources}
        seriesScope={sourceEditorState.seriesScope}
        editSourceId={sourceEditorState.editSourceId}
        onSaveSources={(nextSources) => commitStore(animeList, nextSources, calendarEvents)}
        onToast={showToast}
      />

      <CalendarModal
        open={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        animeList={animeList}
        seriesSources={seriesSources}
        calendarEvents={calendarEvents}
        onSaveEvent={(ev) => {
          const exists = calendarEvents.some((x) => x.id === ev.id);
          const next = exists
            ? calendarEvents.map((x) => (x.id === ev.id ? ev : x))
            : [...calendarEvents, ev];
          commitStore(animeList, seriesSources, next);
          showToast(exists ? '已更新日历事件' : '已添加日历事件');
        }}
        onDeleteEvent={(evId) => {
          commitStore(
            animeList,
            seriesSources,
            calendarEvents.filter((x) => x.id !== evId)
          );
          showToast('已删除日历事件');
        }}
        onJumpAnime={(animeId) => handleLocateAnimeInBoard(animeId, true)}
        notifEnabled={notifEnabled}
        onToggleNotif={handleToggleNotif}
        onToast={showToast}
      />

      <LocalOpenSettingsModal
        open={localSettingsOpen}
        onClose={() => setLocalSettingsOpen(false)}
        localOpenMode={localOpenMode}
        onChangeMode={(mode) => {
          setLocalOpenMode(mode);
          localStorage.setItem(LOCAL_OPEN_KEY, mode);
        }}
        openerCfg={openerCfg}
        onChangeOpenerCfg={(cfg) => {
          const next: OpenerConfig = { ...cfg };
          setOpenerCfg(next);
          localStorage.setItem(OPENER_KEY, JSON.stringify(next));
        }}
        onOpenCacheClean={() => setCacheCleanOpen(true)}
        onToast={showToast}
      />

      <CacheCleanModal
        open={cacheCleanOpen}
        onClose={() => setCacheCleanOpen(false)}
        onFlushBeforeRestart={() =>
          flushAndPersistStoreToDisk({
            animeList,
            seriesSources,
            calendarEvents,
            pureMangaList,
            pureAsmrList,
          })
        }
        onToast={showToast}
      />

      <WipeConfirmModal
        open={wipeOpen}
        onClose={() => setWipeOpen(false)}
        animeCount={animeList.length}
        sourceCount={seriesSources.length}
        eventCount={calendarEvents.length}
        asmrCount={pureAsmrList.length}
        onConfirmWipe={async () => {
          handleCloseAsmrPlayer();
          await wipeAllDataStorage();
          setAnimeList([]);
          setSeriesSources([]);
          setCalendarEvents([]);
          setPureMangaList([]);
          setPureAsmrList([]);
          setUndoStack([]);
          setSelectedId('');
          showToast('已彻底清空全部数据');
        }}
      />

      {/* Delete Item Confirmation */}
      <ConfirmDialog
        open={Boolean(pendingDeleteItem)}
        title="删除作品确认"
        message={
          pendingDeleteItem
            ? `确定要删除「${pendingDeleteItem.title}」吗？\n删除后可通过右上角或快捷键 Ctrl+Z 撤销。`
            : ''
        }
        confirmLabel="确认删除"
        danger
        onConfirm={() => {
          if (!pendingDeleteItem) return;
          const nextAnime = animeList.filter((x) => x.id !== pendingDeleteItem.id);
          commitStore(nextAnime, seriesSources, calendarEvents);
          if (selectedId === pendingDeleteItem.id) {
            setSelectedId(nextAnime[0]?.id || '');
          }
          showToast(`已删除「${pendingDeleteItem.title}」`);
          setPendingDeleteItem(null);
        }}
        onCancel={() => setPendingDeleteItem(null)}
      />

      {/* Reset Demo Confirmation */}
      <ConfirmDialog
        open={pendingResetDemo}
        title="恢复示例书库"
        message="恢复示例数据将会用预设示例替换当前列表（支持 Ctrl+Z 撤销）。是否继续？"
        confirmLabel="恢复示例"
        onConfirm={() => {
          const demoAnime = getDefaultAnimeList();
          const demoSources = getDefaultSeriesSources();
          const demoEvents = getDefaultCalendarEvents();
          const demoPureManga = getDefaultPureMangaList();
          const demoPureAsmr = getDefaultPureAsmrList();
          commitStore(demoAnime, demoSources, demoEvents, true, demoPureManga, demoPureAsmr);
          setSelectedId(demoAnime[0]?.id || '');
          setPendingResetDemo(false);
          showToast('已恢复默认示例数据');
        }}
        onCancel={() => setPendingResetDemo(false)}
      />

      {/* Import Merge vs Overwrite Choice Dialog */}
      {importCandidate && (
        <div
          className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setImportCandidate(null)}
        >
          <div
            className="bg-white border border-zinc-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-zinc-200 font-semibold text-sm text-zinc-900">
              导入备份数据
            </div>
            <div className="p-5 text-xs text-zinc-600 space-y-2">
              <p>已读取备份文件，包含：</p>
              <div className="bg-zinc-50 border border-zinc-200 rounded-lg p-3 font-mono-num text-zinc-800 space-y-0.5">
                <div>· 番剧与衍生条目：{importCandidate.animeList.length} 部</div>
                <div>· 系列原作条目：{importCandidate.seriesSources.length} 部</div>
                <div>· 纯漫画板块条目：{importCandidate.pureMangaList.length} 部</div>
                <div>· ASMR 音声库条目：{importCandidate.pureAsmrList.length} 部</div>
                <div>· 日历日程事件：{importCandidate.calendarEvents.length} 条</div>
                {importCandidate.covers && importCandidate.covers.length > 0 && (
                  <div className="text-emerald-700 font-medium">
                    · 本地封面图库：{importCandidate.covers.length} 张
                  </div>
                )}
              </div>
              <p className="text-zinc-500">请选择导入方式：</p>
            </div>
            <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setImportCandidate(null)}
                className="px-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-lg text-zinc-700"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void applyImport('merge')}
                className="px-3.5 py-1.5 text-xs font-medium bg-white border border-zinc-900 text-zinc-900 rounded-lg hover:bg-zinc-100"
              >
                合并保留现有
              </button>
              <button
                type="button"
                onClick={() => void applyImport('overwrite')}
                className="px-3.5 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800"
              >
                全部覆盖导入
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[70] bg-zinc-900 text-white text-xs px-4 py-2 rounded-lg shadow-lg border border-zinc-700">
          {toastMsg}
        </div>
      )}
      </div>
    </PlayerProvider>
  );
}
