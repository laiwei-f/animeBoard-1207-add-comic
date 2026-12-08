import React, { useCallback, useEffect, useState } from 'react';
import {
  Eraser,
  FolderOpen,
  HardDrive,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { clearRuntimeCoverPreviewCache } from '../utils/coverStorage';
import { getTauriInvoke } from '../utils/links';

interface CacheStatsResult {
  storageDir: string;
  webviewBytes: number;
  webviewCacheBytes: number;
  browserProfileBytes: number;
  browserCacheBytes: number;
  coversBytes: number;
  cleanableCacheBytes: number;
  autoCleanOnExit: boolean;
}

interface CacheClearResult {
  mode: string;
  beforeBytes: number;
  afterBytes: number;
  freedBytes: number;
  pendingRestart: boolean;
}

interface CacheCleanModalProps {
  open: boolean;
  onClose: () => void;
  onFlushBeforeRestart: () => Promise<void>;
  onToast: (msg: string) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export const CacheCleanModal: React.FC<CacheCleanModalProps> = ({
  open,
  onClose,
  onFlushBeforeRestart,
  onToast,
}) => {
  const invoke = getTauriInvoke();
  const [stats, setStats] = useState<CacheStatsResult | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [savingAutoClean, setSavingAutoClean] = useState(false);
  const [cleaningMode, setCleaningMode] = useState<null | 'quick' | 'restart' | 'full_reset'>(null);
  const [confirmFullReset, setConfirmFullReset] = useState(false);

  const loadStats = useCallback(async () => {
    if (!invoke) return;
    setLoadingStats(true);
    try {
      const res = (await invoke('cmd_get_cache_stats')) as CacheStatsResult;
      if (res && typeof res === 'object') {
        setStats(res);
      }
    } catch (err) {
      onToast(`读取缓存占用失败：${String(err)}`);
    } finally {
      setLoadingStats(false);
    }
  }, [invoke, onToast]);

  useEffect(() => {
    if (!open) {
      setConfirmFullReset(false);
      return;
    }
    if (invoke) {
      void loadStats();
    }
  }, [open, invoke, loadStats]);

  if (!open) return null;

  const handleQuickCleanNoRestart = async () => {
    const memCleared = clearRuntimeCoverPreviewCache();
    if (!invoke) {
      onToast(
        memCleared > 0
          ? `已释放 ${memCleared} 项内存图片预览缓存（用户数据与本地封面保留）`
          : '当前内存预览缓存已为空，浏览器版无 WebView2Data 目录'
      );
      return;
    }

    setCleaningMode('quick');
    try {
      const res = (await invoke('cmd_clear_webview_cache', {
        mode: 'cache_only',
        restartNow: false,
      })) as CacheClearResult;
      await loadStats();
      const freedText = formatBytes(res.freedBytes);
      const remainText = formatBytes(res.afterBytes);
      if (res.afterBytes > 0) {
        onToast(
          `已立即释放 ${freedText} 缓存；剩余 ${remainText} 正被运行中的 WebView2 占用，已预约下次启动时自动清理`
        );
      } else {
        onToast(`缓存清理完成，共释放 ${freedText}`);
      }
    } catch (err) {
      onToast(`清理缓存失败：${String(err)}`);
    } finally {
      setCleaningMode(null);
    }
  };

  const handleCleanAndRestart = async (mode: 'cache_only' | 'full_reset') => {
    clearRuntimeCoverPreviewCache();
    if (!invoke) return;
    setCleaningMode(mode === 'full_reset' ? 'full_reset' : 'restart');
    try {
      await onFlushBeforeRestart();
      const res = (await invoke('cmd_clear_webview_cache', {
        mode,
        restartNow: true,
      })) as CacheClearResult;
      const hint =
        mode === 'full_reset'
          ? '已预约重启彻底重建 WebView2Data，番剧与漫画数据及本地封面将自动恢复…'
          : `已清理 ${formatBytes(res.freedBytes)}，正在重启以彻底释放剩余缓存…`;
      onToast(hint);
      await invoke('cmd_restart_app');
    } catch (err) {
      onToast(`清理并重启失败：${String(err)}`);
      setCleaningMode(null);
    }
  };

  const handleOpenStorageDir = async () => {
    if (!invoke) return;
    try {
      await invoke('cmd_open_storage_dir');
    } catch (err) {
      onToast(`打开存储目录失败：${String(err)}`);
    }
  };

  const handleToggleAutoClean = async (nextVal: boolean) => {
    if (!invoke) return;
    setSavingAutoClean(true);
    try {
      await invoke('cmd_save_cache_config', { autoCleanOnExit: nextVal });
      setStats((prev) => (prev ? { ...prev, autoCleanOnExit: nextVal } : prev));
      onToast(
        nextVal
          ? '已开启：每次关闭软件后将自动释放 WebView2 网页缓存（保留登录态与书库）'
          : '已关闭退出自动清理，仍可随时手动一键清理'
      );
    } catch (err) {
      onToast(`保存自动清理设置失败：${String(err)}`);
    } finally {
      setSavingAutoClean(false);
    }
  };

  const isBusy = cleaningMode !== null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={() => !isBusy && onClose()}
    >
      <div
        className="bg-white border border-zinc-200 rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-600 shrink-0">
              <Eraser className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-editorial text-lg font-bold text-zinc-900">缓存诊断与一键清理</h3>
              <p className="text-xs text-zinc-500 mt-0.5">
                释放膨胀的 WebView2 网页缓存与显卡着色器缓存，完整保留你的书库与封面
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs text-zinc-700">
          {invoke ? (
            <>
              {/* Storage Path & Live Cache Size */}
              <div className="border border-zinc-200 rounded-xl p-4 bg-zinc-50/70 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-zinc-900">
                    <HardDrive className="w-3.5 h-3.5 text-zinc-600" />
                    <span>当前实例缓存占用</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={loadingStats || isBusy}
                      onClick={() => void loadStats()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-zinc-200 text-[11px] text-zinc-600 hover:text-zinc-900 hover:border-zinc-300 disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingStats ? 'animate-spin' : ''}`} />
                      <span>刷新</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleOpenStorageDir()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-zinc-200 text-[11px] text-zinc-600 hover:text-zinc-900 hover:border-zinc-300 disabled:opacity-50"
                    >
                      <FolderOpen className="w-3 h-3" />
                      <span>打开目录</span>
                    </button>
                  </div>
                </div>

                {stats && (
                  <div className="text-[11px] font-mono-num text-zinc-500 bg-white border border-zinc-200/80 rounded-lg px-2.5 py-1.5 break-all">
                    {stats.storageDir}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-white border border-zinc-200/90 rounded-lg p-3">
                    <div className="text-[11px] text-zinc-500">WebView2Data 总占用</div>
                    <div className="mt-1 font-mono-num text-base font-bold text-zinc-900">
                      {loadingStats && !stats ? '统计中…' : formatBytes(stats?.webviewBytes || 0)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-teal-700 font-mono-num">
                      其中可清缓存 {formatBytes(stats?.webviewCacheBytes || 0)}
                    </div>
                  </div>

                  <div className="bg-white border border-zinc-200/90 rounded-lg p-3">
                    <div className="text-[11px] text-zinc-500">独立播放窗浏览缓存</div>
                    <div className="mt-1 font-mono-num text-base font-bold text-zinc-900">
                      {loadingStats && !stats ? '统计中…' : formatBytes(stats?.browserProfileBytes || 0)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-teal-700 font-mono-num">
                      其中可清缓存 {formatBytes(stats?.browserCacheBytes || 0)}
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 bg-emerald-50/80 border border-emerald-200/90 rounded-lg px-3 py-2 text-[11px] text-emerald-900">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    <strong>受保护数据（不会被清理）：</strong>
                    <span className="font-mono-num">anime_tracker_data.json</span>（番剧/原作/纯漫画记录）与{' '}
                    <span className="font-mono-num">manga_covers/</span>（当前本地封面{' '}
                    <span className="font-mono-num font-semibold">{formatBytes(stats?.coversBytes || 0)}</span>）。
                  </div>
                </div>
              </div>

              {/* Auto-clean on Exit Setting */}
              <div className="border border-teal-200/90 rounded-xl p-3.5 bg-teal-50/45 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="font-semibold text-zinc-900">关闭软件后自动释放缓存</div>
                  <p className="text-[11px] text-zinc-600 leading-relaxed">
                    开启后，每次退出程序并在 WebView2 解除文件锁的瞬间，自动在后台静默清理网页、JS 与显卡着色器缓存（不删登录 Cookie、书库与封面）。
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={stats ? stats.autoCleanOnExit : true}
                  disabled={savingAutoClean || isBusy || !stats}
                  onClick={() => void handleToggleAutoClean(!(stats ? stats.autoCleanOnExit : true))}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none disabled:opacity-50 ${
                    (stats ? stats.autoCleanOnExit : true) ? 'bg-teal-600' : 'bg-zinc-300'
                  }`}
                >
                  <span
                    className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm ring-0 transition duration-200 ${
                      (stats ? stats.autoCleanOnExit : true) ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* Primary Recommended Action */}
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleCleanAndRestart('cache_only')}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 text-white font-medium hover:bg-zinc-800 disabled:opacity-50 transition-colors shadow-xs"
                >
                  {cleaningMode === 'restart' ? (
                    <RotateCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-teal-300" />
                  )}
                  <span>
                    {cleaningMode === 'restart'
                      ? '正在保存书库并重启清理缓存…'
                      : `一键清理网页缓存并重启（立即释放 · 约 ${formatBytes(stats?.cleanableCacheBytes || 0)}）`}
                  </span>
                </button>
                <p className="text-[11px] text-zinc-500 leading-relaxed px-1">
                  只清理 HTTP 网页缓存、JS 代码缓存、GPU 着色器与崩溃日志；外部视频/漫画网站的<strong>登录 Cookie</strong>{' '}
                  与看板界面偏好均会保留。
                </p>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleQuickCleanNoRestart()}
                  className="w-full flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-zinc-200 text-zinc-700 font-medium hover:bg-zinc-50 hover:border-zinc-300 disabled:opacity-50 transition-colors"
                >
                  <Eraser className="w-3.5 h-3.5 text-teal-600" />
                  <span>
                    {cleaningMode === 'quick'
                      ? '正在清理未占用缓存…'
                      : '仅清理当前未占用缓存（不重启，剩余部分关闭软件后自动清完）'}
                  </span>
                </button>
              </div>

              {/* Deep Full Reset Option */}
              <div className="border-t border-zinc-200 pt-3.5">
                {!confirmFullReset ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-[11px] text-zinc-500">
                      若清理后 <span className="font-mono-num">WebView2Data</span> 仍偏大（如内嵌页积累的离线数据库），可彻底重建。
                    </div>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmFullReset(true)}
                      className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50/70 text-rose-700 hover:bg-rose-100 text-[11px] font-medium disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>彻底重置浏览器目录</span>
                    </button>
                  </div>
                ) : (
                  <div className="border border-rose-200 bg-rose-50/80 rounded-xl p-3 space-y-2.5">
                    <div className="text-[11px] text-rose-900 leading-relaxed">
                      <strong>确认彻底重置 WebView2Data 并重启？</strong>
                      <br />
                      重启前会自动将所有番剧、纯漫画与系列原作保存至{' '}
                      <span className="font-mono-num">anime_tracker_data.json</span>，本地封面{' '}
                      <span className="font-mono-num">manga_covers/</span> 也会完好保留并在启动后自动恢复；仅外部网站的登录态和少量界面折叠偏好会恢复默认。
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmFullReset(false)}
                        className="px-3 py-1 rounded-lg bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleCleanAndRestart('full_reset')}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-rose-600 text-white font-medium hover:bg-rose-700 disabled:opacity-50"
                      >
                        {cleaningMode === 'full_reset' && <RotateCw className="w-3 h-3 animate-spin" />}
                        <span>确认重置并立即重启</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-3">
              <div className="border border-zinc-200 rounded-xl p-4 bg-zinc-50/80 text-zinc-600 leading-relaxed space-y-1.5">
                <div className="font-semibold text-zinc-900">当前运行于浏览器预览环境</div>
                <p>
                  <span className="font-mono-num">WebView2Data</span> 仅存在于 Windows 桌面端（.exe）数据目录中。在桌面端打开此面板即可一键查看占用并清理{' '}
                  <span className="font-mono-num">WebView2Data</span> 与独立播放窗缓存。
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleQuickCleanNoRestart()}
                className="w-full flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-zinc-900 text-white font-medium hover:bg-zinc-800 transition-colors"
              >
                <Eraser className="w-4 h-4 text-teal-300" />
                <span>释放当前页面内存封面预览缓存</span>
              </button>
            </div>
          )}
        </div>

        <div className="px-6 py-3 border-t border-zinc-200 flex justify-end bg-zinc-50/70 rounded-b-2xl">
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-white border border-zinc-200 text-zinc-700 rounded-lg hover:bg-zinc-100 disabled:opacity-50"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
