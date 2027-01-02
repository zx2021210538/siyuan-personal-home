import {
  DEFAULT_GALLERY_AI,
  DEFAULT_GALLERY_UI,
  GALLERY_ROOT,
  GALLERY_SIZE_LEVELS,
  GALLERY_TRASH_DIR,
  GALLERY_URL_ROOT,
  type GalleryAiVisionResult,
  type GalleryExifInfo,
  type GalleryFilterState,
  type GalleryMediaItem,
  type GalleryMetaStore,
  type GalleryQueryOptions,
  type GalleryRenamePlanEntry,
  type GallerySortKey,
  type GalleryTimelineGroup,
  type GalleryTrashRecord,
  type GalleryViewMode,
} from './galleryTypes';

export const IMAGE_FILE_RE = /\.(png|jpe?g|jfif|pjpeg|pjp|webp|avif|apng|gif|bmp|svg|tiff?|heic)$/i;
export const VIDEO_FILE_RE = /\.(mp4|m4v|webm|ogv|ogg|mov|mkv)$/i;
export const JPEG_FILE_RE = /\.(jpe?g|jfif)$/i;

const META_MAP_FIELDS = [
  'favorites',
  'tags',
  'sizes',
  'descriptions',
  'ocr',
  'exif',
  'fileSizes',
  'hashes',
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function isImageFile(name: string): boolean {
  return IMAGE_FILE_RE.test(name || '');
}

export function isVideoFile(name: string): boolean {
  return VIDEO_FILE_RE.test(name || '');
}

export function isSupportedMediaFile(name: string): boolean {
  return isImageFile(name) || isVideoFile(name);
}

export function isJpegFile(name: string): boolean {
  return JPEG_FILE_RE.test(name || '');
}

export function getBaseName(name: string): string {
  return String(name || '').replace(/\.[^.]+$/, '');
}

export function getFileExt(name: string): string {
  const m = /\.([^.]+)$/.exec(name || '');
  return m ? m[1].toLowerCase() : '';
}

export function normalizeFormat(name: string): string {
  const ext = getFileExt(name);
  if (ext === 'jpeg' || ext === 'jfif' || ext === 'pjpeg' || ext === 'pjp') return 'jpg';
  return ext;
}

export function normalizeEpochMs(ts: number): number {
  if (!Number.isFinite(ts) || ts <= 0) return 0;
  return ts < 1e12 ? ts * 1000 : ts;
}

export function sanitizeFileName(raw: string): string {
  let s = String(raw || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .trim();
  // SiYuan readDir skips dot-prefixed entries, so prevent leading dots.
  s = s.replace(/^\.+/, '').replace(/[. ]+$/, '');
  if (!s) s = '未命名';
  if (s.length > 120) {
    const ext = getFileExt(s);
    const maxBase = ext ? Math.max(10, 118 - ext.length) : 120;
    s = getBaseName(s).slice(0, maxBase) + (ext ? `.${ext}` : '');
  }
  return s;
}

export function validateAlbumName(raw: string, existingNames: string[] = []): string | null {
  const name = String(raw || '').trim();
  if (!name) return '相册名不能为空';
  if (name === GALLERY_TRASH_DIR) return '该名称为系统保留目录名';
  if (/^\./.test(name)) return '相册名不能以点号开头';
  if (/[\\/:*?"<>|\u0000-\u001f]/.test(name)) return '相册名不能包含 / \\ : * ? " < > |';
  if (name.length > 48) return '相册名不能超过 48 个字符';
  const lower = name.toLowerCase();
  if (existingNames.some((n) => n.toLowerCase() === lower)) {
    return '已存在同名相册';
  }
  return null;
}

export function pickUniqueFileName(existingLower: Set<string>, candidate: string): string {
  const clean = sanitizeFileName(candidate);
  if (!existingLower.has(clean.toLowerCase())) return clean;
  const ext = getFileExt(clean);
  const base = getBaseName(clean);
  for (let i = 2; i < 10000; i++) {
    const next = `${base}-${i}${ext ? `.${ext}` : ''}`;
    if (!existingLower.has(next.toLowerCase())) return next;
  }
  return `${base}-${Date.now().toString(36).slice(-4)}${ext ? `.${ext}` : ''}`;
}

export function stampPastedFileName(ext: string, now = new Date()): string {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'png';
  const stamp = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  return `粘贴-${stamp}.${cleanExt}`;
}

export function albumItemKey(album: string, name: string): string {
  return album ? `${album}/${name}` : name;
}

export function trashItemKey(trashId: string): string {
  return `trash:${trashId}`;
}

export function noteItemKey(assetPath: string): string {
  const clean = assetPath.trim().replace(/^\/+/, '');
  return `note:${clean}`;
}

export function albumDiskPath(album: string, name: string): string {
  return `${GALLERY_ROOT}/${album ? `${album}/` : ''}${name}`;
}

export function trashDiskPath(trashFile: string): string {
  return `${GALLERY_ROOT}/${GALLERY_TRASH_DIR}/${trashFile}`;
}

export function encodeAlbumUrl(album: string, name: string, cacheVersion?: number): string {
  const albumSeg = album
    ? `${album.split('/').map(encodeURIComponent).join('/')}/`
    : '';
  const base = `${GALLERY_URL_ROOT}/${albumSeg}${encodeURIComponent(name)}`;
  return cacheVersion ? `${base}?v=${cacheVersion}` : base;
}

export function encodeTrashUrl(trashFile: string): string {
  return `${GALLERY_URL_ROOT}/${GALLERY_TRASH_DIR}/${encodeURIComponent(trashFile)}`;
}

const MEDIA_EXT_END_RE =
  /\.(?:png|jpe?g|jfif|pjpeg|pjp|webp|avif|apng|gif|bmp|svg|tiff?|heic|mp4|m4v|webm|ogv|ogg|mov|mkv)$/i;

const MEDIA_EXT_QUERY_RE =
  /(\.(?:png|jpe?g|jfif|pjpeg|pjp|webp|avif|apng|gif|bmp|svg|tiff?|heic|mp4|m4v|webm|ogv|ogg|mov|mkv))[?#].*$/i;

export function stripTrailingAssetQuery(rawPath: string): string {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return '';
  if (MEDIA_EXT_QUERY_RE.test(trimmed)) {
    return trimmed.replace(MEDIA_EXT_QUERY_RE, '$1');
  }
  if (MEDIA_EXT_END_RE.test(trimmed)) {
    return trimmed;
  }
  return trimmed.split('?')[0].split('#')[0];
}

/**
 * Normalizes SiYuan asset paths (e.g. `assets/foo bar.png`, `assets/note#1.png`, or `/assets/foo%20bar.png?v=1`)
 * into a safe root-relative URL without double-encoding or truncating `#` inside real filenames.
 */
export function normalizeNoteAssetUrl(rawPath: string): string {
  const trimmed = stripTrailingAssetQuery(rawPath);
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const noLeading = trimmed.replace(/^\/+/, '');
  const segments = noLeading.split('/').filter(Boolean).map((seg) => {
    try {
      return encodeURIComponent(decodeURIComponent(seg));
    } catch {
      return encodeURIComponent(seg);
    }
  });
  return `/${segments.join('/')}`;
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function formatGalleryDate(ts: number | undefined, withTime = false): string {
  if (!ts) return '—';
  const d = new Date(normalizeEpochMs(ts));
  if (Number.isNaN(d.getTime())) return '—';
  const day = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  return withTime ? `${day} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : day;
}

export function getSizeLevelIndex(px: number): number {
  const target = Number(px) || 240;
  let best = 0;
  GALLERY_SIZE_LEVELS.forEach((v, idx) => {
    if (Math.abs(v - target) < Math.abs(GALLERY_SIZE_LEVELS[best] - target)) {
      best = idx;
    }
  });
  return best + 1;
}

export function sizeLevelToPx(level: number): number {
  const clamped = Math.min(GALLERY_SIZE_LEVELS.length, Math.max(1, Math.round(level)));
  return GALLERY_SIZE_LEVELS[clamped - 1];
}

export function createDefaultGalleryMeta(): GalleryMetaStore {
  return {
    version: 1,
    favorites: {},
    tags: {},
    sizes: {},
    covers: {},
    descriptions: {},
    ocr: {},
    exif: {},
    fileSizes: {},
    hashes: {},
    trash: [],
    ai: { ...DEFAULT_GALLERY_AI },
    ui: { ...DEFAULT_GALLERY_UI },
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const VALID_VIEWS = new Set<GalleryViewMode>(['masonry', 'grid', 'list']);
const VALID_SORTS = new Set<GallerySortKey>([
  'new',
  'old',
  'name',
  'nameDesc',
  'shotNew',
  'shotOld',
]);

export function normalizeGalleryMeta(raw: unknown): GalleryMetaStore {
  const base = createDefaultGalleryMeta();
  if (raw == null) return base;
  if (!isPlainObject(raw)) {
    throw new Error('gallery-meta.json 数据格式损坏（非 JSON 对象）');
  }

  if (isPlainObject(raw.favorites)) {
    for (const [k, v] of Object.entries(raw.favorites)) {
      if (v) base.favorites[k] = true;
    }
  }
  if (isPlainObject(raw.tags)) {
    for (const [k, v] of Object.entries(raw.tags)) {
      if (Array.isArray(v)) {
        const cleaned = Array.from(
          new Set(v.map((t) => String(t ?? '').trim()).filter(Boolean)),
        );
        if (cleaned.length > 0) base.tags[k] = cleaned;
      }
    }
  }
  if (isPlainObject(raw.sizes)) {
    for (const [k, v] of Object.entries(raw.sizes)) {
      if (
        Array.isArray(v) &&
        v.length >= 2 &&
        Number.isFinite(Number(v[0])) &&
        Number.isFinite(Number(v[1])) &&
        Number(v[0]) > 0 &&
        Number(v[1]) > 0
      ) {
        base.sizes[k] = [Math.round(Number(v[0])), Math.round(Number(v[1]))];
      }
    }
  }
  if (isPlainObject(raw.covers)) {
    for (const [k, v] of Object.entries(raw.covers)) {
      if (typeof v === 'string' && v) base.covers[k] = v;
    }
  }
  if (isPlainObject(raw.descriptions)) {
    for (const [k, v] of Object.entries(raw.descriptions)) {
      if (typeof v === 'string' && v.trim()) base.descriptions[k] = v;
    }
  }
  if (isPlainObject(raw.ocr)) {
    for (const [k, v] of Object.entries(raw.ocr)) {
      if (typeof v === 'string' && v.trim()) base.ocr[k] = v;
    }
  }
  if (isPlainObject(raw.exif)) {
    for (const [k, v] of Object.entries(raw.exif)) {
      if (isPlainObject(v)) base.exif[k] = v as GalleryExifInfo;
    }
  }
  if (isPlainObject(raw.fileSizes)) {
    for (const [k, v] of Object.entries(raw.fileSizes)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) base.fileSizes[k] = n;
    }
  }
  if (isPlainObject(raw.hashes)) {
    for (const [k, v] of Object.entries(raw.hashes)) {
      if (typeof v === 'string' && v) base.hashes[k] = v;
    }
  }
  if (Array.isArray(raw.trash)) {
    base.trash = raw.trash.filter(
      (rec): rec is GalleryTrashRecord =>
        isPlainObject(rec) &&
        typeof rec.id === 'string' &&
        typeof rec.file === 'string' &&
        typeof rec.name === 'string' &&
        typeof rec.album === 'string',
    ).map((rec) => ({
      id: rec.id,
      file: rec.file,
      name: rec.name,
      album: rec.album,
      at: Number(rec.at) || 0,
    }));
  }
  if (isPlainObject(raw.ai)) {
    base.ai = {
      endpoint:
        typeof raw.ai.endpoint === 'string' && raw.ai.endpoint.trim()
          ? raw.ai.endpoint.trim()
          : DEFAULT_GALLERY_AI.endpoint,
      key: typeof raw.ai.key === 'string' ? raw.ai.key : '',
      model:
        typeof raw.ai.model === 'string' && raw.ai.model.trim()
          ? raw.ai.model.trim()
          : DEFAULT_GALLERY_AI.model,
      auto: Boolean(raw.ai.auto),
    };
  }
  if (isPlainObject(raw.ui)) {
    const rawView = raw.ui.view === 'timeline' ? 'masonry' : raw.ui.view;
    const view = VALID_VIEWS.has(rawView as GalleryViewMode)
      ? (rawView as GalleryViewMode)
      : DEFAULT_GALLERY_UI.view;
    const sort = VALID_SORTS.has(raw.ui.sort as GallerySortKey)
      ? (raw.ui.sort as GallerySortKey)
      : DEFAULT_GALLERY_UI.sort;
    const size = Number(raw.ui.size);
    base.ui = {
      view,
      sort,
      size: Number.isFinite(size) && size >= 120 && size <= 600 ? size : DEFAULT_GALLERY_UI.size,
    };
  }
  return base;
}

export function moveGalleryMetaKey(
  meta: GalleryMetaStore,
  oldKey: string,
  newKey: string,
): GalleryMetaStore {
  if (!oldKey || !newKey || oldKey === newKey) return meta;
  const next: GalleryMetaStore = {
    ...meta,
    favorites: { ...meta.favorites },
    tags: { ...meta.tags },
    sizes: { ...meta.sizes },
    covers: { ...meta.covers },
    descriptions: { ...meta.descriptions },
    ocr: { ...meta.ocr },
    exif: { ...meta.exif },
    fileSizes: { ...meta.fileSizes },
    hashes: { ...meta.hashes },
    trash: [...meta.trash],
  };

  for (const field of META_MAP_FIELDS) {
    const map = next[field] as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(map, oldKey)) {
      map[newKey] = map[oldKey];
      delete map[oldKey];
    }
  }
  for (const [al, coverKey] of Object.entries(next.covers)) {
    if (coverKey === oldKey) {
      next.covers[al] = newKey;
    }
  }
  return next;
}

export function deleteGalleryMetaKey(meta: GalleryMetaStore, key: string): GalleryMetaStore {
  if (!key) return meta;
  const next: GalleryMetaStore = {
    ...meta,
    favorites: { ...meta.favorites },
    tags: { ...meta.tags },
    sizes: { ...meta.sizes },
    covers: { ...meta.covers },
    descriptions: { ...meta.descriptions },
    ocr: { ...meta.ocr },
    exif: { ...meta.exif },
    fileSizes: { ...meta.fileSizes },
    hashes: { ...meta.hashes },
    trash: [...meta.trash],
  };

  for (const field of META_MAP_FIELDS) {
    const map = next[field] as Record<string, unknown>;
    delete map[key];
  }
  for (const [al, coverKey] of Object.entries(next.covers)) {
    if (coverKey === key) {
      delete next.covers[al];
    }
  }
  return next;
}

export function pruneOrphanGalleryMeta(
  meta: GalleryMetaStore,
  activeCuratedKeys: Set<string>,
  activeAlbumNames: Set<string>,
): { meta: GalleryMetaStore; changed: boolean } {
  const validKeys = new Set<string>(activeCuratedKeys);
  for (const rec of meta.trash) {
    if (rec.id) validKeys.add(trashItemKey(rec.id));
  }

  let changed = false;
  const next: GalleryMetaStore = {
    ...meta,
    favorites: { ...meta.favorites },
    tags: { ...meta.tags },
    sizes: { ...meta.sizes },
    covers: { ...meta.covers },
    descriptions: { ...meta.descriptions },
    ocr: { ...meta.ocr },
    exif: { ...meta.exif },
    fileSizes: { ...meta.fileSizes },
    hashes: { ...meta.hashes },
  };

  for (const field of META_MAP_FIELDS) {
    const map = next[field] as Record<string, unknown>;
    for (const key of Object.keys(map)) {
      if (key.startsWith('note:')) continue; // Never prune note asset sizes/exif during album-only scans.
      if (!validKeys.has(key)) {
        delete map[key];
        changed = true;
      }
    }
  }
  for (const [al, coverKey] of Object.entries(next.covers)) {
    if (!activeAlbumNames.has(al) || !activeCuratedKeys.has(coverKey)) {
      delete next.covers[al];
      changed = true;
    }
  }
  return { meta: changed ? next : meta, changed };
}

export function countActiveFilters(
  filter: GalleryFilterState,
  scopeType?: GalleryQueryOptions['scope']['type'],
): number {
  let n = 0;
  const isUnifiedScope =
    scopeType === 'all' || scopeType === 'fav' || scopeType === 'recent' || scopeType === undefined;
  if (isUnifiedScope && filter.source && filter.source !== 'all') n++;
  if (filter.from) n++;
  if (filter.to) n++;
  if (filter.format) n++;
  if (filter.dim) n++;
  if (scopeType !== 'trash') {
    if (filter.favOnly) n++;
    if (filter.tag && filter.tag !== 'any') n++;
  }
  if (scopeType === 'notes' || scopeType === undefined) {
    if (filter.notebookId && filter.notebookId !== 'all') n++;
  }
  return n;
}

export function getItemDisplayDate(item: GalleryMediaItem, meta: GalleryMetaStore): number {
  const exif = meta.exif[item.key];
  return exif?.taken || item.updated || 0;
}

export function collectAllGalleryTags(
  items: GalleryMediaItem[],
  meta: GalleryMetaStore,
): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const item of items) {
    const tags = meta.tags[item.key] ?? [];
    for (const t of tags) {
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => a[0].localeCompare(b[0], 'zh-CN'))
    .map(([name, count]) => ({ name, count }));
}

export function filterAndSortGalleryItems(
  curatedItems: GalleryMediaItem[],
  trashItems: GalleryMediaItem[],
  noteItems: GalleryMediaItem[],
  meta: GalleryMetaStore,
  opts: GalleryQueryOptions,
): GalleryMediaItem[] {
  const { scope, activeTag, search, filter, sort } = opts;
  let arr: GalleryMediaItem[];

  if (scope.type === 'trash') {
    arr = trashItems.slice();
  } else if (scope.type === 'notes') {
    arr = noteItems.slice();
    if (filter.notebookId && filter.notebookId !== 'all') {
      arr = arr.filter((it) => it.noteRefs?.some((r) => r.box === filter.notebookId));
    }
  } else if (scope.type === 'notebook') {
    arr = noteItems.filter((it) => it.noteRefs?.some((r) => r.box === scope.notebookId));
  } else if (scope.type === 'albums') {
    arr = curatedItems.slice();
  } else if (scope.type === 'album') {
    arr = curatedItems.filter((it) => it.album === scope.album);
  } else {
    arr = [...curatedItems, ...noteItems];
    if (filter.source && filter.source !== 'all') {
      arr = arr.filter((it) => it.source === filter.source);
    }
    if (scope.type === 'fav') {
      arr = arr.filter((it) => Boolean(meta.favorites[it.key]));
    } else if (scope.type === 'recent') {
      arr.sort((a, b) => b.updated - a.updated);
      arr = arr.slice(0, 60);
    }
  }

  if (activeTag && scope.type !== 'trash') {
    arr = arr.filter((it) => (meta.tags[it.key] ?? []).includes(activeTag));
  }

  const fromTs = filter.from ? new Date(`${filter.from}T00:00:00`).getTime() : 0;
  const toTs = filter.to ? new Date(`${filter.to}T23:59:59.999`).getTime() : 0;
  const checkFav = scope.type !== 'trash' && filter.favOnly;
  const checkTag = scope.type !== 'trash' && filter.tag !== 'any';
  if (fromTs || toTs || filter.format || filter.dim || checkFav || checkTag) {
    arr = arr.filter((it) => {
      if (fromTs || toTs) {
        const d = getItemDisplayDate(it, meta);
        if (fromTs && d < fromTs) return false;
        if (toTs && d > toTs) return false;
      }
      if (filter.format) {
        const fmt = normalizeFormat(it.name);
        if (filter.format === 'video') {
          if (!it.isVideo) return false;
        } else if (filter.format === 'image') {
          if (it.isVideo) return false;
        } else if (fmt !== filter.format) {
          return false;
        }
      }
      if (filter.dim) {
        const sz = meta.sizes[it.key];
        const maxSide = sz ? Math.max(sz[0], sz[1]) : 0;
        if (filter.dim === 'big' && !(maxSide >= 2400)) return false;
        if (filter.dim === 'mid' && !(maxSide >= 1200 && maxSide < 2400)) return false;
        if (filter.dim === 'small' && !(maxSide > 0 && maxSide < 1200)) return false;
      }
      if (checkFav && !meta.favorites[it.key]) return false;
      if (checkTag) {
        const tags = meta.tags[it.key] ?? [];
        if (filter.tag === 'tagged' && tags.length === 0) return false;
        if (filter.tag === 'untagged' && tags.length > 0) return false;
      }
      return true;
    });
  }

  const q = search.trim().toLowerCase();
  if (q) {
    arr = arr.filter((it) => {
      const tags = (meta.tags[it.key] ?? []).join(' ');
      const desc = meta.descriptions[it.key] ?? '';
      const ocr = meta.ocr[it.key] ?? '';
      const camera = meta.exif[it.key]?.camera ?? '';
      const refs = (it.noteRefs ?? []).map((r) => `${r.docTitle} ${r.notebookName} ${r.hpath}`).join(' ');
      const haystack = `${it.name} ${it.album} ${tags} ${desc} ${ocr} ${camera} ${refs}`.toLowerCase();
      return haystack.includes(q);
    });
  }

  const cmpName = (a: GalleryMediaItem, b: GalleryMediaItem) =>
    a.name.localeCompare(b.name, 'zh-CN', { numeric: true });

  if (sort === 'name') {
    arr.sort(cmpName);
  } else if (sort === 'nameDesc') {
    arr.sort((a, b) => cmpName(b, a));
  } else if (sort === 'old') {
    arr.sort((a, b) => a.updated - b.updated || cmpName(a, b));
  } else if (sort === 'shotNew') {
    arr.sort((a, b) => getItemDisplayDate(b, meta) - getItemDisplayDate(a, meta) || cmpName(a, b));
  } else if (sort === 'shotOld') {
    arr.sort((a, b) => getItemDisplayDate(a, meta) - getItemDisplayDate(b, meta) || cmpName(a, b));
  } else {
    arr.sort((a, b) => b.updated - a.updated || cmpName(a, b));
  }

  return arr;
}

export function groupItemsByMonth(
  items: GalleryMediaItem[],
  meta: GalleryMetaStore,
  sort: GallerySortKey = 'new',
): GalleryTimelineGroup[] {
  const useShotDate = sort === 'shotNew' || sort === 'shotOld';
  const groups: GalleryTimelineGroup[] = [];
  const byKey = new Map<string, GalleryTimelineGroup>();
  items.forEach((item, index) => {
    const ts = (useShotDate ? getItemDisplayDate(item, meta) : item.updated) || Date.now();
    const d = new Date(ts);
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
    let g = byKey.get(key);
    if (!g) {
      g = { key, label: `${d.getFullYear()}年${d.getMonth() + 1}月`, items: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.items.push({ item, index });
  });
  return groups;
}

/**
 * True chronological shortest-column masonry distribution.
 * Preserves left-to-right visual freshness for the newest items instead of CSS multi-column vertical packing.
 */
export function distributeMasonryColumns<T extends { item: GalleryMediaItem; index: number }>(
  entries: T[],
  sizesMap: Record<string, [number, number]>,
  columnCount: number,
): T[][] {
  const cols = Math.max(1, Math.floor(columnCount));
  const buckets: T[][] = Array.from({ length: cols }, () => []);
  const heights = new Array<number>(cols).fill(0);

  for (const entry of entries) {
    let shortestIdx = 0;
    for (let c = 1; c < cols; c++) {
      if (heights[c] < heights[shortestIdx]) {
        shortestIdx = c;
      }
    }
    buckets[shortestIdx].push(entry);
    const sz = sizesMap[entry.item.key];
    const ratio = sz && sz[0] > 0 && sz[1] > 0
      ? Math.min(2.2, Math.max(0.42, sz[1] / sz[0]))
      : entry.item.isVideo
        ? 0.62
        : 0.78;
    // Small gap weight keeps column balancing close to real rendered card heights.
    heights[shortestIdx] += ratio + 0.08;
  }

  return buckets;
}

export function buildBatchRenamePlan(
  items: GalleryMediaItem[],
  template: string,
  startIndex: number,
  padDigits: number,
  unselectedNamesByAlbum?: Map<string, Set<string>>,
): { plan: GalleryRenamePlanEntry[]; error: string | null } {
  const tpl = template.trim();
  if (!/\{n\}|\{name\}/.test(tpl)) {
    return { plan: [], error: '模板中至少需要包含 {n} 或 {name}' };
  }
  const safeStart = Number.isFinite(startIndex) ? Math.max(0, Math.floor(startIndex)) : 1;
  const safePad = Math.min(6, Math.max(1, Math.floor(padDigits) || 3));

  const byAlbum = new Map<string, GalleryMediaItem[]>();
  for (const item of items) {
    const arr = byAlbum.get(item.album) ?? [];
    arr.push(item);
    byAlbum.set(item.album, arr);
  }

  const plan: GalleryRenamePlanEntry[] = [];
  let seq = safeStart;

  for (const [album, albumItems] of byAlbum) {
    const sorted = albumItems.slice().sort((a, b) =>
      a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
    );
    const reservedLower = new Set<string>(unselectedNamesByAlbum?.get(album) ?? []);
    for (const item of sorted) {
      const ext = getFileExt(item.name);
      const origBase = getBaseName(item.name);
      const nStr = String(seq++).padStart(safePad, '0');
      const d = new Date(item.updated || Date.now());
      const dateStr = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;

      let renderedBase = tpl
        .replace(/\{n\}/g, nStr)
        .replace(/\{name\}/g, origBase)
        .replace(/\{album\}/g, item.album)
        .replace(/\{date\}/g, dateStr);
      renderedBase = renderedBase.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim();
      if (ext && renderedBase.toLowerCase().endsWith(`.${ext}`)) {
        renderedBase = renderedBase.slice(0, -(ext.length + 1)).trim();
      }
      renderedBase = renderedBase.replace(/^\.+/, '').replace(/[. ]+$/, '');
      if (!renderedBase) renderedBase = `照片-${nStr}`;

      let finalName = sanitizeFileName(`${renderedBase}${ext ? `.${ext}` : ''}`);
      let attempt = 1;
      while (reservedLower.has(finalName.toLowerCase())) {
        attempt++;
        finalName = sanitizeFileName(`${renderedBase}-${attempt}${ext ? `.${ext}` : ''}`);
      }
      reservedLower.add(finalName.toLowerCase());
      plan.push({ item, newName: finalName });
    }
  }

  return { plan, error: null };
}

export function parseAiVisionJson(rawText: string): GalleryAiVisionResult | null {
  let text = String(rawText || '').trim();
  if (!text) return null;
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start >= 0 && end > start) {
    text = text.slice(start, end + 1);
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!isPlainObject(parsed)) return null;
    const out: GalleryAiVisionResult = {};
    if (Array.isArray(parsed.tags)) {
      out.tags = parsed.tags
        .map((t) => String(t ?? '').trim().slice(0, 20))
        .filter(Boolean)
        .slice(0, 20);
    }
    if (typeof parsed.description === 'string') {
      out.description = parsed.description.trim().slice(0, 200);
    }
    if (typeof parsed.ocr === 'string') {
      out.ocr = parsed.ocr.trim().slice(0, 4000);
    }
    return out;
  } catch {
    return null;
  }
}
