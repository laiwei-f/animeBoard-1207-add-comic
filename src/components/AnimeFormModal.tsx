import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  CalendarClock,
  Clapperboard,
  Clock,
  GitBranch,
  Layers,
  Link2,
  Mic,
  PauseCircle,
  PlayCircle,
  Plus,
  Sparkles,
  StickyNote,
  Tag,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type {
  AdaptationItem,
  AnimeItem,
  EntryKind,
  ExtraEpisode,
  HiatusItem,
  LinkItem,
  MediaFormat,
  SeasonPart,
  SeriesSource,
  SpecialUpdate,
  SpinoffRelationType,
  VolumeItem,
} from '../types';
import { formatDate } from '../utils/date';
import { normalizeLinkList } from '../utils/links';
import {
  isMediaOnlyFormat,
  normalizeExtraEpisodes,
  normalizeLinks,
  normalizeNotes,
  normalizeVoiceActors,
  recalcWatchedEpFromParts,
} from '../utils/metrics';
import {
  buildRangeTextFromPicked,
  getVolEntries,
  normalizeVolumes,
  SOURCE_TYPES,
  SOURCE_UNITS,
} from '../utils/series';
import { LinkListEditor } from './ReadLinks';
import { VolumeEditor } from './VolumeEditor';
import { ConfirmDialog } from './WipeConfirmModal';

export interface InlineSourceDraft {
  tempId: string;
  type: string;
  title: string;
  status: string;
  unit: string;
  watched: number;
  total: number;
  rangeText: string;
  isDiscontinuous: boolean;
  note: string;
  links: LinkItem[];
  volumes: VolumeItem[];
}

export interface AnimeFormInitialPreset {
  mode: 'create' | 'edit';
  item?: AnimeItem;
  presetSeriesName?: string;
  presetParentAnimeId?: string;
  presetEntryKind?: EntryKind;
}

interface AnimeFormModalProps {
  open: boolean;
  onClose: () => void;
  preset: AnimeFormInitialPreset | null;
  animeList: AnimeItem[];
  seriesSources: SeriesSource[];
  onSave: (savedItem: AnimeItem, newSourcesToAdd: SeriesSource[]) => void;
  onToast: (msg: string) => void;
}

export const AnimeFormModal: React.FC<AnimeFormModalProps> = ({
  open,
  onClose,
  preset,
  animeList,
  seriesSources,
  onSave,
  onToast,
}) => {
  const [editId, setEditId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [seriesName, setSeriesName] = useState('');
  const [entryKind, setEntryKind] = useState<EntryKind>('main');
  const [mediaFormat, setMediaFormat] = useState<MediaFormat>('anime');
  const [status, setStatus] = useState('养肥中');
  const [fatteningSubStatus, setFatteningSubStatus] = useState('连载囤积中');

  const [parentAnimeId, setParentAnimeId] = useState('');
  const [storyOrder, setStoryOrder] = useState<string>('');
  const [seriesPartLabel, setSeriesPartLabel] = useState('');
  const [storyTimelineDesc, setStoryTimelineDesc] = useState('');
  const [spinoffRelationType, setSpinoffRelationType] = useState<SpinoffRelationType>('parallel');
  const [spinoffAnchorNote, setSpinoffAnchorNote] = useState('');

  // Completed toggle
  const [isCompleted, setIsCompleted] = useState(false);
  const [completedYear, setCompletedYear] = useState('');
  const [completedMonth, setCompletedMonth] = useState('');
  const [pendingConfirmCompleted, setPendingConfirmCompleted] = useState(false);

  // Schedule & Ep counts
  const [startDate, setStartDate] = useState(formatDate(new Date()));
  const [regularAirTime, setRegularAirTime] = useState('23:00');
  const [premiereDelay, setPremiereDelay] = useState(0);
  const [premiereAirTime, setPremiereAirTime] = useState('');
  const [cycle, setCycle] = useState(7);
  const [startEp, setStartEp] = useState(1);
  const [firstSegTotalEp, setFirstSegTotalEp] = useState(12); // first-segment or full totalEp
  const [firstSegWatchedEp, setFirstSegWatchedEp] = useState(0);
  const [targetEp, setTargetEp] = useState(6);

  // Pure lit/manga
  const [litSerialStatus, setLitSerialStatus] = useState('连载中');
  const [litUnit, setLitUnit] = useState('卷');
  const [litWatchedCount, setLitWatchedCount] = useState(0);
  const [litTotalCount, setLitTotalCount] = useState(1);
  const [litPublishYear, setLitPublishYear] = useState('');
  const [litVolumes, setLitVolumes] = useState<VolumeItem[]>([]);

  const [litMangaSerialStatus, setLitMangaSerialStatus] = useState('连载中');
  const [litMangaUnit, setLitMangaUnit] = useState('话');
  const [litMangaWatchedCount, setLitMangaWatchedCount] = useState(0);
  const [litMangaTotalCount, setLitMangaTotalCount] = useState(1);
  const [litMangaVolumes, setLitMangaVolumes] = useState<VolumeItem[]>([]);

  // Complex sub-lists
  const [adaptations, setAdaptations] = useState<AdaptationItem[]>([]);
  const [inlineSources, setInlineSources] = useState<InlineSourceDraft[]>([]);
  const [extraEpisodes, setExtraEpisodes] = useState<ExtraEpisode[]>([]);
  const [seasonParts, setSeasonParts] = useState<SeasonPart[]>([]);
  const [specialUpdates, setSpecialUpdates] = useState<SpecialUpdate[]>([]);
  const [hiatuses, setHiatuses] = useState<HiatusItem[]>([]);
  const [links, setLinks] = useState<LinkItem[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [voiceActors, setVoiceActors] = useState<string[]>([]);
  const [vaInput, setVaInput] = useState('');
  const [preservedEpisodes, setPreservedEpisodes] = useState<AnimeItem['episodes']>([]);

  useEffect(() => {
    if (!open || !preset) return;
    if (preset.mode === 'edit' && preset.item) {
      const it = preset.item;
      setEditId(it.id);
      setTitle(it.title || '');
      setSeriesName(it.seriesName || '');
      setEntryKind((it.entryKind as EntryKind) || 'main');
      setMediaFormat(isMediaOnlyFormat(it.mediaFormat) ? it.mediaFormat : 'anime');
      setStatus(it.status || '养肥中');
      setFatteningSubStatus(it.fatteningSubStatus || '连载囤积中');

      setParentAnimeId(it.parentAnimeId || '');
      setStoryOrder(
        it.storyOrder !== undefined && it.storyOrder !== null ? String(it.storyOrder) : ''
      );
      setSeriesPartLabel(it.seriesPartLabel || '');
      setStoryTimelineDesc(it.storyTimelineDesc || '');
      setSpinoffRelationType((it.spinoffRelationType as SpinoffRelationType) || 'parallel');
      setSpinoffAnchorNote(it.spinoffAnchorNote || '');

      setIsCompleted(Boolean(it.isCompleted));
      setCompletedYear(it.completedYear || '');
      setCompletedMonth(it.completedMonth || '');

      setStartDate(it.startDate || formatDate(new Date()));
      setRegularAirTime(it.regularAirTime || it.airTime || '23:00');
      setPremiereDelay(Number(it.premiereDelay) || 0);
      setPremiereAirTime(it.premiereAirTime || '');
      setCycle(Number(it.cycle) || 7);
      const sEp = Math.max(1, Number(it.startEp) || 1);
      setStartEp(sEp);

      const sParts = Array.isArray(it.seasonParts) ? it.seasonParts.map((p) => ({ ...p, links: normalizeLinkList(p) })) : [];
      setSeasonParts(sParts);

      const knownParts = sParts.filter((p) => !p.unknownEpCount);
      if (knownParts.length > 0) {
        const knownPartsTotal = knownParts.reduce((s, p) => s + (Number(p.epCount) || 0), 0);
        setFirstSegTotalEp(Math.max(1, (Number(it.totalEp) || 12) - knownPartsTotal));
        setFirstSegWatchedEp(
          it.firstSegWatchedEp !== undefined && it.firstSegWatchedEp !== null
            ? Number(it.firstSegWatchedEp) || 0
            : Number(it.watchedEp) || 0
        );
      } else {
        setFirstSegTotalEp(Math.max(1, Number(it.totalEp) || 12));
        setFirstSegWatchedEp(Math.max(0, Number(it.watchedEp) || 0));
      }
      setTargetEp(Math.max(1, Number(it.targetEp) || 6));

      setLitSerialStatus(it.litSerialStatus || '连载中');
      setLitUnit(it.litUnit || (it.mediaFormat === 'manga_only' ? '话' : '卷'));
      setLitWatchedCount(Number(it.litWatchedCount) || 0);
      setLitTotalCount(Math.max(1, Number(it.litTotalCount) || 1));
      setLitPublishYear(it.litPublishYear || '');
      setLitVolumes(normalizeVolumes(it.litVolumes));

      setLitMangaSerialStatus(it.litMangaSerialStatus || '连载中');
      setLitMangaUnit(it.litMangaUnit || '话');
      setLitMangaWatchedCount(Number(it.litMangaWatchedCount) || 0);
      setLitMangaTotalCount(Math.max(1, Number(it.litMangaTotalCount) || 1));
      setLitMangaVolumes(normalizeVolumes(it.litMangaVolumes));

      setAdaptations(
        (it.adaptations || []).map((ad) => ({
          ...ad,
          adaptedVolumes: Array.isArray(ad.adaptedVolumes) ? ad.adaptedVolumes : [],
          partIdx: Number(ad.partIdx) || 0,
        }))
      );
      setInlineSources([]);
      setExtraEpisodes(
        normalizeExtraEpisodes(it, new Date()).map((ex) => ({
          type: ex.type,
          epNo: ex.epNo,
          title: ex.title,
          airDate: ex.airDate,
          count: ex.count,
          airedCount: ex.airedCount,
          watched: ex.watched,
        }))
      );
      setSpecialUpdates(Array.isArray(it.specialUpdates) ? it.specialUpdates.map((sp) => ({ ...sp })) : []);
      setHiatuses(Array.isArray(it.hiatuses) ? it.hiatuses.map((h) => ({ ...h })) : []);
      setLinks(normalizeLinks(it));
      setNotes(normalizeNotes(it));
      setVoiceActors(normalizeVoiceActors(it));
      setVaInput('');
      setPreservedEpisodes(it.episodes || []);
    } else {
      // Create mode
      setEditId(null);
      setTitle('');
      setSeriesName(preset.presetSeriesName || '');
      setEntryKind(preset.presetEntryKind || 'main');
      setMediaFormat('anime');
      setStatus('养肥中');
      setFatteningSubStatus('连载囤积中');

      setParentAnimeId(preset.presetParentAnimeId || '');
      setStoryOrder('');
      setSeriesPartLabel('');
      setStoryTimelineDesc('');
      setSpinoffRelationType('parallel');
      setSpinoffAnchorNote('');

      setIsCompleted(false);
      setCompletedYear('');
      setCompletedMonth('');

      setStartDate(formatDate(new Date()));
      setRegularAirTime('23:00');
      setPremiereDelay(0);
      setPremiereAirTime('');
      setCycle(7);
      setStartEp(1);
      setFirstSegTotalEp(12);
      setFirstSegWatchedEp(0);
      setTargetEp(6);

      setLitSerialStatus('连载中');
      setLitUnit('卷');
      setLitWatchedCount(0);
      setLitTotalCount(1);
      setLitPublishYear('');
      setLitVolumes([]);

      setLitMangaSerialStatus('连载中');
      setLitMangaUnit('话');
      setLitMangaWatchedCount(0);
      setLitMangaTotalCount(1);
      setLitMangaVolumes([]);

      setAdaptations([]);
      setInlineSources([]);
      setExtraEpisodes([]);
      setSeasonParts([]);
      setSpecialUpdates([]);
      setHiatuses([]);
      setLinks([]);
      setNotes([]);
      setVoiceActors([]);
      setVaInput('');
      setPreservedEpisodes([]);
    }
  }, [open, preset]);

  if (!open) return null;

  const isPureLit = isMediaOnlyFormat(mediaFormat);
  const seriesOptions = Array.from(
    new Set([
      ...animeList.map((a) => (a.seriesName || '').trim()),
      ...seriesSources.map((s) => (s.seriesName || '').trim()),
    ].filter(Boolean))
  );
  const voiceActorOptions = Array.from(
    new Set(animeList.flatMap((a) => normalizeVoiceActors(a)))
  ).sort((a, b) => a.localeCompare(b, 'zh-CN'));

  const parseVaTokens = (raw: string) =>
    raw
      .split(/[,，、;；\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const addVoiceActors = (raw: string) => {
    const tokens = parseVaTokens(raw);
    if (tokens.length === 0) return;
    setVoiceActors((prev) => {
      const next = [...prev];
      tokens.forEach((t) => {
        if (!next.includes(t)) next.push(t);
      });
      return next;
    });
    setVaInput('');
  };

  // Recompute season part fromEp chains automatically
  const recomputedParts = (() => {
    let cursorEp = startEp + Math.max(1, firstSegTotalEp);
    return seasonParts.map((sp) => {
      if (sp.unknownEpCount) {
        return { ...sp, fromEp: cursorEp };
      }
      const res = { ...sp, fromEp: cursorEp };
      cursorEp += Math.max(1, Number(sp.epCount) || 1);
      return res;
    });
  })();

  const knownPartsTotal = recomputedParts
    .filter((p) => !p.unknownEpCount)
    .reduce((s, p) => s + Math.max(1, Number(p.epCount) || 1), 0);
  const computedTotalEp = Math.max(1, firstSegTotalEp) + knownPartsTotal;
  const maxFirstSegWatched = Math.max(1, firstSegTotalEp);

  // Bidirectional "看到第几集" vs "已看多少集"
  const watchedToEpNo = firstSegWatchedEp > 0 ? startEp + firstSegWatchedEp - 1 : 0;
  const handleWatchedToEpNoChange = (epNoVal: number) => {
    if (epNoVal <= 0) {
      setFirstSegWatchedEp(0);
    } else {
      setFirstSegWatchedEp(Math.min(maxFirstSegWatched, Math.max(0, epNoVal - startEp + 1)));
    }
  };

  const handleToggleCompleted = (nextVal: boolean) => {
    if (nextVal && seasonParts.length > 0) {
      setPendingConfirmCompleted(true);
      return;
    }
    setIsCompleted(nextVal);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      onToast('请填写作品名称');
      return;
    }

    const newSourcesToAdd: SeriesSource[] = [];
    const addedAdaptations: AdaptationItem[] = [];

    inlineSources.forEach((ins) => {
      if (!ins.title.trim()) return;
      const newSrcId = `src-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
      const newSrc: SeriesSource = {
        id: newSrcId,
        seriesName: seriesName.trim(),
        type: ins.type,
        title: ins.title.trim(),
        status: ins.status,
        unit: ins.unit,
        watched: Math.max(0, Number(ins.watched) || 0),
        total: Math.max(1, Number(ins.total) || 1),
        links: ins.links.filter((l) => l.url.trim()),
        note: ins.note.trim(),
        volumes: normalizeVolumes(ins.volumes),
      };
      newSourcesToAdd.push(newSrc);
      addedAdaptations.push({
        sourceId: newSrcId,
        sourceType: newSrc.type,
        sourceTitle: newSrc.title,
        unit: newSrc.unit,
        rangeText: ins.rangeText.trim(),
        isDiscontinuous: ins.isDiscontinuous,
        note: ins.note.trim(),
        partIdx: 0,
        adaptedVolumes: [],
      });
    });

    const cleanedAdaptations = [...adaptations, ...addedAdaptations].map((ad) => {
      const matched = seriesSources.find((s) => s.id === ad.sourceId);
      return {
        ...ad,
        sourceType: matched ? matched.type : ad.sourceType,
        sourceTitle: matched ? matched.title : ad.sourceTitle,
        unit: matched ? matched.unit : ad.unit,
      };
    });

    const partsToSave: SeasonPart[] = isCompleted || isPureLit
      ? []
      : recomputedParts.map((sp) => ({
          ...sp,
          epCount: sp.unknownEpCount ? 0 : Math.max(1, Number(sp.epCount) || 1),
          watchedCount: sp.unknownEpCount ? 0 : Math.min(Math.max(1, Number(sp.epCount) || 1), Math.max(0, Number(sp.watchedCount) || 0)),
          links: sp.links.filter((l) => l.url.trim()),
        }));

    const partsWatchedSum = partsToSave.reduce((s, p) => s + (Number(p.watchedCount) || 0), 0);
    const totalWatchedSum = Math.min(
      computedTotalEp,
      Math.max(0, firstSegWatchedEp) + partsWatchedSum
    );

    const parsedOrder = storyOrder.trim() !== '' && !Number.isNaN(Number(storyOrder)) ? Number(storyOrder) : null;

    let itemToSave: AnimeItem = {
      id: editId || `anime-${Date.now()}`,
      title: title.trim(),
      seriesName: seriesName.trim(),
      entryKind,
      mediaFormat,
      parentAnimeId,
      storyOrder: parsedOrder,
      seriesPartLabel: seriesPartLabel.trim(),
      storyTimelineDesc: storyTimelineDesc.trim(),
      spinoffRelationType,
      spinoffAnchorNote: spinoffAnchorNote.trim(),
      adaptations: isPureLit ? [] : cleanedAdaptations,
      status,
      fatteningSubStatus: status === '养肥中' ? fatteningSubStatus : '',
      isCompleted: isPureLit ? true : isCompleted,
      completedYear: isCompleted ? completedYear.trim() : '',
      completedMonth: isCompleted ? completedMonth.trim() : '',
      startDate,
      regularAirTime: regularAirTime || '23:00',
      premiereDelay: Math.max(0, Number(premiereDelay) || 0),
      premiereAirTime: premiereAirTime.trim(),
      cycle: Math.max(1, Number(cycle) || 7),
      startEp: Math.max(1, Number(startEp) || 1),
      totalEp: isPureLit ? Math.max(1, litTotalCount) : isCompleted ? Math.max(1, firstSegTotalEp) : computedTotalEp,
      firstSegWatchedEp: Math.max(0, firstSegWatchedEp),
      watchedEp: isPureLit ? Math.max(0, litWatchedCount) : totalWatchedSum,
      targetEp: Math.max(1, Number(targetEp) || 1),
      extraEpisodes: isPureLit ? [] : extraEpisodes,
      seasonParts: partsToSave,
      specialUpdates: isPureLit || isCompleted ? [] : specialUpdates,
      hiatuses: isPureLit || isCompleted ? [] : hiatuses,
      links: links.filter((l) => l.url.trim()),
      notes: notes.map((n) => n.trim()).filter(Boolean),
      voiceActors: Array.from(new Set([...voiceActors, ...parseVaTokens(vaInput)].map((v) => v.trim()).filter(Boolean))),
      episodes: preservedEpisodes,
      litSerialStatus,
      litUnit,
      litWatchedCount: Math.max(0, Number(litWatchedCount) || 0),
      litTotalCount: Math.max(1, Number(litTotalCount) || 1),
      litPublishYear: litPublishYear.trim(),
      litVolumes: normalizeVolumes(litVolumes),
      litMangaSerialStatus,
      litMangaUnit,
      litMangaWatchedCount: Math.max(0, Number(litMangaWatchedCount) || 0),
      litMangaTotalCount: Math.max(1, Number(litMangaTotalCount) || 1),
      litMangaVolumes: normalizeVolumes(litMangaVolumes),
      updatedAt: Date.now(),
    };

    if (!isPureLit && partsToSave.length > 0) {
      itemToSave = recalcWatchedEpFromParts(itemToSave);
    }

    onSave(itemToSave, newSourcesToAdd);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white border border-zinc-200 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div>
            <h3 className="font-editorial text-lg font-bold text-zinc-900">
              {editId ? '编辑作品与排期' : '新增番剧 / 外传 / 纯原作'}
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              支持分割放送分段、SP/OVA特典、跳卷改编映射与系列衍生关系
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <datalist id="anime-form-series-list">
          {seriesOptions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        <datalist id="anime-form-va-list">
          {voiceActorOptions.map((va) => (
            <option key={va} value={va} />
          ))}
        </datalist>

        <div className="flex-1 overflow-y-auto bg-[#f5f5f2] p-5 space-y-5 text-xs">
          {/* Section 1: Basic Info & Classification */}
          <section className="bg-white border border-indigo-200/80 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="px-4 py-2.5 bg-indigo-50/60 border-b border-indigo-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-indigo-100/90 text-indigo-600 flex items-center justify-center shrink-0">
                  <Tag className="w-3.5 h-3.5" />
                </span>
                <h4 className="font-semibold text-sm text-zinc-900">1. 基本信息与系列定位</h4>
              </div>
              <span className="text-[11px] font-medium text-indigo-700/80">作品档案 · 系列树定位</span>
            </div>

            <div className="p-4 space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="sm:col-span-2 space-y-1">
                  <span className="text-zinc-600 font-medium">作品名称 *</span>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="如：某科学的超电磁炮 第1季"
                    className="w-full px-3 py-1.5 bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-indigo-400"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-600 font-medium">所属系列（可用 / 分二级）</span>
                  <input
                    type="text"
                    list="anime-form-series-list"
                    value={seriesName}
                    onChange={(e) => setSeriesName(e.target.value)}
                    placeholder="如：魔法禁书目录/旧约"
                    className="w-full px-3 py-1.5 bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-indigo-400"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <label className="space-y-1">
                  <span className="text-zinc-500">媒介载体</span>
                  <select
                    value={mediaFormat}
                    onChange={(e) => setMediaFormat(e.target.value as MediaFormat)}
                    className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white focus:outline-none focus:border-indigo-400"
                  >
                    <option value="anime">动画（TV / 剧场版）</option>
                    <option value="novel_only">纯小说（未动画化）</option>
                    <option value="manga_only">纯漫画（未动画化）</option>
                    <option value="novel_manga">小说+漫画双轨</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">系列定位</span>
                  <select
                    value={entryKind}
                    onChange={(e) => setEntryKind(e.target.value as EntryKind)}
                    className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white focus:outline-none focus:border-indigo-400"
                  >
                    <option value="main">正传</option>
                    <option value="spinoff">一级外传</option>
                    <option value="sub_spinoff">外传的外传</option>
                    <option value="movie">剧场版</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">当前状态</span>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white focus:outline-none focus:border-indigo-400"
                  >
                    <option value="养肥中">养肥中</option>
                    <option value="追更中">追更中</option>
                    <option value="可开宰">可开宰</option>
                    <option value="已看完">已看完</option>
                    <option value="搁置">搁置</option>
                  </select>
                </label>
                {status === '养肥中' ? (
                  <label className="space-y-1">
                    <span className="text-zinc-500">养肥细化状态</span>
                    <input
                      type="text"
                      value={fatteningSubStatus}
                      onChange={(e) => setFatteningSubStatus(e.target.value)}
                      placeholder="连载囤积中 / 待完结补"
                      className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                ) : (
                  <label className="space-y-1">
                    <span className="text-zinc-500">系列观看序号（可小数）</span>
                    <input
                      type="number"
                      step="0.1"
                      value={storyOrder}
                      onChange={(e) => setStoryOrder(e.target.value)}
                      placeholder="如：1 或 1.5"
                      className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {status === '养肥中' && (
                  <label className="space-y-1">
                    <span className="text-zinc-500">系列观看序号（可小数如 1.5）</span>
                    <input
                      type="number"
                      step="0.1"
                      value={storyOrder}
                      onChange={(e) => setStoryOrder(e.target.value)}
                      placeholder="如：1 或 1.5"
                      className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num focus:outline-none focus:border-indigo-400"
                    />
                  </label>
                )}
                <label className="space-y-1">
                  <span className="text-zinc-500">衍生母作（外传/续作挂靠）</span>
                  <select
                    value={parentAnimeId}
                    onChange={(e) => setParentAnimeId(e.target.value)}
                    className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white focus:outline-none focus:border-indigo-400"
                  >
                    <option value="">（无母作 / 系列根节点）</option>
                    {animeList
                      .filter((a) => a.id !== editId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.seriesName ? `[${a.seriesName}] ` : ''}
                          {a.title}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500">篇章副标题</span>
                  <input
                    type="text"
                    value={seriesPartLabel}
                    onChange={(e) => setSeriesPartLabel(e.target.value)}
                    placeholder="如：旧约篇 / 妹妹们篇"
                    className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg focus:outline-none focus:border-indigo-400"
                  />
                </label>
              </div>

              {/* Voice Actor Tags Editor */}
              <div className="bg-sky-50/40 border border-sky-200/80 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-sky-900">
                    <Mic className="w-3.5 h-3.5 text-sky-600" />
                    <span>声优标签（支持回车或逗号/顿号批量添加）</span>
                  </span>
                  <span className="text-[11px] text-sky-700/70 font-mono-num">已添 {voiceActors.length} 位</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    list="anime-form-va-list"
                    value={vaInput}
                    onChange={(e) => setVaInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addVoiceActors(vaInput);
                      }
                    }}
                    placeholder="输入声优名，如：花泽香菜、早见沙织"
                    className="flex-1 px-2.5 py-1.5 bg-white border border-sky-200/90 rounded-lg focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => addVoiceActors(vaInput)}
                    disabled={!vaInput.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-sky-600 text-white rounded-lg hover:bg-sky-700 disabled:opacity-40 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" /> 添加声优
                  </button>
                </div>

                {voiceActors.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {voiceActors.map((va) => (
                      <button
                        key={va}
                        type="button"
                        onClick={() => setVoiceActors((prev) => prev.filter((x) => x !== va))}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white border border-sky-200 text-sky-900 rounded-md hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 transition-colors"
                        title="点击移除该声优标签"
                      >
                        <span>{va}</span>
                        <X className="w-3 h-3 opacity-65" />
                      </button>
                    ))}
                  </div>
                )}

                {voiceActorOptions.some((va) => !voiceActors.includes(va)) && (
                  <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-sky-200/50 text-[11px]">
                    <span className="text-sky-800/70 shrink-0">库内常用：</span>
                    {voiceActorOptions
                      .filter((va) => !voiceActors.includes(va))
                      .slice(0, 10)
                      .map((va) => (
                        <button
                          key={va}
                          type="button"
                          onClick={() => addVoiceActors(va)}
                          className="px-2 py-0.5 bg-white/80 border border-sky-200/70 text-sky-800 rounded hover:bg-sky-600 hover:text-white transition-colors"
                        >
                          + {va}
                        </button>
                      ))}
                  </div>
                )}
              </div>

              {(entryKind !== 'main' || parentAnimeId) && (
                <div className="bg-violet-50/45 border border-violet-200/80 rounded-lg p-3 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-violet-800">
                    <GitBranch className="w-3.5 h-3.5 text-violet-600" />
                    <span>外传时间线与衍生锚点配置</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="space-y-1">
                      <span className="text-zinc-600">外传关联类型</span>
                      <select
                        value={spinoffRelationType}
                        onChange={(e) => setSpinoffRelationType(e.target.value as SpinoffRelationType)}
                        className="w-full px-2.5 py-1.5 border border-violet-200/80 rounded-lg bg-white focus:outline-none focus:border-violet-400"
                      >
                        <option value="parallel">并行时间线（与母作同步）</option>
                        <option value="sequel_to_spinoff">接续母作外传剧情</option>
                        <option value="prequel">前传故事（早于母作主线）</option>
                        <option value="interquel">幕间补完（穿插母作之间）</option>
                        <option value="standalone">独立支线（不直接推进主线）</option>
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-600">时间线锚点说明</span>
                      <input
                        type="text"
                        value={spinoffAnchorNote}
                        onChange={(e) => setSpinoffAnchorNote(e.target.value)}
                        placeholder="如：发生在本篇第1季第10集前后"
                        className="w-full px-2.5 py-1.5 border border-violet-200/80 rounded-lg bg-white focus:outline-none focus:border-violet-400"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-600">时间线补充描述</span>
                      <input
                        type="text"
                        value={storyTimelineDesc}
                        onChange={(e) => setStoryTimelineDesc(e.target.value)}
                        placeholder="观看顺序建议…"
                        className="w-full px-2.5 py-1.5 border border-violet-200/80 rounded-lg bg-white focus:outline-none focus:border-violet-400"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Section 2: Pure Literature OR Anime Schedule */}
          {isPureLit ? (
            <section className="bg-white border border-emerald-200/80 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
              <div className="px-4 py-2.5 bg-emerald-50/60 border-b border-emerald-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-md bg-emerald-100/90 text-emerald-600 flex items-center justify-center shrink-0">
                    <BookOpen className="w-3.5 h-3.5" />
                  </span>
                  <h4 className="font-semibold text-sm text-zinc-900">2. 纯原作进度与分卷目录</h4>
                </div>
                <span className="text-[11px] font-medium text-emerald-700/80">阅读进度 · 卷/话目录</span>
              </div>

              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-emerald-50/30 border border-emerald-200/70 rounded-lg p-3">
                  <label className="space-y-1">
                    <span className="text-zinc-600">出版年份</span>
                    <input
                      type="text"
                      value={litPublishYear}
                      onChange={(e) => setLitPublishYear(e.target.value)}
                      placeholder="如：2023"
                      className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-600">连载状态</span>
                    <select
                      value={litSerialStatus}
                      onChange={(e) => setLitSerialStatus(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white"
                    >
                      <option value="连载中">连载中</option>
                      <option value="已完结">已完结</option>
                      <option value="休刊中">休刊中</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-600">计量单位</span>
                    <select
                      value={litUnit}
                      onChange={(e) => setLitUnit(e.target.value)}
                      className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white"
                    >
                      {SOURCE_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-600">已读数</span>
                    <input
                      type="number"
                      min={0}
                      value={litWatchedCount}
                      onChange={(e) => setLitWatchedCount(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-600">总{litUnit}数</span>
                    <input
                      type="number"
                      min={1}
                      value={litTotalCount}
                      onChange={(e) => setLitTotalCount(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                    />
                  </label>
                </div>

                <VolumeEditor
                  volumes={litVolumes}
                  unit={litUnit}
                  totalCount={litTotalCount}
                  watchedCount={litWatchedCount}
                  onChange={setLitVolumes}
                  label={mediaFormat === 'manga_only' ? '漫画分话 / 单行本目录' : '轻小说分卷目录'}
                />

                {mediaFormat === 'novel_manga' && (
                  <div className="bg-teal-50/35 border border-teal-200/75 rounded-lg p-3 space-y-3">
                    <div className="flex items-center gap-1.5 font-semibold text-teal-800">
                      <BookMarked className="w-3.5 h-3.5 text-teal-600" />
                      <span>同步追踪：漫画版进度</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <label className="space-y-1">
                        <span className="text-zinc-600">漫画连载状态</span>
                        <select
                          value={litMangaSerialStatus}
                          onChange={(e) => setLitMangaSerialStatus(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white"
                        >
                          <option value="连载中">连载中</option>
                          <option value="已完结">已完结</option>
                          <option value="休刊中">休刊中</option>
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-zinc-600">单位</span>
                        <select
                          value={litMangaUnit}
                          onChange={(e) => setLitMangaUnit(e.target.value)}
                          className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white"
                        >
                          {SOURCE_UNITS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className="text-zinc-600">漫画已读</span>
                        <input
                          type="number"
                          min={0}
                          value={litMangaWatchedCount}
                          onChange={(e) => setLitMangaWatchedCount(Math.max(0, Number(e.target.value) || 0))}
                          className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-zinc-600">漫画总{litMangaUnit}数</span>
                        <input
                          type="number"
                          min={1}
                          value={litMangaTotalCount}
                          onChange={(e) => setLitMangaTotalCount(Math.max(1, Number(e.target.value) || 1))}
                          className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                        />
                      </label>
                    </div>
                    <VolumeEditor
                      volumes={litMangaVolumes}
                      unit={litMangaUnit}
                      totalCount={litMangaTotalCount}
                      watchedCount={litMangaWatchedCount}
                      onChange={setLitMangaVolumes}
                      label="漫画版分话目录"
                    />
                  </div>
                )}
              </div>
            </section>
          ) : (
            <>
              <section className="bg-white border border-emerald-200/80 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <div className="px-4 py-2.5 bg-emerald-50/60 border-b border-emerald-100 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-md bg-emerald-100/90 text-emerald-600 flex items-center justify-center shrink-0">
                      <CalendarClock className="w-3.5 h-3.5" />
                    </span>
                    <h4 className="font-semibold text-sm text-zinc-900">2. 播出排期与观看进度</h4>
                  </div>
                  <label
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium cursor-pointer transition-colors ${
                      isCompleted
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-white border-emerald-200 text-zinc-700 hover:bg-emerald-50/70'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isCompleted}
                      onChange={(e) => handleToggleCompleted(e.target.checked)}
                      className="rounded border-zinc-300 accent-emerald-600"
                    />
                    <span>已完结老番（免填排期）</span>
                  </label>
                </div>

                <div className="p-4">
                  {isCompleted ? (
                    <div className="bg-emerald-50/35 border border-emerald-200/75 rounded-lg p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
                        <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                        <span>已完结归档与集数进度</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        <label className="space-y-1">
                          <span className="text-zinc-600">首播年份（可选）</span>
                          <input
                            type="text"
                            value={completedYear}
                            onChange={(e) => setCompletedYear(e.target.value)}
                            placeholder="如：2022"
                            className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-zinc-600">月份（可选）</span>
                          <input
                            type="text"
                            value={completedMonth}
                            onChange={(e) => setCompletedMonth(e.target.value)}
                            placeholder="如：10"
                            className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-zinc-600">起始集号</span>
                          <input
                            type="number"
                            min={1}
                            value={startEp}
                            onChange={(e) => setStartEp(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-zinc-600">全季总集数</span>
                          <input
                            type="number"
                            min={1}
                            value={firstSegTotalEp}
                            onChange={(e) => setFirstSegTotalEp(Math.max(1, Number(e.target.value) || 1))}
                            className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-zinc-600">已看集数</span>
                          <input
                            type="number"
                            min={0}
                            max={firstSegTotalEp}
                            value={firstSegWatchedEp}
                            onChange={(e) =>
                              setFirstSegWatchedEp(Math.min(firstSegTotalEp, Math.max(0, Number(e.target.value) || 0)))
                            }
                            className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                          />
                        </label>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="bg-sky-50/35 border border-sky-200/75 rounded-lg p-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-800">
                          <Clock className="w-3.5 h-3.5 text-sky-600" />
                          <span>首播时间与更新周期</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                          <label className="space-y-1">
                            <span className="text-zinc-600">首播日期</span>
                            <input
                              type="date"
                              value={startDate}
                              onChange={(e) => setStartDate(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">常规更新时刻</span>
                            <input
                              type="time"
                              value={regularAirTime}
                              onChange={(e) => setRegularAirTime(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">首播顺延(天)</span>
                            <input
                              type="number"
                              min={0}
                              value={premiereDelay}
                              onChange={(e) => setPremiereDelay(Math.max(0, Number(e.target.value) || 0))}
                              className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">首播时刻(可选)</span>
                            <input
                              type="time"
                              value={premiereAirTime}
                              onChange={(e) => setPremiereAirTime(e.target.value)}
                              className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">更新周期(天)</span>
                            <input
                              type="number"
                              min={1}
                              value={cycle}
                              onChange={(e) => setCycle(Math.max(1, Number(e.target.value) || 7))}
                              className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-lg font-mono-num"
                            />
                          </label>
                        </div>
                      </div>

                      <div className="bg-emerald-50/40 border border-emerald-200/75 rounded-lg p-3 space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
                          <PlayCircle className="w-3.5 h-3.5 text-emerald-600" />
                          <span>集数体量与追番进度（支持双向集号联动）</span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                          <label className="space-y-1">
                            <span className="text-zinc-600">起始集号</span>
                            <input
                              type="number"
                              min={1}
                              value={startEp}
                              onChange={(e) => setStartEp(Math.max(1, Number(e.target.value) || 1))}
                              className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">
                              {recomputedParts.length > 0 ? '首段集数' : '正篇总集数'}
                            </span>
                            <input
                              type="number"
                              min={1}
                              value={firstSegTotalEp}
                              onChange={(e) => setFirstSegTotalEp(Math.max(1, Number(e.target.value) || 1))}
                              className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">
                              {recomputedParts.length > 0 ? '首段已看集数' : '已看多少集'}
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={maxFirstSegWatched}
                              value={firstSegWatchedEp}
                              onChange={(e) =>
                                setFirstSegWatchedEp(
                                  Math.min(maxFirstSegWatched, Math.max(0, Number(e.target.value) || 0))
                                )
                              }
                              className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">看到第几集(双向)</span>
                            <input
                              type="number"
                              min={0}
                              value={watchedToEpNo}
                              onChange={(e) => handleWatchedToEpNoChange(Number(e.target.value) || 0)}
                              className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600">开宰阈值(集)</span>
                            <input
                              type="number"
                              min={1}
                              value={targetEp}
                              onChange={(e) => setTargetEp(Math.max(1, Number(e.target.value) || 1))}
                              className="w-full px-2.5 py-1.5 border border-zinc-200 rounded-lg bg-white font-mono-num"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </section>

              {/* Section 3: Adaptations & Inline Series Sources */}
              <section className="bg-white border border-amber-200/85 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <div className="px-4 py-2.5 bg-amber-50/70 border-b border-amber-100 flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-md bg-amber-100/90 text-amber-700 flex items-center justify-center shrink-0">
                      <BookMarked className="w-3.5 h-3.5" />
                    </span>
                    <h4 className="font-semibold text-sm text-zinc-900">3. 改编自系列原作（支持按分卷勾选）</h4>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setAdaptations((prev) => [
                          ...prev,
                          {
                            sourceId: seriesSources[0]?.id || '',
                            sourceType: seriesSources[0]?.type || '轻小说',
                            sourceTitle: seriesSources[0]?.title || '',
                            unit: seriesSources[0]?.unit || '卷',
                            rangeText: '',
                            isDiscontinuous: false,
                            note: '',
                            partIdx: 0,
                            adaptedVolumes: [],
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-white border border-amber-200/90 text-amber-900 rounded-md hover:bg-amber-50"
                    >
                      <Plus className="w-3 h-3" /> 关联已有原作
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setInlineSources((prev) => [
                          ...prev,
                          {
                            tempId: `ins-${Date.now()}`,
                            type: '轻小说',
                            title: '',
                            status: '连载中',
                            unit: '卷',
                            watched: 0,
                            total: 1,
                            rangeText: '',
                            isDiscontinuous: false,
                            note: '',
                            links: [],
                            volumes: [],
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-amber-700 text-white rounded-md hover:bg-amber-800"
                    >
                      <Plus className="w-3 h-3" /> 新建并关联原作
                    </button>
                  </div>
                </div>

                <div className="p-4 space-y-3">
                  {adaptations.length === 0 && inlineSources.length === 0 && (
                    <div className="border border-dashed border-amber-200/80 bg-amber-50/20 rounded-lg py-4 text-center text-[11px] text-zinc-400">
                      暂未绑定小说 / 漫画等原作映射，可点击右上角「关联已有原作」或「新建并关联原作」
                    </div>
                  )}
                  {adaptations.map((ad, idx) => {
                    const matchedSrc = seriesSources.find((s) => s.id === ad.sourceId);
                    const volEntries = getVolEntries(matchedSrc);
                    return (
                      <div key={idx} className="border border-amber-200/80 rounded-lg p-3 space-y-2 bg-amber-50/25">
                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                        <select
                          value={ad.sourceId}
                          onChange={(e) => {
                            const s = seriesSources.find((x) => x.id === e.target.value);
                            setAdaptations((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? {
                                      ...row,
                                      sourceId: e.target.value,
                                      sourceType: s?.type || row.sourceType,
                                      sourceTitle: s?.title || row.sourceTitle,
                                      unit: s?.unit || row.unit,
                                      adaptedVolumes: [],
                                    }
                                  : row
                              )
                            );
                          }}
                          className="sm:col-span-2 px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                        >
                          <option value="">（手动填写外部原作）</option>
                          {seriesSources.map((s) => (
                            <option key={s.id} value={s.id}>
                              [{s.seriesName || '独立'}] {s.type} · {s.title}
                            </option>
                          ))}
                        </select>

                        {!ad.sourceId && (
                          <input
                            type="text"
                            value={ad.sourceTitle}
                            onChange={(e) =>
                              setAdaptations((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, sourceTitle: e.target.value } : row))
                              )
                            }
                            placeholder="原作名称"
                            className="px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                          />
                        )}

                        {recomputedParts.length > 0 && (
                          <select
                            value={ad.partIdx || 0}
                            onChange={(e) =>
                              setAdaptations((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, partIdx: Number(e.target.value) || 0 } : row))
                              )
                            }
                            className="px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                          >
                            <option value={0}>首段</option>
                            {recomputedParts.map((sp, pi) => (
                              <option key={pi} value={pi + 1}>
                                {sp.label || `第${pi + 2}段`}
                              </option>
                            ))}
                          </select>
                        )}

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={ad.rangeText}
                            onChange={(e) =>
                              setAdaptations((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, rangeText: e.target.value } : row))
                              )
                            }
                            placeholder="改编区间如：第1~6卷"
                            className="flex-1 px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                          />
                          <button
                            type="button"
                            onClick={() => setAdaptations((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-zinc-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center flex-wrap gap-3">
                        <label className="inline-flex items-center gap-1 text-zinc-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ad.isDiscontinuous}
                            onChange={(e) =>
                              setAdaptations((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, isDiscontinuous: e.target.checked } : row
                                )
                              )
                            }
                          />
                          <span>跳卷 / 非连续改编</span>
                        </label>
                        <input
                          type="text"
                          value={ad.note}
                          onChange={(e) =>
                            setAdaptations((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, note: e.target.value } : row))
                            )
                          }
                          placeholder="改编说明（如跳过了哪部分）"
                          className="flex-1 px-2.5 py-1 bg-white border border-zinc-200 rounded-md"
                        />
                      </div>

                      {volEntries.length > 0 && (
                        <div className="pt-1 border-t border-zinc-200/70 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-zinc-500">
                            <span>勾选涉及的具体卷目：</span>
                            <button
                              type="button"
                              onClick={() => {
                                const picked = volEntries.filter((en) =>
                                  (ad.adaptedVolumes || []).includes(en.idx)
                                );
                                const txt = buildRangeTextFromPicked(picked);
                                if (txt) {
                                  setAdaptations((prev) =>
                                    prev.map((row, i) => (i === idx ? { ...row, rangeText: txt } : row))
                                  );
                                }
                              }}
                              className="text-zinc-800 underline"
                            >
                              按勾选生成区间文本
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                            {volEntries.map((en) => {
                              const checked = (ad.adaptedVolumes || []).includes(en.idx);
                              return (
                                <label
                                  key={en.idx}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] cursor-pointer ${
                                    checked
                                      ? 'bg-zinc-900 text-white border-zinc-900'
                                      : 'bg-white text-zinc-700 border-zinc-200'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    className="hidden"
                                    checked={checked}
                                    onChange={() => {
                                      const cur = ad.adaptedVolumes || [];
                                      const next = checked
                                        ? cur.filter((x) => x !== en.idx)
                                        : [...cur, en.idx];
                                      setAdaptations((prev) =>
                                        prev.map((row, i) =>
                                          i === idx ? { ...row, adaptedVolumes: next } : row
                                        )
                                      );
                                    }}
                                  />
                                  <span>
                                    {en.label}
                                    {en.name ? `·${en.name}` : ''}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                {/* Inline New SeriesSources */}
                {inlineSources.map((ins, idx) => (
                  <div key={ins.tempId} className="border border-orange-200/90 rounded-lg p-3 space-y-2.5 bg-orange-50/30">
                    <div className="flex items-center justify-between">
                      <strong className="text-xs text-orange-950">新建并入库原作 #{idx + 1}</strong>
                      <button
                        type="button"
                        onClick={() => setInlineSources((prev) => prev.filter((_, i) => i !== idx))}
                        className="text-zinc-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <input
                        type="text"
                        value={ins.title}
                        onChange={(e) =>
                          setInlineSources((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, title: e.target.value } : r))
                          )
                        }
                        placeholder="新原作名称 *"
                        className="sm:col-span-2 px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                      />
                      <select
                        value={ins.type}
                        onChange={(e) => {
                          const info = SOURCE_TYPES.find((x) => x.value === e.target.value);
                          setInlineSources((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, type: e.target.value, unit: info ? info.unit : r.unit } : r
                            )
                          );
                        }}
                        className="px-2 py-1.5 bg-white border border-zinc-200 rounded-md"
                      >
                        {SOURCE_TYPES.map((t) => (
                          <option key={t.value} value={t.value}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={ins.rangeText}
                        onChange={(e) =>
                          setInlineSources((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, rangeText: e.target.value } : r))
                          )
                        }
                        placeholder="改编区间如：第1~4卷"
                        className="px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <label className="space-y-1">
                        <span className="text-zinc-500">已读</span>
                        <input
                          type="number"
                          min={0}
                          value={ins.watched}
                          onChange={(e) =>
                            setInlineSources((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, watched: Math.max(0, Number(e.target.value) || 0) } : r
                              )
                            )
                          }
                          className="w-full px-2 py-1 bg-white border border-zinc-200 rounded-md font-mono-num"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-zinc-500">总数({ins.unit})</span>
                        <input
                          type="number"
                          min={1}
                          value={ins.total}
                          onChange={(e) =>
                            setInlineSources((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, total: Math.max(1, Number(e.target.value) || 1) } : r
                              )
                            )
                          }
                          className="w-full px-2 py-1 bg-white border border-zinc-200 rounded-md font-mono-num"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-zinc-500">状态</span>
                        <select
                          value={ins.status}
                          onChange={(e) =>
                            setInlineSources((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, status: e.target.value } : r))
                            )
                          }
                          className="w-full px-2 py-1 bg-white border border-zinc-200 rounded-md"
                        >
                          <option value="连载中">连载中</option>
                          <option value="已完结">已完结</option>
                          <option value="休刊中">休刊中</option>
                        </select>
                      </label>
                    </div>
                    <VolumeEditor
                      volumes={ins.volumes}
                      unit={ins.unit}
                      totalCount={ins.total}
                      watchedCount={ins.watched}
                      onChange={(vols) =>
                        setInlineSources((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, volumes: vols } : r))
                        )
                      }
                      label="新原作分卷明细"
                    />
                  </div>
                ))}
                </div>
              </section>

              {/* Section 4: Extra Episodes, Season Parts, Special Updates, Hiatuses */}
              <section className="bg-white border border-sky-200/85 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
                <div className="px-4 py-2.5 bg-sky-50/65 border-b border-sky-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-md bg-sky-100/90 text-sky-700 flex items-center justify-center shrink-0">
                      <Clapperboard className="w-3.5 h-3.5" />
                    </span>
                    <h4 className="font-semibold text-sm text-zinc-900">4. 分段播出、SP/OVA 特典、连更与停播记录</h4>
                  </div>
                  <span className="text-[11px] font-medium text-sky-700/80">排期微调 · 特别篇</span>
                </div>

                <div className="p-4 space-y-3.5">
                {/* Extra Episodes */}
                <div className="rounded-lg border border-teal-200/80 bg-teal-50/30 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-teal-900">
                      <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                      SP / OVA / OAD / 特别篇 ({extraEpisodes.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setExtraEpisodes((p) => [
                          ...p,
                          { type: 'OVA', epNo: `OVA ${p.length + 1}`, title: '', airDate: '', count: 1, watched: 0 },
                        ])
                      }
                      className="px-2 py-1 text-[11px] bg-white border border-teal-200 text-teal-800 rounded hover:bg-teal-50"
                    >
                      + 添加特典
                    </button>
                  </div>
                  {extraEpisodes.map((ex, i) => (
                    <div key={i} className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-white p-2 rounded-lg border border-teal-200/70">
                      <select
                        value={ex.type}
                        onChange={(e) =>
                          setExtraEpisodes((p) => p.map((r, idx) => (idx === i ? { ...r, type: e.target.value } : r)))
                        }
                        className="px-2 py-1 bg-white border border-zinc-200 rounded"
                      >
                        <option value="OVA">OVA</option>
                        <option value="OAD">OAD</option>
                        <option value="SP">SP</option>
                        <option value="特别篇">特别篇</option>
                      </select>
                      <input
                        type="text"
                        value={ex.epNo}
                        onChange={(e) =>
                          setExtraEpisodes((p) => p.map((r, idx) => (idx === i ? { ...r, epNo: e.target.value } : r)))
                        }
                        placeholder="编号如 OVA1"
                        className="px-2 py-1 bg-white border border-zinc-200 rounded"
                      />
                      <input
                        type="text"
                        value={ex.title}
                        onChange={(e) =>
                          setExtraEpisodes((p) => p.map((r, idx) => (idx === i ? { ...r, title: e.target.value } : r)))
                        }
                        placeholder="标题(可选)"
                        className="px-2 py-1 bg-white border border-zinc-200 rounded"
                      />
                      <input
                        type="date"
                        value={ex.airDate}
                        onChange={(e) =>
                          setExtraEpisodes((p) => p.map((r, idx) => (idx === i ? { ...r, airDate: e.target.value } : r)))
                        }
                        className="px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                      />
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          value={ex.watched}
                          onChange={(e) =>
                            setExtraEpisodes((p) =>
                              p.map((r, idx) => (idx === i ? { ...r, watched: Math.max(0, Number(e.target.value) || 0) } : r))
                            )
                          }
                          className="w-12 px-1.5 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                          title="已看"
                        />
                        <span>/</span>
                        <input
                          type="number"
                          min={1}
                          value={ex.count}
                          onChange={(e) =>
                            setExtraEpisodes((p) =>
                              p.map((r, idx) => (idx === i ? { ...r, count: Math.max(1, Number(e.target.value) || 1) } : r))
                            )
                          }
                          className="w-12 px-1.5 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                          title="总集数"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setExtraEpisodes((p) => p.filter((_, idx) => idx !== i))}
                        className="justify-self-end p-1 text-zinc-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Season Parts (when not completed) */}
                {!isCompleted && (
                  <div className="rounded-lg border border-indigo-200/80 bg-indigo-50/30 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-900">
                        <Layers className="w-3.5 h-3.5 text-indigo-600" />
                        分割放送后续分段 ({recomputedParts.length})
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSeasonParts((p) => [
                            ...p,
                            {
                              fromEp: startEp + firstSegTotalEp,
                              epCount: 12,
                              watchedCount: 0,
                              label: `Part ${p.length + 2}`,
                              startDate: formatDate(new Date()),
                              airTime: regularAirTime,
                              cycle: cycle,
                              links: [],
                              unknownEpCount: false,
                            },
                          ])
                        }
                        className="px-2 py-1 text-[11px] bg-white border border-indigo-200 text-indigo-800 rounded hover:bg-indigo-50"
                      >
                        + 添加后续分段
                      </button>
                    </div>
                    {recomputedParts.map((sp, i) => (
                      <div key={i} className="bg-white border border-indigo-200/70 rounded-lg p-2.5 space-y-2">
                        <div className="flex items-center flex-wrap gap-2">
                          <span className="font-mono-num text-[11px] text-zinc-500">
                            {sp.unknownEpCount ? '集数未定' : `第${sp.fromEp}集起`}
                          </span>
                          <input
                            type="text"
                            value={sp.label}
                            onChange={(e) =>
                              setSeasonParts((p) => p.map((r, idx) => (idx === i ? { ...r, label: e.target.value } : r)))
                            }
                            placeholder="分段名如 Part 2"
                            className="w-28 px-2 py-1 bg-white border border-zinc-200 rounded"
                          />
                          <label className="inline-flex items-center gap-1 text-[11px] text-zinc-600">
                            <input
                              type="checkbox"
                              checked={Boolean(sp.unknownEpCount)}
                              onChange={(e) =>
                                setSeasonParts((p) =>
                                  p.map((r, idx) => (idx === i ? { ...r, unknownEpCount: e.target.checked } : r))
                                )
                              }
                            />
                            集数未定
                          </label>
                          {!sp.unknownEpCount && (
                            <>
                              <input
                                type="number"
                                min={1}
                                value={sp.epCount}
                                onChange={(e) =>
                                  setSeasonParts((p) =>
                                    p.map((r, idx) =>
                                      idx === i ? { ...r, epCount: Math.max(1, Number(e.target.value) || 1) } : r
                                    )
                                  )
                                }
                                className="w-16 px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                                title="本段集数"
                              />
                              <input
                                type="number"
                                min={0}
                                value={sp.watchedCount}
                                onChange={(e) =>
                                  setSeasonParts((p) =>
                                    p.map((r, idx) =>
                                      idx === i ? { ...r, watchedCount: Math.max(0, Number(e.target.value) || 0) } : r
                                    )
                                  )
                                }
                                className="w-16 px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                                title="本段已看"
                              />
                            </>
                          )}
                          <input
                            type="date"
                            value={sp.startDate}
                            onChange={(e) =>
                              setSeasonParts((p) =>
                                p.map((r, idx) => (idx === i ? { ...r, startDate: e.target.value } : r))
                              )
                            }
                            className="px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                          />
                          <input
                            type="time"
                            value={sp.airTime}
                            onChange={(e) =>
                              setSeasonParts((p) =>
                                p.map((r, idx) => (idx === i ? { ...r, airTime: e.target.value } : r))
                              )
                            }
                            className="px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                          />
                          <button
                            type="button"
                            onClick={() => setSeasonParts((p) => p.filter((_, idx) => idx !== i))}
                            className="ml-auto p-1 text-zinc-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <LinkListEditor
                          links={sp.links}
                          title="本段独立链接"
                          onChange={(nextLinks) =>
                            setSeasonParts((p) =>
                              p.map((r, idx) => (idx === i ? { ...r, links: nextLinks } : r))
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Special Updates & Hiatuses (when not completed) */}
                {!isCompleted && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-lg border border-amber-200/80 bg-amber-50/30 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-900">
                          <Zap className="w-3.5 h-3.5 text-amber-600" />
                          同日连更 / 非周期特播 ({specialUpdates.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSpecialUpdates((p) => [
                              ...p,
                              { kind: 'regular_multi', fromEp: startEp, epCount: 2, customDate: '', customTime: '', reason: '' },
                            ])
                          }
                          className="px-2 py-0.5 text-[11px] bg-white border border-amber-200 text-amber-800 rounded hover:bg-amber-50"
                        >
                          + 添加特播
                        </button>
                      </div>
                      {specialUpdates.map((sp, i) => (
                        <div key={i} className="bg-white border border-amber-200/70 rounded-lg p-2 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={sp.kind}
                              onChange={(e) =>
                                setSpecialUpdates((p) => p.map((r, idx) => (idx === i ? { ...r, kind: e.target.value } : r)))
                              }
                              className="px-1.5 py-1 bg-white border border-zinc-200 rounded"
                            >
                              <option value="regular_multi">同日连更</option>
                              <option value="off_schedule">非周期定档</option>
                            </select>
                            <input
                              type="number"
                              min={1}
                              value={sp.fromEp}
                              onChange={(e) =>
                                setSpecialUpdates((p) =>
                                  p.map((r, idx) => (idx === i ? { ...r, fromEp: Number(e.target.value) || 1 } : r))
                                )
                              }
                              className="w-14 px-1.5 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                              title="起始集"
                            />
                            <input
                              type="number"
                              min={1}
                              value={sp.epCount}
                              onChange={(e) =>
                                setSpecialUpdates((p) =>
                                  p.map((r, idx) => (idx === i ? { ...r, epCount: Number(e.target.value) || 1 } : r))
                                )
                              }
                              className="w-12 px-1.5 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                              title="连更集数"
                            />
                            <button
                              type="button"
                              onClick={() => setSpecialUpdates((p) => p.filter((_, idx) => idx !== i))}
                              className="ml-auto p-1 text-zinc-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {sp.kind === 'off_schedule' && (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="date"
                                value={sp.customDate}
                                onChange={(e) =>
                                  setSpecialUpdates((p) =>
                                    p.map((r, idx) => (idx === i ? { ...r, customDate: e.target.value } : r))
                                  )
                                }
                                className="px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                              />
                              <input
                                type="time"
                                value={sp.customTime}
                                onChange={(e) =>
                                  setSpecialUpdates((p) =>
                                    p.map((r, idx) => (idx === i ? { ...r, customTime: e.target.value } : r))
                                  )
                                }
                                className="px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                              />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="rounded-lg border border-rose-200/80 bg-rose-50/30 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-rose-900">
                          <PauseCircle className="w-3.5 h-3.5 text-rose-600" />
                          中途停播 / 改档顺延 ({hiatuses.length})
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setHiatuses((p) => [
                              ...p,
                              { beforeEp: startEp + 1, mode: 'days', delayDays: 7, resumeDate: '', newTime: '', reason: '' },
                            ])
                          }
                          className="px-2 py-0.5 text-[11px] bg-white border border-rose-200 text-rose-800 rounded hover:bg-rose-50"
                        >
                          + 添加停播
                        </button>
                      </div>
                      {hiatuses.map((h, i) => (
                        <div key={i} className="bg-white border border-rose-200/70 rounded-lg p-2 space-y-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] text-zinc-500">第</span>
                            <input
                              type="number"
                              min={1}
                              value={h.beforeEp}
                              onChange={(e) =>
                                setHiatuses((p) =>
                                  p.map((r, idx) => (idx === i ? { ...r, beforeEp: Number(e.target.value) || 2 } : r))
                                )
                              }
                              className="w-14 px-1.5 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                            />
                            <span className="text-[11px] text-zinc-500">集前</span>
                            <select
                              value={h.mode}
                              onChange={(e) =>
                                setHiatuses((p) => p.map((r, idx) => (idx === i ? { ...r, mode: e.target.value } : r)))
                              }
                              className="px-1.5 py-1 bg-white border border-zinc-200 rounded"
                            >
                              <option value="days">顺延天数</option>
                              <option value="date">指定复播日</option>
                            </select>
                            {h.mode === 'date' ? (
                              <input
                                type="date"
                                value={h.resumeDate}
                                onChange={(e) =>
                                  setHiatuses((p) =>
                                    p.map((r, idx) => (idx === i ? { ...r, resumeDate: e.target.value } : r))
                                  )
                                }
                                className="px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                              />
                            ) : (
                              <input
                                type="number"
                                min={1}
                                value={h.delayDays}
                                onChange={(e) =>
                                  setHiatuses((p) =>
                                    p.map((r, idx) =>
                                      idx === i ? { ...r, delayDays: Math.max(0, Number(e.target.value) || 0) } : r
                                    )
                                  )
                                }
                                className="w-14 px-1.5 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => setHiatuses((p) => p.filter((_, idx) => idx !== i))}
                              className="ml-auto p-1 text-zinc-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="time"
                              value={h.newTime}
                              onChange={(e) =>
                                setHiatuses((p) => p.map((r, idx) => (idx === i ? { ...r, newTime: e.target.value } : r)))
                              }
                              className="px-2 py-1 bg-white border border-zinc-200 rounded font-mono-num"
                              title="改档后新时刻"
                            />
                            <input
                              type="text"
                              value={h.reason}
                              onChange={(e) =>
                                setHiatuses((p) => p.map((r, idx) => (idx === i ? { ...r, reason: e.target.value } : r)))
                              }
                              placeholder="原因（可选）"
                              className="flex-1 px-2 py-1 bg-white border border-zinc-200 rounded"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                </div>
              </section>
            </>
          )}

          {/* Section 5: Links & Notes */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
            <div className="px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 rounded-md bg-slate-200/85 text-slate-700 flex items-center justify-center shrink-0">
                  <Link2 className="w-3.5 h-3.5" />
                </span>
                <h4 className="font-semibold text-sm text-zinc-900">
                  {isPureLit ? '3. 链接与备注' : '5. 观看链接与多条备注'}
                </h4>
              </div>
              <span className="text-[11px] font-medium text-slate-500">播放源 / 个人备忘</span>
            </div>

            <div className="p-4 space-y-3.5">
              <div className="bg-sky-50/25 border border-sky-200/70 rounded-lg p-3">
                <LinkListEditor links={links} onChange={setLinks} />
              </div>

              <div className="bg-stone-50/85 border border-stone-200/85 rounded-lg p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-stone-800">
                    <StickyNote className="w-3.5 h-3.5 text-stone-600" />
                    作品备注 ({notes.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotes((p) => [...p, ''])}
                    className="px-2 py-0.5 text-[11px] bg-white border border-stone-300 text-stone-700 rounded hover:bg-stone-100"
                  >
                    + 添加备注
                  </button>
                </div>
                {notes.map((n, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={n}
                      onChange={(e) =>
                        setNotes((p) => p.map((val, idx) => (idx === i ? e.target.value : val)))
                      }
                      placeholder="备注内容…"
                      className="flex-1 px-2.5 py-1.5 bg-white border border-stone-200 rounded-md"
                    />
                    <button
                      type="button"
                      onClick={() => setNotes((p) => p.filter((_, idx) => idx !== i))}
                      className="p-1 text-zinc-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>

        <div className="px-6 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-lg hover:bg-zinc-100"
          >
            取消
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-medium text-white bg-zinc-900 rounded-lg hover:bg-zinc-800"
          >
            {editId ? '保存修改' : '确认添加'}
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={pendingConfirmCompleted}
        title="切换为已完结老番"
        message="切换为「已完结老番」将会清空当前已配置的多段分割放送排期。是否继续？"
        confirmLabel="确认切换"
        danger
        onConfirm={() => {
          setSeasonParts([]);
          setIsCompleted(true);
          setPendingConfirmCompleted(false);
        }}
        onCancel={() => setPendingConfirmCompleted(false)}
      />
    </div>
  );
};
