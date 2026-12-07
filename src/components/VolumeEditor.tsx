import React, { useState } from 'react';
import { ArrowDownUp, ChevronDown, ChevronRight, Plus, RefreshCw, Trash2 } from 'lucide-react';
import type { VolKind, VolumeItem } from '../types';
import { normalizeVolumes, VOL_KINDS, volumeLabel } from '../utils/series';
import { LinkListEditor } from './ReadLinks';

interface VolumeEditorProps {
  volumes: Array<VolumeItem | string>;
  unit: string;
  totalCount?: number;
  watchedCount?: number;
  onChange: (next: VolumeItem[]) => void;
  defaultOpen?: boolean;
  label?: string;
}

export const VolumeEditor: React.FC<VolumeEditorProps> = ({
  volumes,
  unit,
  totalCount,
  watchedCount,
  onChange,
  defaultOpen = false,
  label = '分卷 / 分话目录',
}) => {
  const [open, setOpen] = useState(defaultOpen);
  const [kindFilter, setKindFilter] = useState<'all' | VolKind>('all');

  const normalized = normalizeVolumes(volumes);

  const countByKind: Record<string, number> = {};
  const indexed = normalized.map((v, idx) => {
    countByKind[v.kind] = (countByKind[v.kind] || 0) + 1;
    return {
      v,
      idx,
      seqNo: countByKind[v.kind],
      label: volumeLabel(v.kind, countByKind[v.kind], unit || '卷'),
    };
  });

  const shown = kindFilter === 'all' ? indexed : indexed.filter((item) => item.v.kind === kindFilter);

  const handleSyncFromTotal = () => {
    const target = Math.max(1, Number(totalCount) || 1);
    const readCap = Math.max(0, Number(watchedCount) || 0);
    const nonMain = normalized.filter((v) => v.kind !== '正卷');
    const existingMain = normalized.filter((v) => v.kind === '正卷');
    const nextMain: VolumeItem[] = [];
    for (let i = 0; i < target; i++) {
      if (existingMain[i]) {
        nextMain.push(existingMain[i]);
      } else {
        nextMain.push({
          kind: '正卷',
          name: '',
          intro: '',
          date: '',
          links: [],
          read: i < readCap,
          notes: [],
        });
      }
    }
    onChange([...nextMain, ...nonMain]);
    setOpen(true);
  };

  const handleSortByDate = () => {
    const sorted = [...normalized].sort((a, b) => {
      if (a.date && b.date) return a.date.localeCompare(b.date);
      if (a.date) return -1;
      if (b.date) return 1;
      return 0;
    });
    onChange(sorted);
  };

  const handleAddVolume = (kind: VolKind = '正卷') => {
    onChange([
      ...normalized,
      { kind, name: '', intro: '', date: '', links: [], read: false, notes: [] },
    ]);
    setOpen(true);
  };

  const updateAt = (idx: number, patch: Partial<VolumeItem>) => {
    onChange(normalized.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const removeAt = (idx: number) => {
    onChange(normalized.filter((_, i) => i !== idx));
  };

  return (
    <div className="border border-zinc-200 rounded-lg bg-zinc-50/60 overflow-hidden">
      <div className="px-3 py-2 flex items-center justify-between gap-2 bg-zinc-50 border-b border-zinc-200/70">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-800 hover:text-zinc-950"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          <span>
            {label}（共 {normalized.length} 条）
          </span>
        </button>

        <div className="flex items-center gap-1.5 flex-wrap">
          {typeof totalCount === 'number' && totalCount > 0 && (
            <button
              type="button"
              onClick={handleSyncFromTotal}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-white border border-zinc-200 rounded hover:bg-zinc-100 text-zinc-700"
              title="按正卷总数自动补全正卷目录行"
            >
              <RefreshCw className="w-3 h-3" /> 按正卷数同步({totalCount})
            </button>
          )}
          <button
            type="button"
            onClick={handleSortByDate}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-white border border-zinc-200 rounded hover:bg-zinc-100 text-zinc-700"
          >
            <ArrowDownUp className="w-3 h-3" /> 按日期排序
          </button>
          <button
            type="button"
            onClick={() => handleAddVolume(kindFilter === 'all' ? '正卷' : kindFilter)}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] bg-zinc-900 text-white rounded hover:bg-zinc-800"
          >
            <Plus className="w-3 h-3" /> 新增卷/话
          </button>
        </div>
      </div>

      {open && (
        <div className="p-3 space-y-3">
          {/* Kind Filter Bar */}
          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
            <button
              type="button"
              onClick={() => setKindFilter('all')}
              className={`px-2 py-0.5 rounded-full font-mono-num ${
                kindFilter === 'all' ? 'bg-zinc-900 text-white' : 'bg-white border border-zinc-200 text-zinc-600'
              }`}
            >
              全部 ({normalized.filter((v) => v.read).length}/{normalized.length})
            </button>
            {VOL_KINDS.map((k) => {
              const kindRows = normalized.filter((v) => v.kind === k);
              const cnt = kindRows.length;
              if (cnt === 0 && kindFilter !== k) return null;
              const readCnt = kindRows.filter((v) => v.read).length;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`px-2 py-0.5 rounded-full font-mono-num ${
                    kindFilter === k ? 'bg-zinc-900 text-white' : 'bg-white border border-zinc-200 text-zinc-600'
                  }`}
                >
                  {k} ({readCnt}/{cnt})
                </button>
              );
            })}
          </div>

          {shown.length === 0 ? (
            <p className="text-xs text-zinc-400 py-2 text-center">暂无符合条件的卷目，可点击右上角“新增卷/话”。</p>
          ) : (
            <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
              {shown.map(({ v, idx, label: rowLabel }) => (
                <div key={idx} className="bg-white border border-zinc-200 rounded-lg p-2.5 space-y-2">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-[11px] font-mono-num font-semibold text-zinc-700 min-w-[54px]">
                      {rowLabel}
                    </span>
                    <select
                      value={v.kind}
                      onChange={(e) => updateAt(idx, { kind: e.target.value as VolKind })}
                      className="px-2 py-1 text-xs bg-zinc-50 border border-zinc-200 rounded focus:outline-none"
                    >
                      {VOL_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                    <label className="inline-flex items-center gap-1 text-xs text-zinc-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={v.read}
                        onChange={(e) => updateAt(idx, { read: e.target.checked })}
                        className="rounded border-zinc-300"
                      />
                      <span>已读</span>
                    </label>
                    <input
                      type="text"
                      value={v.name}
                      onChange={(e) => updateAt(idx, { name: e.target.value })}
                      placeholder="卷/话标题（可选）"
                      className="flex-1 min-w-[120px] px-2 py-1 text-xs border border-zinc-200 rounded focus:outline-none focus:border-zinc-400"
                    />
                    <input
                      type="date"
                      value={v.date}
                      onChange={(e) => updateAt(idx, { date: e.target.value })}
                      className="px-2 py-1 text-xs border border-zinc-200 rounded font-mono-num focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => removeAt(idx)}
                      className="p-1 text-zinc-400 hover:text-red-600"
                      title="删除本行"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <input
                    type="text"
                    value={v.intro}
                    onChange={(e) => updateAt(idx, { intro: e.target.value })}
                    placeholder="简介 / 本卷梗概（可选）"
                    className="w-full px-2 py-1 text-xs border border-zinc-200 rounded focus:outline-none focus:border-zinc-400"
                  />

                  <LinkListEditor
                    links={v.links}
                    title="本卷阅读地址"
                    onChange={(links) => updateAt(idx, { links })}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
