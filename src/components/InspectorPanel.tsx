import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  BookMarked,
  CalendarClock,
  Check,
  ChevronLeft,
  ChevronRight,
  Film,
  GitBranch,
  Info,
  Link2,
  LocateFixed,
  Mic,
  PanelRightClose,
  Pencil,
  Plus,
  Sparkles,
  StickyNote,
  Trash2,
  X,
} from 'lucide-react';
import type { EnrichedAnime, EpisodeInfo, ExtraEpisodeDetail, OpenerConfig, SeriesSource } from '../types';
import { formatDate, formatHM } from '../utils/date';
import {
  entryKindLabel,
  getEpisodeInfo,
  getExtraEpisodeDetail,
  getExtraEpisodeSubLabel,
  hasAnyEpisodeInfo,
  mediaFormatLabel,
  SPINOFF_RELATION_LABELS,
} from '../utils/metrics';
import { getVolEntries, normalizeVolumes, volumeLabel, volumeSummaryText } from '../utils/series';
import { LinkListEditor, ReadLinks } from './ReadLinks';

export type InspectorTab = 'overview' | 'episodes' | 'info';

interface InspectorPanelProps {
  item: EnrichedAnime | null;
  seriesSources: SeriesSource[];
  activeTab: InspectorTab;
  onTabChange: (t: InspectorTab) => void;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onEdit: (item: EnrichedAnime) => void;
  onDelete: (item: EnrichedAnime) => void;
  onAddSubSpinoff: (item: EnrichedAnime) => void;
  onAddPart: (seriesName: string) => void;
  onSelectAnime: (id: string) => void;
  onPlusMain: (id: string) => void;
  onCatchUpMain: (id: string) => void;
  onPlusPart: (id: string, partIdx: number) => void;
  onCatchUpPart: (id: string, partIdx: number) => void;
  onPlusTrackType: (id: string, trackType: string) => void;
  onFinishTrackType: (id: string, trackType: string) => void;
  onToggleExtra: (id: string, exIdx: number) => void;
  onPlusLit: (id: string, litKey: 'primary' | 'manga') => void;
  onFinishLit: (id: string, litKey: 'primary' | 'manga') => void;
  onSetWatchedEp: (id: string, nextWatched: number) => void;
  onUpdateEpisodeInfo: (animeId: string, epNo: number, updater: (prev: EpisodeInfo) => EpisodeInfo) => void;
  onSetExtraWatched: (animeId: string, extraIdx: number, nextWatched: number) => void;
  onUpdateExtraEpisodeDetail: (
    animeId: string,
    extraIdx: number,
    subIdx: number,
    updater: (prev: ExtraEpisodeDetail) => ExtraEpisodeDetail
  ) => void;
  onJumpSource: (sourceId: string, sourceTitle: string, animeId?: string) => void;
  onLocateInBoard?: (id: string) => void;
  selectedVoiceActors?: string[];
  onFilterByVoiceActor?: (va: string) => void;
  onCollapse?: () => void;
  onToast: (msg: string) => void;
}

type EditingEpisodeTarget =
  | { kind: 'main'; epNo: number }
  | { kind: 'extra'; extraIdx: number; subIdx: number }
  | null;

interface MiniCalEvent {
  label: string;
  time: string;
  isExtra?: boolean;
  isWatched: boolean;
  isAired: boolean;
  epNo?: number;
}

function parseYMFromStr(dateStr?: string): { year: number; month: number } | null {
  if (!dateStr || !/^\d{4}-\d{2}/.test(dateStr)) return null;
  const [y, m] = dateStr.split('-').map(Number);
  if (!y || !m) return null;
  return { year: y, month: m - 1 };
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  item,
  seriesSources,
  activeTab,
  onTabChange,
  localOpenMode,
  openerCfg,
  onEdit,
  onDelete,
  onAddSubSpinoff,
  onAddPart,
  onSelectAnime,
  onPlusMain,
  onCatchUpMain,
  onPlusPart,
  onCatchUpPart,
  onPlusTrackType,
  onFinishTrackType,
  onToggleExtra: _onToggleExtra,
  onPlusLit,
  onFinishLit,
  onSetWatchedEp,
  onUpdateEpisodeInfo,
  onSetExtraWatched,
  onUpdateExtraEpisodeDetail,
  onJumpSource,
  onLocateInBoard,
  selectedVoiceActors = [],
  onFilterByVoiceActor,
  onCollapse,
  onToast,
}) => {
  const [editingTarget, setEditingTarget] = useState<EditingEpisodeTarget>(null);
  const [newNoteText, setNewNoteText] = useState('');
  const [miniCalMonth, setMiniCalMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [selectedCalDate, setSelectedCalDate] = useState<string>('');
  const sourceMap = new Map(seriesSources.map((s) => [s.id, s]));

  const airDateMap = useMemo(() => {
    const map = new Map<string, MiniCalEvent[]>();
    if (!item || item.isMediaOnly) return map;
    const now = new Date();

    item.epSchedule.forEach((entry) => {
      const dateKey = formatDate(entry.dateTime);
      const isWatched = entry.epNo - item.startEp < item.watchedEp;
      const isAired = now >= entry.dateTime;
      const arr = map.get(dateKey) || [];
      arr.push({
        label: `第${entry.epNo}集`,
        time: formatHM(entry.dateTime),
        isWatched,
        isAired,
        epNo: entry.epNo,
      });
      map.set(dateKey, arr);
    });

    item.extraEpisodes.forEach((ex) => {
      if (!ex.airDate) return;
      const arr = map.get(ex.airDate) || [];
      arr.push({
        label: ex.count > 1 ? `${ex.epNo} (${ex.count}集)` : ex.epNo,
        time: '特典',
        isExtra: true,
        isWatched: ex.watched >= ex.count,
        isAired: ex.airedCount >= ex.count,
      });
      map.set(ex.airDate, arr);
    });

    if (map.size === 0 && item.actualStartStr && /^\d{4}-\d{2}-\d{2}$/.test(item.actualStartStr)) {
      map.set(item.actualStartStr, [
        {
          label: '首播日',
          time: item.effectivePremiereTime || '',
          isWatched: item.watchedEp > 0 || item.status === '已看完',
          isAired: true,
        },
      ]);
    }
    return map;
  }, [item]);

  useEffect(() => {
    setEditingTarget(null);
    setNewNoteText('');
    if (!item || item.isMediaOnly) {
      setSelectedCalDate('');
      return;
    }
    const now = new Date();
    const curYmPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const todayKey = formatDate(now);
    const allKeys = Array.from(airDateMap.keys()).sort();

    let nextMonth = { year: now.getFullYear(), month: now.getMonth() };
    let nextSelected = '';

    if (allKeys.some((k) => k.startsWith(curYmPrefix))) {
      nextSelected = airDateMap.has(todayKey)
        ? todayKey
        : allKeys.find((k) => k.startsWith(curYmPrefix) && k >= todayKey) ||
          allKeys.find((k) => k.startsWith(curYmPrefix)) ||
          '';
    } else {
      const nextUpcoming = allKeys.find((k) => k >= todayKey);
      const fallbackKey = nextUpcoming || allKeys[allKeys.length - 1] || item.actualStartStr;
      const parsed = parseYMFromStr(fallbackKey);
      if (parsed) nextMonth = parsed;
      nextSelected = nextUpcoming || allKeys[0] || '';
    }

    setMiniCalMonth(nextMonth);
    setSelectedCalDate(nextSelected);
  }, [item?.id, airDateMap]);

  if (!item) {
    return (
      <aside className="w-full lg:w-[390px] xl:w-[420px] shrink-0 bg-white border-l border-zinc-200/90 flex flex-col h-full">
        {onCollapse && (
          <div className="px-5 pt-4 pb-2 flex justify-end">
            <button
              type="button"
              onClick={onCollapse}
              title="收起右侧详细信息"
              className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition-colors"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-zinc-400">
          <p className="text-sm">点击左侧任意作品卡片或表格行，在此查看详细排期、逐集信息与改编来源。</p>
        </div>
      </aside>
    );
  }

  const primaryTrack = item.progressTracks[0];
  const editingMainInfo =
    editingTarget?.kind === 'main'
      ? getEpisodeInfo(item, editingTarget.epNo) || {
          epNo: editingTarget.epNo,
          title: '',
          intro: '',
          links: [],
          notes: [],
        }
      : null;

  const editingExtraObj =
    editingTarget?.kind === 'extra'
      ? item.extraEpisodes.find((ex) => ex.idx === editingTarget.extraIdx) || null
      : null;
  const editingExtraSubIdx = editingTarget?.kind === 'extra' ? editingTarget.subIdx : 0;
  const editingExtraDetail = editingExtraObj
    ? getExtraEpisodeDetail(editingExtraObj, editingExtraSubIdx)
    : null;
  const editingExtraLabel = editingExtraObj
    ? getExtraEpisodeSubLabel(editingExtraObj, editingExtraSubIdx)
    : '';

  const trackBarColors = (isMain: boolean, isLitOnly?: boolean): { watched: string; aired: string } => {
    if (isLitOnly) return { watched: 'bg-amber-600', aired: 'bg-amber-200' };
    if (!isMain) return { watched: 'bg-teal-600', aired: 'bg-teal-200' };
    if (item.status === '已看完') return { watched: 'bg-indigo-600', aired: 'bg-indigo-200' };
    if (item.isReadyToBinge) return { watched: 'bg-emerald-600', aired: 'bg-emerald-200' };
    if (item.status === '追更中') return { watched: 'bg-rose-600', aired: 'bg-rose-200' };
    if (item.status === '养肥中') return { watched: 'bg-amber-600', aired: 'bg-amber-200' };
    return { watched: 'bg-zinc-600', aired: 'bg-zinc-300' };
  };

  return (
    <aside className="w-full lg:w-[390px] xl:w-[420px] shrink-0 bg-white border-l border-zinc-200/90 flex flex-col h-full">
      {/* Header */}
      <div className="px-6 pt-5 pb-3 border-b border-zinc-200/70">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-editorial text-xl font-bold text-zinc-900 leading-snug truncate">
              {item.title}
            </h2>
            <div className="text-xs text-zinc-500 mt-0.5 truncate">
              {item.seriesName || '独立作品'} · {entryKindLabel(item.entryKind)} · {mediaFormatLabel(item.mediaFormat)}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onLocateInBoard && (
              <button
                type="button"
                onClick={() => onLocateInBoard(item.id)}
                title="锁定并定位到主界面中的当前番剧"
                className="px-2.5 py-1 text-xs font-medium text-indigo-700 bg-indigo-50/80 hover:bg-indigo-600 hover:text-white border border-indigo-200 rounded-md inline-flex items-center gap-1 transition-colors whitespace-nowrap"
              >
                <LocateFixed className="w-3 h-3" /> 锁定
              </button>
            )}
            <button
              type="button"
              onClick={() => onEdit(item)}
              className="px-2.5 py-1 text-xs font-medium text-zinc-700 bg-zinc-50 hover:bg-sky-50 hover:text-sky-700 hover:border-sky-200 border border-zinc-200 rounded-md inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <Pencil className="w-3 h-3 text-sky-600" /> 编辑
            </button>
            {onCollapse && (
              <button
                type="button"
                onClick={onCollapse}
                title="收起右侧详细信息"
                className="p-1.5 rounded-md text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition-colors"
              >
                <PanelRightClose className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Clean Underline Tabs with semantic icon colors */}
        <div className="flex items-center gap-5 mt-4 -mb-3">
          {(
            [
              { id: 'overview', label: '进度与排期', icon: BarChart3, color: 'text-indigo-600' },
              ...(!item.isMediaOnly
                ? [
                    {
                      id: 'episodes',
                      label:
                        item.extraTotalCount > 0
                          ? `各集详情 (${item.totalEp}+${item.extraTotalCount})`
                          : `各集详情 (${item.totalEp})`,
                      icon: Film,
                      color: 'text-teal-600',
                    },
                  ]
                : []),
              {
                id: 'info',
                label:
                  !item.isMediaOnly && item.adaptations.length > 0
                    ? `改编与信息 (${item.adaptations.length})`
                    : '改编与信息',
                icon: Info,
                color: 'text-amber-600',
              },
            ] as const
          ).map((t) => {
            const IconComp = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => onTabChange(t.id as InspectorTab)}
                className={`pb-2.5 text-xs font-medium inline-flex items-center gap-1.5 border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-zinc-900 text-zinc-900'
                    : 'border-transparent text-zinc-400 hover:text-zinc-700'
                }`}
              >
                <IconComp className={`w-3.5 h-3.5 ${active ? t.color : 'text-zinc-400'}`} />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inspector Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {activeTab === 'overview' && (
          <>
            {/* 2-Card Contrast Summary */}
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-zinc-950 text-white rounded-xl p-4 flex flex-col justify-between min-h-[132px]">
                <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono-num">
                  <span>{item.isMediaOnly ? 'READ' : 'WATCHED'}</span>
                  <span>{item.groupYear}</span>
                </div>
                <div className="font-mono-num text-3xl font-semibold tracking-tight my-1">
                  {primaryTrack ? `${primaryTrack.watched}/${primaryTrack.total}` : '0/0'}
                  <span className="text-xs font-normal text-zinc-400 ml-1">{primaryTrack?.unit || '集'}</span>
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  {item.isMediaOnly ? item.litSerialStatus : `已播 ${item.airedEp}/${item.totalEp} 集`}
                </div>
              </div>

              <div className="bg-zinc-50 border border-zinc-200/80 rounded-xl p-4 flex flex-col justify-between min-h-[132px]">
                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>囤积与状态</span>
                  <span
                    className={`font-medium ${
                      item.isReadyToBinge
                        ? 'text-emerald-700'
                        : item.status === '追更中'
                        ? 'text-rose-600'
                        : item.status === '养肥中'
                        ? 'text-amber-700'
                        : 'text-zinc-700'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <div className="font-editorial text-xl font-bold text-zinc-900 my-1">
                  {item.isMediaOnly
                    ? item.stockEp > 0
                      ? `待读 ${item.stockEp}`
                      : '已读平'
                    : item.stockEp > 0
                    ? `共囤 ${item.stockEp} 集`
                    : '已追平'}
                </div>
                <div className="text-[11px] text-zinc-500 line-clamp-2">
                  {item.bingeForecastText || item.countdownText}
                </div>
              </div>
            </div>

            {/* Progress Tracks Control List */}
            <div className="border border-zinc-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between border-b border-zinc-100 pb-2">
                <span className="text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-indigo-600" />
                  分轨进度控制
                </span>
                <span className="text-[11px] text-zinc-400 font-mono-num">{item.progressTracks.length} 条轨道</span>
              </div>

              {item.progressTracks.map((tr) => {
                const pct = tr.total > 0 ? Math.min(100, Math.round((tr.watched / tr.total) * 100)) : 0;
                const airedPct = tr.total > 0 ? Math.min(100, Math.round((tr.aired / tr.total) * 100)) : 0;
                const barColors = trackBarColors(tr.isMain, tr.isLitOnly);
                return (
                  <div key={tr.key} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-zinc-900">{tr.label}</span>
                        <span className="font-mono-num text-zinc-500">
                          {tr.watched}/{tr.total}
                          {tr.unit || '集'}
                          {!tr.isLitOnly && ` · 播${tr.aired}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {tr.watched < tr.total ? (
                          tr.isLitOnly ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onPlusLit(item.id, tr.litKey || 'primary')}
                                className="px-2 py-0.5 text-[11px] font-mono-num bg-amber-600 text-white rounded hover:bg-amber-700"
                              >
                                +1{tr.unit || '卷'}
                              </button>
                              <button
                                type="button"
                                onClick={() => onFinishLit(item.id, tr.litKey || 'primary')}
                                className="px-2 py-0.5 text-[11px] bg-zinc-100 text-zinc-700 rounded hover:bg-zinc-200"
                              >
                                全读
                              </button>
                            </>
                          ) : tr.isMain && !tr.isPartSegment ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onPlusMain(item.id)}
                                className="px-2 py-0.5 text-[11px] font-mono-num bg-zinc-900 text-white rounded hover:bg-zinc-700"
                              >
                                +1集
                              </button>
                              {tr.aired > tr.watched && (
                                <button
                                  type="button"
                                  onClick={() => onCatchUpMain(item.id)}
                                  className="px-2 py-0.5 text-[11px] bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-600 hover:text-white transition-colors"
                                >
                                  追平
                                </button>
                              )}
                            </>
                          ) : tr.isMain && tr.isPartSegment ? (
                            <>
                              <button
                                type="button"
                                onClick={() => onPlusPart(item.id, tr.partIdx || 1)}
                                className="px-2 py-0.5 text-[11px] font-mono-num bg-zinc-900 text-white rounded hover:bg-zinc-700"
                              >
                                +1集
                              </button>
                              {tr.aired > tr.watched && (
                                <button
                                  type="button"
                                  onClick={() => onCatchUpPart(item.id, tr.partIdx || 1)}
                                  className="px-2 py-0.5 text-[11px] bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-600 hover:text-white transition-colors"
                                >
                                  追平
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => onPlusTrackType(item.id, tr.key)}
                                className="px-2 py-0.5 text-[11px] font-mono-num bg-teal-600 text-white rounded hover:bg-teal-700"
                              >
                                +1
                              </button>
                              {tr.aired > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onFinishTrackType(item.id, tr.key)}
                                  className="px-2 py-0.5 text-[11px] bg-zinc-100 text-zinc-700 rounded hover:bg-zinc-200"
                                >
                                  全看
                                </button>
                              )}
                            </>
                          )
                        ) : (
                          <span className="text-[11px] text-emerald-700 font-medium">已完成</span>
                        )}
                      </div>
                    </div>

                    <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden relative">
                      {!tr.isLitOnly && (
                        <div
                          className={`absolute inset-y-0 left-0 ${barColors.aired} transition-all`}
                          style={{ width: `${airedPct}%` }}
                        />
                      )}
                      <div
                        className={`absolute inset-y-0 left-0 ${barColors.watched} transition-all`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    {tr.isLitOnly && tr.volumes && tr.volumes.length > 0 && (
                      <details className="pt-1 text-[11px] text-zinc-600">
                        <summary className="cursor-pointer font-medium text-zinc-700">
                          分卷目录（{volumeSummaryText(tr.volumes)}）
                        </summary>
                        <div className="mt-1.5 space-y-1 max-h-40 overflow-y-auto pr-1">
                          {normalizeVolumes(tr.volumes).map((v, vi) => {
                            const isRead = v.kind === '正卷' && vi < tr.watched;
                            return (
                              <div key={vi} className="flex items-start gap-1.5 py-0.5 border-b border-zinc-100 last:border-b-0">
                                <span className={isRead ? 'text-emerald-700 font-medium' : 'text-zinc-500'}>
                                  {isRead ? '✓' : '·'} {volumeLabel(v.kind, vi + 1, tr.unit)}
                                </span>
                                <span className="text-zinc-800">{v.name}</span>
                              </div>
                            );
                          })}
                        </div>
                      </details>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Compact Broadcast Mini Calendar & Schedule Summary */}
            {!item.isMediaOnly && (() => {
              const { year, month } = miniCalMonth;
              const firstDay = new Date(year, month, 1);
              const startOffset = (firstDay.getDay() + 6) % 7;
              const daysInMonth = new Date(year, month + 1, 0).getDate();
              const todayStr = formatDate(new Date());
              const ymPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;
              const monthEventKeys = Array.from(airDateMap.keys())
                .filter((k) => k.startsWith(ymPrefix))
                .sort();
              const startYm = parseYMFromStr(item.actualStartStr);
              const endYm = parseYMFromStr(item.endDateStr);
              const nowDate = new Date();
              const selectedDayEvents = selectedCalDate ? airDateMap.get(selectedCalDate) || [] : [];

              const shiftMonth = (delta: number) => {
                const d = new Date(year, month + delta, 1);
                setMiniCalMonth({ year: d.getFullYear(), month: d.getMonth() });
              };

              return (
                <div className="border border-zinc-200 rounded-xl p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-teal-600" />
                      播出日历与排期
                    </span>
                    <div className="flex items-center gap-1">
                      {startYm && (startYm.year !== year || startYm.month !== month) && (
                        <button
                          type="button"
                          onClick={() => setMiniCalMonth(startYm)}
                          className="px-1.5 py-0.5 text-[10px] rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-600"
                        >
                          首播月
                        </button>
                      )}
                      {(nowDate.getFullYear() !== year || nowDate.getMonth() !== month) && (
                        <button
                          type="button"
                          onClick={() =>
                            setMiniCalMonth({ year: nowDate.getFullYear(), month: nowDate.getMonth() })
                          }
                          className="px-1.5 py-0.5 text-[10px] rounded bg-rose-50 hover:bg-rose-100 text-rose-700"
                        >
                          本月
                        </button>
                      )}
                      {endYm &&
                        !item.isManualCompleted &&
                        (endYm.year !== year || endYm.month !== month) &&
                        (!startYm || endYm.year !== startYm.year || endYm.month !== startYm.month) && (
                          <button
                            type="button"
                            onClick={() => setMiniCalMonth(endYm)}
                            className="px-1.5 py-0.5 text-[10px] rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-600"
                          >
                            完结月
                          </button>
                        )}
                    </div>
                  </div>

                  {/* Month Navigation */}
                  <div className="flex items-center justify-between bg-zinc-50 border border-zinc-200/80 rounded-lg px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => shiftMonth(-1)}
                      className="p-1 rounded hover:bg-white text-zinc-500 hover:text-zinc-900 transition-colors"
                      aria-label="上一月"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <div className="font-mono-num text-xs font-semibold text-zinc-900">
                      {year}年 {month + 1}月
                      {monthEventKeys.length > 0 && (
                        <span
                          className="ml-1.5 text-[10px] font-normal text-teal-700 cursor-help"
                          title={`当前选中的这部作品在 ${year} 年 ${month + 1} 月共有 ${monthEventKeys.length} 个播出日（含正片或特典）`}
                        >
                          ({monthEventKeys.length}天有播)
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => shiftMonth(1)}
                      className="p-1 rounded hover:bg-white text-zinc-500 hover:text-zinc-900 transition-colors"
                      aria-label="下一月"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Mini 7-Column Calendar Grid (Monday First) */}
                  <div>
                    <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-zinc-400 mb-1">
                      {(['一', '二', '三', '四', '五', '六', '日'] as const).map((wd) => (
                        <div key={wd} className="py-0.5">
                          {wd}
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                      {Array.from({ length: startOffset }, (_, i) => (
                        <div key={`pad-${i}`} className="h-8" />
                      ))}
                      {Array.from({ length: daysInMonth }, (_, i) => {
                        const day = i + 1;
                        const dateKey = `${ymPrefix}-${String(day).padStart(2, '0')}`;
                        const evs = airDateMap.get(dateKey) || [];
                        const hasEvents = evs.length > 0;
                        const isToday = dateKey === todayStr;
                        const isSelected = dateKey === selectedCalDate;
                        const hasExtra = evs.some((e) => e.isExtra);
                        const allWatched = hasEvents && evs.every((e) => e.isWatched);
                        const hasAiredUnwatched = hasEvents && evs.some((e) => e.isAired && !e.isWatched);

                        const firstMain = evs.find((e) => !e.isExtra && typeof e.epNo === 'number');
                        const badgeText = firstMain
                          ? evs.filter((e) => !e.isExtra).length > 1
                            ? `${firstMain.epNo}~`
                            : `E${firstMain.epNo}`
                          : hasExtra
                          ? 'SP'
                          : '';

                        let cellTone = 'text-zinc-500 hover:bg-zinc-50';
                        if (hasEvents) {
                          if (allWatched) {
                            cellTone = 'bg-indigo-50 text-indigo-800 border-indigo-200 font-semibold';
                          } else if (hasAiredUnwatched) {
                            cellTone = 'bg-emerald-500 text-white border-emerald-600 font-semibold shadow-2xs';
                          } else if (hasExtra && !firstMain) {
                            cellTone = 'bg-violet-50 text-violet-800 border-violet-200 font-semibold';
                          } else {
                            cellTone = 'bg-sky-50 text-sky-800 border-sky-200 font-semibold';
                          }
                        }

                        return (
                          <button
                            key={dateKey}
                            type="button"
                            onClick={() => setSelectedCalDate(dateKey)}
                            title={
                              hasEvents
                                ? `${dateKey}: ${evs.map((e) => `${e.label}${e.time ? ` ${e.time}` : ''}`).join(' / ')}`
                                : dateKey
                            }
                            className={`h-8 rounded-lg border text-[11px] font-mono-num flex flex-col items-center justify-center leading-none transition-all ${
                              hasEvents ? '' : 'border-transparent'
                            } ${cellTone} ${isToday ? 'ring-1 ring-rose-400' : ''} ${
                              isSelected ? 'ring-2 ring-zinc-900 ring-offset-1' : ''
                            }`}
                          >
                            <span>{day}</span>
                            {badgeText && (
                              <span
                                className={`text-[8px] mt-0.5 leading-none ${
                                  hasAiredUnwatched && !allWatched ? 'text-emerald-50' : 'opacity-80'
                                }`}
                              >
                                {badgeText}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Color Legend + Selected Day Inline Detail */}
                  <div className="flex items-center justify-between flex-wrap gap-2 text-[10px] text-zinc-500 pt-0.5">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-indigo-200 border border-indigo-300" />
                        已看
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-emerald-500" />
                        可看
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-sky-200 border border-sky-300" />
                        待播
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-xs bg-violet-200 border border-violet-300" />
                        特典
                      </span>
                    </div>
                    {selectedCalDate && (
                      <span className="font-mono-num text-zinc-600">{selectedCalDate}</span>
                    )}
                  </div>

                  {selectedDayEvents.length > 0 && (
                    <div className="bg-zinc-50 border border-zinc-200/80 rounded-lg px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0 truncate text-zinc-800">
                        <span className="font-mono-num text-zinc-500 mr-1.5">{selectedCalDate.slice(5)}</span>
                        {selectedDayEvents.map((ev, idx) => (
                          <span key={idx} className="mr-1.5">
                            <strong className={ev.isExtra ? 'text-violet-700' : 'text-zinc-900'}>{ev.label}</strong>
                            {ev.time && <span className="font-mono-num text-zinc-500 ml-0.5">{ev.time}</span>}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => onTabChange('episodes')}
                        className="text-indigo-700 hover:text-indigo-900 font-medium shrink-0"
                      >
                        详情 →
                      </button>
                    </div>
                  )}

                  {/* Concise Schedule Summary */}
                  {!item.isManualCompleted && (
                    <div className="pt-2 border-t border-zinc-100 space-y-1.5">
                      <div className="flex justify-between text-zinc-600">
                        <span>首播日期</span>
                        <span className="font-mono-num text-zinc-900">
                          {item.actualStartStr} {item.actualStartWeekday} {item.effectivePremiereTime}
                        </span>
                      </div>
                      <div className="flex justify-between text-zinc-600">
                        <span>更新周期</span>
                        <span className="font-mono-num text-zinc-900">每 {item.cycle} 天</span>
                      </div>
                      <div className="flex justify-between text-zinc-600">
                        <span>预计完结</span>
                        <span className="font-mono-num text-zinc-900">
                          {item.endDateStr} {item.endWeekday} {item.finalRegularTime}
                        </span>
                      </div>
                      {item.hiatuses.length > 0 && (
                        <div className="pt-1 border-t border-zinc-100 text-amber-700">
                          断更记录：{item.hiatuses.length} 次（共顺延 {item.totalHiatusDays} 天）
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Subtle shortcut to view Adaptation Info */}
            {!item.isMediaOnly && item.adaptations.length > 0 && (
              <button
                type="button"
                onClick={() => onTabChange('info')}
                className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl border border-amber-200/80 bg-amber-50/50 hover:bg-amber-50 text-xs transition-colors"
              >
                <span className="inline-flex items-center gap-2 font-medium text-amber-900">
                  <BookMarked className="w-3.5 h-3.5 text-amber-600" />
                  改编自 {item.adaptations.length} 部系列原作
                </span>
                <span className="text-amber-700">查看详情 →</span>
              </button>
            )}
          </>
        )}

        {activeTab === 'episodes' && !item.isMediaOnly && (
          <div className="space-y-4">
            {/* Section 1: Main Episodes */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span className="inline-flex items-center gap-1.5 font-medium text-zinc-800">
                  <span className="w-1.5 h-3.5 rounded-full bg-indigo-500" />
                  正篇 · 共 {item.totalEp} 集（第{item.startEp}~{item.endEpNo}集），已播 {item.airedEp} 集
                </span>
                {hasAnyEpisodeInfo(item) && <span className="text-emerald-700 font-medium">已录详情</span>}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {Array.from({ length: item.totalEp }, (_, i) => {
                  const epNo = item.startEp + i;
                  const info = getEpisodeInfo(item, epNo);
                  const isWatched = i < item.watchedEp;
                  const isAired = epNo <= item.startEp + item.airedEp - 1;
                  const isEditing = editingTarget?.kind === 'main' && editingTarget.epNo === epNo;
                  const hasContent = Boolean(
                    info && (info.title || info.intro || info.notes.length > 0 || info.links.length > 0)
                  );

                  return (
                    <div
                      key={epNo}
                      onClick={() => setEditingTarget(isEditing ? null : { kind: 'main', epNo })}
                      className={`rounded-lg border p-2 cursor-pointer transition-all ${
                        isEditing
                          ? 'border-zinc-900 bg-zinc-50'
                          : isWatched
                          ? 'border-emerald-200 bg-emerald-50/50'
                          : 'border-zinc-200 bg-white hover:border-zinc-400'
                      } ${!isAired ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-mono-num font-semibold text-zinc-900">第{epNo}集</span>
                        <button
                          type="button"
                          disabled={!isAired}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!isAired) return;
                            const nextWatched = isWatched ? Math.max(0, epNo - item.startEp) : epNo - item.startEp + 1;
                            onSetWatchedEp(item.id, nextWatched);
                          }}
                          className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                            isWatched
                              ? 'bg-emerald-600 text-white'
                              : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 disabled:opacity-40'
                          }`}
                        >
                          {isWatched ? <Check className="w-3 h-3 inline" /> : '未看'}
                        </button>
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-500 truncate">
                        {info?.title || (hasContent ? '已录详情' : '点击编辑')}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Section 2: SP / OVA / OAD / Special Episodes */}
            <div className="pt-3 border-t border-zinc-200/80 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-teal-800">
                  <Sparkles className="w-3.5 h-3.5 text-teal-600" />
                  {item.extraEpisodes.length > 0
                    ? `SP / OVA / 特典 · 共 ${item.extraTotalCount} 集，已播 ${item.extraAiredCount} 集`
                    : 'SP / OVA / 特典（暂无）'}
                </span>
                <button
                  type="button"
                  onClick={() => onEdit(item)}
                  className="text-[11px] text-teal-700 hover:text-teal-900 hover:underline font-medium"
                >
                  {item.extraEpisodes.length > 0 ? '管理特典' : '+ 添加 SP / OVA'}
                </button>
              </div>

              {item.extraEpisodes.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {item.extraEpisodes.flatMap((ex) =>
                    Array.from({ length: ex.count }, (_, subIdx) => {
                      const subLabel = getExtraEpisodeSubLabel(ex, subIdx);
                      const detail = getExtraEpisodeDetail(ex, subIdx);
                      const isWatched = subIdx < ex.watched;
                      const isAired = subIdx < ex.airedCount;
                      const isEditing =
                        editingTarget?.kind === 'extra' &&
                        editingTarget.extraIdx === ex.idx &&
                        editingTarget.subIdx === subIdx;
                      const hasContent = Boolean(
                        detail.title || detail.intro || detail.notes.length > 0 || detail.links.length > 0
                      );
                      const typeBadgeClass =
                        ex.type === 'SP'
                          ? 'text-violet-700'
                          : ex.type === '特别篇'
                          ? 'text-sky-700'
                          : 'text-teal-700';

                      return (
                        <div
                          key={`extra-${ex.idx}-${subIdx}`}
                          onClick={() =>
                            setEditingTarget(
                              isEditing ? null : { kind: 'extra', extraIdx: ex.idx, subIdx }
                            )
                          }
                          className={`rounded-lg border p-2 cursor-pointer transition-all ${
                            isEditing
                              ? 'border-zinc-900 bg-zinc-50'
                              : isWatched
                              ? 'border-teal-200 bg-teal-50/50'
                              : 'border-zinc-200 bg-white hover:border-teal-300'
                          } ${!isAired ? 'opacity-50' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`text-xs font-mono-num font-semibold truncate ${typeBadgeClass}`}
                              title={`${subLabel}${ex.airDate ? ` · ${ex.airDate}` : ''}`}
                            >
                              {subLabel}
                            </span>
                            <button
                              type="button"
                              disabled={!isAired}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!isAired) return;
                                const nextWatched = isWatched ? subIdx : subIdx + 1;
                                onSetExtraWatched(item.id, ex.idx, nextWatched);
                              }}
                              className={`text-[10px] px-1.5 py-0.5 rounded font-medium shrink-0 ${
                                isWatched
                                  ? 'bg-teal-600 text-white'
                                  : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 disabled:opacity-40'
                              }`}
                            >
                              {isWatched ? <Check className="w-3 h-3 inline" /> : '未看'}
                            </button>
                          </div>
                          <div className="mt-1 text-[11px] text-zinc-500 truncate">
                            {detail.title || (ex.count > 1 && ex.title) || (hasContent ? '已录详情' : '点击编辑')}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Unified Episode Detail Editor (Main or Extra) */}
            {(editingMainInfo || (editingExtraObj && editingExtraDetail)) && (
              <div className="border border-zinc-300 rounded-xl p-4 bg-zinc-50/70 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <strong className="text-xs font-semibold text-zinc-900 truncate">
                      {editingMainInfo
                        ? `第 ${editingMainInfo.epNo} 集 详情编辑`
                        : `${editingExtraLabel} (${editingExtraObj?.type}) 详情编辑`}
                    </strong>
                    {editingExtraObj?.airDate && (
                      <span className="text-[10px] font-mono-num text-zinc-500 bg-white border border-zinc-200 px-1.5 py-0.5 rounded shrink-0">
                        {editingExtraObj.airDate}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingTarget(null)}
                    className="text-xs text-zinc-500 hover:text-zinc-900 shrink-0"
                  >
                    收起
                  </button>
                </div>

                <input
                  type="text"
                  value={editingMainInfo ? editingMainInfo.title : editingExtraDetail?.title || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingMainInfo) {
                      onUpdateEpisodeInfo(item.id, editingMainInfo.epNo, (prev) => ({ ...prev, title: val }));
                    } else if (editingExtraObj) {
                      onUpdateExtraEpisodeDetail(item.id, editingExtraObj.idx, editingExtraSubIdx, (prev) => ({
                        ...prev,
                        title: val,
                      }));
                    }
                  }}
                  placeholder="本集标题（可选）"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-400"
                />

                <textarea
                  rows={2}
                  value={editingMainInfo ? editingMainInfo.intro : editingExtraDetail?.intro || ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (editingMainInfo) {
                      onUpdateEpisodeInfo(item.id, editingMainInfo.epNo, (prev) => ({ ...prev, intro: val }));
                    } else if (editingExtraObj) {
                      onUpdateExtraEpisodeDetail(item.id, editingExtraObj.idx, editingExtraSubIdx, (prev) => ({
                        ...prev,
                        intro: val,
                      }));
                    }
                  }}
                  placeholder="本集简介（可选）"
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-400 resize-y"
                />

                <LinkListEditor
                  links={editingMainInfo ? editingMainInfo.links : editingExtraDetail?.links || []}
                  title="本集观看地址"
                  onChange={(nextLinks) => {
                    if (editingMainInfo) {
                      onUpdateEpisodeInfo(item.id, editingMainInfo.epNo, (prev) => ({ ...prev, links: nextLinks }));
                    } else if (editingExtraObj) {
                      onUpdateExtraEpisodeDetail(item.id, editingExtraObj.idx, editingExtraSubIdx, (prev) => ({
                        ...prev,
                        links: nextLinks,
                      }));
                    }
                  }}
                />

                <div className="space-y-1.5 pt-1">
                  {(editingMainInfo ? editingMainInfo.notes : editingExtraDetail?.notes || []).map((n, ni) => (
                    <div
                      key={ni}
                      className="flex items-start justify-between gap-2 text-xs bg-white border border-zinc-200 rounded px-2.5 py-1.5"
                    >
                      <span className="text-zinc-700">{n}</span>
                      <button
                        type="button"
                        onClick={() => {
                          if (editingMainInfo) {
                            onUpdateEpisodeInfo(item.id, editingMainInfo.epNo, (prev) => ({
                              ...prev,
                              notes: prev.notes.filter((_, idx) => idx !== ni),
                            }));
                          } else if (editingExtraObj) {
                            onUpdateExtraEpisodeDetail(item.id, editingExtraObj.idx, editingExtraSubIdx, (prev) => ({
                              ...prev,
                              notes: prev.notes.filter((_, idx) => idx !== ni),
                            }));
                          }
                        }}
                        className="text-zinc-400 hover:text-rose-600 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  <input
                    type="text"
                    value={newNoteText}
                    onChange={(e) => setNewNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newNoteText.trim()) {
                        e.preventDefault();
                        const text = newNoteText.trim();
                        setNewNoteText('');
                        if (editingMainInfo) {
                          onUpdateEpisodeInfo(item.id, editingMainInfo.epNo, (prev) => ({
                            ...prev,
                            notes: [...prev.notes, text],
                          }));
                        } else if (editingExtraObj) {
                          onUpdateExtraEpisodeDetail(item.id, editingExtraObj.idx, editingExtraSubIdx, (prev) => ({
                            ...prev,
                            notes: [...prev.notes, text],
                          }));
                        }
                      }
                    }}
                    placeholder="+ 添加本集备注，按回车提交"
                    className="w-full px-2.5 py-1.5 text-xs bg-white border border-dashed border-zinc-300 rounded-md focus:outline-none focus:border-zinc-500"
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'info' && (
          <div className="space-y-4">
            {/* Lineage & Timeline */}
            {(item.lineageChain?.length || item.storyTimelineDesc || item.spinoffAnchorNote || item.entryKind !== 'main') && (
              <div className="border border-zinc-200 rounded-xl p-4 space-y-2 text-xs">
                <div className="font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                  <GitBranch className="w-3.5 h-3.5 text-violet-600" />
                  系列时间线与衍生关系
                </div>
                {item.lineageChain && item.lineageChain.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-zinc-600">
                    <span>衍生路径：</span>
                    {item.lineageChain.map((p, idx) => (
                      <React.Fragment key={p.id}>
                        {idx > 0 && <span>→</span>}
                        <button
                          type="button"
                          onClick={() => onSelectAnime(p.id)}
                          className="text-zinc-900 underline decoration-zinc-300 underline-offset-2 font-medium"
                        >
                          {p.title}
                        </button>
                      </React.Fragment>
                    ))}
                    <span>→ 本作</span>
                  </div>
                )}
                {item.entryKind !== 'main' && (
                  <div className="text-zinc-500">
                    关系：{SPINOFF_RELATION_LABELS[item.spinoffRelationType] || '外传支线'}
                  </div>
                )}
                {item.storyTimelineDesc && <div className="text-zinc-600">{item.storyTimelineDesc}</div>}
                {item.spinoffAnchorNote && <div className="text-zinc-500">{item.spinoffAnchorNote}</div>}
              </div>
            )}

            {/* Adaptations (Primary home for source/adaptation data!) */}
            {!item.isMediaOnly && (
              <div className="border border-zinc-200 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                  <BookMarked className="w-3.5 h-3.5 text-amber-600" />
                  改编自系列原作
                </div>
                {item.adaptations.length === 0 ? (
                  <p className="text-xs text-zinc-400">暂无关联原作（可在编辑条目中绑定）</p>
                ) : (
                  <div className="space-y-2">
                    {item.adaptations.map((ad, idx) => {
                      const srcObj = sourceMap.get(ad.sourceId);
                      const volEntries = getVolEntries(srcObj).filter((en) => (ad.adaptedVolumes || []).includes(en.idx));
                      return (
                        <div key={idx} className="bg-amber-50/35 border border-amber-200/70 rounded-lg p-3 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-semibold text-zinc-900">
                                {ad.sourceType} · {ad.sourceTitle}
                              </div>
                              {ad.rangeText && (
                                <div className="text-xs font-mono-num text-zinc-600 mt-0.5">
                                  改编区间：{ad.rangeText} {ad.isDiscontinuous ? '（跳卷/非连续）' : ''}
                                </div>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => onJumpSource(ad.sourceId, ad.sourceTitle, item.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-amber-900 bg-white border border-amber-200 rounded hover:bg-amber-600 hover:text-white shrink-0 transition-colors"
                            >
                              定位原作 <ArrowUpRight className="w-3 h-3" />
                            </button>
                          </div>
                          {ad.note && <div className="text-[11px] text-zinc-500">{ad.note}</div>}
                          {volEntries.length > 0 && (
                            <div className="text-[11px] text-zinc-600 pt-1 border-t border-amber-200/50">
                              涉及卷目：{volEntries.map((en) => `${en.label}${en.name ? `《${en.name}》` : ''}`).join('、')}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Links */}
            <div className="border border-zinc-200 rounded-xl p-4 space-y-2">
              <div className="text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-sky-600" />
                观看 / 阅读链接
              </div>
              {item.resolvedLinks.length > 0 ? (
                <ReadLinks
                  links={item.resolvedLinks}
                  fallbackLabel={item.isMediaOnly ? '阅读' : '观看'}
                  localOpenMode={localOpenMode}
                  openerCfg={openerCfg}
                  onToast={onToast}
                />
              ) : (
                <p className="text-xs text-zinc-400">未添加链接</p>
              )}
            </div>

            {/* Voice Actors */}
            <div className="border border-zinc-200 rounded-xl p-4 space-y-2">
              <div className="text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                <Mic className="w-3.5 h-3.5 text-sky-600" />
                声优阵容
              </div>
              {item.voiceActors.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {item.voiceActors.map((va) => {
                    const active = selectedVoiceActors.includes(va);
                    return (
                      <button
                        key={va}
                        type="button"
                        onClick={() => onFilterByVoiceActor?.(va)}
                        className={`px-2.5 py-1 text-xs font-medium border rounded-md transition-colors ${
                          active
                            ? 'bg-sky-600 border-sky-600 text-white'
                            : 'bg-sky-50/70 border-sky-200/80 text-sky-900 hover:bg-sky-600 hover:text-white'
                        }`}
                        title={active ? `取消筛选声优「${va}」` : `加入多选筛选声优「${va}」`}
                      >
                        {va}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-zinc-400">未添加声优标签（可在编辑中补充）</p>
              )}
            </div>

            {/* Notes */}
            <div className="border border-zinc-200 rounded-xl p-4 space-y-2">
              <div className="text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 text-emerald-600" />
                备注
              </div>
              {item.displayNotes.length > 0 ? (
                <ul className="space-y-1 text-xs text-zinc-600">
                  {item.displayNotes.map((n, idx) => (
                    <li key={idx}>· {n}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-zinc-400">暂无备注</p>
              )}
            </div>

            {/* Quick Actions */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => onAddSubSpinoff(item)}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-zinc-50 hover:bg-violet-50 hover:text-violet-800 hover:border-violet-200 border border-zinc-200 rounded-lg transition-colors"
              >
                <GitBranch className="w-3.5 h-3.5 text-violet-600" /> 添加衍生外传
              </button>
              <button
                type="button"
                onClick={() => onAddPart(item.seriesName || item.title)}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-700 bg-zinc-50 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200 border border-zinc-200 rounded-lg transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-600" /> 同系列正传/外传
              </button>
              <button
                type="button"
                onClick={() => onEdit(item)}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg transition-colors"
              >
                <Pencil className="w-3.5 h-3.5 text-sky-300" /> 编辑条目
              </button>
              <button
                type="button"
                onClick={() => onDelete(item)}
                className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600" /> 删除条目
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};
