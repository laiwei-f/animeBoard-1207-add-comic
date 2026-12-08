import React, { useCallback, useEffect, useState } from 'react';
import {
  AppWindow,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  FolderOpen,
  Globe,
  Puzzle,
  RefreshCw,
  RotateCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { OpenerConfig } from '../types';
import {
  buildCleanWindowUserscript,
  buildHelperInstallCmd,
  buildHelperUninstallCmd,
  downloadTextFile,
  getBrowserPlayerConfig,
  getPlayerWindowMode,
  getTauriInvoke,
  openLocalWithAction,
  openTauriBrowserWindow,
  setBrowserPlayerConfig,
  setPlayerWindowMode,
  type BrowserPlayerConfig,
  type DetectedBrowser,
  type PlayerWindowMode,
} from '../utils/links';

interface NetworkConfig {
  proxyServer: string;
  disableQuic: boolean;
  blockWebrtcLeak: boolean;
  preventDnsLeak: boolean;
  ignoreCertErrors: boolean;
}

interface DetectedProxyPort {
  port: number;
  label: string;
  suggestedUrl: string;
}

interface WindowsProxyDetection {
  systemProxyEnabled: boolean;
  systemProxyServer: string;
  autoConfigUrl: string;
  detectedPorts: DetectedProxyPort[];
}

interface LocalOpenSettingsModalProps {
  open: boolean;
  onClose: () => void;
  localOpenMode: string;
  onChangeMode: (mode: string) => void;
  openerCfg: OpenerConfig;
  onChangeOpenerCfg: (next: OpenerConfig) => void;
  onOpenCacheClean?: () => void;
  onToast: (msg: string) => void;
}

export const LocalOpenSettingsModal: React.FC<LocalOpenSettingsModalProps> = ({
  open,
  onClose,
  localOpenMode,
  onChangeMode,
  openerCfg,
  onChangeOpenerCfg,
  onOpenCacheClean,
  onToast,
}) => {
  const invoke = getTauriInvoke();
  const [playerMode, setPlayerMode] = useState<PlayerWindowMode>(() => getPlayerWindowMode());
  const [browserCfg, setBrowserCfg] = useState<BrowserPlayerConfig>(() => getBrowserPlayerConfig());
  const [detectedBrowsers, setDetectedBrowsers] = useState<DetectedBrowser[]>([]);
  const [netCfg, setNetCfg] = useState<NetworkConfig>({
    proxyServer: '',
    disableQuic: true,
    blockWebrtcLeak: true,
    preventDnsLeak: true,
    ignoreCertErrors: false,
  });
  const [savingNet, setSavingNet] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [proxyDiag, setProxyDiag] = useState<WindowsProxyDetection | null>(null);
  const [preparingExt, setPreparingExt] = useState(false);
  const [extDirPath, setExtDirPath] = useState('');

  const runProxyDetect = useCallback(async () => {
    if (!invoke) return;
    setDetecting(true);
    try {
      const res = (await invoke('cmd_detect_windows_proxy')) as WindowsProxyDetection;
      if (res && typeof res === 'object') {
        setProxyDiag(res);
      }
    } catch {
      // ignore detection error
    } finally {
      setDetecting(false);
    }
  }, [invoke]);

  useEffect(() => {
    if (!open || !invoke) return;
    invoke('cmd_get_network_config')
      .then((res) => {
        if (res && typeof res === 'object') {
          const r = res as Partial<NetworkConfig>;
          setNetCfg({
            proxyServer: String(r.proxyServer || ''),
            disableQuic: r.disableQuic !== false,
            blockWebrtcLeak: r.blockWebrtcLeak !== false,
            preventDnsLeak: r.preventDnsLeak !== false,
            ignoreCertErrors: Boolean(r.ignoreCertErrors),
          });
        }
      })
      .catch(() => {});
    invoke('cmd_detect_browsers')
      .then((res) => {
        if (Array.isArray(res)) {
          setDetectedBrowsers(res as DetectedBrowser[]);
        }
      })
      .catch(() => {});
    void runProxyDetect();
  }, [open, invoke, runProxyDetect]);

  if (!open) return null;

  const handleSelectPlayerMode = (mode: PlayerWindowMode) => {
    setPlayerMode(mode);
    setPlayerWindowMode(mode);
    const desc =
      mode === 'native_window'
        ? '已切换为：内置独立播放窗 (WebView2)'
        : mode === 'browser_app'
          ? '已切换为：Edge / Brave 纯净独立窗（直接复用浏览器代理插件与登录态）'
          : '已切换为：弹窗内嵌播放器（毛玻璃遮罩）';
    onToast(desc);
  };

  const updateBrowserCfg = (next: BrowserPlayerConfig) => {
    setBrowserCfg(next);
    setBrowserPlayerConfig(next);
  };

  const resolveExtensionsUrl = (): string => {
    const exeLower = browserCfg.browserExe.toLowerCase();
    const idLower = browserCfg.browserId.toLowerCase();
    const preferred =
      idLower && idLower !== 'auto' && idLower !== 'custom'
        ? idLower
        : exeLower.includes('brave')
          ? 'brave'
          : exeLower.includes('msedge') || exeLower.includes('edge')
            ? 'edge'
            : exeLower.includes('chrome')
              ? 'chrome'
              : detectedBrowsers.find((b) => b.id === 'brave')?.id ||
                detectedBrowsers.find((b) => b.id === 'edge')?.id ||
                detectedBrowsers[0]?.id ||
                'edge';
    if (preferred === 'brave') return 'brave://extensions';
    if (preferred === 'chrome') return 'chrome://extensions';
    return 'edge://extensions';
  };

  const copyToClipboard = async (text: string, okMsg: string) => {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        onToast(okMsg);
        return;
      }
    } catch {
      // ignore clipboard errors
    }
    onToast(`复制失败，请手动复制：${text}`);
  };

  const handlePrepareCleanExt = async () => {
    if (!invoke) return;
    setPreparingExt(true);
    try {
      const dir = (await invoke('cmd_prepare_clean_window_extension', { openDir: true })) as string;
      if (typeof dir === 'string' && dir) {
        setExtDirPath(dir);
      }
      onToast(`已生成防跳出扩展并打开目录，拖入 ${resolveExtensionsUrl()} 即可`);
    } catch (err) {
      onToast(`生成防跳出扩展失败：${String(err)}`);
    } finally {
      setPreparingExt(false);
    }
  };

  const handleSaveNetwork = async (restartAfter: boolean) => {
    if (!invoke) return;
    setSavingNet(true);
    try {
      await invoke('cmd_save_network_config', { config: netCfg });
      if (restartAfter) {
        onToast('网络代理配置已保存，正在重启应用生效…');
        await invoke('cmd_restart_app');
      } else {
        onToast('网络代理配置已保存（下次启动生效）');
      }
    } catch (err) {
      onToast(`保存网络设置失败：${String(err)}`);
    } finally {
      setSavingNet(false);
    }
  };

  const formatSystemProxyUrl = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^[a-z0-9]+:\/\//i.test(trimmed)) return trimmed;
    if (trimmed.includes('=')) {
      const httpsPart = trimmed
        .split(';')
        .find((p) => p.trim().toLowerCase().startsWith('https='));
      const firstPart = httpsPart || trimmed.split(';')[0];
      const addr = firstPart.split('=').slice(1).join('=').trim();
      return addr ? `http://${addr}` : '';
    }
    return `http://${trimmed}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-zinc-200 rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div>
            <h3 className="font-editorial text-lg font-bold text-zinc-900">本地文件与播放网络设置</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              配置本地电子书 / 漫画打开方式、内置视频播放模式与桌面端 VPN 防漏流代理
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs text-zinc-700">
          {/* In-App Video Window Mode */}
          <div className="border border-indigo-200/80 rounded-xl p-4 space-y-3 bg-indigo-50/35">
            <div className="flex items-center gap-2 font-semibold text-zinc-900">
              <AppWindow className="w-4 h-4 text-indigo-600" />
              <span>程序内网页视频播放方式</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => handleSelectPlayerMode('native_window')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  playerMode === 'native_window'
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                    : 'border-zinc-200 bg-white hover:border-indigo-300'
                }`}
              >
                <div className="font-semibold">内置独立播放窗</div>
                <div className={`text-[11px] mt-1 ${playerMode === 'native_window' ? 'text-indigo-100' : 'text-zinc-500'}`}>
                  程序内置 WebView2 窗口，不依赖外部浏览器
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleSelectPlayerMode('browser_app')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  playerMode === 'browser_app'
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                    : 'border-zinc-200 bg-white hover:border-indigo-300'
                }`}
              >
                <div className="font-semibold">Edge / Brave 纯净窗</div>
                <div className={`text-[11px] mt-1 ${playerMode === 'browser_app' ? 'text-indigo-100' : 'text-zinc-500'}`}>
                  复用本机 Brave / Edge 插件与登录态，未最小化时自动浮于看板上层，方便边看边写备注
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleSelectPlayerMode('modal_iframe')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  playerMode === 'modal_iframe'
                    ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                    : 'border-zinc-200 bg-white hover:border-indigo-300'
                }`}
              >
                <div className="font-semibold">弹窗内嵌（毛玻璃）</div>
                <div className={`text-[11px] mt-1 ${playerMode === 'modal_iframe' ? 'text-indigo-100' : 'text-zinc-500'}`}>
                  播放区域外全屏毛玻璃遮挡防打扰，适合直链视频
                </div>
              </button>
            </div>

            {invoke && (
              <div className="bg-white/90 border border-indigo-200/80 rounded-lg p-3 space-y-2 text-[11px]">
                <div className="font-medium text-zinc-800">
                  指定调用浏览器（当内置窗受地区/账号限制时，可直接切换为 Brave / Edge 独立播放窗）：
                </div>
                {detectedBrowsers.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateBrowserCfg({
                          ...browserCfg,
                          browserId: 'auto',
                          browserName: '自动优先 Brave / Edge',
                          browserExe: '',
                        })
                      }
                      className={`px-2 py-1 rounded border transition-colors ${
                        !browserCfg.browserExe
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-indigo-300'
                      }`}
                    >
                      自动优先 Brave / Edge
                    </button>
                    {detectedBrowsers.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          updateBrowserCfg({
                            ...browserCfg,
                            browserId: b.id,
                            browserName: b.name,
                            browserExe: b.exePath,
                          });
                          onToast(`已选定播放器内核：${b.name}`);
                        }}
                        className={`px-2 py-1 rounded border transition-colors ${
                          browserCfg.browserExe === b.exePath
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:border-indigo-300'
                        }`}
                        title={b.exePath}
                      >
                        {b.name}
                      </button>
                    ))}
                  </div>
                )}

                <label className="block space-y-1">
                  <span className="text-zinc-500">浏览器可执行文件路径（留空则自动按 Brave -&gt; Edge 顺序寻找）</span>
                  <input
                    type="text"
                    value={browserCfg.browserExe}
                    onChange={(e) =>
                      updateBrowserCfg({
                        ...browserCfg,
                        browserId: 'custom',
                        browserName: '自定义浏览器',
                        browserExe: e.target.value,
                      })
                    }
                    placeholder="例如 C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"
                    className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md font-mono-num focus:outline-none focus:border-indigo-500"
                  />
                </label>

                <label className="flex items-center gap-2 cursor-pointer select-none text-zinc-700">
                  <input
                    type="checkbox"
                    checked={browserCfg.appMode}
                    onChange={(e) => updateBrowserCfg({ ...browserCfg, appMode: e.target.checked })}
                    className="rounded border-zinc-300"
                  />
                  <span>使用无地址栏纯净应用窗口模式启动（--app 模式，观感与独立播放器一致）</span>
                </label>

                {browserCfg.appMode && (
                  <div className="pt-1.5 border-t border-indigo-100 space-y-2.5">
                    <div className="font-medium text-zinc-800">纯净窗运行模式与窗内防跳出策略：</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => updateBrowserCfg({ ...browserCfg, isolateCleanProfile: false })}
                        className={`p-2.5 rounded-lg border text-left transition-all ${
                          !browserCfg.isolateCleanProfile
                            ? 'border-indigo-600 bg-indigo-50/80 text-zinc-900 ring-1 ring-indigo-500/20'
                            : 'border-zinc-200 bg-white text-zinc-600 hover:border-indigo-300'
                        }`}
                      >
                        <div className="font-semibold flex items-center justify-between gap-1">
                          <span>主浏览器配置（推荐）</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-medium">
                            保留插件与登录态
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-1 leading-relaxed">
                          直接沿用当前浏览器全部插件、代理插件和网站登录态，配合下方轻量防跳出助手即可在本窗切换网页。
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => updateBrowserCfg({ ...browserCfg, isolateCleanProfile: true })}
                        className={`p-2.5 rounded-lg border text-left transition-all ${
                          browserCfg.isolateCleanProfile
                            ? 'border-indigo-600 bg-indigo-50/80 text-zinc-900 ring-1 ring-indigo-500/20'
                            : 'border-zinc-200 bg-white text-zinc-600 hover:border-indigo-300'
                        }`}
                      >
                        <div className="font-semibold flex items-center justify-between gap-1">
                          <span>独立隔离配置</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 font-medium">
                            免装助手自动锁窗
                          </span>
                        </div>
                        <div className="text-[10px] text-zinc-500 mt-1 leading-relaxed">
                          使用独立档案 CleanBrowserProfile 并自动接管点击跳转，不读取主浏览器插件，需单独登录。
                        </div>
                      </button>
                    </div>

                    {!browserCfg.isolateCleanProfile ? (
                      <div className="rounded-lg border border-amber-200/90 bg-amber-50/60 p-2.5 space-y-2 text-[11px] text-zinc-700">
                        <div className="flex items-center gap-1.5 font-semibold text-amber-900">
                          <Puzzle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          <span>防跳出助手（一次安装，点击窗内链接只在本窗切换，不影响日常浏览器）</span>
                        </div>
                        <p className="text-[10px] text-amber-900/80 leading-relaxed">
                          浏览器默认会把纯净窗内的新链接扔回主浏览器打开；只需任选下面一种轻量助手安装一次，即可在保留主浏览器全部插件与登录态的同时，让链接/弹窗留在纯净窗内切换。
                        </p>

                        <div className="space-y-1.5 bg-white/85 border border-amber-200/70 rounded-md p-2">
                          <div className="font-medium text-zinc-800">
                            方式 A：浏览器原生扩展（推荐，完美拦截所有新标签与 JS 跳转）
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={preparingExt}
                              onClick={() => void handlePrepareCleanExt()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
                            >
                              <FolderOpen className="w-3 h-3" />
                              <span>{preparingExt ? '正在生成…' : '一键生成并打开扩展目录'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const extUrl = resolveExtensionsUrl();
                                void copyToClipboard(extUrl, `已复制 ${extUrl}，请在浏览器地址栏粘贴打开`);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                            >
                              <Copy className="w-3 h-3" />
                              <span>复制 {resolveExtensionsUrl()}</span>
                            </button>
                          </div>
                          <div className="text-[10px] text-zinc-500 leading-relaxed">
                            步骤：① 浏览器地址栏打开{' '}
                            <code className="font-mono bg-zinc-100 px-1 rounded">{resolveExtensionsUrl()}</code> → ②
                            开启右上角「开发人员模式 / 开发者模式」 → ③ 把打开的{' '}
                            <code className="font-mono bg-zinc-100 px-1 rounded">CleanWindowExtension</code>{' '}
                            文件夹直接拖进扩展页面即可。
                          </div>
                          {extDirPath && (
                            <div className="text-[10px] text-emerald-700 font-mono-num break-all">
                              已就绪：{extDirPath}
                            </div>
                          )}
                        </div>

                        <div className="space-y-1.5 bg-white/85 border border-amber-200/70 rounded-md p-2">
                          <div className="font-medium text-zinc-800">
                            方式 B：油猴脚本（如已安装 Tampermonkey / Violentmonkey，可直接导入）
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                downloadTextFile(
                                  '追番看板纯净窗防跳出.user.js',
                                  buildCleanWindowUserscript(),
                                  'application/javascript;charset=utf-8'
                                );
                                onToast('已导出油猴脚本 (.user.js)，拖入浏览器或油猴管理面板安装即可');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-900 text-white hover:bg-zinc-800"
                            >
                              <Download className="w-3 h-3" />
                              <span>下载防跳出油猴脚本 (.user.js)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void copyToClipboard(
                                  buildCleanWindowUserscript(),
                                  '已复制油猴脚本代码，可在 Tampermonkey 中「添加新脚本」粘贴保存'
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50"
                            >
                              <Copy className="w-3 h-3" />
                              <span>复制脚本代码</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-zinc-200 bg-zinc-50/90 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-zinc-600">
                          当前使用独立档案，若需在独立纯净窗中保存账号或插件，可打开带地址栏的独立配置窗操作：
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            void openTauriBrowserWindow(
                              'https://www.bing.com',
                              onToast,
                              { ...browserCfg, appMode: false, isolateCleanProfile: true },
                              '独立配置管理窗'
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white border border-zinc-300 text-zinc-800 hover:bg-zinc-100 shrink-0"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>打开独立配置浏览窗（去登录 / 装插件）</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {invoke && (
            <div className="border border-emerald-200/90 rounded-xl p-4 space-y-3 bg-emerald-50/35">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-zinc-900">
                  <Globe className="w-4 h-4 text-emerald-600" />
                  <span>桌面端 VPN / 防地区限制代理配置</span>
                </div>
                <button
                  type="button"
                  onClick={() => void runProxyDetect()}
                  disabled={detecting}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-white border border-emerald-200 rounded-md text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3 h-3 ${detecting ? 'animate-spin' : ''}`} />
                  <span>重新检测本机端口</span>
                </button>
              </div>

              <p className="text-[11px] text-zinc-600 leading-relaxed">
                若挂梯子后提示<strong>「所在区域不支持」</strong>，通常是因为本地 DNS 泄露、HTTP/3 QUIC 绕过代理、WebRTC 暴露真实 IP 或未走本地代理端口。建议直接点击下方检测到的本机梯子端口并勾选防漏流选项后重启：
              </p>

              {/* Live Windows Proxy Detection Results */}
              {proxyDiag && (
                <div className="bg-white/90 border border-emerald-200/80 rounded-lg p-2.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-zinc-500">
                      Windows 系统代理：
                      {proxyDiag.systemProxyEnabled && proxyDiag.systemProxyServer ? (
                        <strong className="text-emerald-700 font-mono-num ml-1">
                          已开启 ({proxyDiag.systemProxyServer})
                        </strong>
                      ) : proxyDiag.autoConfigUrl ? (
                        <strong className="text-amber-700 font-mono-num ml-1">
                          PAC 脚本 ({proxyDiag.autoConfigUrl})
                        </strong>
                      ) : (
                        <span className="text-rose-600 ml-1">未开启系统代理（若梯子仅开在浏览器内，请下方选本地端口）</span>
                      )}
                    </span>
                    {proxyDiag.systemProxyEnabled && proxyDiag.systemProxyServer && (
                      <button
                        type="button"
                        onClick={() =>
                          setNetCfg((c) => ({
                            ...c,
                            proxyServer: formatSystemProxyUrl(proxyDiag.systemProxyServer),
                          }))
                        }
                        className="px-2 py-0.5 rounded bg-emerald-600 text-white hover:bg-emerald-700 shrink-0"
                      >
                        一键锁定此代理
                      </button>
                    )}
                  </div>

                  {proxyDiag.detectedPorts.length > 0 ? (
                    <div className="flex items-center flex-wrap gap-1.5 pt-1 border-t border-zinc-100">
                      <span className="text-zinc-500">检测到活跃代理端口：</span>
                      {proxyDiag.detectedPorts.map((dp) => (
                        <button
                          key={dp.port}
                          type="button"
                          onClick={() => setNetCfg((c) => ({ ...c, proxyServer: dp.suggestedUrl }))}
                          className={`px-2 py-0.5 rounded border font-mono-num transition-colors ${
                            netCfg.proxyServer === dp.suggestedUrl
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                          }`}
                          title={`点击填入 ${dp.suggestedUrl}`}
                        >
                          {dp.port} · {dp.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="text-zinc-400 pt-1 border-t border-zinc-100">
                      未探测到常见本地监听端口（若使用全局 TUN 虚拟网卡 VPN，留空代理地址并保持下方三项防漏流勾选即可）
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: '跟随系统代理 (默认)', val: '' },
                  { label: 'Clash (7890)', val: 'http://127.0.0.1:7890' },
                  { label: 'Clash Verge (7897)', val: 'http://127.0.0.1:7897' },
                  { label: 'v2rayN HTTP (10809)', val: 'http://127.0.0.1:10809' },
                  { label: 'SOCKS5 (10808)', val: 'socks5://127.0.0.1:10808' },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setNetCfg((c) => ({ ...c, proxyServer: preset.val }))}
                    className={`px-2 py-1 rounded-md border text-[11px] transition-colors ${
                      netCfg.proxyServer === preset.val
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:border-emerald-300'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <label className="block space-y-1">
                <span className="block text-[11px] text-zinc-500">
                  代理服务器地址（填写后将强制所有请求与域名解析走该代理）
                </span>
                <input
                  type="text"
                  value={netCfg.proxyServer}
                  onChange={(e) => setNetCfg((c) => ({ ...c, proxyServer: e.target.value }))}
                  placeholder="例如 http://127.0.0.1:7890 或 socks5://127.0.0.1:10808"
                  className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md font-mono-num focus:outline-none focus:border-emerald-500"
                />
              </label>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={netCfg.disableQuic}
                    onChange={(e) => setNetCfg((c) => ({ ...c, disableQuic: e.target.checked }))}
                    className="rounded border-zinc-300"
                  />
                  <span>禁用 HTTP/3 QUIC（默认开启：防止 UDP 流量绕过代理导致判为非目标地区）</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={netCfg.blockWebrtcLeak}
                    onChange={(e) => setNetCfg((c) => ({ ...c, blockWebrtcLeak: e.target.checked }))}
                    className="rounded border-zinc-300"
                  />
                  <span className="inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    屏蔽 WebRTC 本地 IP 探测（防止视频站透过代理探测真实地区 IP）
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={netCfg.preventDnsLeak}
                    onChange={(e) => setNetCfg((c) => ({ ...c, preventDnsLeak: e.target.checked }))}
                    className="rounded border-zinc-300"
                  />
                  <span>远程 DNS 解析（填入代理地址时屏蔽本地 DNS 与 IPv6 污染直连）</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer select-none text-zinc-600">
                  <input
                    type="checkbox"
                    checked={netCfg.ignoreCertErrors}
                    onChange={(e) => setNetCfg((c) => ({ ...c, ignoreCertErrors: e.target.checked }))}
                    className="rounded border-zinc-300"
                  />
                  <span className="inline-flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                    忽略 HTTPS 证书错误（仅在部分抓包或自签证书网络下需要）
                  </span>
                </label>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={savingNet}
                  onClick={() => void handleSaveNetwork(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 text-white font-medium rounded-lg hover:bg-emerald-700 disabled:opacity-50"
                >
                  <RotateCw className="w-3.5 h-3.5" /> 保存并立即重启生效
                </button>
                <button
                  type="button"
                  disabled={savingNet}
                  onClick={() => void handleSaveNetwork(false)}
                  className="px-3 py-1.5 bg-white border border-zinc-200 text-zinc-700 rounded-lg hover:bg-zinc-50 disabled:opacity-50"
                >
                  仅保存配置
                </button>
              </div>
            </div>
          )}

          {/* Open Mode */}
          <div className="space-y-2">
            <div className="font-semibold text-zinc-900">点击本地链接时的默认行为</div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onChangeMode('app')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  localOpenMode === 'app'
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-zinc-50 hover:border-zinc-400'
                }`}
              >
                <div className="font-semibold">用本地应用 / 协议打开</div>
                <div className={`text-[11px] mt-1 ${localOpenMode === 'app' ? 'text-zinc-300' : 'text-zinc-500'}`}>
                  Tauri 桌面版直接调用系统，浏览器配合本地 Helper 唤起
                </div>
              </button>
              <button
                type="button"
                onClick={() => onChangeMode('copy')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  localOpenMode === 'copy'
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-zinc-50 hover:border-zinc-400'
                }`}
              >
                <div className="font-semibold">仅复制路径到剪贴板</div>
                <div className={`text-[11px] mt-1 ${localOpenMode === 'copy' ? 'text-zinc-300' : 'text-zinc-500'}`}>
                  安全兼容任意浏览器环境，点击即复制本地路径
                </div>
              </button>
            </div>
          </div>

          {/* Opener Rules */}
          <div className="border border-zinc-200 rounded-xl p-4 space-y-3 bg-zinc-50/50">
            <div className="font-semibold text-zinc-900">按文件类型指定打开方式</div>

            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-500">小说 / PDF / EPUB 打开方式</span>
                <select
                  value={openerCfg.novel}
                  onChange={(e) =>
                    onChangeOpenerCfg({ ...openerCfg, novel: e.target.value as OpenerConfig['novel'] })
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                >
                  <option value="open">系统默认关联程序</option>
                  <option value="openas">每次弹出「打开方式」</option>
                  <option value="custom">自定义阅读器 (.exe)</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="block text-[11px] text-zinc-500">漫画 / 压缩包 (.cbz / .zip / .rar)</span>
                <select
                  value={openerCfg.comic}
                  onChange={(e) =>
                    onChangeOpenerCfg({ ...openerCfg, comic: e.target.value as OpenerConfig['comic'] })
                  }
                  className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md"
                >
                  <option value="open">系统默认关联程序</option>
                  <option value="archive">用下方指定的解压程序打开</option>
                  <option value="openas">每次弹出「打开方式」</option>
                  <option value="custom">自定义漫画阅读器 (.exe)</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="block text-[11px] text-zinc-500">
                解压程序路径（如 Bandizip / 7-Zip / WinRAR，供右键菜单或漫画压缩包使用）
              </span>
              <input
                type="text"
                value={openerCfg.archiveExe}
                onChange={(e) => onChangeOpenerCfg({ ...openerCfg, archiveExe: e.target.value })}
                placeholder="C:\Program Files\Bandizip\Bandizip.exe"
                className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md font-mono-num"
              />
            </label>

            {openerCfg.novel === 'custom' && (
              <label className="block space-y-1">
                <span className="block text-[11px] text-zinc-500">小说阅读器路径 (.exe)</span>
                <input
                  type="text"
                  value={openerCfg.novelExe}
                  onChange={(e) => onChangeOpenerCfg({ ...openerCfg, novelExe: e.target.value })}
                  placeholder="C:\Program Files\Calibre2\ebook-viewer.exe"
                  className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md font-mono-num"
                />
              </label>
            )}

            {openerCfg.comic === 'custom' && (
              <label className="block space-y-1">
                <span className="block text-[11px] text-zinc-500">漫画阅读器路径 (.exe)</span>
                <input
                  type="text"
                  value={openerCfg.comicExe}
                  onChange={(e) => onChangeOpenerCfg({ ...openerCfg, comicExe: e.target.value })}
                  placeholder="C:\Program Files\Honeyview\Honeyview.exe"
                  className="w-full px-2.5 py-1.5 bg-white border border-zinc-200 rounded-md font-mono-num"
                />
              </label>
            )}
          </div>

          {/* Windows Protocol Helper */}
          <div className="border border-zinc-200 rounded-xl p-4 space-y-2.5">
            <div className="font-semibold text-zinc-900">Windows 浏览器直接打开本地路径脚本</div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              如果你在浏览器（Chrome / Edge）中使用本看板并希望点击「本地文件」直接拉起本机程序，可下载下方{' '}
              <code className="font-mono bg-zinc-100 px-1 rounded">.cmd</code> 注册表脚本双击安装（写入当前用户{' '}
              <code className="font-mono bg-zinc-100 px-1 rounded">HKCU</code> 协议{' '}
              <code className="font-mono bg-zinc-100 px-1 rounded">animeshelf:</code>，随时可卸载）。
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  downloadTextFile('安装本地打开支持_fanopen.cmd', buildHelperInstallCmd());
                  onToast('已下载安装脚本，请双击运行后重试点击本地文件');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-900 text-white rounded-lg hover:bg-zinc-800"
              >
                <Download className="w-3.5 h-3.5" /> 下载安装脚本 (.cmd)
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile('卸载本地打开支持_fanopen.cmd', buildHelperUninstallCmd());
                  onToast('已下载卸载脚本');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-zinc-200 text-zinc-700 rounded-lg hover:bg-zinc-100"
              >
                下载卸载脚本
              </button>
              <button
                type="button"
                onClick={() => openLocalWithAction('C:\\Windows', 'open', openerCfg, onToast)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-zinc-200 text-zinc-700 rounded-lg hover:bg-zinc-100"
              >
                <FolderOpen className="w-3.5 h-3.5" /> 测试打开 C:\Windows
              </button>
            </div>
          </div>

          {onOpenCacheClean && (
            <div className="border border-teal-200/90 rounded-xl p-4 bg-teal-50/40 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-semibold text-zinc-900 flex items-center gap-1.5">
                  <Eraser className="w-4 h-4 text-teal-600" />
                  <span>WebView2 与浏览器缓存清理</span>
                </div>
                <p className="text-[11px] text-zinc-500">
                  查看 WebView2Data 占用并一键释放网页缓存与着色器缓存（不删书库与封面）
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCacheClean();
                }}
                className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 text-white font-medium rounded-lg hover:bg-teal-700"
              >
                <Eraser className="w-3.5 h-3.5" />
                <span>打开清理工具</span>
              </button>
            </div>
          )}
        </div>

        <div className="px-6 py-3 border-t border-zinc-200 flex justify-end bg-zinc-50/70 rounded-b-2xl">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium bg-zinc-900 text-white rounded-lg hover:bg-zinc-800"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
