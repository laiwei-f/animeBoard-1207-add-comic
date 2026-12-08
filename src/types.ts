export type EntryKind = 'main' | 'spinoff' | 'sub_spinoff' | 'movie';
export type MediaFormat = 'anime' | 'novel_only' | 'manga_only' | 'novel_manga';
export type SpinoffRelationType = 'parallel' | 'sequel_to_spinoff' | 'prequel' | 'interquel' | 'standalone';
export type VolKind = '正卷' | '前传' | '后传' | '外传' | 'SP';
export type SourceType = '轻小说' | '小说' | '漫画' | '游戏' | '真人影视剧';

export interface LinkItem {
  label: string;
  url: string;
}

export interface VolumeItem {
  kind: VolKind;
  name: string;
  intro: string;
  date: string;
  links: LinkItem[];
  url?: string;
  read: boolean;
  notes: string[];
}

export interface SeriesSource {
  id: string;
  seriesName: string;
  type: SourceType | string;
  title: string;
  status: string;
  unit: string;
  watched: number;
  total: number;
  watchedByKind?: Record<string, number>;
  totalByKind?: Record<string, number>;
  url?: string;
  links?: LinkItem[];
  note?: string;
  volumes?: Array<VolumeItem | string>;
}

export interface AdaptationItem {
  sourceId: string;
  sourceType: string;
  sourceTitle: string;
  unit?: string;
  rangeText: string;
  isDiscontinuous: boolean;
  note: string;
  partIdx?: number;
  adaptedVolumes?: number[];
}

export interface ExtraEpisodeDetail {
  title: string;
  intro: string;
  links: LinkItem[];
  notes: string[];
}

export interface ExtraEpisode {
  type: string;
  epNo: string;
  title: string;
  airDate: string;
  count: number;
  airedCount?: number | string;
  watched: number;
  episodeDetails?: Record<number, ExtraEpisodeDetail>;
}

export interface NormalizedExtraEpisode {
  idx: number;
  type: string;
  epNo: string;
  title: string;
  airDate: string;
  count: number;
  airedCount: number;
  watched: number;
  isToday: boolean;
  episodeDetails?: Record<number, ExtraEpisodeDetail>;
}

export interface SeasonPart {
  fromEp: number;
  epCount: number;
  watchedCount: number;
  label: string;
  startDate: string;
  airTime: string;
  cycle: number;
  links: LinkItem[];
  unknownEpCount?: boolean;
}

export interface SpecialUpdate {
  kind: 'regular_multi' | 'off_schedule' | string;
  fromEp: number;
  epCount: number;
  customDate: string;
  customTime: string;
  reason: string;
}

export interface HiatusItem {
  beforeEp: number;
  mode: 'days' | 'date' | string;
  delayDays: number;
  resumeDate: string;
  newTime: string;
  reason: string;
}

export interface EpisodeInfo {
  epNo: number;
  title: string;
  intro: string;
  links: LinkItem[];
  notes: string[];
}

export interface AnimeItem {
  id: string;
  seriesName: string;
  entryKind: EntryKind | string;
  mediaFormat: MediaFormat | string;
  parentAnimeId: string;
  storyOrder: number | null;
  seriesOrder?: number | null;
  seriesPartLabel: string;
  storyTimelineDesc: string;
  spinoffRelationType: SpinoffRelationType | string;
  spinoffAnchorNote: string;
  adaptations: AdaptationItem[];
  sourceWorks?: Array<{
    sourceId?: string;
    type?: string;
    title?: string;
    unit?: string;
    watched?: number;
    total?: number;
    status?: string;
    url?: string;
  }>;
  title: string;
  status: string;
  fatteningSubStatus?: string;
  isCompleted: boolean;
  completedYear?: string;
  completedMonth?: string;
  startDate: string;
  regularAirTime: string;
  origAirTime?: string;
  premiereDelay: number;
  premiereAirTime: string;
  airTime?: string;
  cycle: number;
  startEp: number;
  totalEp: number;
  firstSegWatchedEp?: number;
  watchedEp: number;
  targetEp: number;
  extraEpisodes: ExtraEpisode[];
  seasonParts?: SeasonPart[];
  specialUpdates: SpecialUpdate[];
  hiatuses: HiatusItem[];
  links: LinkItem[];
  link?: string;
  notes: string[];
  note?: string;
  voiceActors?: string[];
  episodes?: EpisodeInfo[];
  litSerialStatus?: string;
  litUnit?: string;
  litWatchedCount?: number;
  litTotalCount?: number;
  litPublishYear?: string;
  litVolumes?: Array<VolumeItem | string>;
  litMangaSerialStatus?: string;
  litMangaUnit?: string;
  litMangaWatchedCount?: number;
  litMangaTotalCount?: number;
  litMangaVolumes?: Array<VolumeItem | string>;
  updatedAt: number;
}

export interface ProgressTrack {
  key: string;
  litKey?: 'primary' | 'manga';
  label: string;
  isMain: boolean;
  isLitOnly?: boolean;
  isManga?: boolean;
  isPartSegment?: boolean;
  partIdx?: number;
  startEp?: number;
  unit?: string;
  serial?: string;
  volumes?: Array<VolumeItem | string>;
  total: number;
  aired: number;
  watched: number;
  stock: number;
}

export interface EpScheduleEntry {
  epNo: number;
  dateTime: Date;
}

export interface PendingSeasonPart {
  label: string;
  startDate: string;
  airTime: string;
  links: LinkItem[];
}

export interface EnrichedAnime extends AnimeItem {
  seriesName: string;
  entryKind: EntryKind;
  mediaFormat: MediaFormat;
  isMediaOnly: boolean;
  isManualCompleted: boolean;
  groupYear: string;
  startDisplayMain?: string;
  startDisplaySub?: string;
  actualStartStr: string;
  actualStartWeekday?: string;
  origStartWeekday?: string;
  effectivePremiereTime?: string;
  finalRegularTime?: string;
  endDateStr: string;
  endWeekday?: string;
  endDateTime: Date;
  endEpNo: number;
  airedEp: number;
  tvStockEp: number;
  stockEp: number;
  bingeForecastText: string;
  extraEpisodes: NormalizedExtraEpisode[];
  extraTotalCount: number;
  extraAiredCount: number;
  extraWatchedCount: number;
  extraStockCount: number;
  progressTracks: ProgressTrack[];
  isNotStartedYet: boolean;
  isCompletedBroadcast: boolean;
  isReadyToBinge: boolean;
  isLitDone?: boolean;
  litUnit?: string;
  litTotal?: number;
  litWatched?: number;
  litStock?: number;
  litSerialStatus?: string;
  isUpdatingToday: boolean;
  todayUpdateLabel: string;
  todayUpdateTime: string;
  todayUpdateAiredNow: boolean;
  countdownText: string;
  countdownClass: string;
  totalHiatusDays: number;
  seasonParts?: SeasonPart[];
  partStartEpNos?: Set<number>;
  pendingSeasonParts?: PendingSeasonPart[];
  resolvedLinks: LinkItem[];
  displayNotes: string[];
  voiceActors: string[];
  searchHaystack?: string;
  epSchedule: EpScheduleEntry[];
  lineageChain?: EnrichedAnime[];
  treeIndentDepth?: number;
  watchGuideNo?: number;
  rootGroupIdx?: number;
  isRootHead?: boolean;
  partNo?: number;
}

export interface CalendarEvent {
  id: string;
  date: string;
  time: string;
  title: string;
  note: string;
  kind: string;
}

export interface CalendarRenderItem {
  type: 'auto' | 'manual';
  kind: string;
  title: string;
  time: string;
  label: string;
  colorKey: string;
  animeId?: string;
  eventId?: string;
}

export interface OpenerConfig {
  novel: 'open' | 'openas' | 'custom';
  comic: 'open' | 'archive' | 'openas' | 'custom';
  archiveExe: string;
  novelExe: string;
  comicExe: string;
}

export type PureMangaStatus = '想看' | '追更中' | '养肥中' | '已看完' | '搁置';

export interface PureMangaItem {
  id: string;
  url: string;
  links?: LinkItem[];
  title: string;
  author?: string;
  coverUrl: string;
  localCoverId?: string;
  coverAspectRatio?: number;
  siteName?: string;
  description?: string;
  status: PureMangaStatus;
  unit: string;
  watched: number;
  total: number;
  tags: string[];
  note: string;
  favorite?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type PureAsmrStatus = '想听' | '收听中' | '已听完' | '收藏' | '搁置';
export type AsmrTrackKind = 'audio' | 'subtitle' | 'archive' | 'other';

export interface AsmrTrackItem {
  id: string;
  title: string;
  folder?: string;
  kind: AsmrTrackKind;
  streamUrl: string;
  downloadUrl: string;
  localPath?: string;
  downloadedBytes?: number;
  totalBytes?: number;
  durationSec?: number;
  lastPositionSec?: number;
  mime?: string;
  subtitleText?: string;
}

export interface PureAsmrItem {
  id: string;
  url: string;
  rjCode?: string;
  links?: LinkItem[];
  title: string;
  circle?: string;
  voiceActors?: string[];
  coverUrl: string;
  localCoverId?: string;
  siteName?: string;
  description?: string;
  status: PureAsmrStatus;
  watchedTrackIdx?: number;
  lastPositionSec?: number;
  localFolder?: string;
  tracks: AsmrTrackItem[];
  tags: string[];
  note: string;
  favorite?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface TrackerStore {
  animeList: AnimeItem[];
  seriesSources: SeriesSource[];
  calendarEvents: CalendarEvent[];
  pureMangaList?: PureMangaItem[];
  pureAsmrList?: PureAsmrItem[];
  savedAt?: number;
}

export type ViewMode = 'grid' | 'year' | 'series' | 'bookshelf' | 'mindmap' | 'manga' | 'asmr';
export type SortMode = 'updatedDesc' | 'storyOrderAsc' | 'endDateAsc' | 'stockDesc';
export type FilterStatus = 'all' | '养肥中' | '追更中' | '可开宰' | '已看完' | '搁置' | 'today' | 'spinoff' | 'sub_spinoff' | 'movie' | 'media_only';
export type EntryKindFilter = 'all' | 'main' | 'all_spinoff' | 'spinoff' | 'sub_spinoff' | 'movie' | 'media_only';
