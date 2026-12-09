import type { LinkItem, OpenerConfig } from '../types';

export const LOCAL_OPEN_KEY = 'anime_tracker_local_open_mode';
export const OPENER_KEY = 'anime_tracker_local_opener_cfg';

export const NOVEL_EXTS = ['epub', 'mobi', 'azw', 'azw3', 'txt', 'pdf', 'fb2', 'djvu', 'umd', 'kfx'];
export const COMIC_EXTS = ['cbz', 'cbr', 'cb7', 'cbt', 'zip', 'rar', '7z'];

export function safeGetLS(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetLS(key: string, val: string): boolean {
  try {
    localStorage.setItem(key, val);
    return true;
  } catch {
    return false;
  }
}

export function loadOpenerConfig(): OpenerConfig {
  try {
    return Object.assign(
      { novel: 'open', comic: 'open', archiveExe: '', novelExe: '', comicExe: '' },
      JSON.parse(safeGetLS(OPENER_KEY) || '{}')
    );
  } catch {
    return { novel: 'open', comic: 'open', archiveExe: '', novelExe: '', comicExe: '' };
  }
}

export function isLocalPath(url?: string): boolean {
  const u = String(url || '').trim();
  return /^file:\/\//i.test(u) || /^[a-zA-Z]:[\\/]/.test(u) || /^\\\\/.test(u) || /^\//.test(u) || /^~\//.test(u);
}

export function safeHref(url?: string): string {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u) || /^file:\/\//i.test(u)) return u;
  if (/^[a-zA-Z]:[\\/]/.test(u)) return 'file:///' + encodeURI(u.replace(/\\/g, '/'));
  if (/^\\\\/.test(u)) return 'file:' + encodeURI(u.replace(/\\/g, '/'));
  if (/^\//.test(u)) return 'file://' + encodeURI(u);
  if (/^~\//.test(u)) return '';
  return `https://${u}`;
}

export function normalizeLinkList(obj?: { links?: LinkItem[]; url?: string } | null): LinkItem[] {
  const out: LinkItem[] = [];
  if (obj && Array.isArray(obj.links)) {
    obj.links.forEach((l) => {
      const url = String((l && l.url) || '').trim();
      if (url) out.push({ label: String(l.label || '').trim(), url });
    });
  }
  const legacy = String((obj && obj.url) || '').trim();
  if (legacy && !out.some((l) => l.url === legacy)) out.unshift({ label: '', url: legacy });
  return out;
}

export function toLocalPathForShell(url: string): string {
  let u = String(url || '').trim();
  if (/^file:\/\//i.test(u)) {
    u = decodeURI(u.replace(/^file:\/\/\/?/i, ''));
    if (/^[a-zA-Z]:/.test(u)) u = u.replace(/\//g, '\\');
    else if (!u.startsWith('/')) u = '\\\\' + u.replace(/\//g, '\\');
  }
  return u;
}

export function encodeShellHex(path: string): string {
  let out = '';
  for (let i = 0; i < path.length; i++) {
    out += path.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return out;
}

export function localFileKind(url: string): { kind: 'novel' | 'comic' | 'folder' | 'other'; ext: string } {
  const p = toLocalPathForShell(url).replace(/[\\/]+$/, '');
  const m = p.match(/\.([a-z0-9]{1,5})$/i);
  if (!m) return { kind: 'folder', ext: '' };
  const ext = m[1].toLowerCase();
  if (NOVEL_EXTS.includes(ext)) return { kind: 'novel', ext };
  if (COMIC_EXTS.includes(ext)) return { kind: 'comic', ext };
  return { kind: 'other', ext };
}

export function buildProtocolHref(action: string, path: string, exe = ''): string {
  let href = `animeshelf:${action}/${encodeShellHex(path)}`;
  if (exe) href += `/${encodeShellHex(exe)}`;
  return href;
}

export function resolveOpenAction(
  url: string,
  openerCfg: OpenerConfig
): { action: string; path: string; exe?: string; desc: string } {
  const path = toLocalPathForShell(url);
  const { kind } = localFileKind(url);
  if (kind === 'novel') {
    if (openerCfg.novel === 'custom' && openerCfg.novelExe) {
      return { action: 'with', path, exe: openerCfg.novelExe, desc: '指定小说阅读程序' };
    }
    if (openerCfg.novel === 'openas') return { action: 'openas', path, desc: '打开方式' };
    return { action: 'open', path, desc: '默认电子书阅读器' };
  }
  if (kind === 'comic') {
    if (openerCfg.comic === 'archive' && openerCfg.archiveExe) {
      return { action: 'with', path, exe: openerCfg.archiveExe, desc: '解压程序' };
    }
    if (openerCfg.comic === 'custom' && openerCfg.comicExe) {
      return { action: 'with', path, exe: openerCfg.comicExe, desc: '指定漫画阅读程序' };
    }
    if (openerCfg.comic === 'openas') return { action: 'openas', path, desc: '打开方式' };
    return { action: 'open', path, desc: '默认漫画阅读器 / 解压程序' };
  }
  if (kind === 'folder') return { action: 'open', path, desc: '资源管理器' };
  return { action: 'open', path, desc: '默认程序' };
}

export function getTauriInvoke(): ((cmd: string, args?: Record<string, unknown>) => Promise<unknown>) | null {
  const win = window as unknown as { __TAURI__?: { core?: { invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } } };
  if (win.__TAURI__?.core?.invoke) return win.__TAURI__.core.invoke;
  return null;
}

export const PLAYER_WINDOW_MODE_KEY = 'anime_tracker_player_window_mode';
export const BROWSER_PLAYER_CFG_KEY = 'anime_tracker_browser_player_cfg';
export type PlayerWindowMode = 'native_window' | 'browser_app' | 'modal_iframe';

export interface DetectedBrowser {
  id: string;
  name: string;
  exePath: string;
  supportsAppMode: boolean;
}

export interface BrowserPlayerConfig {
  browserId: string;
  browserName: string;
  browserExe: string;
  appMode: boolean;
  isolateCleanProfile: boolean;
}

export function getPlayerWindowMode(): PlayerWindowMode {
  const v = safeGetLS(PLAYER_WINDOW_MODE_KEY);
  if (v === 'modal_iframe') return 'modal_iframe';
  if (v === 'browser_app') return 'browser_app';
  return 'native_window';
}

export function setPlayerWindowMode(mode: PlayerWindowMode): void {
  safeSetLS(PLAYER_WINDOW_MODE_KEY, mode);
}

export function getBrowserPlayerConfig(): BrowserPlayerConfig {
  try {
    const parsed = JSON.parse(safeGetLS(BROWSER_PLAYER_CFG_KEY) || '{}') as Partial<BrowserPlayerConfig>;
    return {
      browserId: String(parsed.browserId || 'auto'),
      browserName: String(parsed.browserName || '自动优先 Brave / Edge'),
      browserExe: String(parsed.browserExe || ''),
      appMode: parsed.appMode !== false,
      isolateCleanProfile: Boolean(parsed.isolateCleanProfile),
    };
  } catch {
    return {
      browserId: 'auto',
      browserName: '自动优先 Brave / Edge',
      browserExe: '',
      appMode: true,
      isolateCleanProfile: false,
    };
  }
}

export function setBrowserPlayerConfig(cfg: BrowserPlayerConfig): void {
  safeSetLS(BROWSER_PLAYER_CFG_KEY, JSON.stringify(cfg));
}

export async function openTauriPlayerWindow(
  url: string,
  title: string,
  onToast?: (msg: string) => void,
  incognito = false
): Promise<boolean> {
  const invoke = getTauriInvoke();
  const href = safeHref(url);
  if (!invoke || !href) return false;
  try {
    await invoke('cmd_open_player_window', { url: href, title, incognito });
    return true;
  } catch (err) {
    onToast?.(`打开内置播放窗失败：${String(err)}`);
    return false;
  }
}

export interface MangaCleanWindowCollectPayload {
  url: string;
  title: string;
  author?: string;
  coverUrl?: string;
  coverDataUrl?: string;
  description?: string;
  siteName?: string;
  tags?: string[];
  statusLabel?: string;
}

export async function openTauriMangaCleanWindow(
  url: string,
  title: string,
  onToast?: (msg: string) => void
): Promise<boolean> {
  const invoke = getTauriInvoke();
  const href = safeHref(url);
  if (!invoke || !href) return false;
  try {
    await invoke('cmd_open_manga_clean_window', { url: href, title });
    return true;
  } catch (err) {
    onToast?.(`打开纯漫画纯净窗口失败：${String(err)}`);
    return false;
  }
}

export function subscribeMangaCleanWindowCollect(
  onCollect: (payload: MangaCleanWindowCollectPayload) => void | Promise<void>
): () => void {
  const invoke = getTauriInvoke();
  if (!invoke) return () => {};

  let disposed = false;
  let draining = false;

  const drainPending = async () => {
    if (disposed || draining) return;
    draining = true;
    try {
      const pending = (await invoke('cmd_take_pending_manga_clean_collects')) as MangaCleanWindowCollectPayload[];
      if (!disposed && Array.isArray(pending) && pending.length > 0) {
        for (const item of pending) {
          if (item && item.url) {
            await onCollect(item);
          }
        }
      }
    } catch {
      // ignore invoke error when not in tauri
    } finally {
      draining = false;
    }
  };

  void drainPending();

  const onFocus = () => {
    void drainPending();
  };
  window.addEventListener('focus', onFocus);

  let unlistenFn: (() => void) | null = null;
  const win = window as unknown as {
    __TAURI__?: {
      event?: {
        listen?: (event: string, cb: (ev: { payload?: unknown }) => void) => Promise<() => void>;
      };
    };
  };
  const listenApi = win.__TAURI__?.event?.listen;
  if (listenApi) {
    void listenApi('manga-clean-window-collect', () => {
      void drainPending();
    })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          unlistenFn = unlisten;
        }
      })
      .catch(() => {});
  }

  return () => {
    disposed = true;
    window.removeEventListener('focus', onFocus);
    if (unlistenFn) {
      try {
        unlistenFn();
      } catch {
        // ignore
      }
    }
  };
}

export async function openTauriBrowserWindow(
  url: string,
  onToast?: (msg: string) => void,
  overrideCfg?: Partial<BrowserPlayerConfig>,
  actionVerb = '播放'
): Promise<boolean> {
  const invoke = getTauriInvoke();
  const href = safeHref(url);
  if (!invoke || !href) return false;
  try {
    const saved = getBrowserPlayerConfig();
    let browserExe = (overrideCfg?.browserExe ?? saved.browserExe).trim();
    let browserName = overrideCfg?.browserName ?? saved.browserName;
    const appMode = overrideCfg?.appMode ?? saved.appMode;
    const isolateCleanProfile = overrideCfg?.isolateCleanProfile ?? saved.isolateCleanProfile;

    if (!browserExe) {
      const detected = (await invoke('cmd_detect_browsers')) as DetectedBrowser[];
      if (Array.isArray(detected) && detected.length > 0) {
        const preferred =
          detected.find((b) => b.id === 'brave') ||
          detected.find((b) => b.id === 'edge') ||
          detected[0];
        browserExe = preferred.exePath;
        browserName = preferred.name;
      }
    }

    await invoke('cmd_open_in_browser', {
      url: href,
      browserExe,
      appMode,
      isolateCleanProfile,
    });
    if (browserExe) {
      const modeLabel = appMode
        ? isolateCleanProfile
          ? ' (独立隔离纯净窗)'
          : ' (纯净窗 · 保留插件与登录态)'
        : isolateCleanProfile
          ? ' (独立配置标签窗)'
          : '';
      onToast?.(`已用 ${browserName}${modeLabel} 打开${actionVerb}`);
    }
    return true;
  } catch (err) {
    onToast?.(`启动指定浏览器失败：${String(err)}`);
    return false;
  }
}

export function launchProtocol(href: string): void {
  const a = document.createElement('a');
  a.href = href;
  a.click();
}

export function openExternalOrLocalLink(
  url: string,
  localOpenMode: string,
  openerCfg: OpenerConfig,
  onToast: (msg: string) => void
): void {
  const invoke = getTauriInvoke();
  if (isLocalPath(url)) {
    const path = toLocalPathForShell(url);
    if (invoke) {
      const r = resolveOpenAction(url, openerCfg);
      invoke('cmd_open_local_target', { path: r.path, action: r.action, exe: r.exe || '' }).catch((err) => {
        onToast(`打开本地文件失败：${String(err)}`);
      });
      return;
    }
    if (localOpenMode === 'app') {
      const r = resolveOpenAction(url, openerCfg);
      launchProtocol(buildProtocolHref(r.action, r.path, r.exe));
      onToast(`正在用${r.desc}打开：${path}`);
    } else {
      try {
        if (navigator.clipboard) navigator.clipboard.writeText(path).catch(() => {});
      } catch {
        // ignore clipboard error
      }
      onToast(`已复制本地路径：${path}`);
    }
  } else {
    const href = safeHref(url);
    if (!href) return;
    if (invoke) {
      invoke('cmd_open_external_url', { url: href }).catch(() => {});
    } else {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  }
}

export function openLocalWithAction(
  url: string,
  action: 'open' | 'archive' | 'openas' | 'reveal' | 'copy',
  openerCfg: OpenerConfig,
  onToast: (msg: string) => void
): void {
  const path = toLocalPathForShell(url);
  if (action === 'copy') {
    try {
      if (navigator.clipboard) navigator.clipboard.writeText(path).catch(() => {});
    } catch {
      // ignore
    }
    onToast(`已复制路径：${path}`);
    return;
  }
  let rustAct: string = action;
  let exe = '';
  if (action === 'archive') {
    exe = openerCfg.archiveExe;
    rustAct = 'with';
    if (!exe) {
      onToast('请先在「本地阅读设置」填写解压程序路径');
      return;
    }
  }
  const invoke = getTauriInvoke();
  if (invoke) {
    invoke('cmd_open_local_target', { path, action: rustAct, exe }).catch((err) => {
      onToast(`操作失败：${String(err)}`);
    });
    return;
  }
  launchProtocol(buildProtocolHref(rustAct, path, exe));
  const names: Record<string, string> = {
    open: '默认程序',
    openas: '打开方式',
    reveal: '资源管理器',
    with: '解压程序',
  };
  onToast(`正在用${names[rustAct] || '默认程序'}打开：${path}`);
}

export function buildHelperInstallCmd(): string {
  const vbs = [
    'Set a = WScript.Arguments',
    'If a.Count = 0 Then WScript.Quit',
    'u = a(0)',
    'k = InStr(u, ":")',
    'If k = 0 Then WScript.Quit',
    'rest = Mid(u, k + 1)',
    'parts = Split(rest, "/")',
    'If UBound(parts) < 1 Then WScript.Quit',
    'act = LCase(parts(0))',
    'p = HexDec(parts(1))',
    'exe = ""',
    'If UBound(parts) >= 2 Then exe = HexDec(parts(2))',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set sh = CreateObject("Shell.Application")',
    'If Not (fso.FileExists(p) Or fso.FolderExists(p)) Then',
    'MsgBox "File or folder not found:" & vbCrLf & p, 48, "AnimeShelf"',
    'WScript.Quit',
    'End If',
    'Select Case act',
    'Case "openas"',
    'CreateObject("WScript.Shell").Run "rundll32.exe shell32.dll,OpenAs_RunDLL " & Chr(34) & p & Chr(34), 1, False',
    'Case "reveal"',
    'CreateObject("WScript.Shell").Run "explorer.exe /select," & Chr(34) & p & Chr(34), 1, False',
    'Case "with"',
    'If exe <> "" And fso.FileExists(exe) Then',
    'sh.ShellExecute exe, Chr(34) & p & Chr(34), "", "open", 1',
    'Else',
    'MsgBox "Program not found:" & vbCrLf & exe, 48, "AnimeShelf"',
    'End If',
    'Case Else',
    'sh.ShellExecute p, "", "", "open", 1',
    'End Select',
    'Function HexDec(h)',
    'Dim r, i',
    'r = ""',
    'For i = 1 To Len(h) Step 4',
    'r = r & ChrW(CLng("&H" & Mid(h, i, 4)))',
    'Next',
    'HexDec = r',
    'End Function',
  ];
  const esc = (s: string) =>
    s.replace(/\^/g, '^^').replace(/&/g, '^&').replace(/</g, '^<').replace(/>/g, '^>').replace(/\|/g, '^|').replace(/%/g, '%%');
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    'set "D=%APPDATA%\\AnimeShelf"',
    'if not exist "%D%" mkdir "%D%"',
    'type nul > "%D%\\open.vbs"',
    ...vbs.map((l) => `echo ${esc(l)}>> "%D%\\open.vbs"`),
    'reg add "HKCU\\Software\\Classes\\animeshelf" /ve /d "URL:AnimeShelf Local Open" /f >nul',
    'reg add "HKCU\\Software\\Classes\\animeshelf" /v "URL Protocol" /d "" /f >nul',
    'reg add "HKCU\\Software\\Classes\\animeshelf\\shell\\open\\command" /ve /d "wscript.exe \\"%D%\\open.vbs\\" \\"%%1\\"" /f >nul',
    'echo.',
    'echo [OK] AnimeShelf local opener installed: %D%\\open.vbs',
    'echo You can now click local paths in the dashboard.',
    'pause',
  ];
  return lines.join('\r\n') + '\r\n';
}

export function buildHelperUninstallCmd(): string {
  return [
    '@echo off',
    'reg delete "HKCU\\Software\\Classes\\animeshelf" /f >nul 2>nul',
    'del /q "%APPDATA%\\AnimeShelf\\open.vbs" >nul 2>nul',
    'rmdir "%APPDATA%\\AnimeShelf" >nul 2>nul',
    'echo [OK] AnimeShelf local opener removed.',
    'pause',
  ].join('\r\n') + '\r\n';
}

export function downloadBlobFile(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadTextFile(filename: string, text: string, mime = 'application/octet-stream'): void {
  const blob = new Blob([text], { type: mime });
  downloadBlobFile(filename, blob);
}

export function buildCleanWindowUserscript(): string {
  return `// ==UserScript==
// @name         追番看板纯净窗助手（防跳出+一键收录）
// @namespace    anime-tracker-pro
// @version      1.2.0
// @description  使用主浏览器（保留全部插件与登录态）以 --app 纯净窗打开网页时，将外跳链接留在当前纯净窗内打开，并在纯漫画窗右下角提供一键收录浮窗，不影响普通标签页。
// @match        http://*/*
// @match        https://*/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  if (window !== window.top) return;
  if (window.__atpMainProfileAppGuard) return;

  var looksChromeless = false;
  try {
    looksChromeless = Boolean(
      window.toolbar &&
      window.toolbar.visible === false &&
      window.locationbar &&
      window.locationbar.visible === false &&
      window.menubar &&
      window.menubar.visible === false
    );
  } catch (_) {}
  if (!looksChromeless) return;

  window.__atpMainProfileAppGuard = true;

  var verifiedState = null;
  var origOpen = window.open;
  function isAppWinActive() {
    if (verifiedState === false) return false;
    return true;
  }

  window.addEventListener('__atp_app_win_state', function (ev) {
    if (ev && ev.detail && typeof ev.detail.isApp === 'boolean') {
      verifiedState = ev.detail.isApp;
      if (verifiedState === false && origOpen) {
        try {
          window.open = origOpen;
        } catch (_) {}
      }
    }
  });

  function navSelf(rawUrl) {
    if (!rawUrl) return;
    try {
      var abs = new URL(String(rawUrl), location.href).href;
      if (!/^https?:\\/\\//i.test(abs)) return;
      var a = document.createElement('a');
      a.href = abs;
      a.target = '_self';
      a.rel = 'opener';
      a.style.display = 'none';
      if (document.body || document.documentElement) {
        (document.body || document.documentElement).appendChild(a);
        a.click();
        a.remove();
        return;
      }
      location.assign(abs);
    } catch (_) {}
  }

  try {
    window.open = function (url, target, features) {
      if (!isAppWinActive()) {
        return origOpen.apply(window, arguments);
      }
      var feat = features ? String(features) : '';
      if (/\\b(width|height|left|top|popup)\\s*=/i.test(feat)) {
        return origOpen.apply(window, arguments);
      }
      var s = url ? String(url).trim() : '';
      if (!s || s.toLowerCase() === 'about:blank' || /^javascript:/i.test(s)) {
        return origOpen.apply(window, arguments);
      }
      navSelf(s);
      return window;
    };
  } catch (_) {}

  function resolveBaseTarget() {
    var b = document.querySelector('base[target]');
    return b ? (b.getAttribute('target') || '').trim().toLowerCase() : '';
  }

  document.addEventListener('click', function (e) {
    if (!isAppWinActive()) return;
    var rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!rawTarget || !rawTarget.closest) return;
    var anchor = rawTarget.closest('a');
    if (!anchor) return;
    var tgt = (anchor.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
    if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
      anchor.setAttribute('target', '_self');
    }
  }, true);

  document.addEventListener('auxclick', function (e) {
    if (!isAppWinActive() || e.button !== 1) return;
    var rawTarget = (e.composedPath && e.composedPath()[0]) || e.target;
    if (!rawTarget || !rawTarget.closest) return;
    var anchor = rawTarget.closest('a');
    if (anchor && anchor.href && /^https?:/i.test(anchor.href)) {
      e.preventDefault();
      anchor.setAttribute('target', '_self');
      navSelf(anchor.href);
    }
  }, true);

  document.addEventListener('submit', function (e) {
    if (!isAppWinActive()) return;
    var form = e.target;
    if (form && form.tagName === 'FORM') {
      var tgt = (form.getAttribute('target') || resolveBaseTarget() || '').trim().toLowerCase();
      if (tgt && tgt !== '_self' && tgt !== '_top' && tgt !== '_parent') {
        form.setAttribute('target', '_self');
      }
    }
  }, true);

  function cleanTxt(s) {
    return String(s || '').replace(/\\s+/g, ' ').trim();
  }
  function metaVal(sel) {
    var el = document.querySelector(sel);
    return el ? cleanTxt(el.getAttribute('content') || '') : '';
  }
  function extractWork() {
    var h1 = document.querySelector('h1[class*="title"], h1[class*="name"], main h1, h1');
    var title = (h1 && cleanTxt(h1.textContent)) || metaVal('meta[property="og:title"]') || cleanTxt(document.title);
    var ogImg = metaVal('meta[property="og:image"]') || metaVal('meta[name="twitter:image"]');
    return {
      url: location.href,
      title: title.slice(0, 160),
      author: metaVal('meta[name="author"]').slice(0, 60),
      coverUrl: ogImg,
      coverDataUrl: '',
      description: (metaVal('meta[property="og:description"]') || metaVal('meta[name="description"]')).slice(0, 400),
      siteName: metaVal('meta[property="og:site_name"]') || location.hostname.replace(/^www\\./i, ''),
      tags: [],
      statusLabel: ''
    };
  }
  function mountDock() {
    if (!isAppWinActive() || document.getElementById('__atp_manga_clean_host')) return;
    if (!(document.body || document.documentElement)) return;
    var host = document.createElement('div');
    host.id = '__atp_manga_clean_host';
    host.style.cssText = 'position:fixed!important;right:16px!important;bottom:16px!important;z-index:2147483647!important;font-family:sans-serif!important;';
    var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    var wrap = document.createElement('div');
    wrap.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 8px;border-radius:14px;background:rgba(24,24,27,0.92);color:#fff;font-size:12px;border:1px solid rgba(255,255,255,0.14);box-shadow:0 8px 28px rgba(0,0,0,0.35);';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '★ 一键收录到纯漫画';
    btn.style.cssText = 'height:26px;padding:0 11px;border-radius:8px;border:none;background:linear-gradient(135deg,#ec4899,#f43f5e);color:#fff;font-weight:600;font-size:12px;cursor:pointer;';
    btn.onclick = async function () {
      var payload = JSON.stringify(extractWork());
      var ok = false;
      for (var p = 47921; p <= 47925; p++) {
        try {
          var r = await fetch('http://127.0.0.1:' + p + '/collect-manga', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: payload
          });
          if (r.ok) { ok = true; break; }
        } catch (_) {}
      }
      btn.textContent = ok ? '✓ 已收录到软件' : '需安装浏览器扩展版';
      setTimeout(function () { btn.textContent = '★ 一键收录到纯漫画'; }, 2400);
    };
    wrap.appendChild(btn);
    shadow.appendChild(wrap);
    (document.body || document.documentElement).appendChild(host);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountDock, { once: true });
  } else {
    mountDock();
  }
})();
`;
}


