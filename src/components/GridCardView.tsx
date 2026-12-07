import React, { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Plus, Sparkles } from 'lucide-react';
import type { EnrichedAnime } from '../types';
import { entryKindLabel, mediaFormatLabel } from '../utils/metrics';
import { getSeriesSwatch } from '../utils/series';
import { SeriesHierarchyIcon } from './SeriesHierarchyIcon';

interface GridCardViewProps {
  items: EnrichedAnime[];
  selectedId: string;
  locatedId?: string;
  locateRequest?: { id: string; seq: number } | null;
  onSelect: (id: string) => void;
  onOpenDetail?: (id: string) => void;
  onEdit: (item: EnrichedAnime) => void;
  onPlusMain: (id: string) => void;
  onPlusLit: (id: string, litKey: 'primary' | 'manga') => void;
  verticalShowcase: boolean;
  cardScale: number;
  cardWidth: number;
  cardHeight: number;
}

const GRID_PAGE_SIZE = 60;

export const GridCardView: React.FC<GridCardViewProps> = React.memo(({
  items,
  selectedId,
  locatedId,
  locateRequest,
  onSelect,
  onOpenDetail,
  onEdit,
  onPlusMain,
  onPlusLit,
  verticalShowcase,
  cardScale,
  cardWidth,
  cardHeight,
}) => {
  const [shownLimit, setShownLimit] = useState(GRID_PAGE_SIZE);

  useEffect(() => {
    const targetId = locateRequest?.id || locatedId;
    if (!targetId) return;
    const idx = items.findIndex((it) => it.id === targetId);
    if (idx >= shownLimit) {
      setShownLimit(Math.max(GRID_PAGE_SIZE, idx + 12));
    }
  }, [locateRequest, locatedId, items, shownLimit]);

  const visibleItems = useMemo(() => items.slice(0, shownLimit), [items, shownLimit]);
  const hiddenCount = Math.max(0, items.length - visibleItems.length);

  const statusStyle = (
    item: EnrichedAnime
  ): { text: string; tone: string; dot: string; bar: string; airedBar: string } => {
    if (item.isMediaOnly) {
      if (item.isLitDone) {
        return {
          text: '已读完',
          tone: 'text-emerald-700 font-medium',
          dot: 'bg-emerald-500',
          bar: 'bg-emerald-600',
          airedBar: 'bg-emerald-200',
        };
      }
      return {
        text: mediaFormatLabel(item.mediaFormat),
        tone: 'text-amber-800',
        dot: 'bg-amber-500',
        bar: 'bg-amber-600',
        airedBar: 'bg-amber-200',
      };
    }
    if (item.status === '已看完') {
      return {
        text: '已看完',
        tone: 'text-indigo-700/80',
        dot: 'bg-indigo-400',
        bar: 'bg-indigo-600',
        airedBar: 'bg-indigo-200',
      };
    }
    if (item.isNotStartedYet) {
      return {
        text: '待开播',
        tone: 'text-zinc-500',
        dot: 'bg-zinc-400',
        bar: 'bg-zinc-600',
        airedBar: 'bg-zinc-300',
      };
    }
    if (item.isReadyToBinge) {
      return {
        text: '可开宰',
        tone: 'text-emerald-700 font-semibold',
        dot: 'bg-emerald-500',
        bar: 'bg-emerald-600',
        airedBar: 'bg-emerald-200',
      };
    }
    if (item.status === '追更中') {
      return {
        text: '追更中',
        tone: 'text-rose-600 font-semibold',
        dot: 'bg-rose-500',
        bar: 'bg-rose-600',
        airedBar: 'bg-rose-200',
      };
    }
    if (item.status === '养肥中') {
      return {
        text: '养肥中',
        tone: 'text-amber-700 font-medium',
        dot: 'bg-amber-500',
        bar: 'bg-amber-600',
        airedBar: 'bg-amber-200',
      };
    }
    return {
      text: '搁置',
      tone: 'text-zinc-400',
      dot: 'bg-zinc-300',
      bar: 'bg-zinc-500',
      airedBar: 'bg-zinc-300',
    };
  };

  const titleFontSize = Math.round(18 + (cardScale - 24) * 0.25);
  const safeWidth = Math.max(180, Math.min(640, cardWidth));
  const safeHeight = Math.max(200, Math.min(640, cardHeight));
  const isCompact = safeHeight < 265;

  return (
    <div className="space-y-5">
      <div
        className="grid gap-4"
        style={{
          gridTemplateColumns: `repeat(auto-fill, minmax(min(${safeWidth}px, 100%), 1fr))`,
        }}
      >
        {visibleItems.map((item) => {
        const isSelected = item.id === selectedId;
        const isLocated = item.id === locatedId;
        const st = statusStyle(item);
        const swatch = getSeriesSwatch(item.seriesName);
        const primaryTrack = item.progressTracks[0];
        const canPlus = primaryTrack && primaryTrack.watched < primaryTrack.total;
        const pct =
          primaryTrack && primaryTrack.total > 0
            ? Math.min(100, Math.round((primaryTrack.watched / primaryTrack.total) * 100))
            : 0;
        const airedPct =
          primaryTrack && primaryTrack.total > 0
            ? Math.min(100, Math.round((primaryTrack.aired / primaryTrack.total) * 100))
            : 0;

        return (
          <article
            key={item.id}
            data-anime-card-id={item.id}
            onClick={() => onSelect(item.id)}
            style={{ height: `${safeHeight}px` }}
            className={`group bg-white rounded-xl border transition-all cursor-pointer flex flex-col justify-between min-w-0 overflow-hidden ${
              isCompact ? 'p-4' : 'p-5'
            } ${
              isLocated
                ? 'border-indigo-600 ring-2 ring-indigo-500 ring-offset-2 shadow-lg'
                : isSelected
                ? 'border-zinc-900 shadow-sm'
                : 'border-zinc-200/90 hover:border-zinc-400'
            }`}
          >
            {/* Top Header: Title + Row 1 (Series · EntryKind) + Row 2 (Watch Progress · Year) */}
            <div className="shrink-0">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-zinc-900 leading-snug line-clamp-1">
                  {item.title}
                </h3>
                {item.isUpdatingToday && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 shrink-0 whitespace-nowrap">
                    <Sparkles className="w-3 h-3 text-rose-500" />
                    今日更
                  </span>
                )}
              </div>

              {/* Row 1: Series & Entry Kind on the same line */}
              <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-zinc-500 min-w-0">
                <span className="inline-flex items-center gap-1 min-w-0 truncate">
                  {item.seriesName && (
                    <span className="w-1.5 h-1.5 rounded-[2px] shrink-0" style={{ backgroundColor: swatch }} />
                  )}
                  <span className="truncate">{item.seriesName || '独立作品'}</span>
                </span>
                <span aria-hidden="true" className="shrink-0">
                  ·
                </span>
                <span
                  className={`inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${
                    item.entryKind === 'main'
                      ? 'text-indigo-700 font-medium'
                      : item.entryKind === 'spinoff'
                      ? 'text-violet-700 font-medium'
                      : item.entryKind === 'sub_spinoff'
                      ? 'text-amber-700 font-medium'
                      : 'text-sky-700 font-medium'
                  }`}
                >
                  <SeriesHierarchyIcon kind={item.entryKind} size="xs" />
                  <span>{entryKindLabel(item.entryKind)}</span>
                </span>
              </div>

              {/* Row 2: Watching Progress & Year on the next line */}
              <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
                <div className="inline-flex items-center gap-1.5 min-w-0">
                  <span className={`inline-flex items-center gap-1 shrink-0 ${st.tone}`}>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                    {st.text}
                  </span>
                  <span aria-hidden="true" className="shrink-0 text-zinc-300">
                    ·
                  </span>
                  <span className="font-mono-num text-zinc-700 font-medium truncate">
                    {primaryTrack ? `${primaryTrack.watched}/${primaryTrack.total}${primaryTrack.unit || '集'}` : '0/0集'}
                  </span>
                  {!item.isMediaOnly && item.stockEp > 0 && (
                    <span className="text-zinc-400 shrink-0 tabular-nums">囤{item.stockEp}</span>
                  )}
                </div>
                {item.groupYear !== '未指定年份' && (
                  <span className="shrink-0 tabular-nums text-zinc-400">{item.groupYear}</span>
                )}
              </div>

              {/* Hairline Progress Indicator under Progress Row */}
              <div className="mt-2 w-full h-1 bg-zinc-100 rounded-full overflow-hidden relative">
                {!item.isMediaOnly && (
                  <div
                    className={`absolute inset-y-0 left-0 ${st.airedBar} transition-all duration-200`}
                    style={{ width: `${airedPct}%` }}
                  />
                )}
                <div
                  className={`absolute inset-y-0 left-0 ${st.bar} transition-all duration-200`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            {/* Middle Area: Only Story Timeline Description (truncated with ellipsis, no scrollbar) */}
            <div
              className={`border-y border-zinc-100 flex-1 min-h-0 flex overflow-hidden ${
                verticalShowcase ? 'items-start justify-end' : 'items-center'
              } ${isCompact ? 'my-2.5 py-2' : 'my-3.5 py-3'}`}
            >
              {item.storyTimelineDesc ? (
                <p
                  title={item.storyTimelineDesc}
                  className={
                    verticalShowcase
                      ? 'writing-vertical-rl font-editorial text-zinc-900 leading-relaxed tracking-wider max-h-full overflow-hidden select-text'
                      : 'font-editorial font-semibold text-zinc-900 leading-snug w-full break-words overflow-hidden select-text'
                  }
                  style={{
                    fontSize: `${verticalShowcase ? titleFontSize : Math.max(16, titleFontSize - 2)}px`,
                    display: '-webkit-box',
                    WebkitBoxOrient: 'vertical',
                    WebkitLineClamp: verticalShowcase
                      ? Math.max(2, Math.floor((safeWidth - (isCompact ? 32 : 40)) / Math.max(20, titleFontSize * 1.625)))
                      : Math.max(
                          2,
                          Math.floor(
                            Math.max(44, safeHeight - (isCompact ? 168 : 186)) /
                              Math.max(20, Math.max(16, titleFontSize - 2) * 1.38)
                          )
                        ),
                  }}
                >
                  {item.storyTimelineDesc}
                </p>
              ) : (
                <p className="font-editorial text-sm text-zinc-300">暂无时间线补充描述</p>
              )}
            </div>

            {/* Bottom Footer */}
            <div className="shrink-0 flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-zinc-500 font-mono-num">
                <span>{item.progressTracks.length} 条进度</span>
                {canPlus && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (item.isMediaOnly) onPlusLit(item.id, primaryTrack.litKey || 'primary');
                      else onPlusMain(item.id);
                    }}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-700 transition-colors"
                    title="进度 +1"
                  >
                    <Plus className="w-3 h-3 text-emerald-600 group-hover:text-emerald-500" />1{primaryTrack.unit || '集'}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (onOpenDetail) onOpenDetail(item.id);
                    else onSelect(item.id);
                  }}
                  className={`inline-flex items-center gap-1 font-medium transition-colors ${
                    isSelected ? 'text-rose-600' : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  {isSelected ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-rose-600" /> 详情中
                    </>
                  ) : (
                    <>+ 详情</>
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(item);
                  }}
                  className="p-1 text-zinc-400 hover:text-sky-600 rounded transition-colors"
                  title="编辑作品"
                >
                  <Pencil
                    className={`w-3.5 h-3.5 transition-colors ${
                      isSelected ? 'text-sky-600' : 'text-zinc-400 group-hover:text-zinc-600'
                    }`}
                  />
                </button>
              </div>
            </div>
          </article>
        );
      })}
      </div>

      {hiddenCount > 0 && (
        <div className="py-3 px-4 bg-white border border-zinc-200 rounded-xl flex items-center justify-center flex-wrap gap-3 text-xs text-zinc-500">
          <span>
            当前已渲染 <span className="font-mono-num text-zinc-800 font-medium">{visibleItems.length}</span> /{' '}
            <span className="font-mono-num">{items.length}</span> 部作品（按需分批渲染以保持流畅）
          </span>
          <button
            type="button"
            onClick={() => setShownLimit((prev) => prev + GRID_PAGE_SIZE)}
            className="px-3 py-1.5 bg-zinc-50 border border-zinc-200 rounded-lg text-zinc-800 font-medium hover:bg-zinc-100 transition-colors"
          >
            加载更多 (+{Math.min(GRID_PAGE_SIZE, hiddenCount)})
          </button>
          <button
            type="button"
            onClick={() => setShownLimit(Infinity)}
            className="px-3 py-1.5 bg-zinc-900 text-white rounded-lg font-medium hover:bg-zinc-800 transition-colors"
          >
            显示全部 ({items.length})
          </button>
        </div>
      )}
    </div>
  );
});
