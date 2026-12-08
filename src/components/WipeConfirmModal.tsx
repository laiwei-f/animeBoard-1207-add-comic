import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface WipeConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmWipe: () => Promise<void>;
  animeCount: number;
  sourceCount: number;
  eventCount: number;
  asmrCount?: number;
}

export const WipeConfirmModal: React.FC<WipeConfirmModalProps> = ({
  open,
  onClose,
  onConfirmWipe,
  animeCount,
  sourceCount,
  eventCount,
  asmrCount = 0,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [confirmText, setConfirmText] = useState('');
  const [working, setWorking] = useState(false);

  useEffect(() => {
    if (open) {
      setStep(1);
      setConfirmText('');
      setWorking(false);
    }
  }, [open]);

  if (!open) return null;

  const canExecute = confirmText.trim() === '确认清空';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white border border-zinc-200 rounded-2xl w-full max-w-md shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-zinc-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-red-700">
            <AlertTriangle className="w-4 h-4" />
            <h3 className="font-semibold text-sm">清空全部数据（不可恢复）</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-zinc-400 hover:text-zinc-900">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs text-zinc-600">
          {step === 1 ? (
            <>
              <p className="leading-relaxed">
                此操作将永久删除当前本地浏览器存储、IndexedDB 及桌面端磁盘中的全部记录：
              </p>
              <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 space-y-1 font-mono-num text-zinc-800">
                <div>· 番剧 / 衍生作品：{animeCount} 部</div>
                <div>· 系列原作书架：{sourceCount} 部</div>
                <div>· 追番日历手动日程：{eventCount} 条</div>
                {asmrCount > 0 && <div>· ASMR 音声库：{asmrCount} 部</div>}
              </div>
              <p className="text-zinc-500">建议先在左侧边栏点击「导出备份」保存 JSON 文件。</p>
            </>
          ) : (
            <>
              <p className="leading-relaxed text-zinc-800 font-medium">
                最终确认：请在下方输入框键入 <code className="bg-red-50 text-red-700 px-1.5 py-0.5 rounded">确认清空</code> 以执行彻底清除。
              </p>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="请输入：确认清空"
                className="w-full px-3 py-2 text-xs border border-zinc-300 rounded-lg focus:outline-none focus:border-red-500"
                autoFocus
              />
            </>
          )}
        </div>

        <div className="px-6 py-3 border-t border-zinc-200 bg-zinc-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-lg hover:bg-zinc-100"
          >
            取消
          </button>
          {step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700"
            >
              继续下一步
            </button>
          ) : (
            <button
              type="button"
              disabled={!canExecute || working}
              onClick={async () => {
                setWorking(true);
                try {
                  await onConfirmWipe();
                  onClose();
                } finally {
                  setWorking(false);
                }
              }}
              className="px-3.5 py-1.5 text-xs font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-40"
            >
              {working ? '清空中…' : '确认彻底清空'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = '确认',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[1px] flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="bg-white border border-zinc-200 rounded-2xl w-full max-w-sm shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-zinc-200 font-semibold text-sm text-zinc-900">{title}</div>
        <div className="p-5 text-xs text-zinc-600 leading-relaxed whitespace-pre-line">{message}</div>
        <div className="px-5 py-3 border-t border-zinc-200 bg-zinc-50 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200 rounded-lg hover:bg-zinc-100"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-3 py-1.5 text-xs font-medium text-white rounded-lg ${
              danger ? 'bg-red-600 hover:bg-red-700' : 'bg-zinc-900 hover:bg-zinc-800'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
