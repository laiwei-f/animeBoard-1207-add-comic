import React, { useEffect, useMemo, useState } from 'react';
import {
  AppWindow,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Globe,
  Maximize2,
  Minimize2,
  Play,
  RefreshCw,
  X,
} from 'lucide-react';
import type { OpenerConfig } from '../types';
import type { PlayerSession } from '../context/PlayerContext';
import {
  getTauriInvoke,
  isLocalPath,
  openExternalOrLocalLink,
  openTauriBrowserWindow,
  openTauriPlayerWindow,
  safeHref,
} from '../utils/links';
import { resolvePlayableMedia } from '../utils/player';

interface InAppPlayerModalProps {
  session: PlayerSession;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const InAppPlayerModal: React.FC<InAppPlayerModalProps> = ({
  session,
  localOpenMode,
  openerCfg,
  onClose,
  onToast,
}) => {
  const webLinks = useMemo(
    () => session.links.filter((l) => l.url && !isLocalPath(l.url)),
    [session.links]
  );

  const [activeIdx, setActiveIdx] = useState<number>(() => {
    const safeIdx = Math.max(0, Math.min(webLinks.length - 1, session.initialIndex));
    return safeIdx;
  });
  const currentLink = webLinks[activeIdx] || webLinks[0];
  const [customUrl, setCustomUrl] = useState<string>(currentLink?.url || '');
  const [editingUrl, setEditingUrl] = useState(false);
  const [wideMode, setWideMode] = useState(false);
  const [pureFocus, setPureFocus] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [videoError, setVideoError] = useState<string | null>(null);

  useEffect(() => {
    const nextIdx = Math.max(0, Math.min(webLinks.length - 1, session.initialIndex));
    setActiveIdx(nextIdx);
    setCustomUrl(webLinks[nextIdx]?.url || '');
    setVideoError(null);
    setReloadKey((k) => k + 1);
  }, [session, webLinks]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pureFocus) {
          setPureFocus(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [onClose, pureFocus]);

  const media = useMemo(() => resolvePlayableMedia(customUrl), [customUrl]);
  const inTauri = Boolean(getTauriInvoke());

  const handleSelectLink = (idx: number) => {
    setActiveIdx(idx);
    setCustomUrl(webLinks[idx]?.url || '');
    setVideoError(null);
    setReloadKey((k) => k + 1);
  };

  const handleCopyUrl = () => {
    const urlToCopy = safeHref(customUrl) || customUrl;
    if (!urlToCopy) return;
    try {
      if (navigator.clipboard) {
        void navigator.clipboard.writeText(urlToCopy);
        onToast('已复制播放链接');
      }
    } catch {
      onToast('复制失败，请手动复制地址栏内容');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-zinc-950/82 backdrop-blur-3xl saturate-50 flex items-center justify-center p-2 sm:p-5"
      onClick={onClose}
    >
      {/* Pure Focus Floating Frosted Controls */}
      {pureFocus && (
        <div
          className="fixed top-4 right-4 z-[85] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-900/65 backdrop-blur-xl border border-white/15 text-zinc-200 shadow-xl opacity-55 hover:opacity-100 transition-opacity"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setPureFocus(false)}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded-lg hover:bg-white/10 transition-colors"
            title="显示播放栏与线路控制 (Esc)"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>恢复控制栏</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/10 text-zinc-300 hover:text-white transition-colors"
            title="关闭播放器"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div
        className={`relative rounded-2xl flex flex-col overflow-hidden transition-all shadow-[0_24px_80px_rgba(0,0,0,0.75)] ${
          pureFocus
            ? 'bg-black border border-white/10'
            : 'bg-zinc-900/70 backdrop-blur-2xl text-zinc-100 border border-white/15'
        } ${
          wideMode || pureFocus ? 'w-full max-w-[96vw] h-[92vh]' : 'w-full max-w-5xl max-h-[90vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Frosted Player Header (hidden in pureFocus mode) */}
        {!pureFocus && (
          <div className="px-4 py-3 border-b border-white/10 bg-zinc-900/65 backdrop-blur-xl flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-7 h-7 rounded-lg bg-indigo-600/90 text-white flex items-center justify-center shrink-0">
                {media.mode === 'video' ? <Film className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </span>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-white truncate">
                    {currentLink?.label || session.title || '程序内播放器'}
                  </h3>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 shrink-0">
                    {media.providerLabel}
                  </span>
                </div>
                <div className="text-[11px] font-mono text-zinc-400 truncate max-w-[420px]">
                  {customUrl}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setPureFocus(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white/10 border border-white/15 text-zinc-100 rounded-lg hover:bg-indigo-600 hover:border-indigo-500 transition-colors whitespace-nowrap"
                title="隐藏所有控制栏，播放区外全部以毛玻璃遮挡"
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>纯享遮罩</span>
              </button>

              <button
                type="button"
                onClick={() => setEditingUrl((v) => !v)}
                className={`px-2.5 py-1 text-xs rounded-lg border transition-colors whitespace-nowrap ${
                  editingUrl
                    ? 'bg-indigo-600 border-indigo-500 text-white'
                    : 'bg-white/10 border-white/15 text-zinc-200 hover:bg-white/15'
                }`}
              >
                切换/输入地址
              </button>

              <button
                type="button"
                onClick={() => {
                  setVideoError(null);
                  setReloadKey((k) => k + 1);
                }}
                className="p-1.5 rounded-lg bg-white/10 border border-white/15 text-zinc-200 hover:text-white hover:bg-white/15 transition-colors"
                title="重新加载播放器"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleCopyUrl}
                className="p-1.5 rounded-lg bg-white/10 border border-white/15 text-zinc-200 hover:text-white hover:bg-white/15 transition-colors"
                title="复制地址"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>

              {inTauri && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      void openTauriBrowserWindow(customUrl, onToast)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-indigo-600 border border-indigo-500 text-white rounded-lg hover:bg-indigo-500 transition-colors whitespace-nowrap"
                    title="用本机 Brave / Edge 以无地址栏纯净窗口播放（未关闭且未最小化时自动浮于看板上方，方便边看边写备注）"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Brave/Edge 纯净窗</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void openTauriPlayerWindow(customUrl, currentLink?.label || session.title, onToast, false)
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-600 border border-emerald-500 text-white rounded-lg hover:bg-emerald-500 transition-colors whitespace-nowrap"
                    title="用程序内原生顶层窗口加载原网页，解决防嵌套空白与普通登录态"
                  >
                    <AppWindow className="w-3.5 h-3.5" />
                    <span>内置独立窗播放</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void openTauriPlayerWindow(customUrl, currentLink?.label || session.title, onToast, true)
                    }
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium bg-white/10 border border-white/15 text-zinc-200 rounded-lg hover:bg-amber-600 hover:border-amber-500 hover:text-white transition-colors whitespace-nowrap"
                    title="无痕模式重开独立播放窗（清除旧地区 Cookie 缓存）"
                  >
                    <span>无痕防缓存</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => openExternalOrLocalLink(customUrl, localOpenMode, openerCfg, onToast)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-white/10 border border-white/15 text-zinc-200 rounded-lg hover:bg-sky-600 hover:border-sky-500 hover:text-white transition-colors whitespace-nowrap"
                title="若当前网站禁止内嵌显示，可点击此按钮在外部浏览器打开"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>浏览器打开</span>
              </button>

              <button
                type="button"
                onClick={() => setWideMode((v) => !v)}
                className="p-1.5 rounded-lg bg-white/10 border border-white/15 text-zinc-200 hover:text-white hover:bg-white/15 transition-colors"
                title={wideMode ? '标准尺寸' : '剧场宽屏'}
              >
                {wideMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
                title="关闭 (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Multi-link Switcher & Editable Address Bar (hidden in pureFocus) */}
        {!pureFocus && (webLinks.length > 1 || editingUrl) && (
          <div className="px-4 py-2 border-b border-white/10 bg-zinc-900/55 backdrop-blur-xl space-y-2 text-xs">
            {webLinks.length > 1 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] text-zinc-400 shrink-0">切换线路：</span>
                {webLinks.map((lnk, idx) => (
                  <button
                    key={`${lnk.url}-${idx}`}
                    type="button"
                    onClick={() => handleSelectLink(idx)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] transition-colors ${
                      idx === activeIdx && customUrl === lnk.url
                        ? 'bg-indigo-600 border-indigo-500 text-white font-medium'
                        : 'bg-white/10 border-white/15 text-zinc-200 hover:bg-white/15'
                    }`}
                  >
                    <Globe className="w-3 h-3 opacity-70" />
                    <span className="truncate max-w-[140px]">{lnk.label || `线路 ${idx + 1}`}</span>
                  </button>
                ))}
              </div>
            )}

            {editingUrl && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setVideoError(null);
                  setReloadKey((k) => k + 1);
                  setEditingUrl(false);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="粘贴直链 (.mp4/.webm)、B站 BV/av 链接、YouTube 或网页播放地址…"
                  className="flex-1 px-3 py-1.5 bg-zinc-950/80 border border-white/15 rounded-lg text-xs text-zinc-100 font-mono focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-medium whitespace-nowrap"
                >
                  加载播放
                </button>
              </form>
            )}
          </div>
        )}

        {/* Media Stage (100% pure playback area) */}
        <div
          className={`relative bg-black flex items-center justify-center ${
            wideMode || pureFocus ? 'flex-1 min-h-0' : 'aspect-video w-full'
          }`}
        >
          {!media.embedUrl ? (
            <div className="text-center text-xs text-zinc-400 p-6">暂无可加载的有效视频地址</div>
          ) : media.mode === 'video' ? (
            videoError ? (
              <div className="text-center space-y-3 p-6 max-w-md">
                <p className="text-xs text-rose-400">{videoError}</p>
                <button
                  type="button"
                  onClick={() => openExternalOrLocalLink(customUrl, localOpenMode, openerCfg, onToast)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-500"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> 在外部浏览器打开
                </button>
              </div>
            ) : (
              <video
                key={`${media.embedUrl}-${reloadKey}`}
                src={media.embedUrl}
                controls
                autoPlay
                playsInline
                onError={() => setVideoError('直链视频加载失败（可能是格式不支持、地址失效或服务器禁止跨域播放）')}
                className="w-full h-full object-contain bg-black"
              />
            )
          ) : (
            <iframe
              key={`${media.embedUrl}-${reloadKey}`}
              src={media.embedUrl}
              title={currentLink?.label || session.title || '内嵌播放器'}
              className="w-full h-full border-0 bg-black"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
        </div>

        {/* Frosted Footer Tip (hidden in pureFocus) */}
        {!pureFocus && media.supportsEmbedTip && (
          <div className="px-4 py-2 bg-zinc-900/65 backdrop-blur-xl border-t border-white/10 flex items-center justify-between gap-3 text-[11px] text-zinc-300 flex-wrap">
            <span>
              {inTauri
                ? '提示：周围背景已开启毛玻璃防打扰遮罩；若画面空白或需登录/VPN，请点上方「内置独立窗播放」，或点击「纯享遮罩」隐藏全部控制栏。'
                : '提示：周围背景已开启毛玻璃防打扰遮罩；点「纯享遮罩」可隐藏全部控制栏；若站点禁止嵌入请点右上角「浏览器打开」。'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
