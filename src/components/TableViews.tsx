import React, { useEffect, useState } from 'react';
import {
  BookMarked,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import type { EnrichedAnime, EntryKind, OpenerConfig, SeriesSource, SortMode, ViewMode } from '../types';
import {
  buildTreeOrderedSeriesItems,
  compareItemsInGroup,
  entryKindLabel,
  hasAnyEpisodeInfo,
  mediaFormatLabel,
} from '../utils/metrics';
import { getSeriesSwatch, parseSeriesLevels } from '../utils/series';
import { ReadLinks } from './ReadLinks';
import { SeriesHierarchyIcon } from './SeriesHierarchyIcon';

interface TableViewsProps {
  viewMode: 'year' | 'series';
  items: EnrichedAnime[];
  seriesSources: SeriesSource[];
  sortBy: SortMode;
  selectedId: string;
  locatedId?: string;
  locateRequest?: { id: string; seq: number } | null;
  nowFormatted: string;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onSelect: (id: string, openEpisodeTab?: boolean) => void;
  onEdit: (item: EnrichedAnime) => void;
  onDelete: (item: EnrichedAnime) => void;
  onAddSubSpinoff: (item: EnrichedAnime) => void;
  onAddPart: (seriesName: string) => void;
  onFilterBySeries: (seriesName: string) => void;
  onPlusMain: (id: string) => void;
  onCatchUpMain: (id: string) => void;
  onPlusPart: (id: string, partIdx: number) => void;
  onCatchUpPart: (id: string, partIdx: number) => void;
  onPlusTrackType: (id: string, trackType: string) => void;
  onFinishTrackType: (id: string, trackType: string) => void;
  onPlusLit: (id: string, litKey: 'primary' | 'manga') => void;
  onFinishLit: (id: string, litKey: 'primary' | 'manga') => void;
  onOpenSeriesSourceModal: (seriesName: string) => void;
  onToast: (msg: string) => void;
}

const PAGE_SIZE = 40;

interface HierarchyVisual {
  level: 0 | 1 | 2;
  kindLabel: string;
  kindTextClass: string;
  rowBgClass: string;
  titleClass: string;
  iconKind: EntryKind;
}

function getHierarchyVisual(item: EnrichedAnime, treeIndentDepth?: number): HierarchyVisual {
  const effectiveDepth =
    typeof treeIndentDepth === 'number'
      ? Math.min(2, Math.max(0, treeIndentDepth))
      : item.entryKind === 'sub_spinoff'
      ? 2
      : item.entryKind === 'spinoff' || item.entryKind === 'movie'
      ? 1
      : 0;

  if (item.entryKind === 'movie') {
    return {
      level: effectiveDepth === 2 ? 2 : 1,
      kindLabel: entryKindLabel('movie'),
      kindTextClass: 'text-sky-700 font-semibold',
      rowBgClass: 'bg-sky-50/20 hover:bg-sky-50/45',
      titleClass: 'text-[13.5px] font-semibold text-zinc-800',
      iconKind: 'movie',
    };
  }

  if (item.entryKind === 'sub_spinoff' || effectiveDepth >= 2) {
    return {
      level: 2,
      kindLabel: entryKindLabel(item.entryKind),
      kindTextClass: 'text-amber-700 font-semibold',
      rowBgClass: 'bg-amber-50/25 hover:bg-amber-50/50',
      titleClass: 'text-[13px] font-medium text-zinc-700',
      iconKind: 'sub_spinoff',
    };
  }

  if (item.entryKind === 'spinoff' || effectiveDepth === 1) {
    return {
      level: 1,
      kindLabel: entryKindLabel(item.entryKind),
      kindTextClass: 'text-violet-700 font-semibold',
      rowBgClass: 'bg-violet-50/20 hover:bg-violet-50/45',
      titleClass: 'text-[13.5px] font-semibold text-zinc-800',
      iconKind: 'spinoff',
    };
  }

  return {
    level: 0,
    kindLabel: entryKindLabel('main'),
    kindTextClass: 'text-indigo-700 font-semibold',
    rowBgClass: 'bg-white hover:bg-indigo-50/25',
    titleClass: 'text-[14px] font-bold text-zinc-950',
    iconKind: 'main',
  };
}

export const TableViews: React.FC<TableViewsProps> = React.memo(({
  viewMode,
  items,
  seriesSources,
  sortBy,
  selectedId,
  locatedId,
  locateRequest,
  nowFormatted,
  localOpenMode,
  openerCfg,
  onSelect,
  onEdit,
  onDelete,
  onAddSubSpinoff,
  onAddPart,
  onFilterBySeries,
  onPlusMain,
  onCatchUpMain,
  onPlusPart,
  onCatchUpPart,
  onPlusTrackType,
  onFinishTrackType,
  onPlusLit,
  onFinishLit,
  onOpenSeriesSourceModal,
  onToast,
}) => {
  const [collapsedSeries, setCollapsedSeries] = useState<Set<string>>(new Set());
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!locateRequest?.id) return;
    const target = items.find((it) => it.id === locateRequest.id);
    if (!target) return;
    if (viewMode === 'series' && target.seriesName) {
      setCollapsedSeries((prev) => {
        if (!prev.has(target.seriesName)) return prev;
        const next = new Set(prev);
        next.delete(target.seriesName);
        return next;
      });
      setGroupLimits((prev) => {
        const key = `series:${target.seriesName}`;
        return prev[key] === Infinity ? prev : { ...prev, [key]: Infinity };
      });
    } else if (viewMode === 'year') {
      const yKey = `year:${target.groupYear || '未指定年份'}`;
      setGroupLimits((prev) => (prev[yKey] === Infinity ? prev : { ...prev, [yKey]: Infinity }));
    }
  }, [locateRequest, items, viewMode]);

  const toggleCollapse = (sName: string) => {
    setCollapsedSeries((prev) => {
      const next = new Set(prev);
      if (next.has(sName)) next.delete(sName);
      else next.add(sName);
      return next;
    });
  };

  const renderStatusText = (item: EnrichedAnime) => {
    if (item.isMediaOnly) {
      if (item.isLitDone) {
        return (
          <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            已读完
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1.5 text-amber-800">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
          {mediaFormatLabel(item.mediaFormat)}
        </span>
      );
    }
    if (item.status === '已看完') {
      return (
        <span className="inline-flex items-center gap-1.5 text-indigo-700/80">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
          已看完
        </span>
      );
    }
    if (item.isNotStartedYet) {
      return (
        <span className="inline-flex items-center gap-1.5 text-zinc-500">
          <span className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
          待开播
        </span>
      );
    }
    if (item.isReadyToBinge) {
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
          可开宰
        </span>
      );
    }
    if (item.status === '追更中') {
      return (
        <span className="inline-flex items-center gap-1.5 text-rose-600 font-semibold">
          <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
          追更中
        </span>
      );
    }
    if (item.status === '养肥中') {
      return (
        <div className="space-y-0.5">
          <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
            养肥中
          </span>
          {item.fatteningSubStatus && (
            <div className="text-[11px] text-zinc-400 pl-3">{item.fatteningSubStatus}</div>
          )}
        </div>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-zinc-400">
        <span className="w-1.5 h-1.5 rounded-full bg-zinc-300" />
        搁置
      </span>
    );
  };

  const trackBarColors = (
    item: EnrichedAnime,
    isMain: boolean,
    isLitOnly?: boolean
  ): { watched: string; aired: string } => {
    if (isLitOnly) return { watched: 'bg-amber-600', aired: 'bg-amber-200' };
    if (!isMain) return { watched: 'bg-teal-600', aired: 'bg-teal-200' };
    if (item.status === '已看完') return { watched: 'bg-indigo-600', aired: 'bg-indigo-200' };
    if (item.isReadyToBinge) return { watched: 'bg-emerald-600', aired: 'bg-emerald-200' };
    if (item.status === '追更中') return { watched: 'bg-rose-600', aired: 'bg-rose-200' };
    if (item.status === '养肥中') return { watched: 'bg-amber-600', aired: 'bg-amber-200' };
    return { watched: 'bg-zinc-600', aired: 'bg-zinc-300' };
  };

  const renderRow = (item: EnrichedAnime, hideSeriesTag: boolean, indentDepth = 0, watchGuideNo?: number) => {
    const isSelected = item.id === selectedId;
    const isLocated = item.id === locatedId;
    const swatch = getSeriesSwatch(item.seriesName);
    const vis = getHierarchyVisual(item, hideSeriesTag ? indentDepth : undefined);
    const mediaLabel = item.isMediaOnly ? mediaFormatLabel(item.mediaFormat) : '动画';
    const directParent =
      item.lineageChain && item.lineageChain.length > 0
        ? item.lineageChain[item.lineageChain.length - 1]
        : null;
    const seriesLevels = item.seriesName ? parseSeriesLevels(item.seriesName) : null;

    return (
      <tr
        key={item.id}
        data-anime-row-id={item.id}
        onClick={() => onSelect(item.id)}
        className={`border-b border-zinc-200/70 last:border-b-0 transition-colors cursor-pointer ${
          isLocated
            ? 'bg-indigo-50/90 ring-2 ring-inset ring-indigo-500'
            : isSelected
            ? 'bg-gradient-to-r from-indigo-100/75 via-sky-50/85 to-teal-50/45 shadow-[inset_0_1px_0_rgba(99,102,241,0.22),inset_0_-1px_0_rgba(99,102,241,0.22)]'
            : item.isUpdatingToday
            ? 'bg-rose-50/30 hover:bg-rose-50/50'
            : vis.rowBgClass
        }`}
      >
        {/* Column 1: ONLY 番剧名称、类型、观看网址 + clear series hierarchy distinction */}
        <td className="py-3.5 px-4 align-top">
          <div className="flex items-start gap-2.5 min-w-0">
            {/* Tree indentation & branch connectors for same-series levels */}
            {hideSeriesTag && vis.level > 0 && (
              <div className="flex items-start shrink-0 pt-1" aria-hidden="true">
                {vis.level >= 2 && (
                  <div className="w-5 h-6 flex justify-center">
                    <div className="w-px h-full bg-violet-200/90" />
                  </div>
                )}
                <div className="w-4 flex items-center justify-end">
                  <div
                    className={`w-3.5 h-3.5 border-l border-b rounded-bl-[4px] ${
                      vis.level >= 2 ? 'border-amber-400' : 'border-violet-300'
                    }`}
                  />
                </div>
              </div>
            )}

            {/* Year view slight visual indent for derived levels */}
            {!hideSeriesTag && vis.level > 0 && (
              <span
                className={`shrink-0 text-xs font-mono mt-0.5 ${
                  vis.level >= 2 ? 'pl-4 text-amber-500' : 'pl-1.5 text-violet-400'
                }`}
                aria-hidden="true"
              >
                ↳
              </span>
            )}

            {/* Unified series hierarchy level icon */}
            <SeriesHierarchyIcon kind={vis.iconKind} size="md" className="mt-0.5" />

            <div className="min-w-0 flex-1 space-y-1.5">
              {/* 1. 番剧名称 */}
              <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                {watchGuideNo && (
                  <span className="text-[11px] font-mono-num text-zinc-400 shrink-0">
                    {String(watchGuideNo).padStart(2, '0')}
                  </span>
                )}
                <span className={vis.titleClass}>{item.title}</span>
              </div>

              {/* 2. 类型 (with series hierarchy clarity) */}
              <div className="flex items-center flex-wrap gap-1.5 text-xs text-zinc-500">
                <span className={vis.kindTextClass}>{vis.kindLabel}</span>
                <span aria-hidden="true">·</span>
                <span>{mediaLabel}</span>
                {!hideSeriesTag && seriesLevels && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onFilterBySeries(item.seriesName);
                      }}
                      className="inline-flex items-center gap-1 text-zinc-600 hover:text-zinc-950 font-medium"
                    >
                      <span className="w-1.5 h-1.5 rounded-[2px] shrink-0" style={{ backgroundColor: swatch }} />
                      {seriesLevels.hasChild ? (
                        <span>
                          {seriesLevels.parent} / <span className="text-zinc-800">{seriesLevels.child}</span>
                        </span>
                      ) : (
                        <span>{seriesLevels.full}</span>
                      )}
                    </button>
                  </>
                )}
                {directParent && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[11px] text-zinc-400 truncate">
                      衍生自《
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect(directParent.id);
                        }}
                        className="text-zinc-600 hover:text-zinc-950 underline decoration-zinc-300 underline-offset-2"
                      >
                        {directParent.title}
                      </button>
                      》
                    </span>
                  </>
                )}
              </div>

              {/* 3. 观看网址 */}
              <div>
                {item.resolvedLinks.length > 0 ? (
                  <ReadLinks
                    links={item.resolvedLinks}
                    fallbackLabel="观看"
                    localOpenMode={localOpenMode}
                    openerCfg={openerCfg}
                    onToast={onToast}
                    maxVisible={2}
                    onLinkSelect={() => onSelect(item.id)}
                  />
                ) : (
                  <span className="text-[11px] text-zinc-300">暂无观看网址</span>
                )}
              </div>
            </div>
          </div>
        </td>

        {/* Column 2: Status */}
        <td className="py-3.5 px-3 align-top text-xs whitespace-nowrap">{renderStatusText(item)}</td>

        {/* Column 3: Progress Tracks */}
        <td className="py-3.5 px-3 align-top min-w-[260px]">
          <div className="space-y-2">
            {item.progressTracks.map((tr) => {
              const pct = tr.total > 0 ? Math.min(100, Math.round((tr.watched / tr.total) * 100)) : 0;
              const airedPct = tr.total > 0 ? Math.min(100, Math.round((tr.aired / tr.total) * 100)) : 0;
              const barColors = trackBarColors(item, tr.isMain, tr.isLitOnly);
              return (
                <div key={tr.key} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="font-medium text-zinc-800 shrink-0">{tr.label}</span>
                      <span className="font-mono-num text-zinc-500 truncate">
                        {tr.isMain && (tr.startEp || 1) > 1
                          ? `${tr.watched > 0 ? `第${tr.startEp}~${(tr.startEp || 1) + tr.watched - 1}集` : '未看'} / 共${tr.total}集`
                          : `${tr.watched}/${tr.total}${tr.unit || '集'}`}
                        {!tr.isLitOnly && ` (播${tr.aired})`}
                        {tr.isMain && hasAnyEpisodeInfo(item) && (
                          <span className="text-indigo-500 ml-1" title="已录入分集详情">
                            ●
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {tr.watched < tr.total ? (
                        tr.isLitOnly ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onPlusLit(item.id, tr.litKey || 'primary')}
                              className="px-1.5 py-0.5 text-[11px] font-mono-num bg-amber-50 hover:bg-amber-600 hover:text-white rounded text-amber-800 transition-colors"
                            >
                              +1{tr.unit || '卷'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onFinishLit(item.id, tr.litKey || 'primary')}
                              className="px-1.5 py-0.5 text-[11px] bg-zinc-100 hover:bg-zinc-900 hover:text-white rounded text-zinc-600 transition-colors"
                            >
                              全读
                            </button>
                          </>
                        ) : tr.isMain && !tr.isPartSegment ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onPlusMain(item.id)}
                              className="px-1.5 py-0.5 text-[11px] font-mono-num bg-zinc-100 hover:bg-zinc-900 hover:text-white rounded text-zinc-700 transition-colors"
                            >
                              +1集
                            </button>
                            {tr.aired > tr.watched && (
                              <button
                                type="button"
                                onClick={() => onCatchUpMain(item.id)}
                                className="px-1.5 py-0.5 text-[11px] bg-emerald-50 hover:bg-emerald-600 hover:text-white rounded text-emerald-700 transition-colors"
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
                              className="px-1.5 py-0.5 text-[11px] font-mono-num bg-zinc-100 hover:bg-zinc-900 hover:text-white rounded text-zinc-700 transition-colors"
                            >
                              +1集
                            </button>
                            {tr.aired > tr.watched && (
                              <button
                                type="button"
                                onClick={() => onCatchUpPart(item.id, tr.partIdx || 1)}
                                className="px-1.5 py-0.5 text-[11px] bg-emerald-50 hover:bg-emerald-600 hover:text-white rounded text-emerald-700 transition-colors"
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
                              className="px-1.5 py-0.5 text-[11px] font-mono-num bg-zinc-100 hover:bg-zinc-900 hover:text-white rounded text-zinc-700 transition-colors"
                            >
                              +1
                            </button>
                            {tr.aired > 0 && (
                              <button
                                type="button"
                                onClick={() => onFinishTrackType(item.id, tr.key)}
                                className="px-1.5 py-0.5 text-[11px] bg-teal-50 hover:bg-teal-600 hover:text-white rounded text-teal-700 transition-colors"
                              >
                                全看
                              </button>
                            )}
                          </>
                        )
                      ) : (
                        <span className="text-[11px] text-emerald-700 font-medium">已完</span>
                      )}
                    </div>
                  </div>
                  <div
                    onClick={(e) => {
                      if (!item.isMediaOnly) {
                        e.stopPropagation();
                        onSelect(item.id, true);
                      }
                    }}
                    title={item.isMediaOnly ? undefined : '点击在右侧检查器查看各集详情'}
                    className={`w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden relative ${
                      !item.isMediaOnly ? 'cursor-pointer hover:h-2 transition-all' : ''
                    }`}
                  >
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
                </div>
              );
            })}
          </div>
        </td>

        {/* Column 4: Stock & Forecast */}
        <td className="py-3.5 px-3 align-top text-xs whitespace-nowrap">
          {item.isMediaOnly ? (
            item.stockEp > 0 ? (
              <span className="text-amber-700 font-medium font-mono-num">待读 {item.stockEp}</span>
            ) : (
              <span className="text-zinc-400">已读平</span>
            )
          ) : (
            <div className="space-y-0.5">
              <div className={`font-mono-num ${item.stockEp > 0 ? 'text-emerald-700 font-semibold' : 'text-zinc-400'}`}>
                {item.stockEp > 0 ? `共囤 ${item.stockEp} 集` : '已追平 (0)'}
              </div>
              {item.bingeForecastText && <div className="text-[11px] text-zinc-500">{item.bingeForecastText}</div>}
            </div>
          )}
        </td>

        {/* Column 5: Start Date / Year */}
        <td className="py-3.5 px-3 align-top text-xs whitespace-nowrap font-mono-num">
          {item.isMediaOnly || item.isManualCompleted ? (
            <div>
              <div className="text-zinc-800">{item.startDisplayMain || '—'}</div>
              {item.startDisplaySub && <div className="text-[11px] text-zinc-400">{item.startDisplaySub}</div>}
            </div>
          ) : (
            <div>
              <div className="text-zinc-800">{item.actualStartStr}</div>
              <div className="text-[11px] text-zinc-500">
                {item.actualStartWeekday} {item.effectivePremiereTime}
              </div>
            </div>
          )}
        </td>

        {/* Column 6: Cycle / End */}
        <td className="py-3.5 px-3 align-top text-xs whitespace-nowrap font-mono-num">
          {item.isMediaOnly || item.isManualCompleted ? (
            <div className="text-zinc-500">{item.countdownText}</div>
          ) : (
            <div>
              <div className="text-zinc-800">{item.endDateStr}</div>
              <div className="text-[11px] text-zinc-500">
                每{item.cycle}天 · {item.countdownText}
              </div>
            </div>
          )}
        </td>

        {/* Column 7: Actions with semantic colored icons */}
        <td className="py-3.5 px-3 align-top whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onAddSubSpinoff(item)}
              title="为本作添加衍生外传"
              className="p-1.5 rounded text-violet-600 hover:text-violet-800 hover:bg-violet-50 transition-colors"
            >
              <GitBranch className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onAddPart(item.seriesName || item.title)}
              title="新增同系列正传/外传"
              className="p-1.5 rounded text-emerald-600 hover:text-emerald-800 hover:bg-emerald-50 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onEdit(item)}
              title="编辑"
              className="p-1.5 rounded text-sky-600 hover:text-sky-800 hover:bg-sky-50 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(item)}
              title="删除"
              className="p-1.5 rounded text-rose-500 hover:text-rose-700 hover:bg-rose-50 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </td>
      </tr>
    );
  };

  const renderTableShell = (rows: React.ReactNode) => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left min-w-[960px]">
        <thead>
          <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-medium text-zinc-500">
            <th className="py-2.5 px-4">番剧名称 / 类型 / 观看网址</th>
            <th className="py-2.5 px-3 w-28">状态</th>
            <th className="py-2.5 px-3 w-64">
              阅读与观看进度 <span className="font-mono-num text-zinc-400 font-normal">({nowFormatted})</span>
            </th>
            <th className="py-2.5 px-3 w-28">囤积与预测</th>
            <th className="py-2.5 px-3 w-28">首播 / 年月</th>
            <th className="py-2.5 px-3 w-36">预计完结</th>
            <th className="py-2.5 px-3 w-28">操作</th>
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );

  if (viewMode === 'series') {
    const seriesGroups = new Map<string, EnrichedAnime[]>();
    const standaloneItems: EnrichedAnime[] = [];
    items.forEach((item) => {
      if (item.seriesName) {
        if (!seriesGroups.has(item.seriesName)) seriesGroups.set(item.seriesName, []);
        seriesGroups.get(item.seriesName)!.push(item);
      } else {
        standaloneItems.push(item);
      }
    });

    const sortedSeriesNames = Array.from(seriesGroups.keys()).sort((a, b) => {
      const itemsA = seriesGroups.get(a)!;
      const itemsB = seriesGroups.get(b)!;
      if (sortBy === 'stockDesc') {
        const diff = itemsB.reduce((s, x) => s + x.stockEp, 0) - itemsA.reduce((s, x) => s + x.stockEp, 0);
        if (diff !== 0) return diff;
      }
      return Math.max(...itemsB.map((x) => x.updatedAt || 0)) - Math.max(...itemsA.map((x) => x.updatedAt || 0));
    });

    return (
      <div className="space-y-5">
        {sortedSeriesNames.map((sName) => {
          const treeItems = buildTreeOrderedSeriesItems(seriesGroups.get(sName)!, sortBy);
          const isCollapsed = collapsedSeries.has(sName);
          const attachedSources = seriesSources.filter((s) => (s.seriesName || '').trim() === sName);
          const gKey = `series:${sName}`;
          const lim = groupLimits[gKey] || PAGE_SIZE;
          const shown = treeItems.slice(0, lim);
          const rest = treeItems.length - shown.length;
          const swatch = getSeriesSwatch(sName);
          const seriesLevels = parseSeriesLevels(sName);

          return (
            <section key={sName} className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 bg-zinc-50/70 border-b border-zinc-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-[3px] shrink-0" style={{ backgroundColor: swatch }} />
                  <h3 className="font-semibold text-sm text-zinc-900 inline-flex items-center gap-1">
                    {seriesLevels.hasChild ? (
                      <>
                        <span className="text-zinc-500 font-medium">{seriesLevels.parent}</span>
                        <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />
                        <span>{seriesLevels.child}</span>
                      </>
                    ) : (
                      <span>{sName}</span>
                    )}
                  </h3>
                  <span className="text-xs text-zinc-500">
                    正传 {treeItems.filter((x) => x.entryKind === 'main').length} · 外传{' '}
                    {treeItems.filter((x) => x.entryKind === 'spinoff' || x.entryKind === 'sub_spinoff').length}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenSeriesSourceModal(sName)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-amber-800 bg-amber-50/70 border border-amber-200/80 rounded-md hover:bg-amber-100/80 transition-colors"
                  >
                    <BookMarked className="w-3.5 h-3.5 text-amber-600" />
                    系列原作 ({attachedSources.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleCollapse(sName)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-zinc-600 bg-white border border-zinc-200 rounded-md hover:bg-zinc-100"
                  >
                    {isCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    {isCollapsed ? '展开' : '折叠'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddPart(sName)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-white bg-zinc-900 rounded-md hover:bg-zinc-800"
                  >
                    <Plus className="w-3.5 h-3.5 text-emerald-400" /> 添加正传/外传
                  </button>
                </div>
              </div>

              {!isCollapsed && (
                <>
                  {renderTableShell(
                    shown.map((it) => (
                      <React.Fragment key={it.id}>
                        {it.isRootHead && (
                          <tr className="bg-indigo-50/40 border-b border-indigo-100/90">
                            <td colSpan={7} className="px-4 py-1.5 text-xs font-medium text-indigo-900/80">
                              <span className="inline-flex items-center gap-1.5">
                                <SeriesHierarchyIcon kind={it.entryKind} size="xs" />
                                {it.partNo && it.partNo > 0
                                  ? `第 ${it.partNo} 部主线分支 · ${it.title}${it.seriesPartLabel ? ` (${it.seriesPartLabel})` : ''}`
                                  : '未指定母作的外传 / 剧场版'}
                              </span>
                            </td>
                          </tr>
                        )}
                        {renderRow(it, true, it.treeIndentDepth || 0, it.watchGuideNo)}
                      </React.Fragment>
                    ))
                  )}
                  {rest > 0 && (
                    <div className="py-2.5 px-4 bg-zinc-50/50 border-t border-zinc-200 flex items-center justify-center gap-3 text-xs text-zinc-500">
                      <span>还有 {rest} 部未显示</span>
                      <button
                        type="button"
                        onClick={() => setGroupLimits((p) => ({ ...p, [gKey]: lim + PAGE_SIZE }))}
                        className="px-2.5 py-1 bg-white border border-zinc-200 rounded hover:bg-zinc-100"
                      >
                        显示更多
                      </button>
                      <button
                        type="button"
                        onClick={() => setGroupLimits((p) => ({ ...p, [gKey]: Infinity }))}
                        className="px-2.5 py-1 bg-white border border-zinc-200 rounded hover:bg-zinc-100"
                      >
                        全部显示
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          );
        })}

        {standaloneItems.length > 0 && (
          <section className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 bg-zinc-50/70 border-b border-zinc-200 flex items-center justify-between">
              <h3 className="font-semibold text-sm text-zinc-900">独立作品（未指定系列）</h3>
              <span className="text-xs text-zinc-500 font-mono-num">{standaloneItems.length} 部</span>
            </div>
            {renderTableShell(
              [...standaloneItems]
                .sort((a, b) => compareItemsInGroup(a, b, sortBy))
                .map((it) => renderRow(it, true))
            )}
          </section>
        )}
      </div>
    );
  }

  // Year View
  const groupsMap = new Map<string, EnrichedAnime[]>();
  items.forEach((item) => {
    const yKey = item.groupYear || '未指定年份';
    if (!groupsMap.has(yKey)) groupsMap.set(yKey, []);
    groupsMap.get(yKey)!.push(item);
  });

  const sortedYears = Array.from(groupsMap.keys()).sort((a, b) => {
    if (a === '未指定年份') return 1;
    if (b === '未指定年份') return -1;
    return parseInt(b, 10) - parseInt(a, 10);
  });

  return (
    <div className="space-y-5">
      {sortedYears.map((yearLabel) => {
        const list = [...groupsMap.get(yearLabel)!].sort((a, b) => compareItemsInGroup(a, b, sortBy));
        const gKey = `year:${yearLabel}`;
        const lim = groupLimits[gKey] || PAGE_SIZE;
        const shown = list.slice(0, lim);
        const rest = list.length - shown.length;

        return (
          <section key={yearLabel} className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            <div className="px-4 py-2.5 bg-zinc-50/70 border-b border-zinc-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-1.5 h-4 rounded-full bg-indigo-500/80" />
                <h3 className="font-semibold text-sm text-zinc-900">{yearLabel}</h3>
              </div>
              <span className="text-xs text-zinc-500 font-mono-num">{list.length} 部</span>
            </div>
            {renderTableShell(shown.map((it) => renderRow(it, false)))}
            {rest > 0 && (
              <div className="py-2.5 px-4 bg-zinc-50/50 border-t border-zinc-200 flex items-center justify-center gap-3 text-xs text-zinc-500">
                <span>还有 {rest} 部未显示</span>
                <button
                  type="button"
                  onClick={() => setGroupLimits((p) => ({ ...p, [gKey]: lim + PAGE_SIZE }))}
                  className="px-2.5 py-1 bg-white border border-zinc-200 rounded hover:bg-zinc-100"
                >
                  显示更多
                </button>
                <button
                  type="button"
                  onClick={() => setGroupLimits((p) => ({ ...p, [gKey]: Infinity }))}
                  className="px-2.5 py-1 bg-white border border-zinc-200 rounded hover:bg-zinc-100"
                >
                  全部显示
                </button>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
});
