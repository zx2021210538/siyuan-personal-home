import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crop, RotateCcw, RotateCw, X } from 'lucide-react';
import { getBaseName, pickUniqueFileName } from '../../domain/galleryLogic';
import { GALLERY_ROOT, type GalleryMediaItem } from '../../domain/galleryTypes';
import type { SiYuanClient } from '../../services/siyuanApi';
import { isActiveVisibleTab } from './galleryDomUtils';

export interface GalleryImageEditorModalProps {
  open: boolean;
  item: GalleryMediaItem | null;
  api: SiYuanClient;
  portalContainer: HTMLElement | null;
  onClose: () => void;
  onSaved: (mode: 'copy' | 'replace', item: GalleryMediaItem, newName?: string) => Promise<void>;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type WatermarkPos = 'br' | 'bl' | 'tr' | 'center';
type OutputMime = 'image/jpeg' | 'image/png' | 'image/webp';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: OutputMime, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, mime === 'image/png' ? undefined : quality);
    } catch {
      resolve(null);
    }
  });
}

function drawWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  text: string,
  pos: WatermarkPos,
) {
  const wm = text.trim();
  if (!wm) return;
  const fs = Math.max(12, Math.round(Math.min(width, height) * 0.045));
  ctx.save();
  ctx.font = `600 ${fs}px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
  ctx.textBaseline = 'middle';
  const tw = ctx.measureText(wm).width;
  const pad = Math.round(fs * 0.7);
  let tx = width - tw - pad;
  let ty = height - pad - fs * 0.5;
  if (pos === 'bl') {
    tx = pad;
  } else if (pos === 'tr') {
    tx = width - tw - pad;
    ty = pad + fs * 0.5;
  } else if (pos === 'center') {
    tx = (width - tw) / 2;
    ty = height / 2;
  }
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = Math.max(4, fs * 0.35);
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.fillText(wm, tx, ty);
  ctx.restore();
}

export const GalleryImageEditorModal: React.FC<GalleryImageEditorModalProps> = ({
  open,
  item,
  api,
  portalContainer,
  onClose,
  onSaved,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);
  const dragRef = useRef<{
    mode: 'move' | 'resize';
    sx: number;
    sy: number;
    startCrop: CropRect;
  } | null>(null);
  const replaceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rot, setRot] = useState(0);
  const [baseSize, setBaseSize] = useState({ w: 1, h: 1 });
  const [scale, setScale] = useState(1);
  const [crop, setCrop] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [ratio, setRatio] = useState('');
  const [quality, setQuality] = useState(90);
  const [mime, setMime] = useState<OutputMime>('image/jpeg');
  const [watermark, setWatermark] = useState('');
  const [watermarkPos, setWatermarkPos] = useState<WatermarkPos>('br');
  const [savingMode, setSavingMode] = useState<'copy' | 'replace' | null>(null);
  const [replaceArmed, setReplaceArmed] = useState(false);

  const canReplace = Boolean(item && /\.(jpe?g|png|webp)$/i.test(item.name));
  const origMime: OutputMime =
    item && /\.png$/i.test(item.name)
      ? 'image/png'
      : item && /\.webp$/i.test(item.name)
        ? 'image/webp'
        : 'image/jpeg';

  useEffect(() => {
    return () => {
      if (replaceTimerRef.current) clearTimeout(replaceTimerRef.current);
      if (objectUrlRef.current) {
        URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!open || !item) return;
    const ctrl = new AbortController();
    imgRef.current = null;
    setBaseSize({ w: 0, h: 0 });
    setLoading(true);
    setErrorMsg(null);
    setRot(0);
    setRatio('');
    setQuality(90);
    setMime(origMime);
    setWatermark('');
    setWatermarkPos('br');
    setReplaceArmed(false);
    setSavingMode(null);

    (async () => {
      try {
        const res = await fetch(item.url, { signal: ctrl.signal });
        if (!res.ok) throw new Error('读取图片失败');
        const blob = await res.blob();
        if (ctrl.signal.aborted) return;
        const url = URL.createObjectURL(blob);
        if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
        objectUrlRef.current = url;
        const img = await loadImage(url);
        if (ctrl.signal.aborted) return;
        imgRef.current = img;
        setBaseSize({ w: img.naturalWidth, h: img.naturalHeight });
        setCrop({ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight });
      } catch (err) {
        if (!ctrl.signal.aborted) {
          setErrorMsg(err instanceof Error ? err.message : '加载图片失败');
        }
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();

    return () => {
      ctrl.abort();
    };
  }, [open, item, origMime]);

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

  // Rebuild rotated full-res base buffer ONLY when image or rotation changes (not on every crop drag frame)
  useEffect(() => {
    if (!open || loading || !imgRef.current) return;
    const img = imgRef.current;
    if (!baseCanvasRef.current) {
      baseCanvasRef.current = document.createElement('canvas');
    }
    const base = baseCanvasRef.current;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const swap = rot % 180 !== 0;
    const bw = swap ? ih : iw;
    const bh = swap ? iw : ih;
    base.width = bw;
    base.height = bh;
    const bctx = base.getContext('2d');
    if (bctx) {
      bctx.clearRect(0, 0, bw, bh);
      bctx.save();
      bctx.translate(bw / 2, bh / 2);
      bctx.rotate((rot * Math.PI) / 180);
      bctx.drawImage(img, -iw / 2, -ih / 2);
      bctx.restore();
    }
  }, [open, loading, rot, baseSize]);

  const drawPreview = useCallback(() => {
    const base = baseCanvasRef.current;
    const view = canvasRef.current;
    if (!base || !view || base.width === 0 || base.height === 0) return;

    const bw = base.width;
    const bh = base.height;
    const stageW = stageBoxRef.current?.clientWidth || 700;
    const maxW = Math.max(220, Math.min(680, stageW - 32));
    const fitScale = Math.min(maxW / bw, 360 / bh, 1.5);
    const vw = Math.max(1, Math.round(bw * fitScale));
    const vh = Math.max(1, Math.round(bh * fitScale));
    view.width = vw;
    view.height = vh;
    setScale(fitScale);

    const vctx = view.getContext('2d');
    if (vctx) {
      vctx.clearRect(0, 0, vw, vh);
      vctx.drawImage(base, 0, 0, vw, vh);
      // Preview watermark inside active crop area for WYSIWYG feel.
      if (watermark.trim()) {
        vctx.save();
        vctx.translate(crop.x * fitScale, crop.y * fitScale);
        drawWatermark(
          vctx,
          Math.max(1, crop.w * fitScale),
          Math.max(1, crop.h * fitScale),
          watermark,
          watermarkPos,
        );
        vctx.restore();
      }
    }
  }, [rot, baseSize, crop, watermark, watermarkPos]);

  useEffect(() => {
    if (!open || loading || !imgRef.current) return;
    drawPreview();
  }, [open, loading, drawPreview]);

  if (!open || !item) return null;

  const clampCrop = (c: CropRect, bw = baseSize.w, bh = baseSize.h): CropRect => {
    const minW = Math.min(20, Math.max(1, bw));
    const minH = Math.min(20, Math.max(1, bh));
    const w = Math.max(minW, Math.min(c.w, bw));
    const h = Math.max(minH, Math.min(c.h, bh));
    const x = Math.max(0, Math.min(c.x, bw - w));
    const y = Math.max(0, Math.min(c.y, bh - h));
    return { x, y, w, h };
  };

  const handleRotate = (delta: number) => {
    const img = imgRef.current;
    if (!img) return;
    const nextRot = (rot + delta + 360) % 360;
    const swap = nextRot % 180 !== 0;
    const bw = swap ? img.naturalHeight : img.naturalWidth;
    const bh = swap ? img.naturalWidth : img.naturalHeight;
    setRot(nextRot);
    setBaseSize({ w: bw, h: bh });
    setCrop({ x: 0, y: 0, w: bw, h: bh });
    setRatio('');
  };

  const handleChangeRatio = (val: string) => {
    setRatio(val);
    const r = Number(val);
    if (!r || !Number.isFinite(r)) return;
    let w = baseSize.w;
    let h = Math.round(w / r);
    if (h > baseSize.h) {
      h = baseSize.h;
      w = Math.round(h * r);
    }
    setCrop({
      x: Math.round((baseSize.w - w) / 2),
      y: Math.round((baseSize.h - h) / 2),
      w,
      h,
    });
  };

  const handleResetCrop = () => {
    setCrop({ x: 0, y: 0, w: baseSize.w, h: baseSize.h });
    setRatio('');
  };

  const handleCropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const target = e.target as HTMLElement;
    const isResize = target.dataset.handle === 'se';
    dragRef.current = {
      mode: isResize ? 'resize' : 'move',
      sx: e.clientX,
      sy: e.clientY,
      startCrop: { ...crop },
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore in synthetic test DOM
    }
  };

  const handleCropPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.sx) / Math.max(scale, 0.01);
    const dy = (e.clientY - d.sy) / Math.max(scale, 0.01);
    if (d.mode === 'move') {
      setCrop(clampCrop({ ...d.startCrop, x: d.startCrop.x + dx, y: d.startCrop.y + dy }));
    } else {
      const minW = Math.min(20, Math.max(1, baseSize.w));
      const minH = Math.min(20, Math.max(1, baseSize.h));
      let nextW = Math.max(minW, d.startCrop.w + dx);
      let nextH = Math.max(minH, d.startCrop.h + dy);
      const r = Number(ratio);
      if (r && Number.isFinite(r)) {
        const maxW = Math.min(baseSize.w - d.startCrop.x, (baseSize.h - d.startCrop.y) * r);
        const minWLocked = Math.max(minW, minH * r);
        const clampedMin = Math.min(minWLocked, maxW);
        nextW = Math.max(clampedMin, Math.min(nextW, maxW));
        nextH = Math.max(1, nextW / r);
        setCrop({ x: d.startCrop.x, y: d.startCrop.y, w: nextW, h: nextH });
      } else {
        setCrop(clampCrop({ ...d.startCrop, w: nextW, h: nextH }));
      }
    }
  };

  const handleCropPointerUp = () => {
    dragRef.current = null;
  };

  const handleSave = async (mode: 'copy' | 'replace') => {
    const base = baseCanvasRef.current;
    if (!base || !api.putFile || !api.readDir) return;

    if (mode === 'replace') {
      if (!canReplace) {
        setErrorMsg('该格式不支持替换原图，请保存为副本');
        return;
      }
      if (!replaceArmed) {
        setReplaceArmed(true);
        if (replaceTimerRef.current) clearTimeout(replaceTimerRef.current);
        replaceTimerRef.current = setTimeout(() => setReplaceArmed(false), 3500);
        return;
      }
      if (replaceTimerRef.current) clearTimeout(replaceTimerRef.current);
      setReplaceArmed(false);
    }

    setSavingMode(mode);
    setErrorMsg(null);
    try {
      const targetMime: OutputMime = mode === 'replace' ? origMime : mime;
      const extOut =
        targetMime === 'image/png' ? 'png' : targetMime === 'image/webp' ? 'webp' : 'jpg';
      const sx = Math.max(0, Math.round(crop.x));
      const sy = Math.max(0, Math.round(crop.y));
      const sw = Math.max(1, Math.min(baseSize.w - sx, Math.round(crop.w)));
      const sh = Math.max(1, Math.min(baseSize.h - sy, Math.round(crop.h)));

      const out = document.createElement('canvas');
      out.width = sw;
      out.height = sh;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('浏览器画布初始化失败');
      if (targetMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, sw, sh);
      }
      ctx.drawImage(base, sx, sy, sw, sh, 0, 0, sw, sh);
      drawWatermark(ctx, sw, sh, watermark, watermarkPos);

      const blob = await canvasToBlob(out, targetMime, Math.max(0.5, Math.min(1, quality / 100)));
      if (!blob) throw new Error('导出图片失败');

      if (mode === 'replace') {
        const up = await api.putFile(item.diskPath, blob, item.name);
        if (!up.ok) throw new Error(up.msg || '覆盖原图失败');
        await onSaved('replace', item);
      } else {
        const dirPath = `${GALLERY_ROOT}/${item.album}`;
        const entries = (await api.readDir(dirPath)) ?? [];
        const existingLower = new Set(entries.map((it) => it.name.toLowerCase()));
        const newName = pickUniqueFileName(existingLower, `${getBaseName(item.name)}-编辑.${extOut}`);
        const up = await api.putFile(`${dirPath}/${newName}`, blob, newName);
        if (!up.ok) throw new Error(up.msg || '保存副本失败');
        await onSaved('copy', item, newName);
      }
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingMode(null);
    }
  };

  const viewW = Math.max(1, Math.round(baseSize.w * scale));
  const viewH = Math.max(1, Math.round(baseSize.h * scale));

  const node = (
    <div
      className="sph-backdrop absolute inset-0 z-[1350] flex items-center justify-center p-4"
      onClick={onClose}
      style={{ overscrollBehavior: 'contain' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="sph-modal w-full max-w-3xl max-h-[calc(100%-2rem)] overflow-y-auto p-6 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
        style={{ overscrollBehavior: 'contain' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="sph-icon-pill w-9 h-9 flex items-center justify-center rounded-xl shrink-0">
              <Crop size={16} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-semibold">图片裁剪与编辑</h3>
              <p className="text-xs truncate" style={{ color: 'var(--sph-muted)' }}>
                {item.name} · {Math.round(crop.w)} × {Math.round(crop.h)} px
              </p>
            </div>
          </div>
          <button type="button" className="sph-btn-ghost !p-1.5" aria-label="关闭编辑器" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <div ref={stageBoxRef} className="sph-well rounded-2xl p-4 flex items-center justify-center min-h-[260px] overflow-auto">
          {loading ? (
            <div className="text-xs" style={{ color: 'var(--sph-muted)' }}>
              正在载入原图…
            </div>
          ) : errorMsg && !imgRef.current ? (
            <div className="text-xs" style={{ color: 'var(--sph-danger)' }}>
              {errorMsg}
            </div>
          ) : (
            <div
              className="relative select-none"
              style={{ width: `${viewW}px`, height: `${viewH}px` }}
            >
              <canvas ref={canvasRef} className="block w-full h-full rounded-lg" />
              <div
                className="sph-editor-crop"
                style={{
                  left: `${crop.x * scale}px`,
                  top: `${crop.y * scale}px`,
                  width: `${crop.w * scale}px`,
                  height: `${crop.h * scale}px`,
                }}
                onPointerDown={handleCropPointerDown}
                onPointerMove={handleCropPointerMove}
                onPointerUp={handleCropPointerUp}
                onPointerCancel={handleCropPointerUp}
              >
                <span className="sph-editor-handle-se" data-handle="se" aria-label="调整裁剪区域" />
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="sph-btn !py-1.5 !px-3 text-xs" onClick={() => handleRotate(-90)}>
            <RotateCcw size={13} />
            <span>左转 90°</span>
          </button>
          <button type="button" className="sph-btn !py-1.5 !px-3 text-xs" onClick={() => handleRotate(90)}>
            <RotateCw size={13} />
            <span>右转 90°</span>
          </button>
          <select
            className="sph-select !py-1.5 text-xs"
            value={ratio}
            onChange={(e) => handleChangeRatio(e.target.value)}
            aria-label="裁剪比例"
          >
            <option value="">自由裁剪</option>
            <option value="1">1 : 1</option>
            <option value="0.75">3 : 4</option>
            <option value="1.333333">4 : 3</option>
            <option value="1.777778">16 : 9</option>
          </select>
          <button type="button" className="sph-btn-ghost text-xs" onClick={handleResetCrop}>
            重置裁剪
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <label className="flex flex-col gap-1">
            <span style={{ color: 'var(--sph-muted)' }}>
              压缩质量{' '}
              <strong className="sph-num-font">
                {mime === 'image/png' ? '无损' : quality}
              </strong>
            </span>
            <input
              type="range"
              min={50}
              max={100}
              disabled={mime === 'image/png'}
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
              className="w-full accent-[var(--sph-anchor)] disabled:opacity-40"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span style={{ color: 'var(--sph-muted)' }}>输出格式（仅副本）</span>
            <select
              className="sph-select w-full !py-1.5 text-xs"
              value={mime}
              onChange={(e) => setMime(e.target.value as OutputMime)}
            >
              <option value="image/jpeg">JPG</option>
              <option value="image/png">PNG</option>
              <option value="image/webp">WEBP</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span style={{ color: 'var(--sph-muted)' }}>水印文字</span>
            <input
              type="text"
              className="sph-input w-full !py-1.5 text-xs"
              value={watermark}
              maxLength={40}
              placeholder="留空不加"
              onChange={(e) => setWatermark(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span style={{ color: 'var(--sph-muted)' }}>水印位置</span>
            <select
              className="sph-select w-full !py-1.5 text-xs"
              value={watermarkPos}
              onChange={(e) => setWatermarkPos(e.target.value as WatermarkPos)}
            >
              <option value="br">右下角</option>
              <option value="bl">左下角</option>
              <option value="tr">右上角</option>
              <option value="center">居中</option>
            </select>
          </label>
        </div>

        <div className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
          拖动裁剪框可移动位置，拖动右下角圆点可缩放范围；点击保存后才会写入磁盘。
        </div>

        {errorMsg && imgRef.current && (
          <div className="text-xs font-medium" style={{ color: 'var(--sph-danger)' }}>
            {errorMsg}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button type="button" className="sph-btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="sph-btn"
            disabled={!canReplace || savingMode !== null}
            title={canReplace ? '覆盖当前文件（需二次确认）' : '仅 JPG/PNG/WEBP 支持替换原图'}
            onClick={() => void handleSave('replace')}
            style={replaceArmed ? { borderColor: 'var(--sph-danger)', color: 'var(--sph-danger)' } : undefined}
          >
            {savingMode === 'replace'
              ? '替换中…'
              : replaceArmed
                ? '再点一次确认替换'
                : '替换原图'}
          </button>
          <button
            type="button"
            className="sph-btn sph-btn-primary"
            disabled={savingMode !== null}
            onClick={() => void handleSave('copy')}
          >
            {savingMode === 'copy' ? '保存中…' : '保存副本'}
          </button>
        </div>
      </div>
    </div>
  );

  return portalContainer ? createPortal(node, portalContainer) : node;
};
