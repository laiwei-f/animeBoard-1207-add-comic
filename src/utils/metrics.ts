import type {
  AdaptationItem,
  AnimeItem,
  CalendarEvent,
  CalendarRenderItem,
  EnrichedAnime,
  EntryKind,
  EpScheduleEntry,
  EpisodeInfo,
  ExtraEpisodeDetail,
  LinkItem,
  MediaFormat,
  NormalizedExtraEpisode,
  ProgressTrack,
  SeriesSource,
  SortMode,
} from '../types';
import {
  WEEKDAYS,
  addDays,
  applyTimeToDate,
  formatDate,
  formatEpRangeLabel,
  formatHM,
  parseLocalDateTime,
} from './date';
import { normalizeLinkList } from './links';

export const SPINOFF_RELATION_LABELS: Record<string, string> = {
  parallel: '并行时间线（与母作同步）',
  sequel_to_spinoff: '接续母作外传剧情',
  prequel: '前传故事（早于母作主线）',
  interquel: '幕间补完（穿插母作之间）',
  standalone: '独立支线（不直接推进主线）',
};

export const ENTRY_KINDS: EntryKind[] = ['main', 'spinoff', 'sub_spinoff', 'movie'];

export function normEntryKind(k?: string): EntryKind {
  return ENTRY_KINDS.includes(k as EntryKind) ? (k as EntryKind) : 'main';
}

export function isMediaOnlyFormat(fmt?: string): fmt is 'novel_only' | 'manga_only' | 'novel_manga' {
  return fmt === 'novel_only' || fmt === 'manga_only' || fmt === 'novel_manga';
}

export function mediaFormatLabel(fmt?: string): string {
  if (fmt === 'novel_only') return '纯小说';
  if (fmt === 'manga_only') return '纯漫画';
  if (fmt === 'novel_manga') return '小说+漫画';
  return '动画';
}

export function entryKindLabel(kind?: string): string {
  if (kind === 'sub_spinoff') return '外传的外传';
  if (kind === 'spinoff') return '一级外传';
  if (kind === 'movie') return '剧场版';
  return '正传';
}

export function normalizeLinks(item: Partial<AnimeItem>): LinkItem[] {
  if (Array.isArray(item.links)) {
    return item.links
      .map((l) => ({ label: (l.label || '').trim(), url: (l.url || '').trim() }))
      .filter((l) => l.url);
  }
  if (item.link && String(item.link).trim()) {
    return [{ label: '', url: String(item.link).trim() }];
  }
  return [];
}

export function normalizeNotes(item: Partial<AnimeItem>): string[] {
  if (Array.isArray(item.notes)) return item.notes.map((n) => String(n).trim()).filter(Boolean);
  if (item.note && String(item.note).trim()) return [String(item.note).trim()];
  return [];
}

export function normalizeVoiceActors(item: Partial<AnimeItem>): string[] {
  if (!Array.isArray(item.voiceActors)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  item.voiceActors.forEach((va) => {
    const clean = String(va || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  });
  return out;
}

export function normalizeEpisodes(eps?: EpisodeInfo[]): EpisodeInfo[] {
  if (!Array.isArray(eps)) return [];
  return eps
    .map((e) => ({
      epNo: Math.max(1, Number(e?.epNo) || 0),
      title: String(e?.title || '').trim(),
      intro: String(e?.intro || '').trim(),
      links: normalizeLinkList(e),
      notes: Array.isArray(e?.notes) ? e.notes.map((n) => String(n || '').trim()).filter(Boolean) : [],
    }))
    .filter((e) => e.epNo > 0);
}

export function getEpisodeInfo(item: Partial<AnimeItem> | null | undefined, epNo: number): EpisodeInfo | null {
  const eps = normalizeEpisodes(item?.episodes);
  return eps.find((e) => e.epNo === epNo) || null;
}

export function getExtraEpisodeSubLabel(
  ex: Pick<NormalizedExtraEpisode, 'type' | 'epNo' | 'count'>,
  subIdx: number
): string {
  if (ex.count <= 1) return ex.epNo || ex.type || 'SP';
  const m = (ex.epNo || '').trim().match(/^(.*?)(\d+)\s*[~\-–到至]\s*\d+$/);
  if (m) {
    const prefix = m[1];
    const startNum = parseInt(m[2], 10);
    if (!Number.isNaN(startNum)) {
      return `${prefix}${startNum + subIdx}`;
    }
  }
  return `${ex.type || ex.epNo || 'SP'} ${subIdx + 1}`;
}

export function getExtraEpisodeDetail(
  ex: Pick<NormalizedExtraEpisode, 'title' | 'episodeDetails' | 'count'>,
  subIdx: number
): ExtraEpisodeDetail {
  const raw = ex.episodeDetails?.[subIdx];
  if (raw) {
    return {
      title: String(raw.title ?? (ex.count === 1 && subIdx === 0 ? ex.title : '') ?? ''),
      intro: String(raw.intro ?? ''),
      links: normalizeLinkList(raw),
      notes: Array.isArray(raw.notes) ? raw.notes.map((n) => String(n || '').trim()).filter(Boolean) : [],
    };
  }
  return {
    title: ex.count === 1 && subIdx === 0 ? String(ex.title ?? '') : '',
    intro: '',
    links: [],
    notes: [],
  };
}

export function hasAnyEpisodeInfo(item: Partial<AnimeItem> | null | undefined): boolean {
  if (normalizeEpisodes(item?.episodes).length > 0) return true;
  if (Array.isArray(item?.extraEpisodes)) {
    return item.extraEpisodes.some((ex) => {
      if (!ex?.episodeDetails) return false;
      return Object.values(ex.episodeDetails).some(
        (d) =>
          Boolean(d?.title?.trim()) ||
          Boolean(d?.intro?.trim()) ||
          (Array.isArray(d?.links) && d.links.length > 0) ||
          (Array.isArray(d?.notes) && d.notes.length > 0)
      );
    });
  }
  return false;
}

export function normalizeAdaptations(item: Partial<AnimeItem>, sourceMap: Map<string, SeriesSource>): AdaptationItem[] {
  const list: AdaptationItem[] = Array.isArray(item.adaptations) ? [...item.adaptations] : [];
  if (list.length === 0 && Array.isArray(item.sourceWorks)) {
    item.sourceWorks.forEach((sw) => {
      list.push({
        sourceId: sw.sourceId || '',
        sourceType: sw.type || '漫画',
        sourceTitle: sw.title || '',
        unit: sw.unit || (sw.type === '轻小说' || sw.type === '小说' ? '卷' : '话'),
        rangeText: (sw.watched || 0) > 0 ? `已读至${sw.watched}${sw.unit || '话'}` : '',
        isDiscontinuous: false,
        note: '',
      });
    });
  }
  return list
    .map((ad) => {
      const matchedSrc = ad.sourceId ? sourceMap.get(ad.sourceId) : undefined;
      const rangeText = (ad.rangeText || '').trim();
      return {
        sourceId: ad.sourceId || '',
        sourceType: matchedSrc ? matchedSrc.type : ad.sourceType || '漫画',
        sourceTitle: matchedSrc ? matchedSrc.title : ad.sourceTitle || '系列原作',
        unit: matchedSrc ? matchedSrc.unit : ad.unit || '卷',
        rangeText,
        isDiscontinuous: Boolean(ad.isDiscontinuous) || /[,，、;；]/.test(rangeText),
        note: (ad.note || '').trim(),
        partIdx: Math.max(0, Number(ad.partIdx) || 0),
        adaptedVolumes: Array.isArray(ad.adaptedVolumes)
          ? ad.adaptedVolumes.map(Number).filter((n) => !Number.isNaN(n))
          : [],
      };
    })
    .filter((ad) => ad.sourceTitle || ad.rangeText);
}

export function normalizeExtraEpisodes(item: Partial<AnimeItem>, now: Date): NormalizedExtraEpisode[] {
  if (!Array.isArray(item.extraEpisodes)) return [];
  const todayStr = formatDate(now);
  return item.extraEpisodes
    .map((ex, idx) => {
      const type = (ex.type || 'OVA').trim().toUpperCase();
      const epNo = (ex.epNo || `${type} ${idx + 1}`).trim();
      const title = (ex.title || '').trim();
      const airDate = (ex.airDate || '').trim();
      const count = Math.max(1, Number(ex.count) || 1);
      const watched = Math.min(count, Math.max(0, Number(ex.watched) || 0));
      let airedCount: number;
      if (ex.airedCount !== undefined && ex.airedCount !== null && String(ex.airedCount).trim() !== '') {
        airedCount = Math.min(count, Math.max(0, Number(ex.airedCount) || 0));
      } else if (airDate) {
        airedCount = now >= parseLocalDateTime(airDate, '00:00') ? count : 0;
      } else {
        airedCount = count;
      }
      let episodeDetails: Record<number, ExtraEpisodeDetail> | undefined;
      if (ex.episodeDetails && typeof ex.episodeDetails === 'object') {
        const clean: Record<number, ExtraEpisodeDetail> = {};
        Object.entries(ex.episodeDetails).forEach(([k, val]) => {
          const idxNum = Number(k);
          if (Number.isInteger(idxNum) && idxNum >= 0 && val && typeof val === 'object') {
            clean[idxNum] = {
              title: String(val.title ?? ''),
              intro: String(val.intro ?? ''),
              links: normalizeLinkList(val),
              notes: Array.isArray(val.notes) ? val.notes.map((n) => String(n || '').trim()).filter(Boolean) : [],
            };
          }
        });
        if (Object.keys(clean).length > 0) episodeDetails = clean;
      }
      return {
        idx,
        type,
        epNo,
        title,
        airDate,
        count,
        airedCount,
        watched,
        isToday: airDate === todayStr,
        episodeDetails,
      };
    })
    .filter((x) => x.count >= 1);
}

export function buildLitTracks(item: Partial<AnimeItem>, fmt: MediaFormat | string): ProgressTrack[] {
  const mk = (
    litKey: 'primary' | 'manga',
    label: string,
    unit: string,
    watched: number | undefined,
    total: number | undefined,
    serial: string | undefined,
    isManga: boolean,
    volumes?: AnimeItem['litVolumes']
  ): ProgressTrack => {
    const t = Math.max(1, Number(total) || 1);
    const w = Math.min(t, Math.max(0, Number(watched) || 0));
    return {
      key: `LIT_${litKey}`,
      litKey,
      label,
      isMain: false,
      isLitOnly: true,
      isManga,
      unit,
      total: t,
      aired: t,
      watched: w,
      stock: Math.max(0, t - w),
      serial: serial || '连载中',
      volumes: Array.isArray(volumes) ? volumes : [],
    };
  };
  if (fmt === 'novel_manga') {
    return [
      mk('primary', '轻小说', item.litUnit || '卷', item.litWatchedCount, item.litTotalCount, item.litSerialStatus, false, item.litVolumes),
      mk('manga', '漫画', item.litMangaUnit || '话', item.litMangaWatchedCount, item.litMangaTotalCount, item.litMangaSerialStatus, true, item.litMangaVolumes),
    ];
  }
  const isM = fmt === 'manga_only';
  return [
    mk('primary', isM ? '漫画' : '轻小说', item.litUnit || (isM ? '话' : '卷'), item.litWatchedCount, item.litTotalCount, item.litSerialStatus, isM, item.litVolumes),
  ];
}

export function buildProgressTracks(
  startEp: number,
  totalEp: number,
  airedEp: number,
  watchedEp: number,
  extraEpisodes: NormalizedExtraEpisode[],
  seasonParts?: AnimeItem['seasonParts'],
  firstSegWatchedEp?: number
): ProgressTrack[] {
  let tracks: ProgressTrack[];
  if (Array.isArray(seasonParts) && seasonParts.length > 0) {
    const bounds = [{ fromEp: startEp, toEp: seasonParts[0].fromEp - 1, label: '首段', partIdx: 0 }];
    seasonParts.forEach((p, i) => {
      const toEp = i + 1 < seasonParts.length ? seasonParts[i + 1].fromEp - 1 : startEp + totalEp - 1;
      bounds.push({ fromEp: p.fromEp, toEp, label: p.label || `第${i + 2}段`, partIdx: i + 1 });
    });
    tracks = bounds.map((b) => {
      const segTotal = Math.max(0, b.toEp - b.fromEp + 1);
      const segAired = Math.max(0, Math.min(startEp + airedEp - 1, b.toEp) - b.fromEp + 1);
      const segWatched =
        b.partIdx === 0
          ? Math.min(segTotal, Math.max(0, Number(firstSegWatchedEp) || 0))
          : Math.min(segTotal, Math.max(0, Number(seasonParts[b.partIdx - 1].watchedCount) || 0));
      return {
        key: b.partIdx === 0 ? 'MAIN' : `MAIN_P${b.partIdx}`,
        label: b.partIdx === 0 ? '正篇' : `正篇·${b.label}`,
        isMain: true,
        isPartSegment: b.partIdx > 0,
        partIdx: b.partIdx,
        startEp: b.fromEp,
        total: segTotal,
        aired: segAired,
        watched: segWatched,
        stock: Math.max(0, segAired - segWatched),
      };
    });
  } else {
    tracks = [
      {
        key: 'MAIN',
        label: '正篇',
        isMain: true,
        startEp,
        total: totalEp,
        aired: airedEp,
        watched: watchedEp,
        stock: Math.max(0, airedEp - watchedEp),
      },
    ];
  }

  const typeOrder = ['SP', 'OVA', 'OAD', '特别篇'];
  const groupMap = new Map<string, ProgressTrack>();
  extraEpisodes.forEach((ex) => {
    const tKey = ex.type || 'OVA';
    if (!groupMap.has(tKey)) {
      groupMap.set(tKey, { key: tKey, label: tKey, isMain: false, total: 0, aired: 0, watched: 0, stock: 0 });
    }
    const g = groupMap.get(tKey)!;
    g.total += ex.count;
    g.aired += ex.airedCount;
    g.watched += ex.watched;
    g.stock = Math.max(0, g.aired - g.watched);
  });

  Array.from(groupMap.keys())
    .sort((a, b) => {
      const ia = typeOrder.indexOf(a);
      const ib = typeOrder.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    })
    .forEach((k) => tracks.push(groupMap.get(k)!));

  return tracks;
}

export function computeAnimeMetrics(item: AnimeItem, sourceMap: Map<string, SeriesSource>): EnrichedAnime {
  const now = new Date();
  const todayStr = formatDate(now);
  const seriesName = (item.seriesName || '').trim();
  const entryKind = normEntryKind(item.entryKind);
  const mediaFormat: MediaFormat = isMediaOnlyFormat(item.mediaFormat) ? item.mediaFormat : 'anime';
  const parentAnimeId = (item.parentAnimeId || '').trim();
  const rawStoryOrder =
    item.storyOrder !== undefined && item.storyOrder !== null && String(item.storyOrder).trim() !== ''
      ? Number(item.storyOrder)
      : item.seriesOrder !== undefined && item.seriesOrder !== null && String(item.seriesOrder).trim() !== ''
      ? Number(item.seriesOrder)
      : null;
  const storyOrderNum = rawStoryOrder !== null && !Number.isNaN(rawStoryOrder) ? rawStoryOrder : null;
  const seriesPartLabel = (item.seriesPartLabel || '').trim();
  const storyTimelineDesc = (item.storyTimelineDesc || '').trim();
  const spinoffRelationType = item.spinoffRelationType || 'parallel';
  const spinoffAnchorNote = (item.spinoffAnchorNote || '').trim();
  const adaptations = normalizeAdaptations(item, sourceMap);
  const resolvedLinks = normalizeLinks(item);
  const displayNotes = normalizeNotes(item);
  const voiceActors = normalizeVoiceActors(item);
  const searchHaystack = [
    item.title,
    seriesName,
    seriesPartLabel,
    storyTimelineDesc,
    spinoffAnchorNote,
    ...voiceActors,
    ...displayNotes,
    ...adaptations.map((a) => `${a.sourceTitle} ${a.rangeText}`),
  ]
    .join(' ')
    .toLowerCase();

  if (isMediaOnlyFormat(mediaFormat)) {
    const litTracks = buildLitTracks(item, mediaFormat);
    const litUnit = litTracks.length === 1 ? litTracks[0].unit || '卷' : '卷/话';
    const litTotal = litTracks.reduce((s, t) => s + t.total, 0);
    const litWatched = litTracks.reduce((s, t) => s + t.watched, 0);
    const litStock = litTracks.reduce((s, t) => s + t.stock, 0);
    const allSerialDone = litTracks.every((t) => t.serial === '已完结');
    const litSerialStatus = allSerialDone ? '已完结' : litTracks.some((t) => t.serial === '连载中') ? '连载中' : '休刊中';
    const litYear = (item.litPublishYear || '').toString().trim();
    const groupYear = litYear ? `${litYear}年` : '未指定年份';
    const isLitDone = item.status === '已看完' || litTracks.every((t) => t.serial === '已完结' && t.watched >= t.total);
    const isReadyToBinge = !isLitDone && litTracks.some((t) => t.stock > 0 && (t.serial === '已完结' || t.stock >= 3));
    const countdownText = litTracks
      .map((t) => `${t.label} ${t.serial} (${t.serial === '已完结' ? '共' : '已出'}${t.total}${t.unit})`)
      .join(' / ');

    return {
      ...item,
      seriesName,
      entryKind,
      mediaFormat,
      parentAnimeId,
      storyOrder: storyOrderNum,
      seriesPartLabel,
      storyTimelineDesc,
      spinoffRelationType,
      spinoffAnchorNote,
      adaptations,
      isMediaOnly: true,
      litUnit,
      litTotal,
      litWatched,
      litStock,
      litSerialStatus,
      litPublishYear: litYear,
      isLitDone,
      isManualCompleted: true,
      groupYear,
      startDisplayMain: litYear ? `${litYear}年` : `${mediaFormatLabel(mediaFormat)}作品`,
      startDisplaySub: litTracks.length > 1 ? '小说+漫画并行' : `原作${litSerialStatus}`,
      actualStartStr: litYear || '纯原作',
      endDateStr: litSerialStatus,
      endDateTime: new Date(0),
      cycle: 0,
      startEp: 1,
      endEpNo: litTotal,
      totalEp: litTotal,
      watchedEp: litWatched,
      targetEp: litTotal,
      airedEp: litTotal,
      tvStockEp: litStock,
      stockEp: litStock,
      bingeForecastText: '',
      extraEpisodes: [],
      extraTotalCount: 0,
      extraAiredCount: 0,
      extraWatchedCount: 0,
      extraStockCount: 0,
      progressTracks: litTracks,
      isNotStartedYet: false,
      isCompletedBroadcast: allSerialDone,
      isReadyToBinge,
      isUpdatingToday: false,
      todayUpdateLabel: '',
      todayUpdateTime: '',
      todayUpdateAiredNow: false,
      countdownText,
      countdownClass: allSerialDone ? 'cd-done' : 'cd-ongoing',
      specialUpdates: [],
      hiatuses: [],
      totalHiatusDays: 0,
      resolvedLinks,
      displayNotes,
      voiceActors,
      searchHaystack,
      epSchedule: [],
    };
  }

  const startEp = Math.max(1, Number(item.startEp) || 1);
  const totalEp = Math.max(1, Number(item.totalEp) || 12);
  const endEpNo = startEp + totalEp - 1;
  const watchedEp = Math.min(totalEp, Math.max(0, Number(item.watchedEp) || 0));
  const targetEp = Math.max(1, Number(item.targetEp) || totalEp);
  const isManualCompleted = Boolean(item.isCompleted);

  const extraEpisodes = normalizeExtraEpisodes(item, now);
  const extraTotalCount = extraEpisodes.reduce((acc, x) => acc + x.count, 0);
  const extraAiredCount = extraEpisodes.reduce((acc, x) => acc + x.airedCount, 0);
  const extraWatchedCount = extraEpisodes.reduce((acc, x) => acc + x.watched, 0);
  const extraStockCount = Math.max(0, extraAiredCount - extraWatchedCount);
  const todayExtraItems = extraEpisodes.filter((x) => x.isToday);

  if (isManualCompleted) {
    const airedEp = totalEp;
    const tvStockEp = Math.max(0, airedEp - watchedEp);
    const totalStockEp = tvStockEp + extraStockCount;
    const progressTracks = buildProgressTracks(startEp, totalEp, airedEp, watchedEp, extraEpisodes);
    const isReadyToBinge = item.status !== '已看完' && (watchedEp < totalEp || extraWatchedCount < extraTotalCount);
    const cYear = (item.completedYear || '').toString().trim();
    const cMonth = (item.completedMonth || '').toString().trim();
    let groupYear = '未指定年份';
    let startDisplayMain = '已完结入库';
    let startDisplaySub = '';
    if (cYear) {
      groupYear = `${cYear}年`;
      startDisplayMain = cMonth ? `${cYear}-${cMonth}` : `${cYear}年`;
      startDisplaySub = cMonth ? `${Number(cMonth)}月播出` : '已完结';
    } else if (cMonth) {
      startDisplaySub = `${Number(cMonth)}月播出`;
    }
    const todayLabels = todayExtraItems.map((x) => `${x.epNo}(${x.count}集)`);

    return {
      ...item,
      seriesName,
      entryKind,
      mediaFormat: 'anime',
      isMediaOnly: false,
      parentAnimeId,
      storyOrder: storyOrderNum,
      seriesPartLabel,
      storyTimelineDesc,
      spinoffRelationType,
      spinoffAnchorNote,
      adaptations,
      isManualCompleted: true,
      completedYear: cYear,
      completedMonth: cMonth,
      groupYear,
      startDisplayMain,
      startDisplaySub,
      actualStartStr: startDisplayMain,
      endDateStr: '已完结',
      endDateTime: new Date(0),
      cycle: Number(item.cycle) || 7,
      startEp,
      endEpNo,
      totalEp,
      watchedEp,
      targetEp,
      airedEp,
      tvStockEp,
      stockEp: totalStockEp,
      bingeForecastText: '',
      extraEpisodes,
      extraTotalCount,
      extraAiredCount,
      extraWatchedCount,
      extraStockCount,
      progressTracks,
      isNotStartedYet: false,
      isCompletedBroadcast: true,
      isReadyToBinge,
      isUpdatingToday: todayLabels.length > 0,
      todayUpdateLabel: todayLabels.join('、'),
      todayUpdateTime: todayExtraItems.length > 0 ? '特典日' : '',
      todayUpdateAiredNow: true,
      countdownText: '全集已完结',
      countdownClass: 'cd-done',
      specialUpdates: [],
      hiatuses: [],
      totalHiatusDays: 0,
      resolvedLinks,
      displayNotes,
      voiceActors,
      searchHaystack,
      epSchedule: [],
    };
  }

  const regularAirTime = (item.regularAirTime || item.airTime || '23:00').trim();
  const origAirTime = (item.origAirTime || regularAirTime).trim();
  const effectivePremiereTime = (item.premiereAirTime || '').trim() || regularAirTime;
  const origStartDateTime = parseLocalDateTime(item.startDate, origAirTime);
  const origStartWeekday = WEEKDAYS[origStartDateTime.getDay()];
  const premiereDelay = Math.max(0, Number(item.premiereDelay) || 0);
  const actualStartDateTime = applyTimeToDate(addDays(origStartDateTime, premiereDelay), effectivePremiereTime);
  const actualStartStr = formatDate(actualStartDateTime);
  const actualStartWeekday = WEEKDAYS[actualStartDateTime.getDay()];
  const groupYear = actualStartStr ? `${actualStartStr.slice(0, 4)}年` : '未指定年份';
  const cycle = Math.max(1, Number(item.cycle) || 7);

  const hiatuses = Array.isArray(item.hiatuses) ? [...item.hiatuses].sort((a, b) => Number(a.beforeEp) - Number(b.beforeEp)) : [];
  const specialUpdates = Array.isArray(item.specialUpdates) ? [...item.specialUpdates].sort((a, b) => Number(a.fromEp) - Number(b.fromEp)) : [];
  const allSeasonPartsRaw = (Array.isArray(item.seasonParts) ? item.seasonParts : []).filter((p) => p && typeof p === 'object');
  const seasonParts = allSeasonPartsRaw
    .filter((p) => !p.unknownEpCount)
    .map((p) => ({
      fromEp: Math.max(startEp, Number(p.fromEp) || startEp),
      epCount: Math.max(1, Number(p.epCount) || 1),
      watchedCount: Math.max(0, Number(p.watchedCount) || 0),
      label: (p.label || '').trim(),
      startDate: (p.startDate || '').trim(),
      airTime: (p.airTime || regularAirTime).trim(),
      cycle: Math.max(1, Number(p.cycle) || cycle),
      links: normalizeLinkList(p),
    }))
    .filter((p) => p.fromEp > startEp && p.fromEp <= endEpNo && p.startDate)
    .sort((a, b) => a.fromEp - b.fromEp);

  const seasonPartMap = new Map(seasonParts.map((p) => [p.fromEp, p]));
  const pendingSeasonParts = allSeasonPartsRaw
    .filter((p) => p.unknownEpCount)
    .map((p) => ({
      label: (p.label || '').trim(),
      startDate: (p.startDate || '').trim(),
      airTime: (p.airTime || '').trim(),
      links: normalizeLinkList(p),
    }));

  const hiatusMap = new Map<number, typeof hiatuses>();
  hiatuses.forEach((h) => {
    const bEp = Number(h.beforeEp) || 0;
    if (bEp > startEp && bEp <= endEpNo) {
      if (!hiatusMap.has(bEp)) hiatusMap.set(bEp, []);
      hiatusMap.get(bEp)!.push(h);
    }
  });

  const regularMultiMap = new Map<number, { epCount: number; customTime: string }>();
  const offScheduleEpMap = new Map<number, { dateTime: Date }>();
  specialUpdates.forEach((sp) => {
    const fEp = Number(sp.fromEp) || 0;
    const cnt = Math.max(1, Number(sp.epCount) || 1);
    if (fEp >= startEp && fEp <= endEpNo) {
      if (sp.kind === 'off_schedule' && sp.customDate) {
        const dt = parseLocalDateTime(sp.customDate, sp.customTime || regularAirTime);
        for (let k = 0; k < cnt && fEp + k <= endEpNo; k++) {
          offScheduleEpMap.set(fEp + k, { dateTime: dt });
        }
      } else {
        regularMultiMap.set(fEp, { epCount: cnt, customTime: (sp.customTime || '').trim() });
      }
    }
  });

  const epSchedule: EpScheduleEntry[] = [];
  let currentRegularTime = regularAirTime;
  let totalHiatusDays = 0;
  let anchorRegularDateTime: Date | null = null;
  let idx = 0;
  let currentCycle = cycle;
  const partStartEpNos = new Set<number>();

  while (idx < totalEp) {
    const epNo = startEp + idx;
    if (offScheduleEpMap.has(epNo)) {
      epSchedule.push({ epNo, dateTime: new Date(offScheduleEpMap.get(epNo)!.dateTime) });
      idx += 1;
      continue;
    }
    const partAtHere = seasonPartMap.get(epNo);
    if (partAtHere) {
      anchorRegularDateTime = applyTimeToDate(parseLocalDateTime(partAtHere.startDate, partAtHere.airTime), partAtHere.airTime);
      currentRegularTime = partAtHere.airTime;
      currentCycle = partAtHere.cycle;
      partStartEpNos.add(epNo);
      epSchedule.push({ epNo, dateTime: new Date(anchorRegularDateTime) });
      idx += 1;
      continue;
    }
    let baseDateObj = anchorRegularDateTime === null ? new Date(actualStartDateTime) : addDays(anchorRegularDateTime, currentCycle);
    let epTime = idx === 0 ? effectivePremiereTime : currentRegularTime;

    (hiatusMap.get(epNo) || []).forEach((h) => {
      const mode = h.mode === 'date' || (h.resumeDate && String(h.resumeDate).trim()) ? 'date' : 'days';
      if (mode === 'date' && h.resumeDate && String(h.resumeDate).trim()) {
        const targetDate = parseLocalDateTime(String(h.resumeDate).trim(), epTime);
        totalHiatusDays += Math.round(
          (new Date(targetDate).setHours(0, 0, 0, 0) - new Date(baseDateObj).setHours(0, 0, 0, 0)) / 86400000
        );
        baseDateObj = parseLocalDateTime(String(h.resumeDate).trim(), epTime);
      } else {
        const dDays = Math.max(0, Number(h.delayDays) || 0);
        totalHiatusDays += dDays;
        baseDateObj = addDays(baseDateObj, dDays);
      }
      if (h.newTime && String(h.newTime).trim()) {
        currentRegularTime = String(h.newTime).trim();
        epTime = currentRegularTime;
      }
    });

    const multiRule = regularMultiMap.get(epNo);
    const batchCount = multiRule ? Math.min(multiRule.epCount, totalEp - idx) : 1;
    if (multiRule && multiRule.customTime) epTime = multiRule.customTime;

    const scheduledDt = applyTimeToDate(baseDateObj, epTime);
    anchorRegularDateTime = new Date(scheduledDt);
    for (let b = 0; b < batchCount; b++) {
      epSchedule.push({ epNo: epNo + b, dateTime: new Date(scheduledDt) });
    }
    idx += batchCount;
  }
  epSchedule.sort((a, b) => a.epNo - b.epNo);

  const todayEps = epSchedule.filter((s) => formatDate(s.dateTime) === todayStr);
  let todayUpdateLabel = '';
  let todayUpdateTime = '';
  let todayUpdateAiredNow = false;
  if (todayEps.length > 0) {
    const epNums = todayEps.map((s) => s.epNo);
    const minEp = Math.min(...epNums);
    const maxEp = Math.max(...epNums);
    todayUpdateLabel =
      epNums.length === 1
        ? `正篇第${minEp}集`
        : maxEp - minEp + 1 === epNums.length
        ? `正篇第${minEp}~${maxEp}集 (连更${epNums.length}集)`
        : `正篇第${epNums.join('/')}集`;
    todayUpdateTime = formatHM(todayEps[0].dateTime);
    todayUpdateAiredNow = todayEps.every((s) => now >= s.dateTime);
  }
  if (todayExtraItems.length > 0) {
    const exText = todayExtraItems.map((x) => `${x.epNo}(${x.count}集)`).join('、');
    todayUpdateLabel = todayUpdateLabel ? `${todayUpdateLabel} + ${exText}` : exText;
    if (!todayUpdateTime) todayUpdateTime = '特典日';
  }
  const isUpdatingToday = todayEps.length > 0 || todayExtraItems.length > 0;

  const sortedByTime = [...epSchedule].sort((a, b) => a.dateTime.getTime() - b.dateTime.getTime());
  const firstScheduledDt = sortedByTime[0].dateTime;
  const endDateTime = sortedByTime[sortedByTime.length - 1].dateTime;
  const endDateStr = formatDate(endDateTime);
  const endWeekday = WEEKDAYS[endDateTime.getDay()];
  const finalRegularTime = formatHM(endDateTime);

  const airedEp = epSchedule.filter((s) => now >= s.dateTime).length;
  const isNotStartedYet = now < firstScheduledDt;
  const tvStockEp = Math.max(0, airedEp - watchedEp);
  const totalStockEp = tvStockEp + extraStockCount;
  const firstSegWatchedEp =
    item.firstSegWatchedEp !== undefined && item.firstSegWatchedEp !== null
      ? Math.max(0, Number(item.firstSegWatchedEp) || 0)
      : watchedEp;
  const progressTracks = buildProgressTracks(
    startEp,
    totalEp,
    airedEp,
    watchedEp,
    extraEpisodes,
    seasonParts,
    firstSegWatchedEp
  );
  const isCompletedBroadcast = now >= endDateTime;

  const diffEndMs = endDateTime.getTime() - now.getTime();
  const daysToEnd = Math.ceil(diffEndMs / 86400000);
  let countdownText = '';
  let countdownClass = 'cd-ongoing';
  if (isCompletedBroadcast) {
    countdownText = '已完结';
    countdownClass = 'cd-done';
  } else if (daysToEnd <= 0) {
    countdownText = `今日完结 (约${Math.max(1, Math.ceil(diffEndMs / 3600000))}h)`;
    countdownClass = 'cd-soon';
  } else {
    countdownText = `还有 ${daysToEnd} 天完结`;
    countdownClass = daysToEnd <= 7 ? 'cd-soon' : 'cd-ongoing';
  }

  const isReadyToBinge =
    item.status !== '已看完' &&
    (airedEp > 0 || extraAiredCount > 0) &&
    (isCompletedBroadcast || totalStockEp >= targetEp || (airedEp >= targetEp && watchedEp < airedEp));

  let bingeForecastText = '';
  if (!isCompletedBroadcast && item.status !== '已看完') {
    const desiredAiredForTarget = watchedEp + targetEp;
    if (totalStockEp >= targetEp) {
      bingeForecastText = '已达开宰阈值';
    } else if (desiredAiredForTarget <= epSchedule.length) {
      const reachDt = epSchedule[desiredAiredForTarget - 1].dateTime;
      bingeForecastText = `预计 ${formatDate(reachDt)} 囤够 ${targetEp} 集`;
    } else {
      const shortBy = desiredAiredForTarget - epSchedule.length;
      bingeForecastText = `完结共囤 ${Math.max(0, epSchedule.length - watchedEp)} 集（差 ${shortBy} 集）`;
    }
  }

  return {
    ...item,
    seriesName,
    entryKind,
    mediaFormat: 'anime',
    isMediaOnly: false,
    parentAnimeId,
    storyOrder: storyOrderNum,
    seriesPartLabel,
    storyTimelineDesc,
    spinoffRelationType,
    spinoffAnchorNote,
    adaptations,
    isManualCompleted: false,
    groupYear,
    origAirTime,
    origStartWeekday,
    regularAirTime,
    effectivePremiereTime,
    finalRegularTime,
    premiereDelay,
    actualStartStr,
    actualStartWeekday,
    endDateStr,
    endWeekday,
    endDateTime,
    cycle,
    startEp,
    endEpNo,
    totalEp,
    watchedEp,
    targetEp,
    airedEp,
    tvStockEp,
    stockEp: totalStockEp,
    bingeForecastText,
    extraEpisodes,
    extraTotalCount,
    extraAiredCount,
    extraWatchedCount,
    extraStockCount,
    progressTracks,
    isNotStartedYet,
    isCompletedBroadcast,
    isReadyToBinge,
    isUpdatingToday,
    todayUpdateLabel,
    todayUpdateTime,
    todayUpdateAiredNow,
    countdownText,
    countdownClass,
    specialUpdates,
    hiatuses,
    totalHiatusDays,
    seasonParts,
    partStartEpNos,
    pendingSeasonParts,
    resolvedLinks,
    displayNotes,
    voiceActors,
    searchHaystack,
    epSchedule: epSchedule.map((s) => ({ epNo: s.epNo, dateTime: s.dateTime })),
  };
}

export function resolveLineageInfo(enrichedList: EnrichedAnime[]): void {
  const byId = new Map(enrichedList.map((i) => [i.id, i]));
  enrichedList.forEach((item) => {
    const chain: EnrichedAnime[] = [];
    const visited = new Set([item.id]);
    let curParentId = item.parentAnimeId;
    while (curParentId && byId.has(curParentId) && !visited.has(curParentId)) {
      visited.add(curParentId);
      const p = byId.get(curParentId)!;
      chain.unshift(p);
      curParentId = p.parentAnimeId;
    }
    item.lineageChain = chain;
  });
}

export function compareItemsInGroup(a: EnrichedAnime, b: EnrichedAnime, sortBy: SortMode): number {
  if (sortBy === 'storyOrderAsc') {
    const orderA = a.storyOrder !== null ? a.storyOrder : 999999;
    const orderB = b.storyOrder !== null ? b.storyOrder : 999999;
    if (orderA !== orderB) return orderA - orderB;
    const rankMap: Record<EntryKind, number> = { main: 0, movie: 1, spinoff: 2, sub_spinoff: 3 };
    if (rankMap[a.entryKind] !== rankMap[b.entryKind]) return rankMap[a.entryKind] - rankMap[b.entryKind];
  }
  if (a.seriesName && b.seriesName && a.seriesName === b.seriesName) {
    const orderA = a.storyOrder !== null ? a.storyOrder : 999999;
    const orderB = b.storyOrder !== null ? b.storyOrder : 999999;
    if (orderA !== orderB) return orderA - orderB;
  }
  if (sortBy === 'endDateAsc') return a.endDateTime.getTime() - b.endDateTime.getTime();
  if (sortBy === 'stockDesc') return b.stockEp - a.stockEp;
  return (b.updatedAt || 0) - (a.updatedAt || 0);
}

export function sortItemsForGrid(items: EnrichedAnime[], sortBy: SortMode): EnrichedAnime[] {
  const rankMap: Record<EntryKind, number> = { main: 0, movie: 1, spinoff: 2, sub_spinoff: 3 };
  const groups = new Map<string, EnrichedAnime[]>();
  items.forEach((item) => {
    const key = item.seriesName ? `series:${item.seriesName}` : `single:${item.id}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(item);
  });

  const groupEntries = Array.from(groups.values()).map((group) => {
    const sorted = [...group].sort((a, b) => {
      const oa = a.storyOrder !== null ? a.storyOrder : 999999;
      const ob = b.storyOrder !== null ? b.storyOrder : 999999;
      if (oa !== ob) return oa - ob;
      if (rankMap[a.entryKind] !== rankMap[b.entryKind]) return rankMap[a.entryKind] - rankMap[b.entryKind];
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
    return {
      items: sorted,
      maxUpdated: Math.max(...sorted.map((x) => x.updatedAt || 0)),
      minEndTime: Math.min(...sorted.map((x) => x.endDateTime.getTime())),
      maxStock: Math.max(...sorted.map((x) => x.stockEp)),
      minOrder: Math.min(...sorted.map((x) => (x.storyOrder !== null ? x.storyOrder : 999999))),
    };
  });

  groupEntries.sort((ga, gb) => {
    if (sortBy === 'stockDesc' && gb.maxStock !== ga.maxStock) return gb.maxStock - ga.maxStock;
    if (sortBy === 'endDateAsc' && ga.minEndTime !== gb.minEndTime) return ga.minEndTime - gb.minEndTime;
    if (sortBy === 'storyOrderAsc' && ga.minOrder !== gb.minOrder) return ga.minOrder - gb.minOrder;
    return gb.maxUpdated - ga.maxUpdated;
  });

  return groupEntries.flatMap((g) => g.items);
}

export function buildTreeOrderedSeriesItems(items: EnrichedAnime[], sortBy: SortMode): EnrichedAnime[] {
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const childrenMap = new Map<string, EnrichedAnime[]>();
  const roots: EnrichedAnime[] = [];
  items.forEach((it) => {
    if (it.parentAnimeId && itemMap.has(it.parentAnimeId)) {
      if (!childrenMap.has(it.parentAnimeId)) childrenMap.set(it.parentAnimeId, []);
      childrenMap.get(it.parentAnimeId)!.push(it);
    } else {
      roots.push(it);
    }
  });
  const effectiveSort: SortMode = sortBy === 'updatedDesc' ? 'storyOrderAsc' : sortBy;
  roots.sort((a, b) => compareItemsInGroup(a, b, effectiveSort));
  childrenMap.forEach((list) => list.sort((a, b) => compareItemsInGroup(a, b, effectiveSort)));

  const result: EnrichedAnime[] = [];
  let guideSeq = 1;
  let mainNo = 0;
  function dfs(node: EnrichedAnime, depth: number, groupIdx: number, isHead: boolean, partNo: number) {
    result.push({
      ...node,
      treeIndentDepth: Math.min(depth, 2),
      watchGuideNo: guideSeq++,
      rootGroupIdx: groupIdx,
      isRootHead: isHead,
      partNo,
    });
    (childrenMap.get(node.id) || []).forEach((k) => dfs(k, depth + 1, groupIdx, false, partNo));
  }
  const mainRoots = roots.filter((r) => r.entryKind === 'main');
  const orphanRoots = roots.filter((r) => r.entryKind !== 'main');
  mainRoots.forEach((r, gi) => {
    mainNo += 1;
    dfs(r, 0, gi, true, mainNo);
  });
  orphanRoots.forEach((r, oi) => dfs(r, r.entryKind === 'sub_spinoff' ? 2 : 1, mainRoots.length, oi === 0, 0));
  return result;
}

export function buildCalendarEventsForRange(
  animeList: AnimeItem[],
  calendarEvents: CalendarEvent[],
  sourceMap: Map<string, SeriesSource>,
  startDate: string,
  endDate: string
): Map<string, CalendarRenderItem[]> {
  const map = new Map<string, CalendarRenderItem[]>();
  const push = (dateStr: string, ev: CalendarRenderItem) => {
    if (!map.has(dateStr)) map.set(dateStr, []);
    map.get(dateStr)!.push(ev);
  };
  const inRange = (d: string) => d >= startDate && d < endDate;

  animeList.forEach((item) => {
    if (isMediaOnlyFormat(item.mediaFormat)) return;
    const metrics = computeAnimeMetrics(item, sourceMap);
    const colorKey = (item.seriesName || '').split('/')[0] || item.title;
    (metrics.epSchedule || []).forEach((s) => {
      const dateStr = formatDate(s.dateTime);
      if (!inRange(dateStr)) return;
      push(dateStr, {
        type: 'auto',
        kind: '正篇',
        title: item.title,
        time: formatHM(s.dateTime),
        label: `第${s.epNo}集`,
        colorKey,
        animeId: item.id,
      });
    });
    (item.extraEpisodes || []).forEach((ex) => {
      const dateStr = (ex.airDate || '').trim();
      if (!dateStr || !inRange(dateStr)) return;
      push(dateStr, {
        type: 'auto',
        kind: ex.type || '特别篇',
        title: item.title,
        time: '',
        label: `${ex.type || '特别篇'}${ex.epNo ? ' ' + ex.epNo : ''}`,
        colorKey,
        animeId: item.id,
      });
    });
    (metrics.seasonParts || []).forEach((p) => {
      const dateStr = (p.startDate || '').trim();
      if (!dateStr || !inRange(dateStr)) return;
      push(dateStr, {
        type: 'auto',
        kind: '分段首播',
        title: item.title,
        time: (p.airTime || '').trim(),
        label: `${p.label || '新分段'}开播`,
        colorKey,
        animeId: item.id,
      });
    });
  });

  calendarEvents.forEach((ev) => {
    const dateStr = (ev.date || '').trim();
    if (!dateStr || !inRange(dateStr)) return;
    push(dateStr, {
      type: 'manual',
      kind: ev.kind || '其他',
      title: ev.title,
      time: ev.time || '',
      label: ev.note || '',
      colorKey: 'manual',
      eventId: ev.id,
    });
  });

  map.forEach((list) => list.sort((a, b) => (a.time || '99:99').localeCompare(b.time || '99:99')));
  return map;
}

export function checkAllDoneStatus(item: AnimeItem): AnimeItem {
  if (isMediaOnlyFormat(item.mediaFormat)) {
    if (buildLitTracks(item, item.mediaFormat).every((t) => t.serial === '已完结' && t.watched >= t.total)) {
      return { ...item, status: '已看完' };
    }
    return item;
  }
  const extraAllDone =
    !Array.isArray(item.extraEpisodes) ||
    item.extraEpisodes.every((x) => (Number(x.watched) || 0) >= (Number(x.count) || 1));
  if (item.watchedEp >= item.totalEp && extraAllDone) {
    return { ...item, status: '已看完' };
  }
  return item;
}

export function recalcWatchedEpFromParts(item: AnimeItem): AnimeItem {
  const firstSegWatched = Number(item.firstSegWatchedEp ?? item.watchedEp) || 0;
  const partsWatched = (item.seasonParts || []).reduce((s, sp) => s + (Number(sp.watchedCount) || 0), 0);
  return { ...item, watchedEp: Math.max(0, firstSegWatched) + partsWatched };
}
