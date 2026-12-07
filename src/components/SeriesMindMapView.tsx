import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookMarked,
  Clock,
  GitBranch,
  Maximize2,
  Network,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useInAppPlayer } from '../context/PlayerContext';
import type { EnrichedAnime, EntryKind, OpenerConfig, SeriesSource } from '../types';
import { entryKindLabel, mediaFormatLabel } from '../utils/metrics';
import { getSeriesTheme, parseSeriesLevels, srcTotalCount, srcTotalWatched } from '../utils/series';
import { isLocalPath, openExternalOrLocalLink } from '../utils/links';
import { SeriesHierarchyIcon } from './SeriesHierarchyIcon';

interface SeriesMindMapViewProps {
  items: EnrichedAnime[];
  seriesSources: SeriesSource[];
  selectedId: string;
  locatedId?: string;
  seriesFilter: string;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onSelect: (id: string) => void;
  onOpenDetail: (id: string) => void;
  onEdit: (item: EnrichedAnime) => void;
  onAddSubSpinoff: (item: EnrichedAnime) => void;
  onAddPart: (seriesName: string) => void;
  onPlusMain: (id: string) => void;
  onPlusLit: (id: string, litKey: 'primary' | 'manga') => void;
  onOpenSeriesSourceModal: (seriesName: string) => void;
  onJumpSource: (sourceId: string, sourceTitle: string, animeId?: string) => void;
  onToast: (msg: string) => void;
}

type MindMapSubMode = 'tree' | 'timeline';

const SHORT_RELATION_LABELS: Record<string, string> = {
  parallel: '并行',
  sequel_to_spinoff: '接续',
  prequel: '前传',
  interquel: '幕间',
  standalone: '独立',
};

const STANDALONE_SERIES_KEY = '__standalone__';

function parseSortableTimeKey(item: EnrichedAnime): number {
  const s = (item.actualStartStr || '').trim();
  const fullMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (fullMatch) {
    return parseInt(fullMatch[1], 10) * 10000 + parseInt(fullMatch[2], 10) * 100 + parseInt(fullMatch[3], 10);
  }
  const ymMatch = s.match(/^(\d{4})-(\d{2})/);
  if (ymMatch) {
    return parseInt(ymMatch[1], 10) * 10000 + parseInt(ymMatch[2], 10) * 100;
  }
  const yMatch = (item.groupYear || s).match(/(\d{4})/);
  if (yMatch) {
    return parseInt(yMatch[1], 10) * 10000;
  }
  return 99999999;
}

function compareTimelineOrder(a: EnrichedAnime, b: EnrichedAnime): number {
  const oa = a.storyOrder !== null ? a.storyOrder : 999999;
  const ob = b.storyOrder !== null ? b.storyOrder : 999999;
  if (oa !== ob) return oa - ob;

  const ta = parseSortableTimeKey(a);
  const tb = parseSortableTimeKey(b);
  if (ta !== tb) return ta - tb;

  const rank: Record<EntryKind, number> = { main: 0, movie: 1, spinoff: 2, sub_spinoff: 3 };
  const ra = rank[a.entryKind] ?? 0;
  const rb = rank[b.entryKind] ?? 0;
  if (ra !== rb) return ra - rb;

  return (a.updatedAt || 0) - (b.updatedAt || 0);
}

function getEdgeStyle(kind: EntryKind): { stroke: string; labelBg: string; labelText: string; labelBorder: string } {
  if (kind === 'spinoff') {
    return {
      stroke: '#8b5cf6',
      labelBg: '#f5f3ff',
      labelText: '#6d28d9',
      labelBorder: '#ddd6fe',
    };
  }
  if (kind === 'sub_spinoff') {
    return {
      stroke: '#d97706',
      labelBg: '#fffbeb',
      labelText: '#b45309',
      labelBorder: '#fde68a',
    };
  }
  if (kind === 'movie') {
    return {
      stroke: '#0284c7',
      labelBg: '#f0f9ff',
      labelText: '#0369a1',
      labelBorder: '#bae6fd',
    };
  }
  return {
    stroke: '#4f46e5',
    labelBg: '#eef2ff',
    labelText: '#4338ca',
    labelBorder: '#c7d2fe',
  };
}

function estimateNodeHeight(item: EnrichedAnime): number {
  let h = 114;
  if (item.seriesPartLabel || item.storyTimelineDesc || item.spinoffAnchorNote) h += 24;
  if (item.adaptations.length > 0) h += 20;
  return h;
}

function formatNodeDateLabel(item: EnrichedAnime): string {
  if (item.isMediaOnly) {
    return item.litPublishYear ? `${item.litPublishYear}年` : mediaFormatLabel(item.mediaFormat);
  }
  if (item.isManualCompleted) {
    return item.startDisplayMain || item.groupYear || '已完结';
  }
  return item.actualStartStr || item.groupYear || '待定';
}

function getStatusText(item: EnrichedAnime): { label: string; colorClass: string } {
  if (item.isMediaOnly) {
    return item.isLitDone
      ? { label: '已读完', colorClass: 'text-emerald-700' }
      : { label: mediaFormatLabel(item.mediaFormat), colorClass: 'text-amber-700' };
  }
  if (item.status === '已看完') return { label: '已看完', colorClass: 'text-indigo-700' };
  if (item.isNotStartedYet) return { label: '待开播', colorClass: 'text-zinc-500' };
  if (item.isReadyToBinge) return { label: '可开宰', colorClass: 'text-emerald-700' };
  if (item.status === '追更中') return { label: '追更中', colorClass: 'text-rose-600' };
  if (item.status === '养肥中') return { label: '养肥中', colorClass: 'text-amber-700' };
  return { label: '搁置', colorClass: 'text-zinc-400' };
}

interface PositionedNode {
  item: EnrichedAnime;
  depth: number;
  x: number;
  y: number;
  w: number;
  h: number;
  parentId: string | null;
}

interface TreeEdge {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: EntryKind;
  relationLabel?: string;
}

interface SpineStepEdge {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stepText?: string;
}

interface SourceAnchorNode {
  source: SeriesSource;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const SeriesMindMapView: React.FC<SeriesMindMapViewProps> = ({
  items,
  seriesSources,
  selectedId,
  locatedId,
  seriesFilter,
  localOpenMode,
  openerCfg,
  onSelect,
  onOpenDetail,
  onEdit,
  onAddSubSpinoff,
  onAddPart,
  onPlusMain,
  onPlusLit,
  onOpenSeriesSourceModal,
  onJumpSource,
  onToast,
}) => {
  const player = useInAppPlayer();
  const [subMode, setSubMode] = useState<MindMapSubMode>('tree');
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const panStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Build series groups
  const seriesGroups = useMemo(() => {
    const map = new Map<string, EnrichedAnime[]>();
    items.forEach((item) => {
      const key = item.seriesName ? item.seriesName : STANDALONE_SERIES_KEY;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(item);
    });

    return Array.from(map.entries())
      .map(([key, groupItems]) => {
        const sorted = [...groupItems].sort(compareTimelineOrder);
        const maxUpdated = Math.max(...sorted.map((x) => x.updatedAt || 0));
        return {
          key,
          label: key === STANDALONE_SERIES_KEY ? '独立作品（未归类系列）' : key,
          items: sorted,
          count: sorted.length,
          maxUpdated,
        };
      })
      .sort((a, b) => {
        if (a.key === STANDALONE_SERIES_KEY) return 1;
        if (b.key === STANDALONE_SERIES_KEY) return -1;
        const aMulti = a.count > 1 ? 1 : 0;
        const bMulti = b.count > 1 ? 1 : 0;
        if (aMulti !== bMulti) return bMulti - aMulti;
        if (b.count !== a.count) return b.count - a.count;
        return b.maxUpdated - a.maxUpdated;
      });
  }, [items]);

  const [activeSeriesKey, setActiveSeriesKey] = useState<string>('');

  // Keep activeSeriesKey valid and responsive to seriesFilter / selectedId
  useEffect(() => {
    if (seriesGroups.length === 0) {
      setActiveSeriesKey('');
      return;
    }

    if (seriesFilter !== 'all') {
      const matched = seriesGroups.find(
        (g) => g.key === seriesFilter || parseSeriesLevels(g.key).parent === seriesFilter
      );
      if (matched && matched.key !== activeSeriesKey) {
        setActiveSeriesKey(matched.key);
        return;
      }
    }

    if (activeSeriesKey && seriesGroups.some((g) => g.key === activeSeriesKey)) {
      return;
    }

    const selectedItem = items.find((i) => i.id === selectedId);
    if (selectedItem) {
      const k = selectedItem.seriesName || STANDALONE_SERIES_KEY;
      if (seriesGroups.some((g) => g.key === k)) {
        setActiveSeriesKey(k);
        return;
      }
    }

    setActiveSeriesKey(seriesGroups[0].key);
  }, [seriesGroups, seriesFilter, selectedId, items, activeSeriesKey]);

  const activeGroup = useMemo(
    () => seriesGroups.find((g) => g.key === activeSeriesKey) || seriesGroups[0] || null,
    [seriesGroups, activeSeriesKey]
  );

  const attachedSources = useMemo(() => {
    if (!activeGroup || activeGroup.key === STANDALONE_SERIES_KEY) return [];
    const activeParent = parseSeriesLevels(activeGroup.key).parent;
    return seriesSources.filter((s) => {
      const sn = (s.seriesName || '').trim();
      return sn === activeGroup.key || (activeParent && parseSeriesLevels(sn).parent === activeParent);
    });
  }, [activeGroup, seriesSources]);

  const seriesTheme = useMemo(
    () => getSeriesTheme(activeGroup?.key === STANDALONE_SERIES_KEY ? '独立作品' : activeGroup?.key),
    [activeGroup]
  );

  // Reset pan when changing series or layout mode
  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [activeGroup?.key, subMode]);

  // Compute Tree Mind Map Layout
  const treeLayout = useMemo(() => {
    if (!activeGroup) {
      return {
        canvasW: 960,
        canvasH: 520,
        rootCard: { x: 44, y: 60, w: 244, h: 156 },
        sourceNodes: [] as SourceAnchorNode[],
        nodes: [] as PositionedNode[],
        edges: [] as TreeEdge[],
        spineSteps: [] as SpineStepEdge[],
      };
    }

    const list = activeGroup.items;
    const itemMap = new Map(list.map((it) => [it.id, it]));
    const childrenMap = new Map<string, EnrichedAnime[]>();
    const topRoots: EnrichedAnime[] = [];

    list.forEach((it) => {
      if (it.parentAnimeId && it.parentAnimeId !== it.id && itemMap.has(it.parentAnimeId)) {
        const arr = childrenMap.get(it.parentAnimeId) || [];
        arr.push(it);
        childrenMap.set(it.parentAnimeId, arr);
      } else {
        topRoots.push(it);
      }
    });

    topRoots.sort(compareTimelineOrder);
    childrenMap.forEach((arr) => arr.sort(compareTimelineOrder));

    const ROOT_X = 40;
    const ROOT_W = 246;
    const ROOT_H = 158;
    const COL_START_X = 368;
    const COL_STRIDE = 344;
    const NODE_W = 276;
    const GAP_Y = 24;
    const TOP_PAD = 36;

    interface SubtreeMeasure {
      item: EnrichedAnime;
      nodeH: number;
      spanH: number;
      children: SubtreeMeasure[];
    }

    const visited = new Set<string>();
    const measureNode = (it: EnrichedAnime): SubtreeMeasure => {
      visited.add(it.id);
      const kids = (childrenMap.get(it.id) || []).filter((c) => !visited.has(c.id));
      const childMeasures = kids.map(measureNode);
      const nodeH = estimateNodeHeight(it);
      const childrenTotalH =
        childMeasures.length > 0
          ? childMeasures.reduce((sum, c) => sum + c.spanH, 0) + GAP_Y * (childMeasures.length - 1)
          : 0;
      return {
        item: it,
        nodeH,
        spanH: Math.max(nodeH, childrenTotalH),
        children: childMeasures,
      };
    };

    const forestMeasures = topRoots.filter((r) => !visited.has(r.id)).map(measureNode);

    const nodes: PositionedNode[] = [];
    const edges: TreeEdge[] = [];
    const topRootNodes: PositionedNode[] = [];

    const placeNode = (
      m: SubtreeMeasure,
      depth: number,
      topY: number,
      parentNode: PositionedNode | null
    ) => {
      const x = COL_START_X + (depth - 1) * COL_STRIDE;
      const w = Math.max(248, NODE_W - (depth - 1) * 8);
      const y = topY + (m.spanH - m.nodeH) / 2;
      const placed: PositionedNode = {
        item: m.item,
        depth,
        x,
        y,
        w,
        h: m.nodeH,
        parentId: parentNode ? parentNode.item.id : null,
      };
      nodes.push(placed);
      if (depth === 1) topRootNodes.push(placed);

      if (parentNode) {
        const relText =
          m.item.entryKind === 'spinoff' || m.item.entryKind === 'sub_spinoff'
            ? SHORT_RELATION_LABELS[m.item.spinoffRelationType] || '衍生'
            : m.item.entryKind === 'movie'
            ? '剧场版'
            : undefined;
        edges.push({
          id: `${parentNode.item.id}->${m.item.id}`,
          x1: parentNode.x + parentNode.w,
          y1: parentNode.y + parentNode.h / 2,
          x2: placed.x,
          y2: placed.y + placed.h / 2,
          kind: m.item.entryKind,
          relationLabel: relText,
        });
      }

      if (m.children.length > 0) {
        const childrenTotalH =
          m.children.reduce((sum, c) => sum + c.spanH, 0) + GAP_Y * (m.children.length - 1);
        let childCursorY = topY + (m.spanH - childrenTotalH) / 2;
        m.children.forEach((cm) => {
          placeNode(cm, depth + 1, childCursorY, placed);
          childCursorY += cm.spanH + GAP_Y;
        });
      }
    };

    let cursorY = TOP_PAD;
    forestMeasures.forEach((fm) => {
      placeNode(fm, 1, cursorY, null);
      cursorY += fm.spanH + GAP_Y;
    });

    const treeBottomY = Math.max(cursorY + 24, 340);
    const firstRootY = topRootNodes[0]?.y ?? TOP_PAD;
    const lastRoot = topRootNodes[topRootNodes.length - 1];
    const lastRootBottom = lastRoot ? lastRoot.y + lastRoot.h : TOP_PAD + ROOT_H;

    const SOURCE_W = 246;
    const SOURCE_H = 66;
    const SOURCE_GAP = 10;
    const totalSourcesH =
      attachedSources.length > 0
        ? attachedSources.length * SOURCE_H + (attachedSources.length - 1) * SOURCE_GAP + 18
        : 0;

    const idealHubCenter = (firstRootY + lastRootBottom) / 2;
    const hubY = Math.max(
      TOP_PAD,
      Math.min(treeBottomY - ROOT_H - totalSourcesH - 20, idealHubCenter - ROOT_H / 2 - totalSourcesH * 0.25)
    );

    const rootCard = { x: ROOT_X, y: hubY, w: ROOT_W, h: ROOT_H };

    // Root -> depth 1 edges
    topRootNodes.forEach((rn) => {
      edges.push({
        id: `root->${rn.item.id}`,
        x1: rootCard.x + rootCard.w,
        y1: rootCard.y + rootCard.h / 2,
        x2: rn.x,
        y2: rn.y + rn.h / 2,
        kind: rn.item.entryKind,
      });
    });

    // Sequential main-line timeline steps between root-level nodes
    const spineSteps: SpineStepEdge[] = [];
    for (let i = 0; i < topRootNodes.length - 1; i++) {
      const a = topRootNodes[i];
      const b = topRootNodes[i + 1];
      if (a.item.entryKind === 'main' || b.item.entryKind === 'main') {
        spineSteps.push({
          id: `spine-${a.item.id}-${b.item.id}`,
          x1: a.x + 28,
          y1: a.y + a.h,
          x2: b.x + 28,
          y2: b.y,
          stepText:
            b.item.storyOrder !== null
              ? `#${String(b.item.storyOrder).padStart(2, '0')}`
              : '时间后续',
        });
      }
    }

    // Source cards neatly anchored below Root Hub
    const sourceNodes: SourceAnchorNode[] = attachedSources.map((src, idx) => ({
      source: src,
      x: ROOT_X,
      y: rootCard.y + rootCard.h + 18 + idx * (SOURCE_H + SOURCE_GAP),
      w: SOURCE_W,
      h: SOURCE_H,
    }));

    const maxRight = Math.max(
      rootCard.x + rootCard.w + 80,
      ...nodes.map((n) => n.x + n.w + 60)
    );
    const maxBottom = Math.max(
      treeBottomY,
      rootCard.y + rootCard.h + 40,
      ...sourceNodes.map((s) => s.y + s.h + 36)
    );

    return {
      canvasW: Math.max(960, maxRight),
      canvasH: Math.max(460, maxBottom),
      rootCard,
      sourceNodes,
      nodes,
      edges,
      spineSteps,
    };
  }, [activeGroup, attachedSources]);

  // Compute Chronological Swimlane Timeline Layout
  const timelineLayout = useMemo(() => {
    if (!activeGroup) {
      return {
        canvasW: 960,
        canvasH: 520,
        columns: [] as Array<{ colIdx: number; x: number; w: number; label: string; subLabel: string }>,
        lanes: [] as Array<{ kind: EntryKind; label: string; y: number; h: number }>,
        nodes: [] as PositionedNode[],
        edges: [] as TreeEdge[],
      };
    }

    const laneDefs: Array<{ kind: EntryKind; label: string }> = [
      { kind: 'main', label: '正传主线' },
      { kind: 'movie', label: '剧场版' },
      { kind: 'spinoff', label: '一级外传' },
      { kind: 'sub_spinoff', label: '外传的外传' },
    ];

    const list = [...activeGroup.items].sort(compareTimelineOrder);
    // Group items that share the exact same explicit storyOrder (parallel timelines!) OR same start date when same storyOrder
    const colBuckets: Array<{ key: string; items: EnrichedAnime[] }> = [];
    list.forEach((it) => {
      if (it.storyOrder !== null) {
        const existing = colBuckets.find((b) => b.key === `ord:${it.storyOrder}`);
        if (existing && !existing.items.some((x) => x.entryKind === it.entryKind)) {
          existing.items.push(it);
          return;
        }
      }
      colBuckets.push({ key: `item:${it.id}`, items: [it] });
    });

    const LANE_HEADER_W = 136;
    const COL_W = 264;
    const COL_GAP = 36;
    const START_X = LANE_HEADER_W + 32;
    const RULER_H = 68;
    const LANE_PAD_Y = 18;
    const MIN_LANE_H = 152;

    // Determine which lanes are active (always show main + any populated lane)
    const activeLanes = laneDefs.filter(
      (ld) => ld.kind === 'main' || list.some((it) => it.entryKind === ld.kind)
    );

    const colHeaderInfo = colBuckets.map((bucket, idx) => {
      const lead = bucket.items[0];
      const ordText =
        lead.storyOrder !== null ? `#${String(lead.storyOrder).padStart(2, '0')}` : `顺位 ${idx + 1}`;
      const dateText = formatNodeDateLabel(lead);
      return {
        colIdx: idx,
        x: START_X + idx * (COL_W + COL_GAP),
        w: COL_W,
        label: ordText,
        subLabel: dateText,
      };
    });

    // Compute per-lane max stacked height (in case multiple items sit in same col & lane)
    const laneData = activeLanes.map((ld) => {
      let maxH = MIN_LANE_H;
      colBuckets.forEach((bucket) => {
        const inLane = bucket.items.filter((it) => it.entryKind === ld.kind);
        if (inLane.length > 0) {
          const totalH =
            inLane.reduce((s, it) => s + estimateNodeHeight(it), 0) + (inLane.length - 1) * 14 + LANE_PAD_Y * 2;
          if (totalH > maxH) maxH = totalH;
        }
      });
      return { ...ld, h: maxH };
    });

    let laneY = RULER_H + 16;
    const lanes = laneData.map((l) => {
      const row = { kind: l.kind, label: l.label, y: laneY, h: l.h };
      laneY += l.h + 12;
      return row;
    });

    const nodes: PositionedNode[] = [];
    const nodeById = new Map<string, PositionedNode>();

    colBuckets.forEach((bucket, colIdx) => {
      const colX = START_X + colIdx * (COL_W + COL_GAP);
      lanes.forEach((lane) => {
        const inLane = bucket.items.filter((it) => it.entryKind === lane.kind);
        let curY = lane.y + LANE_PAD_Y;
        inLane.forEach((it) => {
          const h = estimateNodeHeight(it);
          const placed: PositionedNode = {
            item: it,
            depth: 1,
            x: colX,
            y: curY,
            w: COL_W,
            h,
            parentId: it.parentAnimeId || null,
          };
          nodes.push(placed);
          nodeById.set(it.id, placed);
          curY += h + 14;
        });
      });
    });

    const edges: TreeEdge[] = [];
    nodes.forEach((n) => {
      if (n.parentId && nodeById.has(n.parentId)) {
        const p = nodeById.get(n.parentId)!;
        const pAbove = p.y <= n.y;
        const relText =
          n.item.entryKind === 'spinoff' || n.item.entryKind === 'sub_spinoff'
            ? SHORT_RELATION_LABELS[n.item.spinoffRelationType] || '衍生'
            : undefined;
        edges.push({
          id: `tl-${p.item.id}->${n.item.id}`,
          x1: p.x + p.w / 2,
          y1: pAbove ? p.y + p.h : p.y,
          x2: n.x + n.w / 2,
          y2: pAbove ? n.y : n.y + n.h,
          kind: n.item.entryKind,
          relationLabel: relText,
        });
      }
    });

    const canvasW = Math.max(960, START_X + Math.max(1, colBuckets.length) * (COL_W + COL_GAP) + 40);
    const canvasH = Math.max(460, laneY + 24);

    return {
      canvasW,
      canvasH,
      columns: colHeaderInfo,
      lanes,
      nodes,
      edges,
    };
  }, [activeGroup]);

  const activeCanvasSize =
    subMode === 'tree'
      ? { w: treeLayout.canvasW, h: treeLayout.canvasH }
      : { w: timelineLayout.canvasW, h: timelineLayout.canvasH };

  const handleFitToView = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }
    const rect = vp.getBoundingClientRect();
    const fitW = (rect.width - 32) / activeCanvasSize.w;
    const fitH = (rect.height - 32) / activeCanvasSize.h;
    const nextZoom = Math.max(0.45, Math.min(1.08, Number(Math.min(fitW, fitH).toFixed(2))));
    setZoom(nextZoom);
    setPan({ x: 0, y: 0 });
  }, [activeCanvasSize.w, activeCanvasSize.h]);

  const handleQuickPlay = (item: EnrichedAnime, e: React.MouseEvent) => {
    e.stopPropagation();
    const webLinks = item.resolvedLinks.filter((l) => l.url && !isLocalPath(l.url));
    if (webLinks.length > 0 && player) {
      onSelect(item.id);
      player.openInAppPlayer({
        title: item.title,
        links: webLinks,
        initialIndex: 0,
      });
      return;
    }
    if (item.resolvedLinks.length > 0) {
      onSelect(item.id);
      openExternalOrLocalLink(item.resolvedLinks[0].url, localOpenMode, openerCfg, onToast);
      return;
    }
    onToast(`「${item.title}」暂未录入观看地址，可在编辑中补充`);
  };

  const renderAnimeNodeCard = (node: PositionedNode) => {
    const { item } = node;
    const isSelected = item.id === selectedId;
    const isLocated = item.id === locatedId;
    const st = getStatusText(item);
    const tr = item.progressTracks[0];
    const pct = tr && tr.total > 0 ? Math.min(100, Math.round((tr.watched / tr.total) * 100)) : 0;
    const airedPct = tr && tr.total > 0 ? Math.min(100, Math.round((tr.aired / tr.total) * 100)) : 0;
    const accentEdge = getEdgeStyle(item.entryKind);
    const timelineMemo = item.storyTimelineDesc || item.spinoffAnchorNote || item.seriesPartLabel;
    const adaptSummary =
      item.adaptations.length > 0
        ? item.adaptations
            .map((ad) => `${ad.sourceTitle}${ad.rangeText ? ` · ${ad.rangeText}` : ''}`)
            .slice(0, 1)
            .join('')
        : '';

    return (
      <div
        key={item.id}
        data-anime-card-id={item.id}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(item.id);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onOpenDetail(item.id);
        }}
        style={{
          left: node.x,
          top: node.y,
          width: node.w,
          minHeight: node.h,
        }}
        className={`group absolute rounded-xl bg-white border transition-[box-shadow,border-color,transform] duration-150 cursor-pointer flex flex-col justify-between p-3 select-none ${
          isLocated
            ? 'border-indigo-600 ring-2 ring-indigo-500/35 shadow-lg z-20'
            : isSelected
            ? 'border-zinc-900 ring-2 ring-zinc-900/10 shadow-md z-20'
            : 'border-zinc-200/90 hover:border-zinc-300 shadow-[0_2px_10px_rgba(15,23,42,0.05)] hover:shadow-[0_6px_18px_rgba(15,23,42,0.08)] z-10'
        }`}
      >
        {/* Top subtle color hairline indicator */}
        <div
          aria-hidden="true"
          className="absolute inset-x-3 top-0 h-[2.5px] rounded-b-full opacity-85"
          style={{ backgroundColor: accentEdge.stroke }}
        />

        <div className="space-y-1.5 pt-0.5">
          {/* Header Meta Line (Zero-pill clean typography with · separators) */}
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0">
              <SeriesHierarchyIcon kind={item.entryKind} size="xs" />
              <span className="font-medium text-zinc-700 shrink-0">{entryKindLabel(item.entryKind)}</span>
              {item.storyOrder !== null && (
                <>
                  <span className="text-zinc-300" aria-hidden="true">·</span>
                  <span className="font-mono-num font-semibold text-zinc-500 shrink-0">
                    #{String(item.storyOrder).padStart(2, '0')}
                  </span>
                </>
              )}
              <span className="text-zinc-300" aria-hidden="true">·</span>
              <span className="font-mono-num text-zinc-500 truncate">{formatNodeDateLabel(item)}</span>
            </div>

            <span className={`font-medium shrink-0 ${st.colorClass}`}>{st.label}</span>
          </div>

          {/* Primary Title */}
          <h4 className="text-[13px] font-semibold text-zinc-900 leading-snug line-clamp-2">
            {item.title}
          </h4>

          {/* Timeline / Anchor Description */}
          {timelineMemo && (
            <p className="text-[11px] text-zinc-500 leading-relaxed line-clamp-2">{timelineMemo}</p>
          )}

          {/* Source Adaptation Line */}
          {adaptSummary && (
            <div className="text-[10.5px] text-amber-800/90 truncate flex items-center gap-1">
              <BookMarked className="w-3 h-3 shrink-0 text-amber-600" />
              <span className="truncate">改编：{adaptSummary}</span>
            </div>
          )}
        </div>

        {/* Bottom Progress & Hover Quick Actions */}
        <div className="pt-2 mt-1.5 border-t border-zinc-100 space-y-1.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono-num text-zinc-600">
              {tr ? `${tr.watched}/${tr.total}${tr.unit || '集'}` : `${item.watchedEp}/${item.totalEp}集`}
              {!item.isMediaOnly && item.stockEp > 0 && (
                <span className="text-emerald-700 font-medium ml-1.5">囤{item.stockEp}</span>
              )}
            </span>

            <div
              className={`flex items-center gap-1 transition-opacity ${
                isSelected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              {item.resolvedLinks.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => handleQuickPlay(item, e)}
                  title="播放 / 打开链接"
                  className="p-1 rounded bg-indigo-50 text-indigo-700 hover:bg-indigo-600 hover:text-white transition-colors"
                >
                  <Play className="w-3 h-3 fill-current" />
                </button>
              )}
              {tr && tr.watched < tr.total && (
                <button
                  type="button"
                  onClick={() =>
                    tr.isLitOnly ? onPlusLit(item.id, tr.litKey || 'primary') : onPlusMain(item.id)
                  }
                  title={tr.isLitOnly ? '+1卷' : '+1集'}
                  className="px-1.5 py-0.5 text-[10px] font-mono-num font-semibold rounded bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-700 transition-colors"
                >
                  +1
                </button>
              )}
              <button
                type="button"
                onClick={() => onAddSubSpinoff(item)}
                title="为此作品添加衍生外传"
                className="p-1 rounded text-violet-600 hover:bg-violet-50 transition-colors"
              >
                <GitBranch className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => onEdit(item)}
                title="编辑作品"
                className="p-1 rounded text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors"
              >
                <Pencil className="w-3 h-3" />
              </button>
            </div>
          </div>

          <div className="w-full h-1 bg-zinc-100 rounded-full overflow-hidden relative">
            {!item.isMediaOnly && (
              <div
                className="absolute inset-y-0 left-0 bg-zinc-300/75"
                style={{ width: `${airedPct}%` }}
              />
            )}
            <div
              className="absolute inset-y-0 left-0 rounded-full transition-all"
              style={{ width: `${pct}%`, backgroundColor: accentEdge.stroke }}
            />
          </div>
        </div>
      </div>
    );
  };

  if (seriesGroups.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center py-16 text-zinc-400">
        <Network className="w-8 h-8 text-zinc-300 mb-2" />
        <p className="text-sm">当前筛选下暂无可用于绘制思维导图的番剧</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-[540px] bg-white border border-zinc-200/90 rounded-2xl overflow-hidden shadow-[0_2px_16px_rgba(15,23,42,0.04)]">
      {/* Top Series Selector & Mind Map Toolbar */}
      <div className="px-4 py-2.5 bg-zinc-50/80 border-b border-zinc-200/80 flex items-center justify-between gap-3 flex-wrap shrink-0">
        {/* Series Switcher Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full lg:max-w-[56%] py-0.5">
          {seriesGroups.map((grp) => {
            const active = activeGroup?.key === grp.key;
            const theme = getSeriesTheme(grp.key === STANDALONE_SERIES_KEY ? '独立作品' : grp.key);
            return (
              <button
                key={grp.key}
                type="button"
                onClick={() => setActiveSeriesKey(grp.key)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-white border-zinc-900 text-zinc-950 font-semibold shadow-xs'
                    : 'bg-white/60 border-zinc-200/80 text-zinc-600 hover:text-zinc-900 hover:border-zinc-300'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-[2px] shrink-0"
                  style={{ backgroundColor: theme.accent }}
                />
                <span className="max-w-[140px] truncate">{grp.label}</span>
                <span className="font-mono-num text-[11px] text-zinc-400">{grp.count}</span>
              </button>
            );
          })}
        </div>

        {/* Layout Sub-Mode & Zoom Controls */}
        <div className="flex items-center gap-2 flex-wrap ml-auto">
          <div className="inline-flex items-center bg-zinc-200/65 p-0.5 rounded-lg border border-zinc-200/80 text-xs">
            <button
              type="button"
              onClick={() => setSubMode('tree')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                subMode === 'tree' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Network className="w-3.5 h-3.5 text-violet-600" />
              <span>分支导图</span>
            </button>
            <button
              type="button"
              onClick={() => setSubMode('timeline')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                subMode === 'timeline' ? 'bg-white text-zinc-900 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-indigo-600" />
              <span>时间线泳道</span>
            </button>
          </div>

          <div className="inline-flex items-center gap-0.5 bg-white border border-zinc-200 rounded-lg px-1 py-0.5 text-xs">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
              className="p-1 rounded text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
              title="缩小画布"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-num text-[11px] text-zinc-600 w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, Number((z + 0.1).toFixed(2))))}
              className="p-1 rounded text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
              title="放大画布"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleFitToView}
              className="p-1 rounded text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
              title="自适应整张导图"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="p-1 rounded text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100"
                title="重置视角"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Unified Hierarchy Legend Bar */}
      <div className="px-4 py-1.5 bg-white border-b border-zinc-100 flex items-center justify-between gap-3 flex-wrap text-[11px] text-zinc-500 shrink-0">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1">
            <SeriesHierarchyIcon kind="main" size="xs" />
            <span>正传</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <SeriesHierarchyIcon kind="movie" size="xs" />
            <span>剧场版</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <SeriesHierarchyIcon kind="spinoff" size="xs" />
            <span>一级外传</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <SeriesHierarchyIcon kind="sub_spinoff" size="xs" />
            <span>外传的外传</span>
          </span>
          {attachedSources.length > 0 && (
            <span className="inline-flex items-center gap-1 text-amber-800">
              <BookMarked className="w-3.5 h-3.5 text-amber-600" />
              <span>系列原作 {attachedSources.length} 部</span>
            </span>
          )}
        </div>
        <span className="text-zinc-400">按住空白处拖拽平移 · 单击节点查看右侧详情 · 双击展开编辑</span>
      </div>

      {/* Interactive Dotted Canvas Viewport */}
      <div
        ref={viewportRef}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          setIsPanning(true);
          panStartRef.current = {
            x: e.clientX,
            y: e.clientY,
            origX: pan.x,
            origY: pan.y,
          };
        }}
        onMouseMove={(e) => {
          if (!isPanning || !panStartRef.current) return;
          setPan({
            x: panStartRef.current.origX + (e.clientX - panStartRef.current.x),
            y: panStartRef.current.origY + (e.clientY - panStartRef.current.y),
          });
        }}
        onMouseUp={() => {
          setIsPanning(false);
          panStartRef.current = null;
        }}
        onMouseLeave={() => {
          setIsPanning(false);
          panStartRef.current = null;
        }}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.08 : -0.08;
            setZoom((z) => Math.max(0.45, Math.min(1.5, Number((z + delta).toFixed(2)))));
          }
        }}
        style={{
          backgroundImage: 'radial-gradient(#d4d4d8 0.9px, transparent 0.9px)',
          backgroundSize: '20px 20px',
        }}
        className={`relative flex-1 overflow-auto bg-[#fafaf9] ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div
          style={{
            width: activeCanvasSize.w * zoom,
            height: activeCanvasSize.h * zoom,
            minWidth: '100%',
            minHeight: '100%',
          }}
          className="relative"
        >
          <div
            style={{
              width: activeCanvasSize.w,
              height: activeCanvasSize.h,
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'top left',
            }}
            className="relative transition-transform duration-75 ease-out"
          >
            {subMode === 'tree' && activeGroup && (
              <>
                {/* SVG Connectors & Sequential Timeline Spine */}
                <svg
                  width={treeLayout.canvasW}
                  height={treeLayout.canvasH}
                  className="absolute inset-0 pointer-events-none"
                >
                  <defs>
                    <marker
                      id="atp-spine-arrow"
                      viewBox="0 0 10 10"
                      refX="7"
                      refY="5"
                      markerWidth="6"
                      markerHeight="6"
                      orient="auto-start-reverse"
                    >
                      <path d="M 1 1 L 8 5 L 1 9 z" fill="#6366f1" opacity="0.72" />
                    </marker>
                  </defs>

                  {/* Source bracket curve from Series Root Hub down to attached Sources */}
                  {treeLayout.sourceNodes.map((sn) => {
                    const rx = treeLayout.rootCard.x + 20;
                    const ry = treeLayout.rootCard.y + treeLayout.rootCard.h;
                    const sx = sn.x;
                    const sy = sn.y + sn.h / 2;
                    return (
                      <path
                        key={`src-line-${sn.source.id}`}
                        d={`M ${rx} ${ry} V ${sy} H ${sx}`}
                        fill="none"
                        stroke="#d97706"
                        strokeOpacity="0.38"
                        strokeWidth="1.5"
                        strokeDasharray="4 3"
                      />
                    );
                  })}

                  {/* Main Timeline Sequential Steps */}
                  {treeLayout.spineSteps.map((step) => {
                    const midY = (step.y1 + step.y2) / 2;
                    return (
                      <g key={step.id}>
                        <line
                          x1={step.x1}
                          y1={step.y1 + 2}
                          x2={step.x2}
                          y2={step.y2 - 5}
                          stroke="#6366f1"
                          strokeOpacity="0.48"
                          strokeWidth="1.75"
                          strokeDasharray="4 3"
                          markerEnd="url(#atp-spine-arrow)"
                        />
                        {step.stepText && Math.abs(step.y2 - step.y1) >= 20 && (
                          <g transform={`translate(${step.x1}, ${midY})`}>
                            <rect
                              x="-16"
                              y="-9"
                              width="32"
                              height="18"
                              rx="5"
                              fill="#ffffff"
                              stroke="#c7d2fe"
                              strokeWidth="1"
                            />
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize="9.5"
                              fontWeight="600"
                              fill="#4338ca"
                              fontFamily="JetBrains Mono, monospace"
                            >
                              {step.stepText}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}

                  {/* Mind Map Smooth Cubic Bezier Branches */}
                  {treeLayout.edges.map((edge) => {
                    const dx = Math.max(44, (edge.x2 - edge.x1) * 0.52);
                    const path = `M ${edge.x1} ${edge.y1} C ${edge.x1 + dx} ${edge.y1}, ${edge.x2 - dx} ${edge.y2}, ${edge.x2} ${edge.y2}`;
                    const style = getEdgeStyle(edge.kind);
                    const midX = (edge.x1 + edge.x2) / 2;
                    const midY = (edge.y1 + edge.y2) / 2;
                    return (
                      <g key={edge.id}>
                        <path
                          d={path}
                          fill="none"
                          stroke={style.stroke}
                          strokeOpacity="0.52"
                          strokeWidth="2"
                        />
                        <circle cx={edge.x1} cy={edge.y1} r="3" fill={style.stroke} opacity="0.7" />
                        <circle cx={edge.x2} cy={edge.y2} r="3.5" fill={style.stroke} />
                        {edge.relationLabel && (
                          <g transform={`translate(${midX}, ${midY})`}>
                            <rect
                              x="-19"
                              y="-10"
                              width="38"
                              height="20"
                              rx="6"
                              fill={style.labelBg}
                              stroke={style.labelBorder}
                              strokeWidth="1"
                            />
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize="10"
                              fontWeight="600"
                              fill={style.labelText}
                            >
                              {edge.relationLabel}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Central Series Root Hub Card */}
                <div
                  style={{
                    left: treeLayout.rootCard.x,
                    top: treeLayout.rootCard.y,
                    width: treeLayout.rootCard.w,
                    minHeight: treeLayout.rootCard.h,
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute rounded-2xl bg-white border border-zinc-200 shadow-[0_6px_24px_rgba(15,23,42,0.06)] p-4 flex flex-col justify-between z-10 select-none"
                >
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-4 top-0 h-[3px] rounded-b-full"
                    style={{ backgroundColor: seriesTheme.accent }}
                  />
                  <div className="space-y-2 pt-1">
                    <div className="text-[11px] font-medium text-zinc-400">系列时间线中心</div>
                    <h3 className="font-editorial text-[17px] font-bold text-zinc-950 leading-snug line-clamp-2">
                      {activeGroup.label}
                    </h3>
                    <div className="flex items-center flex-wrap gap-1.5 text-[11px] text-zinc-500 font-mono-num">
                      <span>正传 {activeGroup.items.filter((x) => x.entryKind === 'main').length}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        外传{' '}
                        {
                          activeGroup.items.filter(
                            (x) => x.entryKind === 'spinoff' || x.entryKind === 'sub_spinoff'
                          ).length
                        }
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>剧场版 {activeGroup.items.filter((x) => x.entryKind === 'movie').length}</span>
                    </div>
                  </div>

                  <div className="pt-3 mt-2 border-t border-zinc-100 flex items-center gap-1.5 flex-wrap">
                    {activeGroup.key !== STANDALONE_SERIES_KEY && (
                      <button
                        type="button"
                        onClick={() => onAddPart(activeGroup.key)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 transition-colors"
                      >
                        <Plus className="w-3 h-3 text-emerald-400" /> 新增条目
                      </button>
                    )}
                    {activeGroup.key !== STANDALONE_SERIES_KEY && (
                      <button
                        type="button"
                        onClick={() => onOpenSeriesSourceModal(activeGroup.key)}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-amber-50/80 text-amber-800 border border-amber-200/80 rounded-lg hover:bg-amber-100 transition-colors"
                      >
                        <BookMarked className="w-3 h-3 text-amber-600" /> 原作 ({attachedSources.length})
                      </button>
                    )}
                  </div>
                </div>

                {/* Attached Source Work Anchor Cards */}
                {treeLayout.sourceNodes.map((sn) => {
                  const watched = srcTotalWatched(sn.source);
                  const total = srcTotalCount(sn.source);
                  return (
                    <button
                      key={sn.source.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onJumpSource(sn.source.id, sn.source.title, activeGroup.items[0]?.id);
                      }}
                      style={{
                        left: sn.x,
                        top: sn.y,
                        width: sn.w,
                        height: sn.h,
                      }}
                      className="absolute rounded-xl bg-amber-50/65 hover:bg-amber-50 border border-amber-200/90 hover:border-amber-400 p-2.5 text-left transition-colors shadow-xs flex flex-col justify-between z-10"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10.5px] text-amber-700 font-medium">
                        <span className="inline-flex items-center gap-1">
                          <BookMarked className="w-3 h-3 text-amber-600" />
                          <span>原作 · {sn.source.type}</span>
                        </span>
                        <span className="font-mono-num">
                          {watched}/{total}
                          {sn.source.unit || '卷'}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-zinc-900 truncate">{sn.source.title}</div>
                    </button>
                  );
                })}

                {/* Anime Mind Map Branch Cards */}
                {treeLayout.nodes.map(renderAnimeNodeCard)}
              </>
            )}

            {subMode === 'timeline' && activeGroup && (
              <>
                {/* Horizontal Timeline Ruler */}
                <div className="sticky top-0 z-20 h-[68px] border-b border-zinc-200/80 bg-white/90 backdrop-blur-xs flex items-center">
                  <div className="w-[136px] shrink-0 px-4 text-xs font-semibold text-zinc-700 border-r border-zinc-200/70 h-full flex items-center">
                    时间线泳道
                  </div>
                  <div className="relative flex-1 h-full">
                    {/* Continuous horizontal axis line */}
                    <div className="absolute left-0 right-6 top-1/2 h-px bg-zinc-200" />
                    {timelineLayout.columns.map((col) => (
                      <div
                        key={col.colIdx}
                        style={{ left: col.x - 136, width: col.w }}
                        className="absolute top-2.5 bottom-2 flex flex-col items-center justify-center text-center"
                      >
                        <span className="px-2 py-0.5 rounded bg-white border border-zinc-200 font-mono-num text-[11px] font-semibold text-zinc-800 shadow-2xs">
                          {col.label}
                        </span>
                        <span className="mt-1 font-mono-num text-[11px] text-zinc-500 bg-white/80 px-1.5">
                          {col.subLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Swimlane Rows */}
                {timelineLayout.lanes.map((lane) => (
                  <div
                    key={lane.kind}
                    style={{ top: lane.y, height: lane.h }}
                    className="absolute inset-x-0 border-b border-zinc-200/60 flex"
                  >
                    <div className="w-[136px] shrink-0 bg-white/75 border-r border-zinc-200/70 px-3.5 py-4 flex items-start gap-2">
                      <SeriesHierarchyIcon kind={lane.kind} size="sm" className="mt-0.5" />
                      <div>
                        <div className="text-xs font-semibold text-zinc-800">{lane.label}</div>
                        <div className="text-[10.5px] font-mono-num text-zinc-400 mt-0.5">
                          {activeGroup.items.filter((x) => x.entryKind === lane.kind).length} 部
                        </div>
                      </div>
                    </div>
                    <div className="flex-1 bg-white/25" />
                  </div>
                ))}

                {/* Cross-Lane Parent-Child Dependency Arcs */}
                <svg
                  width={timelineLayout.canvasW}
                  height={timelineLayout.canvasH}
                  className="absolute inset-0 pointer-events-none z-10"
                >
                  {timelineLayout.edges.map((edge) => {
                    const dir = edge.y2 >= edge.y1 ? 1 : -1;
                    const dy = Math.max(36, Math.abs(edge.y2 - edge.y1) * 0.45);
                    const path = `M ${edge.x1} ${edge.y1} C ${edge.x1} ${edge.y1 + dy * dir}, ${edge.x2} ${edge.y2 - dy * dir}, ${edge.x2} ${edge.y2}`;
                    const style = getEdgeStyle(edge.kind);
                    const midX = (edge.x1 + edge.x2) / 2;
                    const midY = (edge.y1 + edge.y2) / 2;
                    return (
                      <g key={edge.id}>
                        <path
                          d={path}
                          fill="none"
                          stroke={style.stroke}
                          strokeOpacity="0.45"
                          strokeWidth="1.75"
                          strokeDasharray="5 3"
                        />
                        <circle cx={edge.x2} cy={edge.y2} r="3" fill={style.stroke} />
                        {edge.relationLabel && (
                          <g transform={`translate(${midX}, ${midY})`}>
                            <rect
                              x="-18"
                              y="-9"
                              width="36"
                              height="18"
                              rx="5"
                              fill={style.labelBg}
                              stroke={style.labelBorder}
                              strokeWidth="1"
                            />
                            <text
                              textAnchor="middle"
                              dominantBaseline="central"
                              fontSize="9.5"
                              fontWeight="600"
                              fill={style.labelText}
                            >
                              {edge.relationLabel}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                </svg>

                {/* Timeline Cards */}
                {timelineLayout.nodes.map(renderAnimeNodeCard)}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
