import React, { useEffect, useMemo, useState } from 'react';
import { Headphones } from 'lucide-react';
import {
  fetchRemoteImageObjectUrl,
  getCachedLocalCoverUrl,
  loadLocalCoverUrl,
} from '../utils/coverStorage';
import { getTauriInvoke } from '../utils/links';

interface AsmrCoverThumbProps {
  localCoverId?: string;
  coverUrl: string;
  pageUrl?: string;
  title: string;
  cacheVersion?: number;
  className?: string;
  compact?: boolean;
  fit?: 'cover' | 'contain';
  onAspectRatio?: (ratio: number) => void;
}

function normalizeUrl(src?: string): string {
  const s = String(src || '').trim();
  if (!s) return '';
  if (
    /^data:image\//i.test(s) ||
    /^https?:\/\//i.test(s) ||
    s.startsWith('/api/image-proxy?') ||
    s.startsWith('/api/manga-covers/') ||
    s.startsWith('/assets/')
  ) {
    return s;
  }
  if (s.startsWith('//')) return `https:${s}`;
  return s;
}

export const AsmrCoverThumb: React.FC<AsmrCoverThumbProps> = ({
  localCoverId,
  coverUrl,
  pageUrl = '',
  title,
  cacheVersion = 0,
  className = '',
  compact = false,
  fit = 'cover',
  onAspectRatio,
}) => {
  const isTauriEnv = Boolean(getTauriInvoke());
  const initialCached = localCoverId ? getCachedLocalCoverUrl(localCoverId) : '';
  const [localSrc, setLocalSrc] = useState<string>(initialCached);
  const [localChecked, setLocalChecked] = useState<boolean>(!localCoverId || Boolean(initialCached));
  const [tauriProxySrc, setTauriProxySrc] = useState<string>('');
  const [tauriProxyFetching, setTauriProxyFetching] = useState<boolean>(false);
  const [stage, setStage] = useState<'local' | 'direct' | 'proxy' | 'failed'>(
    initialCached ? 'local' : 'direct'
  );

  const safeDirect = normalizeUrl(coverUrl);
  const isRemoteHttp = /^https?:\/\//i.test(safeDirect);

  useEffect(() => {
    let active = true;
    if (!localCoverId) {
      setLocalSrc('');
      setLocalChecked(true);
      setStage('direct');
      return;
    }
    const mem = getCachedLocalCoverUrl(localCoverId);
    if (mem) {
      setLocalSrc(mem);
      setStage('local');
      setLocalChecked(true);
      return;
    }
    setLocalChecked(false);
    void loadLocalCoverUrl(localCoverId).then((url) => {
      if (!active) return;
      if (url) {
        setLocalSrc(url);
        setStage('local');
      } else {
        setLocalSrc('');
        setStage('direct');
      }
      setLocalChecked(true);
    });
    return () => {
      active = false;
    };
  }, [localCoverId, cacheVersion]);

  useEffect(() => {
    setTauriProxySrc('');
    setTauriProxyFetching(false);
    if (!localSrc && localChecked) {
      setStage('direct');
    }
  }, [safeDirect, pageUrl, localSrc, localChecked, cacheVersion]);

  useEffect(() => {
    if (stage !== 'proxy' || !isTauriEnv || !isRemoteHttp) return;
    let active = true;
    setTauriProxyFetching(true);
    void fetchRemoteImageObjectUrl(safeDirect, pageUrl).then((objUrl) => {
      if (!active) return;
      setTauriProxyFetching(false);
      if (objUrl) setTauriProxySrc(objUrl);
      else setStage('failed');
    });
    return () => {
      active = false;
    };
  }, [stage, isTauriEnv, isRemoteHttp, safeDirect, pageUrl]);

  const webProxyUrl = useMemo(() => {
    if (isTauriEnv || !isRemoteHttp) return '';
    const refPart = /^https?:\/\//i.test(pageUrl) ? `&ref=${encodeURIComponent(pageUrl)}` : '';
    return `/api/image-proxy?url=${encodeURIComponent(safeDirect)}${refPart}`;
  }, [isTauriEnv, isRemoteHttp, safeDirect, pageUrl]);

  const activeSrc =
    stage === 'local'
      ? localSrc
      : stage === 'direct'
      ? safeDirect
      : stage === 'proxy'
      ? isTauriEnv
        ? tauriProxySrc
        : webProxyUrl
      : '';

  if ((localCoverId && !localChecked) || (stage === 'proxy' && isTauriEnv && tauriProxyFetching)) {
    return (
      <div className={`w-full h-full bg-zinc-100 animate-pulse flex items-center justify-center ${className}`}>
        <Headphones className={`${compact ? 'w-4 h-4' : 'w-6 h-6'} text-zinc-300`} />
      </div>
    );
  }

  if (!activeSrc) {
    return (
      <div
        className={`w-full h-full bg-gradient-to-br from-violet-50 via-zinc-100 to-indigo-50 flex flex-col items-center justify-center ${
          compact ? 'p-1' : 'p-4'
        } text-center select-none ${className}`}
      >
        <Headphones className={`${compact ? 'w-4 h-4' : 'w-8 h-8 mb-2'} text-violet-300`} />
        {!compact && (
          <span className="font-editorial text-xs font-semibold text-zinc-500 line-clamp-2 leading-relaxed">
            {title || 'ASMR 音声作品'}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={title || 'ASMR 封面'}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onLoad={(e) => {
        const img = e.currentTarget;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          onAspectRatio?.(img.naturalWidth / img.naturalHeight);
        }
      }}
      onError={() => {
        if (stage === 'local') setStage(safeDirect ? 'direct' : 'failed');
        else if (stage === 'direct' && isRemoteHttp) setStage('proxy');
        else setStage('failed');
      }}
      className={`w-full h-full ${fit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
};
