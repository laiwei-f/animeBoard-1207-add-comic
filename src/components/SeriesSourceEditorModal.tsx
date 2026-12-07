import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, BookMarked, ChevronDown, ChevronRight, Plus, Trash2, X } from 'lucide-react';
import type { SeriesSource, VolKind, VolumeItem } from '../types';
import { normalizeLinkList } from '../utils/links';
import {
  assignSeriesThemes,
  getSeriesTheme,
  normalizeVolumes,
  parseSeriesLevels,
  readKindCount,
  readKindTotal,
  SOURCE_TYPES,
  SOURCE_UNITS,
  sourceProgressVerb,
  srcTotalCount,
  srcTotalWatched,
  syncLegacyWatchedFields,
  VOL_KINDS,
} from '../utils/series';
import { LinkListEditor } from './ReadLinks';
import { VolumeEditor } from './VolumeEditor';

const VOL_KIND_META: Record<
  VolKind,
  { badge: string; bar: string; card: string }
> = {
  正卷: {
    badge: 'bg-indigo-100/90 text-indigo-800 border-indigo-200/80',
    bar: '#4f46e5',
    card: 'bg-indigo-50/45 border-indigo-200/75',
  },
  前传: {
    badge: 'bg-sky-100/90 text-sky-800 border-sky-200/80',
    bar: '#0284c7',
    card: 'bg-sky-50/45 border-sky-200/75',
  },
  后传: {
    badge: 'bg-violet-100/90 text-violet-800 border-violet-200/80',
    bar: '#7c3aed',
    card: 'bg-violet-50/45 border-violet-200/75',
  },
  外传: {
    badge: 'bg-amber-100/90 text-amber-800 border-amber-200/80',
    bar: '#d97706',
    card: 'bg-amber-50/45 border-amber-200/75',
  },
  SP: {
    badge: 'bg-rose-100/90 text-rose-800 border-rose-200/80',
    bar: '#e11d48',
    card: 'bg-rose-50/45 border-rose-200/75',
  },
};

interface SeriesSourceEditorModalProps {
  open: boolean;
  onClose: () => void;
  seriesSources: SeriesSource[];
  seriesScope: string | null; // null = all, string = filter to parent/child series
  editSourceId: string | null; // if set, edit/create focused single source
  onSaveSources: (next: SeriesSource[]) => void;
  onToast: (msg: string) => void;
}

export const SeriesSourceEditorModal: React.FC<SeriesSourceEditorModalProps> = ({
  open,
  onClose,
  seriesSources,
  seriesScope,
  editSourceId,
  onSaveSources,
  onToast,
}) => {
  const [draft, setDraft] = useState<SeriesSource[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [revealedKindsById, setRevealedKindsById] = useState<Record<string, VolKind[]>>({});

  useEffect(() => {
    if (!open) return;
    const cloned: SeriesSource[] = seriesSources.map((s) =>
      syncLegacyWatchedFields({
        ...s,
        links: normalizeLinkList(s),
        volumes: normalizeVolumes(s.volumes),
      })
    );
    setDraft(cloned);
    const initRevealed: Record<string, VolKind[]> = {};
    cloned.forEach((s) => {
      const sVols = normalizeVolumes(s.volumes);
      initRevealed[s.id] = VOL_KINDS.filter(
        (k) => readKindTotal(s, k) > 0 || readKindCount(s, k) > 0 || sVols.some((v) => v.kind === k)
      );
    });
    setRevealedKindsById(initRevealed);
    if (editSourceId) {
      setExpandedIds(new Set([editSourceId]));
    } else if (seriesScope) {
      const ids = cloned
        .filter((s) => {
          const lvl = parseSeriesLevels(s.seriesName);
          return lvl.full === seriesScope || lvl.parent === seriesScope;
        })
        .map((s) => s.id);
      setExpandedIds(new Set(ids));
    } else {
      setExpandedIds(new Set(cloned.slice(0, 3).map((s) => s.id)));
    }
  }, [open, seriesSources, seriesScope, editSourceId]);

  const seriesThemeMap = useMemo(
    () => assignSeriesThemes(draft.map((s) => parseSeriesLevels(s.seriesName).parent)),
    [draft]
  );

  if (!open) return null;

  const visibleIndices: number[] = [];
  draft.forEach((s, idx) => {
    if (editSourceId) {
      if (s.id === editSourceId) visibleIndices.push(idx);
    } else if (seriesScope) {
      const lvl = parseSeriesLevels(s.seriesName);
      if (lvl.full === seriesScope || lvl.parent === seriesScope) visibleIndices.push(idx);
    } else {
      visibleIndices.push(idx);
    }
  });

  const addNewSource = (presetSeries?: string) => {
    const id = `src-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const newSrc: SeriesSource = {
      id,
      seriesName: presetSeries || seriesScope || '',
      type: '轻小说',
      title: '',
      status: '连载中',
      unit: '卷',
      watched: 0,
      total: 1,
      links: [],
      note: '',
      volumes: [{ kind: '正卷', name: '', intro: '', date: '', links: [], read: false, notes: [] }],
    };
    setDraft((prev) => [newSrc, ...prev]);
    setRevealedKindsById((prev) => ({ ...prev, [id]: ['正卷'] }));
    setExpandedIds((prev) => new Set(prev).add(id));
  };

  const updateSrc = (idx: number, patch: Partial<SeriesSource>) => {
    setDraft((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const merged = { ...item, ...patch };
        return syncLegacyWatchedFields(merged);
      })
    );
  };

  const updateSrcKindTotal = (idx: number, kind: VolKind, rawTotal: number) => {
    setDraft((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const vols = normalizeVolumes(item.volumes);
        const rowCnt = vols.filter((v) => v.kind === kind).length;
        const nextVal = Math.max(rowCnt, Math.max(0, Math.floor(Number(rawTotal) || 0)));
        const nextTotalByKind: Record<string, number> = {
          ...(item.totalByKind || {}),
          [kind]: nextVal,
        };
        return syncLegacyWatchedFields({
          ...item,
          totalByKind: nextTotalByKind,
          total: kind === '正卷' ? nextVal : item.total,
        });
      })
    );
  };

  const updateSrcKindWatched = (idx: number, kind: VolKind, rawWatched: number) => {
    setDraft((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const vols = normalizeVolumes(item.volumes);
        const kindRowCnt = vols.filter((v) => v.kind === kind).length;
        const nextVal = Math.max(0, Math.floor(Number(rawWatched) || 0));

        if (kindRowCnt > 0) {
          const capped = Math.min(nextVal, kindRowCnt);
          let seen = 0;
          const nextVols = vols.map((v) => {
            if (v.kind !== kind) return v;
            seen += 1;
            return { ...v, read: seen <= capped };
          });
          return syncLegacyWatchedFields({
            ...item,
            volumes: nextVols,
          });
        }

        const curTotal = readKindTotal(item, kind);
        const nextTotal = Math.max(curTotal, nextVal);
        const nextTotalByKind: Record<string, number> = {
          ...(item.totalByKind || {}),
          [kind]: nextTotal,
        };
        const nextWatchedByKind: Record<string, number> = {
          ...(item.watchedByKind || {}),
          [kind]: nextVal,
        };
        return syncLegacyWatchedFields({
          ...item,
          totalByKind: nextTotalByKind,
          total: kind === '正卷' ? nextTotal : item.total,
          watchedByKind: nextWatchedByKind,
          watched: kind === '正卷' ? nextVal : item.watched,
        });
      })
    );
  };

  const updateSrcVolumes = (idx: number, nextVolsRaw: VolumeItem[]) => {
    setDraft((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const prevVols = normalizeVolumes(item.volumes);
        const nextVols = normalizeVolumes(nextVolsRaw);
        const nextTotalByKind: Record<string, number> = {};
        VOL_KINDS.forEach((k) => {
          const prevRowCnt = prevVols.filter((v) => v.kind === k).length;
          const nextRowCnt = nextVols.filter((v) => v.kind === k).length;
          const prevTotal = readKindTotal(item, k);
          if (nextRowCnt > prevTotal) {
            nextTotalByKind[k] = nextRowCnt;
          } else if (nextRowCnt < prevRowCnt && prevTotal === prevRowCnt) {
            nextTotalByKind[k] = nextRowCnt;
          } else {
            nextTotalByKind[k] = Math.max(nextRowCnt, prevTotal);
          }
        });
        return syncLegacyWatchedFields({
          ...item,
          volumes: nextVols,
          totalByKind: nextTotalByKind,
          total: nextTotalByKind['正卷'] || 0,
        });
      })
    );
  };

  const addSrcKind = (idx: number, srcId: string, kind: VolKind) => {
    setRevealedKindsById((prev) => {
      const cur = prev[srcId] || [];
      if (cur.includes(kind)) return prev;
      return { ...prev, [srcId]: [...cur, kind] };
    });
    setDraft((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const curTotal = readKindTotal(item, kind);
        if (curTotal > 0) return item;
        const nextTotalByKind: Record<string, number> = {
          ...(item.totalByKind || {}),
          [kind]: 1,
        };
        return syncLegacyWatchedFields({
          ...item,
          totalByKind: nextTotalByKind,
          total: kind === '正卷' ? 1 : item.total,
        });
      })
    );
  };

  const removeEmptySrcKind = (idx: number, srcId: string, kind: VolKind) => {
    setRevealedKindsById((prev) => ({
      ...prev,
      [srcId]: (prev[srcId] || []).filter((k) => k !== kind),
    }));
    setDraft((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const vols = normalizeVolumes(item.volumes);
        if (vols.some((v) => v.kind === kind)) return item;
        const nextTotalByKind: Record<string, number> = {
          ...(item.totalByKind || {}),
          [kind]: 0,
        };
        const nextWatchedByKind: Record<string, number> = {
          ...(item.watchedByKind || {}),
          [kind]: 0,
        };
        return syncLegacyWatchedFields({
          ...item,
          totalByKind: nextTotalByKind,
          total: kind === '正卷' ? 0 : item.total,
          watchedByKind: nextWatchedByKind,
          watched: kind === '正卷' ? 0 : item.watched,
        });
      })
    );
  };

  const removeSrc = (idx: number) => {
    setDraft((prev) => prev.filter((_, i) => i !== idx));
  };

  const moveSrc = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = draft
      .filter((s) => (s.title || '').trim() || (s.seriesName || '').trim())
      .map((s) =>
        syncLegacyWatchedFields({
          ...s,
          seriesName: (s.seriesName || '').trim(),
          title: (s.title || '').trim() || '未命名原作',
          links: normalizeLinkList(s).filter((l) => l.url),
          volumes: normalizeVolumes(s.volumes),
        })
      );
    onSaveSources(cleaned);
    onToast('系列原作书架已保存');
    onClose();
  };

  const seriesNamesDatalist = Array.from(new Set(draft.map((s) => s.seriesName).filter(Boolean)));

  return (
    <div
      className="fixed inset-0 z-[55] bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white/95 backdrop-blur-xl border border-zinc-200/90 rounded-2xl w-full max-w-4xl h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-zinc-200/80 bg-white/80 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-200/80 flex items-center justify-center shrink-0">
              <BookMarked className="w-4.5 h-4.5 text-amber-600" />
            </div>
            <div>
              <h3 className="font-editorial text-lg font-bold text-zinc-900">
                {editSourceId
                  ? '编辑原作条目'
                  : seriesScope
                  ? `管理系列原作 · ${seriesScope}`
                  : '系列原作书架管理'}
              </h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                支持 `大系列/子系列` 二级归类，并可逐卷记录名称、发售日、阅读链接与已读勾选
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!editSourceId && (
              <>
                <button
                  type="button"
                  onClick={() => setExpandedIds(new Set(visibleIndices.map((i) => draft[i].id)))}
                  className="px-2.5 py-1 text-xs bg-white border border-zinc-200 rounded-md hover:bg-zinc-50 text-zinc-700"
                >
                  全部展开
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedIds(new Set())}
                  className="px-2.5 py-1 text-xs bg-white border border-zinc-200 rounded-md hover:bg-zinc-50 text-zinc-700"
                >
                  全部收起
                </button>
                <button
                  type="button"
                  onClick={() => addNewSource()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800"
                >
                  <Plus className="w-3.5 h-3.5" /> 新增原作
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <datalist id="src-mgr-series-list">
          {seriesNamesDatalist.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        <div className="relative flex-1 min-h-0 overflow-hidden bg-gradient-to-br from-indigo-100/40 via-stone-50 to-amber-100/35">
          <div
            className="pointer-events-none absolute -top-20 -left-16 w-72 h-72 rounded-full bg-indigo-200/35 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute top-1/3 -right-16 w-80 h-80 rounded-full bg-rose-200/30 blur-3xl"
            aria-hidden="true"
          />
          <div
            className="pointer-events-none absolute -bottom-20 left-1/3 w-72 h-72 rounded-full bg-teal-200/30 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative h-full overflow-y-auto p-6 space-y-4">
          {visibleIndices.length === 0 ? (
            <div className="text-center py-12 text-xs text-zinc-400 space-y-3">
              <p>当前范围内暂无原作记录。</p>
              <button
                type="button"
                onClick={() => addNewSource()}
                className="px-3.5 py-1.5 bg-zinc-900 text-white rounded-lg hover:bg-zinc-800"
              >
                + 添加第一部原作
              </button>
            </div>
          ) : (
            visibleIndices.map((idx) => {
              const src = draft[idx];
              const isOpen = expandedIds.has(src.id);
              const vols = normalizeVolumes(src.volumes);
              const parentSeries = parseSeriesLevels(src.seriesName).parent;
              const theme = seriesThemeMap.get(parentSeries) || getSeriesTheme(parentSeries);
              const totalAll = srcTotalCount(src);
              const watchedAll = srcTotalWatched(src);
              const verb = sourceProgressVerb(src.type);
              const kindSummary = VOL_KINDS.map((k) => {
                const tot = readKindTotal(src, k);
                if (!tot) return '';
                return `${k} ${readKindCount(src, k)}/${tot}`;
              })
                .filter(Boolean)
                .join(' · ');

              return (
                <div
                  key={src.id}
                  style={{
                    background: theme.sectionBg,
                    borderColor: theme.sectionBorder,
                    boxShadow:
                      'inset 0 1px 0 rgba(255,255,255,0.85), 0 8px 22px -10px rgba(15,23,42,0.1)',
                  }}
                  className="border-[1.5px] rounded-2xl overflow-hidden backdrop-blur-md transition-all"
                >
                  <div
                    onClick={() => toggleExpand(src.id)}
                    style={{
                      backgroundColor: theme.headerBg,
                      borderColor: theme.sectionBorder,
                    }}
                    className={`px-4 py-3 flex items-center justify-between gap-2 cursor-pointer backdrop-blur-md ${
                      isOpen ? 'border-b' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-zinc-600 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-zinc-600 shrink-0" />
                      )}
                      <span
                        className="w-1.5 h-4 rounded-full shrink-0"
                        style={{ backgroundColor: theme.accent }}
                      />
                      <span className="text-xs font-semibold text-zinc-900 truncate">
                        {src.title || '（未命名原作）'}
                      </span>
                      <span
                        style={{ backgroundColor: theme.badgeBg, color: theme.badgeText }}
                        className="text-[11px] font-medium px-2 py-0.5 rounded-md shrink-0"
                      >
                        {src.seriesName || '未分组'} · {src.type} · {src.status}
                      </span>
                      <span className="text-[11px] font-mono-num text-zinc-600 truncate hidden sm:inline">
                        (总 {watchedAll}/{totalAll}
                        {src.unit}
                        {kindSummary ? ` · ${kindSummary}` : ''})
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                      {!editSourceId && (
                        <>
                          <button
                            type="button"
                            onClick={() => moveSrc(idx, -1)}
                            disabled={idx === 0}
                            className="p-1 text-zinc-500 hover:text-zinc-900 hover:bg-white/60 rounded disabled:opacity-30"
                            title="上移"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveSrc(idx, 1)}
                            disabled={idx === draft.length - 1}
                            className="p-1 text-zinc-500 hover:text-zinc-900 hover:bg-white/60 rounded disabled:opacity-30"
                            title="下移"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => removeSrc(idx)}
                        className="p-1 text-zinc-500 hover:text-red-600 hover:bg-white/60 rounded"
                        title="删除此原作"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="p-4 space-y-3 text-xs bg-white/55 backdrop-blur-sm">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <label className="space-y-1">
                          <span className="text-zinc-600 font-medium">所属系列（支持 大系列/子系列）</span>
                          <input
                            type="text"
                            list="src-mgr-series-list"
                            value={src.seriesName}
                            onChange={(e) => updateSrc(idx, { seriesName: e.target.value })}
                            placeholder="如：魔法禁书目录/旧约"
                            className="w-full px-2.5 py-1.5 bg-white/90 border border-zinc-200/90 rounded-md focus:outline-none focus:border-zinc-400"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="text-zinc-600 font-medium">原作标题</span>
                          <input
                            type="text"
                            value={src.title}
                            onChange={(e) => updateSrc(idx, { title: e.target.value })}
                            placeholder="如：魔法禁书目录（旧约）"
                            className="w-full px-2.5 py-1.5 bg-white/90 border border-zinc-200/90 rounded-md focus:outline-none focus:border-zinc-400"
                          />
                        </label>
                        <div className="grid grid-cols-3 gap-2">
                          <label className="space-y-1">
                            <span className="text-zinc-600 font-medium">载体</span>
                            <select
                              value={src.type}
                              onChange={(e) => {
                                const info = SOURCE_TYPES.find((x) => x.value === e.target.value);
                                updateSrc(idx, { type: e.target.value, unit: info ? info.unit : src.unit });
                              }}
                              className="w-full px-2 py-1.5 bg-white/90 border border-zinc-200/90 rounded-md focus:outline-none focus:border-zinc-400"
                            >
                              {SOURCE_TYPES.map((t) => (
                                <option key={t.value} value={t.value}>
                                  {t.label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600 font-medium">状态</span>
                            <select
                              value={src.status}
                              onChange={(e) => updateSrc(idx, { status: e.target.value })}
                              className="w-full px-2 py-1.5 bg-white/90 border border-zinc-200/90 rounded-md focus:outline-none focus:border-zinc-400"
                            >
                              <option value="连载中">连载中</option>
                              <option value="已完结">已完结</option>
                              <option value="休刊中">休刊中</option>
                            </select>
                          </label>
                          <label className="space-y-1">
                            <span className="text-zinc-600 font-medium">单位</span>
                            <select
                              value={src.unit}
                              onChange={(e) => updateSrc(idx, { unit: e.target.value })}
                              className="w-full px-2 py-1.5 bg-white/90 border border-zinc-200/90 rounded-md focus:outline-none focus:border-zinc-400"
                            >
                              {SOURCE_UNITS.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>

                      {/* 总卷数（正卷与各类特别篇之和） & 简介 */}
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                        <div className="sm:col-span-3 bg-white/85 border border-zinc-200/90 rounded-lg px-3 py-2 flex flex-col justify-between">
                          <span className="text-[11px] text-zinc-500 font-medium">
                            总{src.unit}数（全部类型之和）
                          </span>
                          <div className="text-base font-bold font-mono-num text-zinc-900 mt-0.5">
                            {totalAll}{' '}
                            <span className="text-xs font-normal text-zinc-500">{src.unit}</span>
                          </div>
                          <span className="text-[10px] font-mono-num text-zinc-500 truncate mt-0.5">
                            {VOL_KINDS.map((k) => {
                              const t = readKindTotal(src, k);
                              return t > 0 ? `${k} ${t}` : '';
                            })
                              .filter(Boolean)
                              .join(' + ') || `暂无${src.unit}数`}
                          </span>
                        </div>

                        <div className="sm:col-span-3 bg-white/85 border border-zinc-200/90 rounded-lg px-3 py-2 flex flex-col justify-between">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] text-zinc-500 font-medium">
                              总{verb}{src.unit}数
                            </span>
                            <span className="text-[10px] font-mono-num font-semibold text-zinc-600">
                              {totalAll > 0 ? Math.min(100, Math.round((watchedAll / totalAll) * 100)) : 0}%
                            </span>
                          </div>
                          <div className="text-base font-bold font-mono-num text-zinc-900 mt-0.5">
                            {watchedAll}
                            <span className="text-xs font-normal text-zinc-400">
                              {' '}
                              / {totalAll} {src.unit}
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-zinc-200/80 rounded-full overflow-hidden mt-1">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${
                                  totalAll > 0 ? Math.min(100, Math.round((watchedAll / totalAll) * 100)) : 0
                                }%`,
                                backgroundColor: theme.barBg,
                              }}
                            />
                          </div>
                        </div>

                        <label className="sm:col-span-6 space-y-1 flex flex-col justify-center">
                          <span className="text-zinc-600 font-medium">简介 / 备注</span>
                          <input
                            type="text"
                            value={src.note || ''}
                            onChange={(e) => updateSrc(idx, { note: e.target.value })}
                            placeholder="如：改编范围、版本说明…"
                            className="w-full px-2.5 py-2 bg-white/90 border border-zinc-200/90 rounded-md focus:outline-none focus:border-zinc-400"
                          />
                        </label>
                      </div>

                      {/* 各类型分卷数量 & 已读数量分开显示与编辑（仅展示实际存在的类型，防止误触） */}
                      {(() => {
                        const revealed = revealedKindsById[src.id] || [];
                        const activeKinds = VOL_KINDS.filter(
                          (kind) =>
                            readKindTotal(src, kind) > 0 ||
                            readKindCount(src, kind) > 0 ||
                            vols.some((v) => v.kind === kind) ||
                            revealed.includes(kind)
                        );
                        const inactiveKinds = VOL_KINDS.filter((kind) => !activeKinds.includes(kind));

                        return (
                          <div className="bg-white/75 border border-zinc-200/85 rounded-xl p-3 space-y-2.5">
                            <div className="flex items-center justify-between flex-wrap gap-2">
                              <span className="text-[11px] font-semibold text-zinc-700">
                                分类型{src.unit}数与{verb}明细（仅显示已有类型 · 自动汇总为总{src.unit}数）
                              </span>
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] font-mono-num text-zinc-500">
                                  已记录分卷明细：{vols.length} 条
                                </span>
                                {inactiveKinds.length > 0 && (
                                  <select
                                    value=""
                                    onChange={(e) => {
                                      const val = e.target.value as VolKind;
                                      if (val) addSrcKind(idx, src.id, val);
                                    }}
                                    className="px-2 py-0.5 text-[11px] bg-white border border-zinc-200 rounded-md text-zinc-700 hover:border-zinc-400 focus:outline-none cursor-pointer"
                                  >
                                    <option value="">+ 添加分卷类型…</option>
                                    {inactiveKinds.map((k) => (
                                      <option key={k} value={k}>
                                        {k}
                                      </option>
                                    ))}
                                  </select>
                                )}
                              </div>
                            </div>

                            {activeKinds.length === 0 ? (
                              <div className="text-center py-3 text-[11px] text-zinc-400 border border-dashed border-zinc-200 rounded-lg bg-white/50">
                                暂无分卷数据，请从右上角「+ 添加分卷类型」添加（如 正卷 / SP），或在下方目录中新增。
                              </div>
                            ) : (
                              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2">
                                {activeKinds.map((kind) => {
                                  const kindTotal = readKindTotal(src, kind);
                                  const kindRead = readKindCount(src, kind);
                                  const kindRows = vols.filter((v) => v.kind === kind).length;
                                  const kindPct =
                                    kindTotal > 0 ? Math.min(100, Math.round((kindRead / kindTotal) * 100)) : 0;
                                  const meta = VOL_KIND_META[kind];

                                  return (
                                    <div
                                      key={kind}
                                      className={`border rounded-lg p-2 space-y-1.5 ${meta.card}`}
                                    >
                                      <div className="flex items-center justify-between gap-1">
                                        <span
                                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${meta.badge}`}
                                        >
                                          {kind}
                                        </span>
                                        <div className="flex items-center gap-1">
                                          <span className="text-[11px] font-mono-num font-semibold text-zinc-800">
                                            {kindRead}/{kindTotal}
                                            {src.unit}
                                          </span>
                                          {kindRows === 0 && (
                                            <button
                                              type="button"
                                              onClick={() => removeEmptySrcKind(idx, src.id, kind)}
                                              className="p-0.5 text-zinc-400 hover:text-red-600 rounded"
                                              title={`移除「${kind}」类型`}
                                            >
                                              <X className="w-3 h-3" />
                                            </button>
                                          )}
                                        </div>
                                      </div>

                                      <div className="grid grid-cols-2 gap-1.5">
                                        <label className="space-y-0.5">
                                          <span className="block text-[10px] text-zinc-500">总{src.unit}数</span>
                                          <input
                                            type="number"
                                            min={kindRows}
                                            value={kindTotal}
                                            onChange={(e) =>
                                              updateSrcKindTotal(idx, kind, Number(e.target.value) || 0)
                                            }
                                            title={
                                              kindRows > 0
                                                ? `下方分卷目录已有 ${kindRows} 条${kind}`
                                                : `设置${kind}总${src.unit}数`
                                            }
                                            className="w-full px-1.5 py-1 text-[11px] bg-white/95 border border-zinc-200/90 rounded font-mono-num focus:outline-none focus:border-zinc-400"
                                          />
                                        </label>
                                        <label className="space-y-0.5">
                                          <span className="block text-[10px] text-zinc-500">{verb}{src.unit}数</span>
                                          <input
                                            type="number"
                                            min={0}
                                            max={kindRows > 0 ? kindRows : undefined}
                                            value={kindRead}
                                            onChange={(e) =>
                                              updateSrcKindWatched(idx, kind, Number(e.target.value) || 0)
                                            }
                                            title={
                                              kindRows > 0
                                                ? `按前 N 条同步勾选，也可在下方目录逐条勾选`
                                                : `设置${kind}${verb}${src.unit}数`
                                            }
                                            className="w-full px-1.5 py-1 text-[11px] bg-white/95 border border-zinc-200/90 rounded font-mono-num focus:outline-none focus:border-zinc-400"
                                          />
                                        </label>
                                      </div>

                                      <div className="space-y-1">
                                        <div className="w-full h-1 bg-white/90 rounded-full overflow-hidden">
                                          <div
                                            className="h-full rounded-full transition-all"
                                            style={{ width: `${kindPct}%`, backgroundColor: meta.bar }}
                                          />
                                        </div>
                                        <div className="text-[10px] text-zinc-500 flex items-center justify-between">
                                          <span>{kindRows > 0 ? `目录 ${kindRows} 条` : '快捷计数'}</span>
                                          <span className="font-mono-num">{kindPct}%</span>
                                        </div>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      <LinkListEditor
                        links={normalizeLinkList(src)}
                        title="原作总地址（官网 / 文库 / 本地目录）"
                        onChange={(links) => updateSrc(idx, { links })}
                      />

                      <VolumeEditor
                        volumes={vols}
                        unit={src.unit}
                        totalCount={readKindTotal(src, '正卷')}
                        watchedCount={readKindCount(src, '正卷')}
                        onChange={(nextVols) => updateSrcVolumes(idx, nextVols)}
                        defaultOpen={Boolean(editSourceId)}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
          </div>
        </div>

        <div className="px-6 py-3 border-t border-zinc-200/80 bg-white/85 backdrop-blur-md flex items-center justify-between shrink-0">
          <span className="text-xs text-zinc-500">当前共 {draft.length} 部系列原作</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-lg hover:bg-zinc-100"
            >
              取消
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium text-white bg-zinc-900 rounded-lg hover:bg-zinc-800"
            >
              保存更改
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
