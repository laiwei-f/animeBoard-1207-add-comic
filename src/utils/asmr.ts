import type { AsmrTrackItem } from '../types';
import { getTauriInvoke } from './links';

export interface SubtitleCue {
  timeSec: number;
  endSec?: number;
  text: string;
}

export type AsmrSubtitleFontKey =
  | 'sans'
  | 'serif'
  | 'kai'
  | 'jp'
  | 'rounded'
  | 'mono'
  | 'custom';

export type AsmrSubtitleDisplayMode = 'single' | 'full' | 'both';

export const ASMR_SUBTITLE_PREFS_STORAGE_KEY = 'anime_tracker_asmr_subtitle_prefs_v1';
export const ASMR_SUBTITLE_PREFS_EVENT = 'asmr-subtitle-prefs-changed';
export const ASMR_SUBTITLE_MAX_FONT_SIZE = 64;
export const ASMR_SUBTITLE_MIN_LINE_HEIGHT = 1.0;
export const ASMR_SUBTITLE_MAX_LINE_HEIGHT = 3.0;
export const ASMR_SUBTITLE_MIN_DRAWER_HEIGHT = 180;
export const ASMR_SUBTITLE_MAX_DRAWER_HEIGHT = 760;

export interface AsmrSubtitlePrefs {
  fontKey: AsmrSubtitleFontKey;
  customFont: string;
  fontSize: number;
  lineHeight: number;
  drawerHeightPx: number;
  displayMode: AsmrSubtitleDisplayMode;
}

export const ASMR_SUBTITLE_FONT_PRESETS: Array<{
  key: AsmrSubtitleFontKey;
  label: string;
  stack: string;
}> = [
  {
    key: 'sans',
    label: '默认黑体',
    stack: '"DM Sans", "Noto Sans SC", "Microsoft YaHei", "PingFang SC", sans-serif',
  },
  {
    key: 'serif',
    label: '优雅宋体',
    stack: '"Noto Serif SC", "Songti SC", "STSong", "Yu Mincho", Georgia, serif',
  },
  {
    key: 'kai',
    label: '楷体手写',
    stack: '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "DFKai-SB", serif',
  },
  {
    key: 'jp',
    label: '日系明朝',
    stack: '"Yu Mincho", "Hiragino Mincho ProN", "Yu Gothic", "Noto Sans JP", "Meiryo", sans-serif',
  },
  {
    key: 'rounded',
    label: '圆体柔和',
    stack: '"PingFang SC", "Hiragino Maru Gothic ProN", "Yuanti SC", "Microsoft YaHei UI", sans-serif',
  },
  {
    key: 'mono',
    label: '等宽字体',
    stack: '"JetBrains Mono", "SF Mono", "Consolas", "Noto Sans SC", monospace',
  },
  {
    key: 'custom',
    label: '自定义',
    stack: '"DM Sans", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  },
];

export const DEFAULT_ASMR_SUBTITLE_PREFS: AsmrSubtitlePrefs = {
  fontKey: 'sans',
  customFont: '',
  fontSize: 15,
  lineHeight: 1.6,
  drawerHeightPx: 340,
  displayMode: 'single',
};

export function clampAsmrSubtitleFontSize(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_ASMR_SUBTITLE_PREFS.fontSize;
  return Math.min(ASMR_SUBTITLE_MAX_FONT_SIZE, Math.max(12, Math.round(raw)));
}

export function clampAsmrSubtitleLineHeight(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_ASMR_SUBTITLE_PREFS.lineHeight;
  const rounded = Math.round(raw * 10) / 10;
  return Math.min(ASMR_SUBTITLE_MAX_LINE_HEIGHT, Math.max(ASMR_SUBTITLE_MIN_LINE_HEIGHT, rounded));
}

export function clampAsmrSubtitleDrawerHeight(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_ASMR_SUBTITLE_PREFS.drawerHeightPx;
  return Math.min(ASMR_SUBTITLE_MAX_DRAWER_HEIGHT, Math.max(ASMR_SUBTITLE_MIN_DRAWER_HEIGHT, Math.round(raw)));
}

function normalizeDisplayMode(raw: unknown): AsmrSubtitleDisplayMode {
  if (raw === 'single' || raw === 'full' || raw === 'both') return raw;
  return DEFAULT_ASMR_SUBTITLE_PREFS.displayMode;
}

export function loadAsmrSubtitlePrefs(): AsmrSubtitlePrefs {
  try {
    const raw = localStorage.getItem(ASMR_SUBTITLE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ASMR_SUBTITLE_PREFS };
    const parsed = JSON.parse(raw) as Partial<AsmrSubtitlePrefs>;
    const validKey = ASMR_SUBTITLE_FONT_PRESETS.some((p) => p.key === parsed.fontKey)
      ? (parsed.fontKey as AsmrSubtitleFontKey)
      : 'sans';
    return {
      fontKey: validKey,
      customFont: typeof parsed.customFont === 'string' ? parsed.customFont.slice(0, 120) : '',
      fontSize: clampAsmrSubtitleFontSize(Number(parsed.fontSize)),
      lineHeight: clampAsmrSubtitleLineHeight(Number(parsed.lineHeight)),
      drawerHeightPx: clampAsmrSubtitleDrawerHeight(Number(parsed.drawerHeightPx)),
      displayMode: normalizeDisplayMode(parsed.displayMode),
    };
  } catch {
    return { ...DEFAULT_ASMR_SUBTITLE_PREFS };
  }
}

export function saveAsmrSubtitlePrefs(next: AsmrSubtitlePrefs): AsmrSubtitlePrefs {
  const sanitized: AsmrSubtitlePrefs = {
    fontKey: ASMR_SUBTITLE_FONT_PRESETS.some((p) => p.key === next.fontKey) ? next.fontKey : 'sans',
    customFont: String(next.customFont || '').slice(0, 120),
    fontSize: clampAsmrSubtitleFontSize(next.fontSize),
    lineHeight: clampAsmrSubtitleLineHeight(next.lineHeight),
    drawerHeightPx: clampAsmrSubtitleDrawerHeight(next.drawerHeightPx),
    displayMode: normalizeDisplayMode(next.displayMode),
  };
  try {
    localStorage.setItem(ASMR_SUBTITLE_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
    window.dispatchEvent(new CustomEvent(ASMR_SUBTITLE_PREFS_EVENT, { detail: sanitized }));
  } catch {
    // ignore storage errors
  }
  return sanitized;
}

export function resolveAsmrSubtitleFontFamily(prefs: AsmrSubtitlePrefs): string {
  if (prefs.fontKey === 'custom') {
    const custom = prefs.customFont.trim().replace(/[;"<>]/g, '');
    if (custom) {
      const quoted = custom
        .split(',')
        .map((part) => {
          const t = part.trim().replace(/^['"]+|['"]+$/g, '');
          if (!t) return '';
          return /\s/.test(t) ? `"${t}"` : t;
        })
        .filter(Boolean)
        .join(', ');
      if (quoted) {
        return `${quoted}, "Noto Sans SC", "Microsoft YaHei", sans-serif`;
      }
    }
  }
  return (
    ASMR_SUBTITLE_FONT_PRESETS.find((p) => p.key === prefs.fontKey)?.stack ||
    ASMR_SUBTITLE_FONT_PRESETS[0].stack
  );
}

const runtimeBlobUrlByTrackId = new Map<string, string>();

export function registerRuntimeTrackBlobUrl(trackId: string, url: string): void {
  const prev = runtimeBlobUrlByTrackId.get(trackId);
  if (prev && prev !== url && prev.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(prev);
    } catch {
      // ignore
    }
  }
  runtimeBlobUrlByTrackId.set(trackId, url);
}

export function getRuntimeTrackBlobUrl(trackId: string): string {
  return runtimeBlobUrlByTrackId.get(trackId) || '';
}

export function formatDurationSec(raw?: number): string {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) return '--:--';
  const total = Math.floor(raw);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

export function formatBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getTrackExtension(title: string): string {
  const parts = String(title || '').trim().split('.');
  return parts.length > 1 ? parts.pop()!.toLowerCase() : '';
}

export function stripExtension(name: string): string {
  return String(name || '').replace(/\.[^./\\]+$/, '').toLowerCase();
}

export function findMatchingSubtitleTrack(
  tracks: AsmrTrackItem[],
  audioTrack: AsmrTrackItem | null | undefined
): AsmrTrackItem | null {
  if (!audioTrack || tracks.length === 0) return null;
  const subs = tracks.filter((t) => t.kind === 'subtitle');
  if (subs.length === 0) return null;

  const audioBase = stripExtension(audioTrack.title);
  const audioFolder = String(audioTrack.folder || '').toLowerCase();

  // Exact stem match (also covers Track01.wav.lrc -> stem Track01.wav or Track01)
  const exact = subs.find((s) => {
    const subStem = stripExtension(s.title);
    const subStemTwice = stripExtension(subStem);
    return (
      (subStem === audioBase || subStemTwice === audioBase) &&
      (!audioFolder || !s.folder || s.folder.toLowerCase() === audioFolder)
    );
  });
  if (exact) return exact;

  const looseExact = subs.find((s) => {
    const subStem = stripExtension(s.title);
    const subStemTwice = stripExtension(subStem);
    return subStem === audioBase || subStemTwice === audioBase;
  });
  if (looseExact) return looseExact;

  // Fallback: match leading number/track token
  const numMatch = audioBase.match(/(\d{1,3})/);
  if (numMatch) {
    const num = numMatch[1];
    const byNum = subs.find((s) => {
      const m = stripExtension(s.title).match(/(\d{1,3})/);
      return m && Number(m[1]) === Number(num);
    });
    if (byNum) return byNum;
  }

  return null;
}

function parseTimestampSec(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  const parts = cleaned.split(':');
  if (parts.length === 2) {
    const m = Number(parts[0]);
    const s = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(s)) return m * 60 + s;
  } else if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const s = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(s)) return h * 3600 + m * 60 + s;
  }
  return null;
}

export function parseSubtitleCues(rawText: string): SubtitleCue[] {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  if (!text.trim()) return [];
  const lines = text.split(/\r?\n/);
  const cues: SubtitleCue[] = [];

  // Detect VTT/SRT cue blocks first
  const hasArrows = lines.some((l) => l.includes('-->'));
  if (hasArrows) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line.includes('-->')) continue;
      const [startRaw, endRaw] = line.split('-->');
      const startSec = parseTimestampSec(startRaw);
      const endSec = parseTimestampSec((endRaw || '').trim().split(/\s+/)[0] || '');
      if (startSec === null) continue;
      const bodyLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== '') {
        bodyLines.push(lines[j].replace(/<[^>]+>/g, '').trim());
        j++;
      }
      const joined = bodyLines.filter(Boolean).join(' ');
      if (joined) {
        cues.push({ timeSec: startSec, endSec: endSec ?? undefined, text: joined });
      }
      i = j;
    }
    if (cues.length > 0) {
      return cues.sort((a, b) => a.timeSec - b.timeSec);
    }
  }

  // ASS/SSA format: Dialogue: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
  const hasAssDialogue = lines.some((l) => /^\s*Dialogue\s*:/i.test(l));
  if (hasAssDialogue) {
    for (const rawLine of lines) {
      const m = rawLine.match(/^\s*Dialogue\s*:\s*(.*)$/i);
      if (!m) continue;
      const parts = m[1].split(',');
      if (parts.length < 10) continue;
      const startSec = parseTimestampSec(parts[1] || '');
      const endSec = parseTimestampSec(parts[2] || '');
      if (startSec === null) continue;
      const body = parts
        .slice(9)
        .join(',')
        .replace(/\{[^}]*\}/g, '')
        .replace(/\\N|\\n/g, ' ')
        .trim();
      if (body) {
        cues.push({ timeSec: startSec, endSec: endSec ?? undefined, text: body });
      }
    }
    if (cues.length > 0) {
      return cues.sort((a, b) => a.timeSec - b.timeSec);
    }
  }

  // LRC format: [mm:ss.xx]lyric or [hh:mm:ss.xx]lyric
  const lrcTagRe = /\[(\d{1,3}:\d{2}(?::\d{2})?(?:[.:]\d{1,3})?)\]/g;
  for (const rawLine of lines) {
    const tags: number[] = [];
    let m: RegExpExecArray | null;
    lrcTagRe.lastIndex = 0;
    while ((m = lrcTagRe.exec(rawLine)) !== null) {
      const sec = parseTimestampSec(m[1]);
      if (sec !== null) tags.push(sec);
    }
    if (tags.length > 0) {
      const lyric = rawLine.replace(lrcTagRe, '').trim();
      if (lyric) {
        for (const t of tags) {
          cues.push({ timeSec: t, text: lyric });
        }
      }
    }
  }

  return cues.sort((a, b) => a.timeSec - b.timeSec);
}

export function findActiveSubtitleCue(cues: SubtitleCue[], currentSec: number): SubtitleCue | null {
  if (!cues || cues.length === 0) return null;
  let lo = 0;
  let hi = cues.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cues[mid].timeSec <= currentSec + 0.08) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (ans < 0) return null;
  const cue = cues[ans];
  if (typeof cue.endSec === 'number' && currentSec > cue.endSec + 0.25) {
    return null;
  }
  return cue;
}

export async function resolveAsmrPlayableAudioUrl(
  track: AsmrTrackItem,
  workUrl = ''
): Promise<string> {
  const memUrl = getRuntimeTrackBlobUrl(track.id);
  if (memUrl) return memUrl;

  const invoke = getTauriInvoke();
  if (invoke && track.localPath) {
    try {
      const streamUrl = (await invoke('cmd_get_asmr_stream_url', {
        localPath: track.localPath,
      })) as string;
      if (streamUrl) return streamUrl;
    } catch {
      // fall back to remote url if local path moved
    }
  }

  const remote = String(track.streamUrl || track.downloadUrl || '').trim();
  if (!remote) return '';

  if (invoke) {
    return remote;
  }

  // Web mode uses SSRF-safe Range proxy so hotlink-protected/CORS audio streams smoothly
  if (/^https?:\/\//i.test(remote)) {
    const refPart = /^https?:\/\//i.test(workUrl) ? `&ref=${encodeURIComponent(workUrl)}` : '';
    return `/api/asmr-media-proxy?url=${encodeURIComponent(remote)}${refPart}`;
  }
  return remote;
}

export async function loadAsmrSubtitleText(
  track: AsmrTrackItem,
  workUrl = ''
): Promise<string> {
  if (track.subtitleText && track.subtitleText.trim()) {
    return track.subtitleText;
  }

  const memUrl = getRuntimeTrackBlobUrl(track.id);
  if (memUrl) {
    const res = await fetch(memUrl);
    if (res.ok) return await res.text();
  }

  const invoke = getTauriInvoke();
  if (invoke) {
    const text = (await invoke('cmd_read_asmr_text_asset', {
      localPath: track.localPath || null,
      url: track.downloadUrl || track.streamUrl || null,
      referer: workUrl || null,
    })) as string;
    return text || '';
  }

  const remote = String(track.downloadUrl || track.streamUrl || '').trim();
  if (!remote) return '';
  const refPart = /^https?:\/\//i.test(workUrl) ? `&ref=${encodeURIComponent(workUrl)}` : '';
  const res = await fetch(`/api/asmr-media-proxy?url=${encodeURIComponent(remote)}${refPart}`);
  if (!res.ok) throw new Error('读取字幕文件失败');
  return await res.text();
}
