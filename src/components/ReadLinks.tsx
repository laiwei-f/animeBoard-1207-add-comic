import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BookOpen, ChevronDown, ExternalLink, FileText, Folder, Globe, Play, Plus, Trash2 } from 'lucide-react';
import { useInAppPlayer } from '../context/PlayerContext';
import type { LinkItem, OpenerConfig } from '../types';
import {
  getPlayerWindowMode,
  getTauriInvoke,
  isLocalPath,
  localFileKind,
  openExternalOrLocalLink,
  openLocalWithAction,
  openTauriBrowserWindow,
  resolveOpenAction,
  toLocalPathForShell,
} from '../utils/links';
import { isLikelyVideoLink } from '../utils/player';

interface ReadLinksProps {
  links: LinkItem[];
  fallbackLabel?: string;
  localOpenMode: string;
  openerCfg: OpenerConfig;
  onToast: (msg: string) => void;
  compactIconsOnly?: boolean;
  maxVisible?: number;
  showUrlText?: boolean;
  onLinkSelect?: () => void;
}

function formatUrlPreview(rawUrl: string): string {
  return rawUrl.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

export const ReadLinks: React.FC<ReadLinksProps> = ({
  links,
  fallbackLabel = '阅读',
  localOpenMode,
  openerCfg,
  onToast,
  compactIconsOnly = false,
  maxVisible,
  showUrlText = false,
  onLinkSelect,
}) => {
  const [menuIdx, setMenuIdx] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const player = useInAppPlayer();

  useEffect(() => {
    if (menuIdx === null) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuIdx(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [menuIdx]);

  if (!links || links.length === 0) return null;

  const shown = maxVisible ? links.slice(0, maxVisible) : links;
  const extraCount = maxVisible ? Math.max(0, links.length - maxVisible) : 0;

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {shown.map((l, i) => {
        const local = isLocalPath(l.url);
        const label =
          l.label || (links.length > 1 ? `${local ? '本地' : fallbackLabel}${i + 1}` : local ? '本地文件' : fallbackLabel);
        const fk = local ? localFileKind(l.url) : null;

        if (local && fk) {
          const tip = localOpenMode === 'app' ? `用${resolveOpenAction(l.url, openerCfg).desc}打开` : '点击复制路径';
          const IconComp = fk.kind === 'folder' ? Folder : fk.kind === 'novel' ? BookOpen : FileText;
          return (
            <span key={`${l.url}-${i}`} className="relative inline-flex items-center">
              <button
                type="button"
                onClick={() => {
                  onLinkSelect?.();
                  openExternalOrLocalLink(l.url, localOpenMode, openerCfg, onToast);
                }}
                title={tip}
                className={`inline-flex items-center gap-1 text-xs font-medium text-amber-900 bg-amber-50/80 hover:bg-amber-100 border border-amber-200/80 transition-colors ${
                  compactIconsOnly ? 'p-1 rounded' : 'px-2 py-0.5 rounded-l'
                }`}
              >
                <IconComp className="w-3 h-3 shrink-0 text-amber-700" />
                {!compactIconsOnly && (
                  <>
                    <span className="max-w-[110px] truncate">{label}</span>
                    {fk.ext && (
                      <span className="text-[10px] font-mono text-amber-700/80 uppercase">{fk.ext}</span>
                    )}
                  </>
                )}
              </button>
              {!compactIconsOnly && (
                <button
                  type="button"
                  onClick={() => setMenuIdx(menuIdx === i ? null : i)}
                  title="更多打开方式"
                  className="px-1 py-0.5 text-xs text-amber-800 bg-amber-50/80 hover:bg-amber-100 border border-l-0 border-amber-200/80 rounded-r transition-colors"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              )}
              {menuIdx === i && (
                <div
                  ref={menuRef}
                  className="absolute left-0 top-full mt-1 z-50 w-52 bg-white border border-zinc-200 rounded-lg shadow-lg p-1 text-xs text-zinc-800"
                >
                  <div className="px-2 py-1 text-[11px] text-zinc-400 border-b border-zinc-100 truncate">
                    {toLocalPathForShell(l.url)}
                  </div>
                  <button
                    type="button"
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-zinc-100"
                    onClick={() => {
                      setMenuIdx(null);
                      openLocalWithAction(l.url, 'open', openerCfg, onToast);
                    }}
                  >
                    用系统默认程序打开
                  </button>
                  {fk.kind !== 'folder' && (
                    <>
                      <button
                        type="button"
                        className="w-full text-left px-2 py-1.5 rounded hover:bg-zinc-100"
                        onClick={() => {
                          setMenuIdx(null);
                          openLocalWithAction(l.url, 'archive', openerCfg, onToast);
                        }}
                      >
                        用解压程序打开{openerCfg.archiveExe ? '' : '（未设置）'}
                      </button>
                      <button
                        type="button"
                        className="w-full text-left px-2 py-1.5 rounded hover:bg-zinc-100"
                        onClick={() => {
                          setMenuIdx(null);
                          openLocalWithAction(l.url, 'openas', openerCfg, onToast);
                        }}
                      >
                        选择其他程序（打开方式）…
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-zinc-100"
                    onClick={() => {
                      setMenuIdx(null);
                      openLocalWithAction(l.url, 'reveal', openerCfg, onToast);
                    }}
                  >
                    在文件夹中显示
                  </button>
                  <button
                    type="button"
                    className="w-full text-left px-2 py-1.5 rounded hover:bg-zinc-100"
                    onClick={() => {
                      setMenuIdx(null);
                      openLocalWithAction(l.url, 'copy', openerCfg, onToast);
                    }}
                  >
                    复制路径
                  </button>
                </div>
              )}
            </span>
          );
        }

        const urlPreview = formatUrlPreview(l.url);
        const videoLike = isLikelyVideoLink(l.url, fallbackLabel);
        const webLinksAll = links.filter((x) => x.url && !isLocalPath(x.url));
        const webIndex = Math.max(
          0,
          webLinksAll.findIndex((x) => x.url === l.url && x.label === l.label)
        );

        const openInPlayer = () => {
          onLinkSelect?.();
          if (player) {
            player.openInAppPlayer({
              title: label,
              links: webLinksAll.length > 0 ? webLinksAll : [l],
              initialIndex: webIndex,
            });
          } else {
            openExternalOrLocalLink(l.url, localOpenMode, openerCfg, onToast);
          }
        };

        const openExternal = () => {
          onLinkSelect?.();
          if (
            getTauriInvoke() &&
            !isLocalPath(l.url) &&
            (fallbackLabel === '阅读' || getPlayerWindowMode() === 'browser_app')
          ) {
            void openTauriBrowserWindow(
              l.url,
              onToast,
              { appMode: true },
              fallbackLabel === '阅读' ? '阅读' : '打开'
            ).then((ok) => {
              if (!ok) {
                openExternalOrLocalLink(l.url, localOpenMode, openerCfg, onToast);
              }
            });
            return;
          }
          openExternalOrLocalLink(l.url, localOpenMode, openerCfg, onToast);
        };

        return (
          <span key={`${l.url}-${i}`} className="inline-flex items-center">
            <button
              type="button"
              onClick={() => {
                if (videoLike && player) openInPlayer();
                else openExternal();
              }}
              title={videoLike && player ? `程序内播放：${label}` : undefined}
              className={`inline-flex items-center gap-1.5 text-xs font-medium transition-colors ${
                videoLike && player
                  ? 'text-indigo-900 hover:text-white bg-indigo-50/90 hover:bg-indigo-600 border border-indigo-200/90 hover:border-indigo-600'
                  : 'text-zinc-700 hover:text-zinc-950 bg-zinc-100/80 hover:bg-sky-50 border border-zinc-200/80 hover:border-sky-200'
              } ${
                compactIconsOnly
                  ? 'p-1 rounded'
                  : player
                  ? 'px-2 py-0.5 rounded-l'
                  : 'px-2 py-0.5 rounded'
              }`}
            >
              {videoLike && player ? (
                <Play className="w-3 h-3 shrink-0 fill-current" />
              ) : (
                <Globe className="w-3 h-3 shrink-0 text-sky-600" />
              )}
              {!compactIconsOnly && (
                <>
                  <span className="max-w-[90px] truncate shrink-0">{label}</span>
                  {showUrlText && urlPreview && (
                    <span className="font-mono text-[11px] font-normal opacity-80 truncate max-w-[180px] underline underline-offset-2">
                      {urlPreview}
                    </span>
                  )}
                </>
              )}
            </button>
            {!compactIconsOnly && player && (
              <button
                type="button"
                onClick={() => (videoLike ? openExternal() : openInPlayer())}
                title={videoLike ? '在外部浏览器打开' : '在程序内试播/内嵌预览'}
                className={`px-1 py-0.5 text-xs border border-l-0 rounded-r transition-colors ${
                  videoLike
                    ? 'text-indigo-700 bg-indigo-50/80 hover:bg-sky-600 hover:text-white border-indigo-200/90'
                    : 'text-zinc-500 bg-zinc-100/80 hover:bg-indigo-600 hover:text-white border-zinc-200/80'
                }`}
              >
                {videoLike ? <ExternalLink className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
            )}
          </span>
        );
      })}
      {extraCount > 0 && <span className="text-[11px] text-zinc-400 font-mono">+{extraCount}</span>}
    </span>
  );
};

interface LinkListEditorProps {
  links: LinkItem[];
  onChange: (next: LinkItem[]) => void;
  title?: string;
}

export const LinkListEditor: React.FC<LinkListEditorProps> = ({
  links,
  onChange,
  title = '阅读 / 观看地址（支持网页与本地路径）',
}) => {
  const addRow = () => onChange([...links, { label: '', url: '' }]);
  const updateRow = (idx: number, patch: Partial<LinkItem>) => {
    onChange(links.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };
  const removeRow = (idx: number) => {
    onChange(links.filter((_, i) => i !== idx));
  };
  const moveRow = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= links.length) return;
    const copy = [...links];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    onChange(copy);
  };

  return (
    <div className="w-full space-y-2 pt-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-zinc-600">{title}</span>
        <button
          type="button"
          onClick={addRow}
          className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-md hover:bg-zinc-50"
        >
          <Plus className="w-3 h-3" /> 添加地址
        </button>
      </div>
      {links.length > 0 && (
        <div className="space-y-1.5">
          {links.map((l, idx) => {
            const local = isLocalPath(l.url);
            return (
              <div key={idx} className="flex items-center gap-1.5">
                <span
                  className={`text-[11px] font-medium px-1.5 py-0.5 rounded shrink-0 ${
                    !l.url
                      ? 'bg-zinc-100 text-zinc-400'
                      : local
                      ? 'bg-amber-50 text-amber-800 border border-amber-200'
                      : 'bg-zinc-100 text-zinc-700 border border-zinc-200'
                  }`}
                >
                  {l.url ? (local ? '本地' : '网页') : '—'}
                </span>
                <input
                  type="text"
                  value={l.label}
                  onChange={(e) => updateRow(idx, { label: e.target.value })}
                  placeholder="名称(可选)"
                  className="w-24 px-2 py-1 text-xs bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-400"
                />
                <input
                  type="text"
                  value={l.url}
                  onChange={(e) => updateRow(idx, { url: e.target.value })}
                  placeholder="https://… 或 D:\书库\01.epub"
                  className="flex-1 min-w-0 px-2 py-1 text-xs bg-white border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-400"
                />
                <button
                  type="button"
                  onClick={() => moveRow(idx, -1)}
                  disabled={idx === 0}
                  className="p-1 text-zinc-400 hover:text-zinc-700 disabled:opacity-30"
                  title="上移"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveRow(idx, 1)}
                  disabled={idx === links.length - 1}
                  className="p-1 text-zinc-400 hover:text-zinc-700 disabled:opacity-30"
                  title="下移"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => removeRow(idx)}
                  className="p-1 text-zinc-400 hover:text-red-600"
                  title="删除"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
