import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Edit3,
  ExternalLink,
  FilePlus2,
  FolderPlus,
  Heart,
  ImageOff,
  Info,
  Link2,
  Maximize2,
  Pause,
  Play,
  RotateCw,
  Sparkles,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatFileSize,
  formatGalleryDate,
  getBaseName,
  getFileExt,
  isJpegFile,
} from '../../domain/galleryLogic';
import type {
  GalleryAlbumSummary,
  GalleryMediaItem,
  GalleryMetaStore,
} from '../../domain/galleryTypes';
import { fetchItemExif, fetchItemFileSize } from '../../services/galleryService';
import { isActiveVisibleTab } from './galleryDomUtils';

export interface GalleryLightboxProps {
  open: boolean;
  list: GalleryMediaItem[];
  index: number;
  meta: GalleryMetaStore;
  albums: GalleryAlbumSummary[];
  portalContainer: HTMLElement | null;
  disableKeyboard?: boolean;
  onClose: () => void;
  onChangeIndex: (nextIndex: number) => void;
  onToggleFav: (item: GalleryMediaItem) => void;
  onAddTag: (item: GalleryMediaItem, raw: string) => void;
  onRemoveTag: (item: GalleryMediaItem, tag: string) => void;
  onMoveToAlbum: (item: GalleryMediaItem, toAlbum: string) => void;
  onCollectNoteAsset: (item: GalleryMediaItem) => void;
  onInsertToNote: (item: GalleryMediaItem) => void;
  onCopyLink: (item: GalleryMediaItem) => void;
  onCopyMarkdown: (item: GalleryMediaItem) => void;
  onOpenEditor: (item: GalleryMediaItem) => void;
  onRename: (item: GalleryMediaItem) => void;
  onTrash: (item: GalleryMediaItem) => void | Promise<void>;
  onRestore: (item: GalleryMediaItem) => void;
  onPermanentDelete: (item: GalleryMediaItem) => void | Promise<void>;
  onEditDescription: (item: GalleryMediaItem) => void;
  onEditOcr: (item: GalleryMediaItem) => void;
  onAiAnalyze: (item: GalleryMediaItem) => void;
  onRunOcr: (item: GalleryMediaItem) => void;
  onRecordMeta: (
    itemKey: string,
    patch: { size?: [number, number]; fileSize?: number; exif?: GalleryMetaStore['exif'][string] },
  ) => void;
  onOpenDoc: (docId: string) => void;
}

export const GalleryLightbox: React.FC<GalleryLightboxProps> = ({
  open,
  list,
  index,
  meta,
  albums,
  portalContainer,
  disableKeyboard = false,
  onClose,
  onChangeIndex,
  onToggleFav,
  onAddTag,
  onRemoveTag,
  onMoveToAlbum,
  onCollectNoteAsset,
  onInsertToNote,
  onCopyLink,
  onCopyMarkdown,
  onOpenEditor,
  onRename,
  onTrash,
  onRestore,
  onPermanentDelete,
  onEditDescription,
  onEditOcr,
  onAiAnalyze,
  onRunOcr,
  onRecordMeta,
  onOpenDoc,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const filmRef = useRef<HTMLDivElement | null>(null);
  const preloadMapRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const fetchedCacheVerRef = useRef<Map<string, number>>(new Map());
  const deletingRef = useRef(false);
  const dragRef = useRef<{ sx: number; sy: number; tx: number; ty: number } | null>(null);

  const [zoom, setZoom] = useState(1);
  const [tx, setTx] = useState(0);
  const [ty, setTy] = useState(0);
  const [rot, setRot] = useState(0);
  const [infoOpen, setInfoOpen] = useState(true);
  const [slideshow, setSlideshow] = useState(false);
  const [tagDraft, setTagDraft] = useState('');
  const [dragging, setDragging] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const safeIndex = list.length > 0 ? ((index % list.length) + list.length) % list.length : 0;
  const item = list[safeIndex] ?? null;

  const stepIndex = useCallback(
    (delta: number) => {
      if (list.length <= 1) return;
      onChangeIndex(((safeIndex + delta) % list.length + list.length) % list.length);
    },
    [list.length, safeIndex, onChangeIndex],
  );

  const closeLightbox = useCallback(() => {
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => undefined);
      }
    } catch {
      // ignore
    }
    onClose();
  }, [onClose]);

  const runDeleteGuarded = useCallback(
    async (fn: (target: GalleryMediaItem) => void | Promise<void>, target: GalleryMediaItem) => {
      if (deletingRef.current) return;
      deletingRef.current = true;
      setDeleting(true);
      try {
        await fn(target);
      } finally {
        deletingRef.current = false;
        setDeleting(false);
      }
    },
    [],
  );

  // Reset transform & transient media states when changing active item or after in-place replace
  useEffect(() => {
    setZoom(1);
    setTx(0);
    setTy(0);
    setRot(0);
    setTagDraft('');
    setVideoPlaying(false);
    setMediaError(false);
  }, [item?.key, item?.cacheVersion, open]);

  // Stop slideshow when closed
  useEffect(() => {
    if (!open) {
      setSlideshow(false);
      for (const im of preloadMapRef.current.values()) {
        im.src = '';
      }
      preloadMapRef.current.clear();
    }
  }, [open]);

  // Auto-advance slideshow (skip timer while a video is actively playing; let onEnded advance)
  useEffect(() => {
    if (!open || !slideshow || list.length <= 1) return;
    if (item?.isVideo && videoPlaying) return;
    const timer = setInterval(() => {
      stepIndex(1);
    }, 3200);
    return () => clearInterval(timer);
  }, [open, slideshow, list.length, item?.isVideo, videoPlaying, stepIndex]);

  // Preload ±2 neighboring images for zero-lag switching
  useEffect(() => {
    if (!open || list.length === 0) return;
    const keep = new Set<string>();
    const map = preloadMapRef.current;
    for (let d = -2; d <= 2; d++) {
      const i = ((safeIndex + d) % list.length + list.length) % list.length;
      const target = list[i];
      if (!target || target.isVideo) continue;
      keep.add(target.url);
      if (!map.has(target.url)) {
        const img = new Image();
        img.decoding = 'async';
        img.src = target.url;
        if (typeof img.decode === 'function') {
          void img.decode().catch(() => undefined);
        }
        map.set(target.url, img);
      }
    }
    for (const [u, im] of Array.from(map.entries())) {
      if (!keep.has(u)) {
        im.src = '';
        map.delete(u);
      }
    }
  }, [open, list, safeIndex]);

  // Lazy-fetch file size and EXIF metadata when inspecting an image (abortable & refreshes after replace)
  useEffect(() => {
    if (!open || !item) return;
    const ctrl = new AbortController();
    const curCacheVer = item.cacheVersion ?? 0;
    const prevCacheVer = fetchedCacheVerRef.current.get(item.key) ?? 0;
    const cacheInvalidated = curCacheVer > prevCacheVer;
    if (cacheInvalidated) {
      fetchedCacheVerRef.current.set(item.key, curCacheVer);
    }

    if (cacheInvalidated || meta.fileSizes[item.key] == null) {
      void fetchItemFileSize(item, ctrl.signal).then((len) => {
        if (!ctrl.signal.aborted && len != null) {
          onRecordMeta(item.key, { fileSize: len });
        }
      });
    }
    if (
      item.source !== 'trash' &&
      !item.isVideo &&
      isJpegFile(item.name) &&
      (cacheInvalidated || !Object.prototype.hasOwnProperty.call(meta.exif, item.key))
    ) {
      void fetchItemExif(item, ctrl.signal).then((exif) => {
        if (!ctrl.signal.aborted) {
          onRecordMeta(item.key, { exif: exif ?? {} });
        }
      });
    }
    return () => {
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.key, item?.cacheVersion]);

  // Non-passive wheel zoom listener so preventDefault() stops parent scroll cleanly
  useEffect(() => {
    if (!open || !item) return;
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
      setZoom((z) => {
        const next = Math.min(12, Math.max(0.3, z * factor));
        if (next <= 1.02) {
          setTx(0);
          setTy(0);
          return 1;
        }
        return next;
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open, item?.key]);

  // Auto-center active thumbnail inside filmstrip
  useEffect(() => {
    if (!open || !filmRef.current) return;
    const active = filmRef.current.querySelector('[data-active-thumb="true"]') as HTMLElement | null;
    active?.scrollIntoView?.({ inline: 'center', block: 'nearest' });
  }, [open, safeIndex]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!open || !item || disableKeyboard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isActiveVisibleTab(rootRef.current)) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(target?.isContentEditable);
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (typing) {
          target?.blur?.();
          return;
        }
        closeLightbox();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepIndex(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepIndex(1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setSlideshow((v) => !v);
      } else if (e.key === 'i' || e.key === 'I') {
        setInfoOpen((v) => !v);
      } else if (e.key === 'r' || e.key === 'R') {
        setRot((v) => (v + 90) % 360);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(12, z * 1.25));
      } else if (e.key === '-' || e.key === '_') {
        setZoom((z) => {
          const next = Math.max(0.3, z / 1.25);
          if (next <= 1.02) {
            setTx(0);
            setTy(0);
            return 1;
          }
          return next;
        });
      } else if (e.key === '0') {
        setZoom(1);
        setTx(0);
        setTy(0);
        setRot(0);
      } else if (e.key === 'l' || e.key === 'L') {
        if (item.source !== 'trash') onToggleFav(item);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (item.source === 'album') {
          e.preventDefault();
          void runDeleteGuarded(onTrash, item);
        } else if (item.source === 'trash') {
          e.preventDefault();
          void runDeleteGuarded(onPermanentDelete, item);
        }
      } else if (e.key === 'f' || e.key === 'F') {
        try {
          if (document.fullscreenElement) void document.exitFullscreen();
          else void rootRef.current?.requestFullscreen?.();
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    open,
    item,
    disableKeyboard,
    closeLightbox,
    stepIndex,
    runDeleteGuarded,
    onToggleFav,
    onTrash,
    onPermanentDelete,
  ]);

  if (!open || !item) return null;

  const isFav = Boolean(meta.favorites[item.key]);
  const tags = meta.tags[item.key] ?? [];
  const size = meta.sizes[item.key];
  const fileSize = meta.fileSizes[item.key];
  const exif = meta.exif[item.key] ?? {};
  const description = meta.descriptions[item.key] ?? '';
  const ocrText = meta.ocr[item.key] ?? '';
  const extUpper = getFileExt(item.name).toUpperCase() || 'FILE';

  const exifRows: Array<{ label: string; value: string }> = [];
  if (exif.camera) exifRows.push({ label: '相机', value: exif.camera });
  if (exif.lens) exifRows.push({ label: '镜头', value: exif.lens });
  if (exif.taken) exifRows.push({ label: '拍摄时间', value: formatGalleryDate(exif.taken, true) });
  if (exif.aperture || exif.shutter || exif.iso) {
    exifRows.push({
      label: '曝光参数',
      value: [exif.aperture, exif.shutter, exif.iso ? `ISO ${exif.iso}` : '']
        .filter(Boolean)
        .join(' · '),
    });
  }
  if (exif.focal) exifRows.push({ label: '焦距', value: exif.focal });
  if (exif.gps) {
    exifRows.push({
      label: '位置',
      value: `${exif.gps.lat.toFixed(5)}, ${exif.gps.lng.toFixed(5)}`,
    });
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (zoom <= 1 || e.button !== 0) return;
    dragRef.current = { sx: e.clientX, sy: e.clientY, tx, ty };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    setTx(d.tx + (e.clientX - d.sx));
    setTy(d.ty + (e.clientY - d.sy));
  };

  const endDrag = () => {
    dragRef.current = null;
    setDragging(false);
  };

  const handleDoubleClick = () => {
    if (zoom > 1) {
      setZoom(1);
      setTx(0);
      setTy(0);
    } else {
      setZoom(2.4);
      setTx(0);
      setTy(0);
    }
  };

  const toggleFullscreen = () => {
    try {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void rootRef.current?.requestFullscreen?.();
    } catch {
      // ignore
    }
  };

  const submitTag = () => {
    if (!tagDraft.trim()) return;
    onAddTag(item, tagDraft);
    setTagDraft('');
  };

  const node = (
    <div ref={rootRef} className="sph-lightbox" role="dialog" aria-modal="true" aria-label="图片灯箱预览">
      {/* Main stage */}
      <div className="flex-1 min-w-0 flex flex-col relative">
        <div className="sph-lightbox-top">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              className="sph-lightbox-btn"
              title="关闭 (Esc)"
              aria-label="关闭灯箱"
              onClick={closeLightbox}
            >
              <X size={18} />
            </button>
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="text-[13.5px] font-semibold truncate">{item.name}</span>
              <span className="sph-well px-2.5 py-0.5 rounded-full text-[11px] sph-num-font shrink-0" style={{ color: 'var(--sph-muted)' }}>
                {safeIndex + 1} / {list.length}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              className={`sph-lightbox-btn ${slideshow ? 'is-active' : ''}`}
              title={slideshow ? '暂停幻灯片 (空格)' : '幻灯片放映 (空格)'}
              onClick={() => setSlideshow((v) => !v)}
            >
              {slideshow ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <button
              type="button"
              className="sph-lightbox-btn"
              title="缩小 (-)"
              onClick={() =>
                setZoom((z) => {
                  const next = Math.max(0.3, z / 1.25);
                  if (next <= 1.02) {
                    setTx(0);
                    setTy(0);
                    return 1;
                  }
                  return next;
                })
              }
            >
              <ZoomOut size={16} />
            </button>
            <button
              type="button"
              className="sph-lightbox-btn"
              title="放大 (+)"
              onClick={() => setZoom((z) => Math.min(12, z * 1.25))}
            >
              <ZoomIn size={16} />
            </button>
            <button
              type="button"
              className="sph-lightbox-btn"
              title="旋转 (R)"
              onClick={() => setRot((r) => (r + 90) % 360)}
            >
              <RotateCw size={16} />
            </button>
            {item.source !== 'trash' && (
              <button
                type="button"
                className={`sph-lightbox-btn ${isFav ? 'is-active' : ''}`}
                title={isFav ? '取消收藏 (L)' : '收藏 (L)'}
                onClick={() => onToggleFav(item)}
              >
                <Heart size={16} fill={isFav ? 'currentColor' : 'none'} />
              </button>
            )}
            <button
              type="button"
              className="sph-lightbox-btn"
              title="全屏 (F)"
              onClick={toggleFullscreen}
            >
              <Maximize2 size={15} />
            </button>
            <button
              type="button"
              className={`sph-lightbox-btn ${infoOpen ? 'is-active' : ''}`}
              title="信息栏 (I)"
              onClick={() => setInfoOpen((v) => !v)}
            >
              <Info size={16} />
            </button>
            {item.source === 'album' && (
              <button
                type="button"
                className="sph-lightbox-btn"
                title="移入回收站 (Delete)"
                disabled={deleting}
                onClick={() => void runDeleteGuarded(onTrash, item)}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Interactive media canvas */}
        <div
          ref={canvasRef}
          className={`sph-lightbox-canvas ${zoom > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={handleDoubleClick}
        >
          {mediaError ? (
            <div className="sph-well rounded-2xl px-8 py-10 flex flex-col items-center gap-2.5 text-center max-w-sm">
              <ImageOff size={32} style={{ color: 'var(--sph-subtle)' }} />
              <div className="text-sm font-semibold">无法预览此文件</div>
              <div className="text-xs leading-relaxed" style={{ color: 'var(--sph-muted)' }}>
                文件可能已移动、删除，或当前浏览器不支持直接解码 {extUpper} 格式。
              </div>
            </div>
          ) : item.isVideo ? (
            <video
              key={`${item.key}:${item.cacheVersion ?? 0}`}
              src={item.url}
              controls
              playsInline
              preload="metadata"
              className="sph-lightbox-media rounded-xl bg-black"
              onPlay={() => setVideoPlaying(true)}
              onPause={() => setVideoPlaying(false)}
              onError={() => setMediaError(true)}
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth > 0 && v.videoHeight > 0 && !size) {
                  onRecordMeta(item.key, { size: [v.videoWidth, v.videoHeight] });
                }
              }}
              onEnded={() => {
                setVideoPlaying(false);
                if (slideshow && list.length > 1) stepIndex(1);
              }}
            />
          ) : (
            <img
              key={`${item.key}:${item.cacheVersion ?? 0}`}
              src={item.url}
              alt={item.name}
              draggable={false}
              className="sph-lightbox-media"
              style={{
                transform: `translate(${tx}px, ${ty}px) scale(${zoom}) rotate(${rot}deg)`,
                transition: dragging ? 'none' : 'transform 0.16s ease-out',
              }}
              onError={() => setMediaError(true)}
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth > 0 && im.naturalHeight > 0) {
                  if (!size || size[0] !== im.naturalWidth || size[1] !== im.naturalHeight) {
                    onRecordMeta(item.key, { size: [im.naturalWidth, im.naturalHeight] });
                  }
                }
              }}
            />
          )}

          {list.length > 1 && (
            <>
              <button
                type="button"
                className="sph-lightbox-nav left-4"
                aria-label="上一张"
                title="上一张 (←)"
                onClick={(e) => {
                  e.stopPropagation();
                  stepIndex(-1);
                }}
              >
                <ChevronLeft size={20} />
              </button>
              <button
                type="button"
                className="sph-lightbox-nav right-4"
                aria-label="下一张"
                title="下一张 (→)"
                onClick={(e) => {
                  e.stopPropagation();
                  stepIndex(1);
                }}
              >
                <ChevronRight size={20} />
              </button>
            </>
          )}
        </div>

        {/* Dedicated non-overlapping caption bar above filmstrip */}
        <div className="sph-lightbox-caption">
          <span className="text-[13px] font-semibold truncate max-w-full">{getBaseName(item.name)}</span>
          <span className="text-[11.5px] truncate max-w-full" style={{ color: 'var(--sph-muted)' }}>
            {item.source === 'note' ? `笔记图片 · ${item.album}` : item.album}
            {item.isVideo ? ' · 视频' : ''}
            {item.updated ? ` · ${formatGalleryDate(item.updated, true)}` : ''}
          </span>
        </div>

        {/* Bottom Filmstrip (windowed around active item for large galleries) */}
        {list.length > 1 && (() => {
          const filmStart = list.length > 80 ? Math.max(0, safeIndex - 40) : 0;
          const filmEnd = list.length > 80 ? Math.min(list.length, safeIndex + 41) : list.length;
          return (
            <div ref={filmRef} className="sph-lightbox-film">
              {list.slice(filmStart, filmEnd).map((f, offset) => {
                const i = filmStart + offset;
                const active = i === safeIndex;
                return (
                  <button
                    key={f.key}
                    type="button"
                    data-active-thumb={active ? 'true' : undefined}
                    title={f.name}
                    onClick={() => onChangeIndex(i)}
                    className={`sph-lightbox-thumb ${active ? 'is-active' : ''}`}
                  >
                    {f.isVideo ? (
                      <span className="w-full h-full flex items-center justify-center">
                        <Play size={16} />
                      </span>
                    ) : (
                      <img src={f.url} alt="" loading="lazy" decoding="async" />
                    )}
                  </button>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Right frosted info drawer */}
      {infoOpen && (
        <aside className="sph-lightbox-info" aria-label="图片详细信息">
          <div className="flex items-start justify-between gap-2.5">
            <h4 className="text-[15px] font-bold leading-snug break-all">
              {getBaseName(item.name)}
            </h4>
            <span
              className="text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-md shrink-0"
              style={{ background: 'var(--sph-anchor)', color: 'var(--sph-anchor-fg)' }}
            >
              {extUpper}
            </span>
          </div>

          {item.source === 'note' && (
            <section className="sph-well rounded-2xl p-3 flex flex-col gap-2.5">
              <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                来源笔记（{item.noteRefs?.length ?? 0} 篇）
              </div>
              {item.noteRefs && item.noteRefs.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {item.noteRefs.map((ref) => (
                    <button
                      key={ref.docId}
                      type="button"
                      className="sph-gallery-ref-btn"
                      onClick={() => {
                        onOpenDoc(ref.docId);
                        closeLightbox();
                      }}
                    >
                      <div className="min-w-0 flex-1 text-left">
                        <div className="text-xs font-medium truncate">{ref.docTitle}</div>
                        <div className="text-[10.5px] truncate" style={{ color: 'var(--sph-subtle)' }}>
                          {ref.notebookName}
                          {ref.hpath ? ` · ${ref.hpath}` : ''}
                        </div>
                      </div>
                      <ExternalLink size={12} className="shrink-0 opacity-70" />
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-xs" style={{ color: 'var(--sph-muted)' }}>
                  暂未找到引用文档
                </div>
              )}
              <button
                type="button"
                className="sph-btn sph-btn-primary w-full justify-center text-xs !py-2"
                onClick={() => onCollectNoteAsset(item)}
              >
                <FolderPlus size={14} />
                <span>收录到我的相册</span>
              </button>
              <p className="text-[11px] leading-relaxed m-0" style={{ color: 'var(--sph-subtle)' }}>
                笔记图片为只读索引，收藏与标签不改原文件；收录到相册后可裁剪或重命名。
              </p>
            </section>
          )}

          <section className="sph-well rounded-2xl p-3 flex flex-col gap-2">
            <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
              文件信息
            </div>
            <dl className="grid grid-cols-[64px_1fr] gap-y-1.5 gap-x-2 text-xs m-0">
              <dt style={{ color: 'var(--sph-subtle)' }}>
                {item.source === 'note' ? '所属笔记本' : '相册'}
              </dt>
              <dd className="m-0 break-all">
                {item.album}
                {item.source === 'trash' ? '（回收站）' : ''}
              </dd>
              <dt style={{ color: 'var(--sph-subtle)' }}>类型</dt>
              <dd className="m-0">{item.isVideo ? '视频' : '图片'}</dd>
              <dt style={{ color: 'var(--sph-subtle)' }}>尺寸</dt>
              <dd className="m-0 sph-num-font">
                {size ? `${size[0]} × ${size[1]}` : mediaError ? '—' : '读取中…'}
              </dd>
              <dt style={{ color: 'var(--sph-subtle)' }}>大小</dt>
              <dd className="m-0 sph-num-font">{formatFileSize(fileSize)}</dd>
              <dt style={{ color: 'var(--sph-subtle)' }}>修改时间</dt>
              <dd className="m-0 sph-num-font">{formatGalleryDate(item.updated, true)}</dd>
              <dt style={{ color: 'var(--sph-subtle)' }}>路径</dt>
              <dd className="m-0 text-[11px] truncate" title={item.diskPath} style={{ color: 'var(--sph-muted)' }}>
                {item.diskPath}
              </dd>
            </dl>
          </section>

          <section className="sph-well rounded-2xl p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
              <span>拍摄信息</span>
              <span className="font-normal tracking-normal">EXIF</span>
            </div>
            {exifRows.length > 0 ? (
              <dl className="grid grid-cols-[64px_1fr] gap-y-1.5 gap-x-2 text-xs m-0">
                {exifRows.map((row) => (
                  <React.Fragment key={row.label}>
                    <dt style={{ color: 'var(--sph-subtle)' }}>{row.label}</dt>
                    <dd className="m-0 break-all">{row.value}</dd>
                  </React.Fragment>
                ))}
              </dl>
            ) : (
              <div className="text-[11.5px]" style={{ color: 'var(--sph-muted)' }}>
                {isJpegFile(item.name) ? '暂无 EXIF 拍摄参数' : '该格式不含 EXIF 信息'}
              </div>
            )}
          </section>

          {item.source === 'trash' && (
            <section className="sph-well rounded-2xl p-3 flex flex-col gap-2.5">
              <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                回收站操作
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className="sph-btn text-xs !py-2 justify-center"
                  onClick={() => onRestore(item)}
                >
                  <Undo2 size={13} />
                  <span>还原</span>
                </button>
                <button
                  type="button"
                  className="sph-btn text-xs !py-2 justify-center"
                  disabled={deleting}
                  style={{ color: 'var(--sph-danger)' }}
                  onClick={() => void runDeleteGuarded(onPermanentDelete, item)}
                >
                  <Trash2 size={13} />
                  <span>彻底删除</span>
                </button>
              </div>
            </section>
          )}

          {item.source !== 'trash' && (
            <>
              <section className="sph-well rounded-2xl p-3 flex flex-col gap-2">
                <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                  <span>标签</span>
                  <span className="font-normal tracking-normal">回车添加</span>
                </div>
                <div className="flex flex-wrap gap-1.5 items-center">
                  {tags.map((t) => (
                    <span
                      key={t}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11.5px]"
                      style={{ background: 'var(--sph-anchor)', color: 'var(--sph-anchor-fg)' }}
                    >
                      #{t}
                      <button
                        type="button"
                        aria-label={`移除标签 ${t}`}
                        onClick={() => onRemoveTag(item, t)}
                        className="opacity-75 hover:opacity-100"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <input
                    type="text"
                    className="sph-input !py-1 !px-2.5 text-xs flex-1 min-w-[92px] !rounded-full"
                    placeholder="+ 标签"
                    value={tagDraft}
                    maxLength={24}
                    onChange={(e) => setTagDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        submitTag();
                      }
                    }}
                  />
                </div>
              </section>

              {!item.isVideo && (
                <>
                  <section className="sph-well rounded-2xl p-3 flex flex-col gap-2">
                    <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                      描述（可搜索）
                    </div>
                    <div className="text-xs leading-relaxed" style={{ color: description ? 'var(--sph-text)' : 'var(--sph-muted)' }}>
                      {description || '还没有描述'}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className="sph-pill-btn px-2.5 py-1 text-[11.5px]" onClick={() => onEditDescription(item)}>
                        <Edit3 size={12} />
                        <span>编辑描述</span>
                      </button>
                      <button type="button" className="sph-pill-btn px-2.5 py-1 text-[11.5px]" onClick={() => onAiAnalyze(item)}>
                        <Sparkles size={12} />
                        <span>AI 识图</span>
                      </button>
                    </div>
                  </section>

                  <section className="sph-well rounded-2xl p-3 flex flex-col gap-2">
                    <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                      图片文字（OCR 可搜索）
                    </div>
                    <div className="text-xs leading-relaxed whitespace-pre-wrap max-h-28 overflow-y-auto" style={{ color: ocrText ? 'var(--sph-text)' : 'var(--sph-muted)' }}>
                      {ocrText || '还没有识别文字'}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className="sph-pill-btn px-2.5 py-1 text-[11.5px]" onClick={() => onRunOcr(item)}>
                        <Sparkles size={12} />
                        <span>识别文字</span>
                      </button>
                      <button type="button" className="sph-pill-btn px-2.5 py-1 text-[11.5px]" onClick={() => onEditOcr(item)}>
                        <Edit3 size={12} />
                        <span>手动编辑</span>
                      </button>
                    </div>
                  </section>
                </>
              )}

              {item.source === 'album' && (
                <section className="sph-well rounded-2xl p-3 flex flex-col gap-2">
                  <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                    移动到相册
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {albums.map((al) => {
                      const isCurrent = al.name === item.album;
                      return (
                        <button
                          key={al.name}
                          type="button"
                          disabled={isCurrent}
                          onClick={() => onMoveToAlbum(item, al.name)}
                          className={`sph-pill-btn px-2.5 py-1 text-[11.5px] ${isCurrent ? 'is-active' : ''}`}
                        >
                          {isCurrent && <Check size={11} strokeWidth={3} />}
                          <span className="truncate max-w-[140px]">{al.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}

          {item.source !== 'trash' && (
            <section className="sph-well rounded-2xl p-3 flex flex-col gap-2">
              <div className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                快捷操作
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" className="sph-btn !py-2 !px-2.5 text-xs justify-start" onClick={() => onInsertToNote(item)}>
                  <FilePlus2 size={13} />
                  <span>插入笔记</span>
                </button>
                <button type="button" className="sph-btn !py-2 !px-2.5 text-xs justify-start" onClick={() => onCopyMarkdown(item)}>
                  <Copy size={13} />
                  <span>复制 MD</span>
                </button>
                <button type="button" className="sph-btn !py-2 !px-2.5 text-xs justify-start" onClick={() => onCopyLink(item)}>
                  <Link2 size={13} />
                  <span>复制链接</span>
                </button>
                <button
                  type="button"
                  className="sph-btn !py-2 !px-2.5 text-xs justify-start"
                  onClick={() => {
                    const targetUrl = /^https?:\/\//i.test(item.url)
                      ? item.url
                      : new URL(item.url, window.location.origin).href;
                    window.open(targetUrl, '_blank', 'noopener,noreferrer');
                  }}
                >
                  <ExternalLink size={13} />
                  <span>原图打开</span>
                </button>
                {item.source === 'album' && !item.isVideo && (
                  <button type="button" className="sph-btn !py-2 !px-2.5 text-xs justify-start" onClick={() => onOpenEditor(item)}>
                    <Crop size={13} />
                    <span>裁剪编辑</span>
                  </button>
                )}
                {item.source === 'album' && (
                  <>
                    <button type="button" className="sph-btn !py-2 !px-2.5 text-xs justify-start" onClick={() => onRename(item)}>
                      <Edit3 size={13} />
                      <span>重命名</span>
                    </button>
                    <button
                      type="button"
                      className="sph-btn !py-2 !px-2.5 text-xs justify-start col-span-2"
                      disabled={deleting}
                      style={{ color: 'var(--sph-danger)' }}
                      onClick={() => void runDeleteGuarded(onTrash, item)}
                    >
                      <Trash2 size={13} />
                      <span>移入回收站</span>
                    </button>
                  </>
                )}
              </div>
            </section>
          )}

          <div className="text-[11px] text-center leading-relaxed" style={{ color: 'var(--sph-subtle)' }}>
            ← → 切换 · 滚轮缩放 · 双击放大 · 空格幻灯片 · R 旋转 · I 信息栏
          </div>
        </aside>
      )}
    </div>
  );

  return portalContainer ? createPortal(node, portalContainer) : node;
};
