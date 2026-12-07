import type { AdaptationItem, SeriesSource, SourceType, VolKind, VolumeItem } from '../types';
import { normalizeLinkList } from './links';

export const VOL_KINDS: VolKind[] = ['正卷', '前传', '后传', '外传', 'SP'];

export const SOURCE_TYPES: Array<{ value: SourceType; label: string; unit: string }> = [
  { value: '轻小说', label: '轻小说', unit: '卷' },
  { value: '小说', label: '小说', unit: '卷' },
  { value: '漫画', label: '漫画', unit: '话' },
  { value: '游戏', label: '游戏', unit: '章' },
  { value: '真人影视剧', label: '真人影视剧', unit: '集' },
];

export const SOURCE_UNITS = ['卷', '话', '章', '部', '作', '集', '季'];

export interface SeriesTheme {
  accent: string;
  sectionBg: string;
  sectionBorder: string;
  headerBg: string;
  cardBg: string;
  cardBorder: string;
  badgeBg: string;
  badgeText: string;
  barBg: string;
}

export const SERIES_THEMES: SeriesTheme[] = [
  {
    accent: '#4f46e5',
    sectionBg: 'linear-gradient(135deg, rgba(238, 242, 255, 0.78) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(129, 140, 248, 0.52)',
    headerBg: 'rgba(224, 231, 255, 0.56)',
    cardBg: 'rgba(255, 255, 255, 0.72)',
    cardBorder: 'rgba(165, 180, 252, 0.58)',
    badgeBg: 'rgba(224, 231, 255, 0.85)',
    badgeText: '#3730a3',
    barBg: '#4f46e5',
  },
  {
    accent: '#e11d48',
    sectionBg: 'linear-gradient(135deg, rgba(255, 241, 242, 0.8) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(251, 113, 133, 0.5)',
    headerBg: 'rgba(255, 228, 230, 0.58)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(253, 164, 175, 0.6)',
    badgeBg: 'rgba(255, 228, 230, 0.85)',
    badgeText: '#9f1239',
    barBg: '#e11d48',
  },
  {
    accent: '#0d9488',
    sectionBg: 'linear-gradient(135deg, rgba(240, 253, 250, 0.82) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(45, 212, 191, 0.52)',
    headerBg: 'rgba(204, 251, 241, 0.56)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(153, 246, 228, 0.7)',
    badgeBg: 'rgba(204, 251, 241, 0.85)',
    badgeText: '#115e59',
    barBg: '#0d9488',
  },
  {
    accent: '#d97706',
    sectionBg: 'linear-gradient(135deg, rgba(255, 251, 235, 0.82) 0%, rgba(255, 255, 255, 0.64) 100%)',
    sectionBorder: 'rgba(251, 191, 36, 0.55)',
    headerBg: 'rgba(254, 243, 199, 0.58)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(253, 230, 138, 0.72)',
    badgeBg: 'rgba(254, 243, 199, 0.88)',
    badgeText: '#92400e',
    barBg: '#d97706',
  },
  {
    accent: '#7c3aed',
    sectionBg: 'linear-gradient(135deg, rgba(245, 243, 255, 0.8) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(167, 139, 250, 0.52)',
    headerBg: 'rgba(237, 233, 254, 0.58)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(196, 181, 253, 0.62)',
    badgeBg: 'rgba(237, 233, 254, 0.85)',
    badgeText: '#5b21b6',
    barBg: '#7c3aed',
  },
  {
    accent: '#0284c7',
    sectionBg: 'linear-gradient(135deg, rgba(240, 249, 255, 0.82) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(56, 189, 248, 0.52)',
    headerBg: 'rgba(224, 242, 254, 0.58)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(186, 230, 253, 0.72)',
    badgeBg: 'rgba(224, 242, 254, 0.86)',
    badgeText: '#075985',
    barBg: '#0284c7',
  },
  {
    accent: '#059669',
    sectionBg: 'linear-gradient(135deg, rgba(236, 253, 245, 0.8) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(52, 211, 153, 0.52)',
    headerBg: 'rgba(209, 250, 229, 0.56)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(167, 243, 208, 0.68)',
    badgeBg: 'rgba(209, 250, 229, 0.85)',
    badgeText: '#065f46',
    barBg: '#059669',
  },
  {
    accent: '#c026d3',
    sectionBg: 'linear-gradient(135deg, rgba(253, 244, 255, 0.8) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(232, 121, 249, 0.5)',
    headerBg: 'rgba(250, 232, 255, 0.56)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(245, 208, 254, 0.68)',
    badgeBg: 'rgba(250, 232, 255, 0.85)',
    badgeText: '#86198f',
    barBg: '#c026d3',
  },
  {
    accent: '#ea580c',
    sectionBg: 'linear-gradient(135deg, rgba(255, 247, 237, 0.8) 0%, rgba(255, 255, 255, 0.62) 100%)',
    sectionBorder: 'rgba(251, 146, 60, 0.52)',
    headerBg: 'rgba(255, 237, 213, 0.58)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(254, 215, 170, 0.68)',
    badgeBg: 'rgba(255, 237, 213, 0.86)',
    badgeText: '#9a3412',
    barBg: '#ea580c',
  },
  {
    accent: '#475569',
    sectionBg: 'linear-gradient(135deg, rgba(241, 245, 249, 0.82) 0%, rgba(255, 255, 255, 0.64) 100%)',
    sectionBorder: 'rgba(148, 163, 184, 0.58)',
    headerBg: 'rgba(226, 232, 240, 0.58)',
    cardBg: 'rgba(255, 255, 255, 0.74)',
    cardBorder: 'rgba(203, 213, 225, 0.72)',
    badgeBg: 'rgba(226, 232, 240, 0.86)',
    badgeText: '#334155',
    barBg: '#475569',
  },
];

export const SERIES_SWATCHES = SERIES_THEMES.map((t) => t.accent);

function hashSeriesName(name: string): number {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hash;
}

export function getSeriesSwatch(name?: string): string {
  const n = (name || '').trim();
  if (!n) return '#71717a';
  return SERIES_THEMES[hashSeriesName(n) % SERIES_THEMES.length].accent;
}

export function getSeriesTheme(name?: string): SeriesTheme {
  const n = (name || '').trim();
  if (!n) return SERIES_THEMES[SERIES_THEMES.length - 1];
  return SERIES_THEMES[hashSeriesName(n) % SERIES_THEMES.length];
}

export function assignSeriesThemes(seriesNames: string[]): Map<string, SeriesTheme> {
  const map = new Map<string, SeriesTheme>();
  const used = new Set<number>();
  seriesNames.forEach((raw) => {
    const name = raw.trim() || '未指定系列';
    if (map.has(name)) return;
    let idx = hashSeriesName(name) % SERIES_THEMES.length;
    if (used.size < SERIES_THEMES.length) {
      while (used.has(idx)) {
        idx = (idx + 1) % SERIES_THEMES.length;
      }
      used.add(idx);
    }
    map.set(name, SERIES_THEMES[idx]);
  });
  return map;
}

export function parseSeriesLevels(seriesName?: string): {
  full: string;
  parent: string;
  child: string;
  hasChild: boolean;
} {
  const full = (seriesName || '').trim() || '未指定系列';
  const slashIdx = full.indexOf('/');
  if (slashIdx <= 0 || slashIdx === full.length - 1) {
    return { full, parent: full, child: '', hasChild: false };
  }
  return {
    full,
    parent: full.slice(0, slashIdx).trim(),
    child: full.slice(slashIdx + 1).trim(),
    hasChild: true,
  };
}

export function isNovelType(t?: string): boolean {
  return t === '轻小说' || t === '小说';
}

export function srcTypeInfo(t?: string) {
  return SOURCE_TYPES.find((x) => x.value === t) || SOURCE_TYPES[2];
}

export function sourceProgressVerb(t?: string): string {
  if (t === '游戏') return '已玩';
  if (t === '真人影视剧') return '已看';
  return '已读';
}

export function normalizeVolumes(vols?: Array<VolumeItem | string> | null): VolumeItem[] {
  if (!Array.isArray(vols)) return [];
  return vols.map((v) =>
    typeof v === 'string'
      ? { kind: '正卷', name: v.trim(), intro: '', date: '', links: [], read: false, notes: [] }
      : {
          kind: VOL_KINDS.includes(v?.kind as VolKind) ? (v.kind as VolKind) : '正卷',
          name: String(v?.name || '').trim(),
          intro: String(v?.intro || '').trim(),
          date: String(v?.date || '').trim(),
          links: normalizeLinkList(v),
          read: Boolean(v?.read),
          notes: Array.isArray(v?.notes) ? v.notes.map((n) => String(n || '').trim()).filter(Boolean) : [],
        }
  );
}

export function volumeLabel(kind: VolKind | string, no: number, unit = '卷'): string {
  if (kind === '正卷') return `第${no}${unit || '卷'}`;
  if (kind === 'SP') return `SP ${no}`;
  return `${kind} ${no}`;
}

export function readKindCount(src: SeriesSource | null | undefined, kind: VolKind): number {
  const vols = normalizeVolumes(src?.volumes);
  const kindVols = vols.filter((v) => v.kind === kind);
  if (kindVols.length > 0) return kindVols.filter((v) => v.read).length;
  if (src?.watchedByKind && typeof src.watchedByKind === 'object' && kind in src.watchedByKind) {
    return Math.max(0, Number(src.watchedByKind[kind]) || 0);
  }
  return kind === '正卷' ? Math.max(0, Number(src?.watched) || 0) : 0;
}

export function readKindTotal(src: SeriesSource | null | undefined, kind: VolKind): number {
  const vols = normalizeVolumes(src?.volumes);
  const cnt = vols.filter((v) => v.kind === kind).length;
  const hasKindTotal = src?.totalByKind && typeof src.totalByKind === 'object' && kind in src.totalByKind;
  const stored = hasKindTotal
    ? Math.max(0, Number(src!.totalByKind![kind]) || 0)
    : kind === '正卷'
    ? Math.max(0, Number(src?.total) || 0)
    : 0;
  return Math.max(cnt, stored);
}

export function srcTotalWatched(src: SeriesSource | null | undefined): number {
  return VOL_KINDS.reduce((s, k) => s + Math.min(readKindTotal(src, k), readKindCount(src, k)), 0);
}

export function srcTotalCount(src: SeriesSource | null | undefined): number {
  return VOL_KINDS.reduce((s, k) => s + readKindTotal(src, k), 0);
}

export function syncLegacyWatchedFields(src: SeriesSource): SeriesSource {
  const byKind: Record<string, number> = {};
  const totalByKind: Record<string, number> = {};
  VOL_KINDS.forEach((k) => {
    byKind[k] = readKindCount(src, k);
    totalByKind[k] = readKindTotal(src, k);
  });
  return {
    ...src,
    totalByKind,
    total: totalByKind['正卷'] || 0,
    watchedByKind: byKind,
    watched: byKind['正卷'] || 0,
  };
}

export function bumpSourceKindWatched(src: SeriesSource, kind: VolKind): SeriesSource {
  const vols = normalizeVolumes(src.volumes);
  if (vols.some((v) => v.kind === kind)) {
    let bumped = false;
    const nextVols = vols.map((v) => {
      if (!bumped && v.kind === kind && !v.read) {
        bumped = true;
        return { ...v, read: true };
      }
      return v;
    });
    return syncLegacyWatchedFields({ ...src, volumes: nextVols });
  }
  const byKind: Record<string, number> = src.watchedByKind
    ? { ...src.watchedByKind }
    : { 正卷: Math.max(0, Number(src.watched) || 0) };
  const total = readKindTotal(src, kind);
  const cur = Math.max(0, Number(byKind[kind]) || 0);
  byKind[kind] = total > 0 ? Math.min(total, cur + 1) : cur + 1;
  return syncLegacyWatchedFields({
    ...src,
    watchedByKind: byKind,
    watched: Math.max(0, Number(byKind['正卷']) || 0),
  });
}

export function toggleSourceVolumeRead(src: SeriesSource, kind: VolKind, volNo: number): SeriesSource {
  const vols = normalizeVolumes(src.volumes);
  let seq = 0;
  const nextVols = vols.map((v) => {
    if (v.kind === kind) {
      seq += 1;
      if (seq === volNo) return { ...v, read: !v.read };
    }
    return v;
  });
  return syncLegacyWatchedFields({ ...src, volumes: nextVols });
}

export function addSourceVolumeNote(src: SeriesSource, kind: VolKind, volNo: number, noteText: string): SeriesSource {
  const text = noteText.trim();
  if (!text) return src;
  const vols = normalizeVolumes(src.volumes);
  let seq = 0;
  const nextVols = vols.map((v) => {
    if (v.kind === kind) {
      seq += 1;
      if (seq === volNo) return { ...v, notes: [...v.notes, text] };
    }
    return v;
  });
  return { ...src, volumes: nextVols };
}

export function deleteSourceVolumeNote(src: SeriesSource, kind: VolKind, volNo: number, noteIdx: number): SeriesSource {
  const vols = normalizeVolumes(src.volumes);
  let seq = 0;
  const nextVols = vols.map((v) => {
    if (v.kind === kind) {
      seq += 1;
      if (seq === volNo) {
        const nextNotes = v.notes.filter((_, idx) => idx !== noteIdx);
        return { ...v, notes: nextNotes };
      }
    }
    return v;
  });
  return { ...src, volumes: nextVols };
}

export function volumeSummaryText(vols?: Array<VolumeItem | string> | null): string {
  const list = normalizeVolumes(vols);
  return VOL_KINDS.map((k) => {
    const c = list.filter((v) => v.kind === k).length;
    return c ? `${k} ${c}` : '';
  })
    .filter(Boolean)
    .join(' · ');
}

export interface VolEntryWithIdx extends VolumeItem {
  idx: number;
  label: string;
}

export function getVolEntries(src?: SeriesSource | null): VolEntryWithIdx[] {
  const vols = normalizeVolumes(src?.volumes);
  const cnt: Record<string, number> = {};
  return vols.map((v, i) => {
    cnt[v.kind] = (cnt[v.kind] || 0) + 1;
    return { ...v, idx: i, label: volumeLabel(v.kind, cnt[v.kind], src?.unit || '卷') };
  });
}

export function buildRangeTextFromPicked(entries: VolEntryWithIdx[]): string {
  const parts: string[] = [];
  VOL_KINDS.forEach((k) => {
    const nums = entries
      .filter((e) => e.kind === k)
      .map((e) => Number(e.label.match(/\d+/)?.[0] || 0))
      .sort((a, b) => a - b);
    let i = 0;
    while (i < nums.length) {
      let j = i;
      while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
      const seg = i === j ? `${nums[i]}` : `${nums[i]}~${nums[j]}`;
      parts.push(k === '正卷' ? `第${seg}卷` : `${k}${seg}`);
      i = j + 1;
    }
  });
  return parts.join(', ');
}

export function resolveAdaptedVolIndices(
  src: SeriesSource | null | undefined,
  matchedAdaptations: AdaptationItem[]
): Set<number> {
  const result = new Set<number>();
  if (!src || matchedAdaptations.length === 0) return result;
  const entries = getVolEntries(src);
  if (entries.length === 0) return result;

  // Map (kind, numberInKind) -> global entry idx
  const lookup = new Map<string, number>();
  const kindCounters: Record<string, number> = {};
  entries.forEach((en) => {
    kindCounters[en.kind] = (kindCounters[en.kind] || 0) + 1;
    lookup.set(`${en.kind}:${kindCounters[en.kind]}`, en.idx);
  });

  matchedAdaptations.forEach((ad) => {
    if (Array.isArray(ad.adaptedVolumes) && ad.adaptedVolumes.length > 0) {
      ad.adaptedVolumes.forEach((idx) => {
        if (idx >= 0 && idx < entries.length) result.add(idx);
      });
      return;
    }

    const text = (ad.rangeText || '').trim();
    if (!text) return;

    // Fallback: parse rangeText such as "第1~6卷", "第1, 3~4卷", "外传1~2", "SP 1"
    const segments = text.split(/[,，、;；]+/).map((s) => s.trim()).filter(Boolean);
    let lastKind: VolKind = '正卷';

    segments.forEach((seg) => {
      let kind: VolKind = lastKind;
      if (/前传/.test(seg)) kind = '前传';
      else if (/后传/.test(seg)) kind = '后传';
      else if (/外传/.test(seg)) kind = '外传';
      else if (/SP/i.test(seg)) kind = 'SP';
      else if (/正卷|第/.test(seg)) kind = '正卷';
      lastKind = kind;

      const rangeMatch = seg.match(/(\d+)\s*[~\-–—到至]\s*(\d+)/);
      if (rangeMatch) {
        const start = parseInt(rangeMatch[1], 10);
        const end = parseInt(rangeMatch[2], 10);
        if (!Number.isNaN(start) && !Number.isNaN(end) && end >= start) {
          for (let n = start; n <= Math.min(end, start + 500); n++) {
            const idx = lookup.get(`${kind}:${n}`);
            if (idx !== undefined) result.add(idx);
          }
        }
        return;
      }

      const singleMatches = seg.match(/\d+/g);
      if (singleMatches) {
        singleMatches.forEach((numStr) => {
          const n = parseInt(numStr, 10);
          const idx = lookup.get(`${kind}:${n}`);
          if (idx !== undefined) result.add(idx);
        });
      }
    });
  });

  return result;
}

export function migrateVolumesToReadFlags(sources: SeriesSource[]): { sources: SeriesSource[]; changed: boolean } {
  let changed = false;
  const next = sources.map((src) => {
    if (!Array.isArray(src.volumes) || src.volumes.length === 0) return src;
    const alreadyMigrated = src.volumes.some((v) => v && typeof v === 'object' && 'read' in v);
    if (alreadyMigrated) return src;
    const byKind = src.watchedByKind && typeof src.watchedByKind === 'object' ? src.watchedByKind : null;
    const countByKind: Record<string, number> = {};
    VOL_KINDS.forEach((k) => {
      countByKind[k] =
        byKind && k in byKind
          ? Math.max(0, Number(byKind[k]) || 0)
          : k === '正卷'
          ? Math.max(0, Number(src.watched) || 0)
          : 0;
    });
    const seenIdx: Record<string, number> = {};
    const nextVols = normalizeVolumes(src.volumes).map((v) => {
      seenIdx[v.kind] = (seenIdx[v.kind] || 0) + 1;
      return { ...v, read: seenIdx[v.kind] <= (countByKind[v.kind] || 0) };
    });
    changed = true;
    return { ...src, volumes: nextVols };
  });
  return { sources: next, changed };
}
