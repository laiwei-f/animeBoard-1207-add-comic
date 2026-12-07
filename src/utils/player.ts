import { isLocalPath, safeHref } from './links';

export interface PlayableMediaInfo {
  originalUrl: string;
  embedUrl: string;
  mode: 'video' | 'iframe';
  providerLabel: string;
  supportsEmbedTip: boolean;
}

const DIRECT_VIDEO_EXT_RE = /\.(mp4|webm|ogg|ogv|m4v|mov)(?:[?#].*)?$/i;
const HLS_EXT_RE = /\.m3u8(?:[?#].*)?$/i;

function supportsNativeHls(): boolean {
  try {
    const v = document.createElement('video');
    return v.canPlayType('application/vnd.apple.mpegurl') !== '';
  } catch {
    return false;
  }
}

const VIDEO_SITE_HINT_RE =
  /(bilibili\.com|b23\.tv|youtube\.com|youtu\.be|vimeo\.com|acfun\.cn|nicovideo\.jp|iqiyi\.com|v\.qq\.com|youku\.com|mgtv\.com|ani\.gamer\.com\.tw|bahamut\.com\.tw|crunchyroll\.com|netflix\.com|disneyplus\.com|player\.|\/embed\/|\/play\/|\/watch)/i;

export function isLikelyVideoLink(url?: string, fallbackLabel?: string): boolean {
  const u = String(url || '').trim();
  if (!u || isLocalPath(u)) return false;
  if (DIRECT_VIDEO_EXT_RE.test(u) || HLS_EXT_RE.test(u)) return true;
  if (VIDEO_SITE_HINT_RE.test(u)) return true;
  return fallbackLabel === '观看';
}

export function resolvePlayableMedia(rawUrl: string): PlayableMediaInfo {
  const href = safeHref(rawUrl);
  if (!href) {
    return {
      originalUrl: rawUrl,
      embedUrl: '',
      mode: 'iframe',
      providerLabel: '无效链接',
      supportsEmbedTip: true,
    };
  }

  if (DIRECT_VIDEO_EXT_RE.test(href) || (HLS_EXT_RE.test(href) && supportsNativeHls())) {
    return {
      originalUrl: rawUrl,
      embedUrl: href,
      mode: 'video',
      providerLabel: '直链视频播放',
      supportsEmbedTip: false,
    };
  }

  try {
    const parsed = new URL(href);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname;

    // Bilibili official player URL
    if (host.includes('player.bilibili.com')) {
      return {
        originalUrl: rawUrl,
        embedUrl: href,
        mode: 'iframe',
        providerLabel: 'B站内嵌播放器',
        supportsEmbedTip: false,
      };
    }

    // Bilibili video BV / av / bangumi
    if (host.includes('bilibili.com')) {
      const bvMatch = path.match(/\/video\/(BV[0-9A-Za-z]+)/i);
      const pParam = parsed.searchParams.get('p') || '1';
      if (bvMatch) {
        return {
          originalUrl: rawUrl,
          embedUrl: `https://player.bilibili.com/player.html?bvid=${bvMatch[1]}&p=${encodeURIComponent(pParam)}&autoplay=1&high_quality=1`,
          mode: 'iframe',
          providerLabel: 'B站内嵌播放器',
          supportsEmbedTip: true,
        };
      }

      const avMatch = path.match(/\/video\/av(\d+)/i);
      if (avMatch) {
        return {
          originalUrl: rawUrl,
          embedUrl: `https://player.bilibili.com/player.html?aid=${avMatch[1]}&p=${encodeURIComponent(pParam)}&autoplay=1&high_quality=1`,
          mode: 'iframe',
          providerLabel: 'B站内嵌播放器',
          supportsEmbedTip: true,
        };
      }

      const epMatch = path.match(/\/bangumi\/play\/ep(\d+)/i);
      if (epMatch) {
        return {
          originalUrl: rawUrl,
          embedUrl: `https://player.bilibili.com/player.html?episodeId=${epMatch[1]}&autoplay=1`,
          mode: 'iframe',
          providerLabel: 'B站番剧内嵌',
          supportsEmbedTip: true,
        };
      }
    }

    // YouTube watch / short / shorts / embed
    if (host.includes('youtube.com') || host === 'youtu.be') {
      let vid = '';
      if (host === 'youtu.be') {
        vid = path.replace(/^\/+/, '').split('/')[0] || '';
      } else if (path.startsWith('/shorts/')) {
        vid = path.replace('/shorts/', '').split('/')[0] || '';
      } else if (path.startsWith('/embed/')) {
        vid = path.replace('/embed/', '').split('/')[0] || '';
      } else {
        vid = parsed.searchParams.get('v') || '';
      }
      if (vid) {
        return {
          originalUrl: rawUrl,
          embedUrl: `https://www.youtube.com/embed/${encodeURIComponent(vid)}?autoplay=1`,
          mode: 'iframe',
          providerLabel: 'YouTube 播放器',
          supportsEmbedTip: false,
        };
      }
    }

    // Vimeo
    if (host.includes('vimeo.com') && !host.includes('player.vimeo.com')) {
      const vm = path.match(/\/(\d+)/);
      if (vm) {
        return {
          originalUrl: rawUrl,
          embedUrl: `https://player.vimeo.com/video/${vm[1]}?autoplay=1`,
          mode: 'iframe',
          providerLabel: 'Vimeo 播放器',
          supportsEmbedTip: false,
        };
      }
    }
  } catch {
    // fallback to generic iframe below
  }

  return {
    originalUrl: rawUrl,
    embedUrl: href,
    mode: 'iframe',
    providerLabel: '网页内嵌播放',
    supportsEmbedTip: true,
  };
}
