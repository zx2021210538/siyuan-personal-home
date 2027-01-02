import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  Folder,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildBatchRenamePlan,
  getBaseName,
  isImageFile,
} from '../../domain/galleryLogic';
import {
  DEFAULT_GALLERY_AI,
  type GalleryAiConfig,
  type GalleryAlbumSummary,
  type GalleryDuplicateGroup,
  type GalleryMediaItem,
} from '../../domain/galleryTypes';
import { scanDuplicateImages } from '../../services/galleryService';
import { isActiveVisibleTab } from './galleryDomUtils';

interface PortalWrapProps {
  portalContainer: HTMLElement | null;
  onClose: () => void;
  children: React.ReactNode;
  maxWidthClass?: string;
}

const GlassModalFrame: React.FC<PortalWrapProps> = ({
  portalContainer,
  onClose,
  children,
  maxWidthClass = 'max-w-lg',
}) => {
  const node = (
    <div
      className="sph-backdrop absolute inset-0 z-[1300] flex items-center justify-center p-4"
      onClick={onClose}
      style={{ overscrollBehavior: 'contain' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`sph-modal w-full ${maxWidthClass} max-h-[calc(100%-2rem)] overflow-y-auto p-6 flex flex-col gap-5`}
        onClick={(e) => e.stopPropagation()}
        style={{ overscrollBehavior: 'contain' }}
      >
        {children}
      </div>
    </div>
  );
  return portalContainer ? createPortal(node, portalContainer) : node;
};

function useEscapeClose(
  open: boolean,
  onClose: () => void,
  portalContainer: HTMLElement | null,
) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (portalContainer && !isActiveVisibleTab(portalContainer)) return;
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, portalContainer]);
}

/* -------------------- BatchRenameModal -------------------- */
export interface BatchRenameModalProps {
  open: boolean;
  items: GalleryMediaItem[];
  unselectedNamesByAlbum?: Map<string, Set<string>>;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onExecute: (plan: Array<{ item: GalleryMediaItem; newName: string }>) => Promise<void>;
}

const RENAME_TOKENS = ['{n}', '{name}', '{album}', '{date}'] as const;

export const BatchRenameModal: React.FC<BatchRenameModalProps> = ({
  open,
  items,
  unselectedNamesByAlbum,
  portalContainer,
  onClose,
  onExecute,
}) => {
  const [template, setTemplate] = useState('照片-{n}');
  const [startIndexDraft, setStartIndexDraft] = useState('1');
  const [padDigits, setPadDigits] = useState(3);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEscapeClose(open, onClose, portalContainer);

  useEffect(() => {
    if (open) {
      setErrorMsg(null);
      setSubmitting(false);
    }
  }, [open]);

  const startIndex = useMemo(() => {
    const n = Number.parseInt(startIndexDraft, 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(99999, n)) : 0;
  }, [startIndexDraft]);

  const { plan, error: planError } = useMemo(
    () => buildBatchRenamePlan(items, template, startIndex, padDigits, unselectedNamesByAlbum),
    [items, template, startIndex, padDigits, unselectedNamesByAlbum],
  );

  if (!open) return null;

  const insertToken = (tok: string) => {
    setTemplate((curr) => `${curr}${tok}`);
    inputRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (planError) {
      setErrorMsg(planError);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onExecute(plan);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '批量重命名失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-lg">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">批量模板重命名</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--sph-muted)' }}>
            已选 {items.length} 项 · 扩展名保持不变，自动避免同名冲突
          </p>
        </div>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <form className="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
        <div className="flex flex-col gap-2">
          <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
            命名模板
          </label>
          <input
            ref={inputRef}
            type="text"
            className="sph-input w-full"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            placeholder="例如：旅行-{n} 或 {album}-{name}"
            spellCheck={false}
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
              插入变量：
            </span>
            {RENAME_TOKENS.map((tok) => (
              <button
                key={tok}
                type="button"
                onClick={() => insertToken(tok)}
                className="sph-pill-btn px-2.5 py-0.5 text-[11px] sph-num-font"
              >
                {tok}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
              起始序号
            </label>
            <input
              type="number"
              min={0}
              max={99999}
              className="sph-input w-full sph-num-font"
              value={startIndexDraft}
              onChange={(e) => setStartIndexDraft(e.target.value)}
              onBlur={() => setStartIndexDraft(String(startIndex))}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
              序号位数
            </label>
            <select
              className="sph-select w-full"
              value={String(padDigits)}
              onChange={(e) => setPadDigits(Number(e.target.value) || 3)}
            >
              <option value="2">2 位（01）</option>
              <option value="3">3 位（001）</option>
              <option value="4">4 位（0001）</option>
            </select>
          </div>
        </div>

        <div className="sph-well rounded-2xl p-3 flex flex-col gap-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--sph-subtle)' }}>
            预览（前 {Math.min(5, plan.length)} 项）
          </div>
          {planError ? (
            <div className="text-xs" style={{ color: 'var(--sph-danger)' }}>
              {planError}
            </div>
          ) : plan.length === 0 ? (
            <div className="text-xs" style={{ color: 'var(--sph-muted)' }}>
              没有可预览的文件
            </div>
          ) : (
            plan.slice(0, 5).map((entry) => (
              <div
                key={entry.item.key}
                className="flex items-center gap-2 text-xs"
              >
                <span className="truncate flex-1" style={{ color: 'var(--sph-muted)' }}>
                  {entry.item.name}
                </span>
                <span style={{ color: 'var(--sph-subtle)' }}>→</span>
                <span className="truncate flex-1 font-medium sph-num-font">
                  {entry.newName}
                </span>
              </div>
            ))
          )}
          {plan.length > 5 && (
            <div className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
              ……以及其他 {plan.length - 5} 项
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="text-xs font-medium" style={{ color: 'var(--sph-danger)' }}>
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="sph-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="submit"
            className="sph-btn sph-btn-primary"
            disabled={submitting || Boolean(planError) || plan.length === 0}
          >
            {submitting ? '重命名中…' : `开始重命名（${plan.length} 项）`}
          </button>
        </div>
      </form>
    </GlassModalFrame>
  );
};

/* -------------------- DuplicateScannerModal -------------------- */
export interface DuplicateScannerModalProps {
  open: boolean;
  items: GalleryMediaItem[];
  cachedHashes: Record<string, string>;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onSaveHashes: (hashes: Record<string, string>, fileSizes: Record<string, number>) => void;
  onTrashItems: (items: GalleryMediaItem[]) => Promise<string[]>;
}

export const DuplicateScannerModal: React.FC<DuplicateScannerModalProps> = ({
  open,
  items,
  cachedHashes,
  portalContainer,
  onClose,
  onSaveHashes,
  onTrashItems,
}) => {
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [groups, setGroups] = useState<GalleryDuplicateGroup[]>([]);
  const [busy, setBusy] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  useEscapeClose(open, onClose, portalContainer);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let cancelled = false;
    setScanning(true);
    setStatusNote(null);
    setGroups([]);
    const imgCount = items.filter((it) => it.source === 'album' && isImageFile(it.name)).length;
    setProgress({ done: 0, total: imgCount });

    void scanDuplicateImages(
      items,
      cachedHashes,
      (done, total) => {
        if (!cancelled) setProgress({ done, total });
      },
      controller.signal,
    ).then((res) => {
      if (cancelled || controller.signal.aborted) return;
      if (Object.keys(res.newHashes).length > 0 || Object.keys(res.newFileSizes).length > 0) {
        onSaveHashes(res.newHashes, res.newFileSizes);
      }
      setGroups(res.groups);
      setScanning(false);
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const totalExtra = groups.reduce((acc, g) => acc + Math.max(0, g.items.length - 1), 0);

  const handleTrashGroupExtras = async (targetGroups: GalleryDuplicateGroup[]) => {
    const extras = targetGroups.flatMap((g) => g.items.slice(1));
    if (extras.length === 0) return;
    setBusy(true);
    try {
      const removedKeys = await onTrashItems(extras);
      if (removedKeys.length > 0) {
        const removedSet = new Set(removedKeys);
        setGroups((prev) =>
          prev
            .map((g) => ({ ...g, items: g.items.filter((it) => !removedSet.has(it.key)) }))
            .filter((g) => g.items.length > 1),
        );
      }
      setStatusNote(
        removedKeys.length === extras.length
          ? `已将 ${removedKeys.length} 张重复图片移入回收站`
          : `已移入回收站 ${removedKeys.length} / ${extras.length} 张（部分失败）`,
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTrashOne = async (groupHash: string, item: GalleryMediaItem) => {
    setBusy(true);
    try {
      const removedKeys = await onTrashItems([item]);
      if (removedKeys.includes(item.key)) {
        setGroups((prev) =>
          prev
            .map((g) =>
              g.hash === groupHash
                ? { ...g, items: g.items.filter((it) => it.key !== item.key) }
                : g,
            )
            .filter((g) => g.items.length > 1),
        );
        setStatusNote(`已将「${item.name}」移入回收站`);
      } else {
        setStatusNote(`未能将「${item.name}」移入回收站`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="sph-icon-pill w-9 h-9 flex items-center justify-center rounded-xl">
            <Copy size={16} />
          </div>
          <div>
            <h3 className="text-base font-semibold">重复图片查重</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--sph-muted)' }}>
              基于 SHA-256 文件内容指纹检测完全相同的相册图片
            </p>
          </div>
        </div>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      {scanning ? (
        <div className="sph-well rounded-2xl p-6 flex flex-col items-center gap-3 text-center">
          <div className="text-sm font-medium">
            正在扫描图片指纹… {progress.done} / {progress.total}
          </div>
          <div className="sph-well w-full max-w-xs h-1.5 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-200"
              style={{
                width: `${progress.total ? Math.round((progress.done / progress.total) * 100) : 0}%`,
                backgroundColor: 'var(--sph-anchor)',
              }}
            />
          </div>
        </div>
      ) : groups.length === 0 ? (
        <div className="sph-well rounded-2xl p-8 text-center text-sm" style={{ color: 'var(--sph-muted)' }}>
          {statusNote || '没有发现内容完全相同的重复图片，相册非常干净。'}
        </div>
      ) : (
        <div className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span style={{ color: 'var(--sph-muted)' }}>
              发现 <strong style={{ color: 'var(--sph-text)' }}>{groups.length}</strong> 组重复，共可清理{' '}
              <strong style={{ color: 'var(--sph-text)' }}>{totalExtra}</strong> 张
            </span>
            <button
              type="button"
              className="sph-btn sph-btn-primary !py-1.5 !px-3.5 text-xs"
              disabled={busy}
              onClick={() => void handleTrashGroupExtras(groups)}
            >
              每组保留第一张，其余移入回收站
            </button>
          </div>

          {statusNote && (
            <div className="text-xs font-medium" style={{ color: 'var(--sph-success)' }}>
              {statusNote}
            </div>
          )}

          <div className="flex flex-col gap-3">
            {groups.map((g, gi) => (
              <div key={g.hash} className="sph-well rounded-2xl p-3.5 flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">第 {gi + 1} 组</span>
                    <span style={{ color: 'var(--sph-subtle)' }}>{g.items.length} 张相同</span>
                  </div>
                  <button
                    type="button"
                    className="sph-btn !py-1 !px-2.5 text-[11.5px]"
                    disabled={busy}
                    onClick={() => void handleTrashGroupExtras([g])}
                  >
                    清理本组重复
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {g.items.map((it, idx) => (
                    <div
                      key={it.key}
                      className="sph-gallery-dup-item flex items-center gap-2.5 p-2 rounded-xl"
                    >
                      <img
                        src={it.url}
                        alt={it.name}
                        loading="lazy"
                        className="w-11 h-11 rounded-lg object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium truncate" title={it.name}>
                          {it.name}
                        </div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--sph-subtle)' }}>
                          {it.album}
                          {idx === 0 ? ' · 保留' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="sph-btn-ghost !p-1.5 shrink-0"
                        title="移入回收站"
                        aria-label={`移入回收站 ${it.name}`}
                        disabled={busy}
                        onClick={() => void handleTrashOne(g.hash, it)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex justify-end">
        <button type="button" className="sph-btn" onClick={onClose}>
          关闭
        </button>
      </div>
    </GlassModalFrame>
  );
};

/* -------------------- AiConfigModal -------------------- */
export interface AiConfigModalProps {
  open: boolean;
  config: GalleryAiConfig;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onSave: (next: GalleryAiConfig) => void;
}

export const AiConfigModal: React.FC<AiConfigModalProps> = ({
  open,
  config,
  portalContainer,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<GalleryAiConfig>(config);
  const [showKey, setShowKey] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEscapeClose(open, onClose, portalContainer);

  useEffect(() => {
    if (open) {
      setDraft({ ...DEFAULT_GALLERY_AI, ...config });
      setErrorMsg(null);
      setShowKey(false);
    }
  }, [open, config]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const endpoint = draft.endpoint.trim() || DEFAULT_GALLERY_AI.endpoint;
    if (!/^https?:\/\//i.test(endpoint)) {
      setErrorMsg('接口地址必须以 http:// 或 https:// 开头');
      return;
    }
    onSave({
      endpoint,
      key: draft.key.trim(),
      model: draft.model.trim() || DEFAULT_GALLERY_AI.model,
      auto: draft.auto,
    });
    onClose();
  };

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-lg">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="sph-icon-pill w-9 h-9 flex items-center justify-center rounded-xl">
            <Sparkles size={16} />
          </div>
          <div>
            <h3 className="text-base font-semibold">AI 识图与文字识别配置</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--sph-muted)' }}>
              接入 OpenAI 兼容 Vision 接口，用于自动打标签、写描述与 OCR
            </p>
          </div>
        </div>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
            接口地址（OpenAI 兼容）
          </label>
          <input
            type="text"
            className="sph-input w-full"
            value={draft.endpoint}
            onChange={(e) => setDraft((curr) => ({ ...curr, endpoint: e.target.value }))}
            placeholder="https://api.openai.com/v1"
            spellCheck={false}
          />
          <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
            支持本地 Ollama（http://localhost:11434/v1）或任意兼容中转服务
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
            API Key
          </label>
          <div className="relative flex items-center">
            <input
              type={showKey ? 'text' : 'password'}
              className="sph-input w-full pr-10"
              value={draft.key}
              onChange={(e) => setDraft((curr) => ({ ...curr, key: e.target.value }))}
              placeholder="sk-...（本地 Ollama 可留空）"
              autoComplete="off"
            />
            <button
              type="button"
              className="sph-btn-ghost !p-1.5 absolute right-1.5"
              aria-label={showKey ? '隐藏密钥' : '显示密钥'}
              onClick={() => setShowKey((v) => !v)}
            >
              {showKey ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
            API Key 仅保存在本插件配置中，导出 JSON 备份时会自动剔除
          </span>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
            视觉模型名
          </label>
          <input
            type="text"
            className="sph-input w-full"
            value={draft.model}
            onChange={(e) => setDraft((curr) => ({ ...curr, model: e.target.value }))}
            placeholder="gpt-4o-mini"
            spellCheck={false}
          />
          <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
            需支持图片输入，例如 gpt-4o-mini、qwen-vl-max、gemini-2.5-flash 等
          </span>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <div>
            <div className="text-[13px] font-medium">上传新图片后自动识图</div>
            <div className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
              默认关闭；开启后单次最多后台识别前 12 张新图
            </div>
          </div>
          <label className="sph-switch">
            <input
              type="checkbox"
              checked={draft.auto}
              onChange={(e) => setDraft((curr) => ({ ...curr, auto: e.target.checked }))}
            />
            <span className="sph-switch-track">
              <span className="sph-switch-thumb" />
            </span>
          </label>
        </div>

        {errorMsg && (
          <div className="text-xs font-medium" style={{ color: 'var(--sph-danger)' }}>
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" className="sph-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="sph-btn sph-btn-primary">
            保存配置
          </button>
        </div>
      </form>
    </GlassModalFrame>
  );
};

/* -------------------- BatchTagModal -------------------- */
export interface BatchTagModalProps {
  open: boolean;
  count: number;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onApply: (tags: string[], mode: 'add' | 'remove' | 'replace') => void;
}

export const BatchTagModal: React.FC<BatchTagModalProps> = ({
  open,
  count,
  portalContainer,
  onClose,
  onApply,
}) => {
  const [raw, setRaw] = useState('');
  const [mode, setMode] = useState<'add' | 'remove' | 'replace'>('add');

  useEscapeClose(open, onClose, portalContainer);

  useEffect(() => {
    if (open) {
      setRaw('');
      setMode('add');
    }
  }, [open]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const tags = Array.from(
      new Set(
        raw
          .split(/[,，、\n]+/)
          .map((s) => s.replace(/^#+/, '').trim().slice(0, 24))
          .filter(Boolean),
      ),
    );
    if (tags.length === 0 && mode !== 'replace') return;
    onApply(tags, mode);
    onClose();
  };

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="sph-icon-pill w-9 h-9 flex items-center justify-center rounded-xl">
            <Tag size={16} />
          </div>
          <div>
            <h3 className="text-base font-semibold">批量标签</h3>
            <p className="text-xs mt-0.5" style={{ color: 'var(--sph-muted)' }}>
              已选 {count} 项
            </p>
          </div>
        </div>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
            标签（逗号分隔）
          </label>
          <input
            type="text"
            className="sph-input w-full"
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            placeholder="例如：风景, 旅行, 灵感"
            autoFocus
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
            操作方式
          </label>
          <select
            className="sph-select w-full"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'add' | 'remove' | 'replace')}
          >
            <option value="add">追加这些标签</option>
            <option value="remove">移除这些标签</option>
            <option value="replace">替换为这些标签</option>
          </select>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" className="sph-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="sph-btn sph-btn-primary">
            应用
          </button>
        </div>
      </form>
    </GlassModalFrame>
  );
};

/* -------------------- PickAlbumModal -------------------- */
export interface PickAlbumModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  albums: GalleryAlbumSummary[];
  covers: Record<string, string>;
  excludeAlbum?: string;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onPick: (albumName: string) => void;
}

export const PickAlbumModal: React.FC<PickAlbumModalProps> = ({
  open,
  title,
  subtitle,
  albums,
  covers,
  excludeAlbum,
  portalContainer,
  onClose,
  onPick,
}) => {
  useEscapeClose(open, onClose, portalContainer);
  if (!open) return null;

  const list = excludeAlbum ? albums.filter((a) => a.name !== excludeAlbum) : albums;

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">{title}</h3>
          {subtitle && (
            <p className="text-xs mt-0.5" style={{ color: 'var(--sph-muted)' }}>
              {subtitle}
            </p>
          )}
        </div>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      <div className="flex flex-col gap-2 max-h-72 overflow-y-auto">
        {list.length === 0 ? (
          <div className="text-xs py-6 text-center" style={{ color: 'var(--sph-muted)' }}>
            没有其他可选相册
          </div>
        ) : (
          list.map((album) => {
            const coverKey = covers[album.name];
            const cover =
              (coverKey && album.files.find((f) => f.key === coverKey)) ||
              album.files.find((f) => isImageFile(f.name));
            return (
              <button
                key={album.name}
                type="button"
                className="sph-well flex items-center gap-3 p-2.5 rounded-2xl text-left transition-all hover:opacity-90"
                onClick={() => {
                  onPick(album.name);
                  onClose();
                }}
              >
                <span className="w-9 h-9 rounded-xl overflow-hidden shrink-0 flex items-center justify-center sph-gallery-cover-ph">
                  {cover ? (
                    <img src={cover.url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <Folder size={16} />
                  )}
                </span>
                <span className="flex-1 min-w-0 font-medium text-sm truncate">{album.name}</span>
                <span className="text-xs sph-num-font" style={{ color: 'var(--sph-subtle)' }}>
                  {album.files.length} 项
                </span>
              </button>
            );
          })
        )}
      </div>
    </GlassModalFrame>
  );
};

/* -------------------- AlbumCoverPickerModal -------------------- */
export interface AlbumCoverPickerModalProps {
  open: boolean;
  album: GalleryAlbumSummary | null;
  currentCoverKey?: string;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onPickCover: (albumName: string, itemKey: string) => void;
}

export const AlbumCoverPickerModal: React.FC<AlbumCoverPickerModalProps> = ({
  open,
  album,
  currentCoverKey,
  portalContainer,
  onClose,
  onPickCover,
}) => {
  useEscapeClose(open, onClose, portalContainer);
  if (!open || !album) return null;

  const images = album.files.filter((f) => isImageFile(f.name));

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-xl">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold">更换相册封面 · {album.name}</h3>
          <p className="text-xs mt-0.5" style={{ color: 'var(--sph-muted)' }}>
            点击一张图片作为该相册在侧栏中的缩略封面
          </p>
        </div>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>

      {images.length === 0 ? (
        <div className="text-xs py-8 text-center" style={{ color: 'var(--sph-muted)' }}>
          该相册暂无可选图片
        </div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 max-h-80 overflow-y-auto">
          {images.map((it) => {
            const active = currentCoverKey === it.key;
            return (
              <button
                key={it.key}
                type="button"
                title={getBaseName(it.name)}
                className={`relative aspect-square rounded-xl overflow-hidden transition-transform hover:scale-[1.02] ${
                  active ? 'sph-gallery-ring-active' : ''
                }`}
                onClick={() => {
                  onPickCover(album.name, it.key);
                  onClose();
                }}
              >
                <img src={it.url} alt={it.name} loading="lazy" className="w-full h-full object-cover" />
                {active && (
                  <span
                    className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center"
                    style={{ background: 'var(--sph-anchor)', color: 'var(--sph-anchor-fg)' }}
                  >
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </GlassModalFrame>
  );
};

/* -------------------- GalleryPromptModal -------------------- */
export interface GalleryPromptModalProps {
  open: boolean;
  title: string;
  label: string;
  initialValue?: string;
  placeholder?: string;
  multiline?: boolean;
  okLabel?: string;
  portalContainer: HTMLElement | null;
  validate?: (value: string) => string | null;
  onClose: () => void;
  onConfirm: (value: string) => void | Promise<void>;
}

export const GalleryPromptModal: React.FC<GalleryPromptModalProps> = ({
  open,
  title,
  label,
  initialValue = '',
  placeholder = '',
  multiline = false,
  okLabel = '保存',
  portalContainer,
  validate,
  onClose,
  onConfirm,
}) => {
  const [value, setValue] = useState(initialValue);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEscapeClose(open, onClose, portalContainer);

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setErrorMsg(null);
      setSubmitting(false);
    }
  }, [open, initialValue]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validate?.(value) ?? null;
    if (err) {
      setErrorMsg(err);
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm(value);
      onClose();
    } catch (ex) {
      setErrorMsg(ex instanceof Error ? ex.message : '操作失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-md">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <form className="flex flex-col gap-3.5" onSubmit={(e) => void handleSubmit(e)}>
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium" style={{ color: 'var(--sph-muted)' }}>
            {label}
          </label>
          {multiline ? (
            <textarea
              className="sph-input w-full min-h-[110px] resize-y"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void handleSubmit(e as unknown as React.FormEvent);
                }
              }}
              placeholder={placeholder}
              autoFocus
            />
          ) : (
            <input
              type="text"
              className="sph-input w-full"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={placeholder}
              autoFocus
            />
          )}
        </div>
        {errorMsg && (
          <div className="text-xs font-medium" style={{ color: 'var(--sph-danger)' }}>
            {errorMsg}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="sph-btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="sph-btn sph-btn-primary" disabled={submitting}>
            {submitting ? '处理中…' : okLabel}
          </button>
        </div>
      </form>
    </GlassModalFrame>
  );
};

/* -------------------- GalleryConfirmModal -------------------- */
export interface GalleryConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  okLabel?: string;
  danger?: boolean;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
}

export const GalleryConfirmModal: React.FC<GalleryConfirmModalProps> = ({
  open,
  title,
  message,
  okLabel = '确认',
  danger = false,
  portalContainer,
  onClose,
  onConfirm,
}) => {
  const [submitting, setSubmitting] = useState(false);
  useEscapeClose(open, onClose, portalContainer);

  useEffect(() => {
    if (open) setSubmitting(false);
  }, [open]);

  if (!open) return null;

  const handleOk = async () => {
    setSubmitting(true);
    try {
      await onConfirm();
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <GlassModalFrame portalContainer={portalContainer} onClose={onClose} maxWidthClass="max-w-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭" onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <p className="text-[13px] leading-relaxed" style={{ color: 'var(--sph-muted)' }}>
        {message}
      </p>
      <div className="flex justify-end gap-2">
        <button type="button" className="sph-btn" autoFocus={danger} onClick={onClose}>
          取消
        </button>
        <button
          type="button"
          className={danger ? 'sph-btn !text-white !border-transparent' : 'sph-btn sph-btn-primary'}
          style={danger ? { backgroundColor: 'var(--sph-danger)' } : undefined}
          disabled={submitting}
          onClick={() => void handleOk()}
        >
          {submitting ? '处理中…' : okLabel}
        </button>
      </div>
    </GlassModalFrame>
  );
};
