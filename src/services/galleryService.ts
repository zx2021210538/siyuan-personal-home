import * as siyuanModule from 'siyuan';
import { parseSiYuanTimestamp } from '../domain/docPreview';
import { parseExifBuffer, sha256Hex } from '../domain/exifParser';
import {
  albumDiskPath,
  albumItemKey,
  encodeAlbumUrl,
  encodeTrashUrl,
  getBaseName,
  getFileExt,
  isImageFile,
  isJpegFile,
  isSupportedMediaFile,
  isVideoFile,
  normalizeNoteAssetUrl,
  parseAiVisionJson,
  pickUniqueFileName,
  sanitizeFileName,
  stampPastedFileName,
  stripTrailingAssetQuery,
  trashDiskPath,
} from '../domain/galleryLogic';
import {
  DEFAULT_GALLERY_AI,
  GALLERY_DEFAULT_ALBUM,
  GALLERY_ROOT,
  GALLERY_TRASH_DIR,
  type GalleryAiConfig,
  type GalleryAiVisionResult,
  type GalleryAlbumSummary,
  type GalleryDuplicateGroup,
  type GalleryExifInfo,
  type GalleryMediaItem,
  type GalleryNoteDocRef,
  type GalleryTrashRecord,
} from '../domain/galleryTypes';
import type { SiYuanClient, SiYuanNotebook } from './siyuanApi';

const NOTE_MEDIA_EXTS = [
  'png',
  'jpg',
  'jpeg',
  'jfif',
  'webp',
  'gif',
  'avif',
  'bmp',
  'svg',
  'mp4',
  'm4v',
  'webm',
  'mov',
] as const;

const MAX_AI_IMAGE_BYTES = 12 * 1024 * 1024;
const AI_TIMEOUT_MS = 90_000;

function requireFileApis(api: SiYuanClient) {
  if (!api.readDir || !api.mkdir || !api.putFile || !api.removeFile || !api.renameFile) {
    throw new Error('当前思源 API 客户端未启用文件管理能力');
  }
  return {
    readDir: api.readDir.bind(api),
    mkdir: api.mkdir.bind(api),
    putFile: api.putFile.bind(api),
    removeFile: api.removeFile.bind(api),
    renameFile: api.renameFile.bind(api),
  };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function buildTrashMediaItems(records: GalleryTrashRecord[]): GalleryMediaItem[] {
  return records
    .slice()
    .sort((a, b) => (b.at || 0) - (a.at || 0))
    .map((rec) => ({
      key: `trash:${rec.id}`,
      source: 'trash',
      name: rec.name,
      album: rec.album,
      url: encodeTrashUrl(rec.file),
      diskPath: trashDiskPath(rec.file),
      updated: rec.at || 0,
      isVideo: isVideoFile(rec.name),
      trashId: rec.id,
      trashFile: rec.file,
    }));
}

export async function loadCuratedAlbums(api: SiYuanClient): Promise<{
  albums: GalleryAlbumSummary[];
  allItems: GalleryMediaItem[];
  readFailed: boolean;
}> {
  const { readDir, mkdir } = requireFileApis(api);
  let dirs = await readDir(GALLERY_ROOT);
  if (dirs === null) {
    await mkdir(GALLERY_ROOT);
    dirs = [];
  }

  let albumNames = dirs
    .filter((d) => d.isDir && d.name !== GALLERY_TRASH_DIR)
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'zh-CN'));

  if (albumNames.length === 0) {
    await mkdir(`${GALLERY_ROOT}/${GALLERY_DEFAULT_ALBUM}`);
    albumNames = [GALLERY_DEFAULT_ALBUM];
  }

  let readFailed = false;
  const albums = await Promise.all(
    albumNames.map(async (name) => {
      const entries = await readDir(`${GALLERY_ROOT}/${name}`);
      if (entries === null) {
        readFailed = true;
      }
      const files: GalleryMediaItem[] = (entries ?? [])
        .filter((it) => !it.isDir && isSupportedMediaFile(it.name))
        .map((it) => ({
          key: albumItemKey(name, it.name),
          source: 'album' as const,
          name: it.name,
          album: name,
          url: encodeAlbumUrl(name, it.name),
          diskPath: albumDiskPath(name, it.name),
          updated: it.updated,
          isVideo: isVideoFile(it.name),
        }));
      return { name, files };
    }),
  );

  return {
    albums,
    allItems: albums.flatMap((a) => a.files),
    readFailed,
  };
}

interface NoteAssetRow {
  path: string;
  root_id: string;
  doc_title?: string;
  box?: string;
  hpath?: string;
  updated?: string;
}

export async function loadNoteAssets(
  api: SiYuanClient,
  notebooks: SiYuanNotebook[],
): Promise<GalleryMediaItem[]> {
  const likeClause = NOTE_MEDIA_EXTS.map((ext) => `LOWER(a.path) LIKE '%.${ext}%'`).join(' OR ');
  const stmt = `SELECT DISTINCT a.path AS path, a.root_id AS root_id, b.content AS doc_title, b.box AS box, b.hpath AS hpath, b.updated AS updated FROM assets a INNER JOIN blocks b ON a.root_id = b.id AND b.type = 'd' WHERE (${likeClause}) ORDER BY b.updated DESC LIMIT 3000`;
  const rows = await api.sql<NoteAssetRow>(stmt);
  const nbMap = new Map(notebooks.map((n) => [n.id, n.name]));
  const closedNbIds = new Set(notebooks.filter((n) => n.closed).map((n) => n.id));

  const byPath = new Map<
    string,
    {
      rawPath: string;
      url: string;
      name: string;
      latestUpdated: number;
      refsByDoc: Map<string, GalleryNoteDocRef>;
    }
  >();

  for (const row of rows) {
    if (row.box && closedNbIds.has(row.box)) continue;
    const rawPath = String(row.path ?? '').trim();
    if (!rawPath) continue;
    // Skip external URLs or our own curated gallery files if referenced via /public/sph-gallery.
    if (/^https?:\/\//i.test(rawPath) || rawPath.includes('public/sph-gallery/')) continue;
    const url = normalizeNoteAssetUrl(rawPath);
    if (!url) continue;

    // Strip trailing query/hash after extension so `assets/a.png` and `assets/a.png?v=1` deduplicate cleanly
    // without truncating literal `#` inside real filenames.
    const cleanKeyPath = stripTrailingAssetQuery(rawPath).replace(/^\/+/, '');
    const fileName = (() => {
      const seg = cleanKeyPath.split('/').pop() || cleanKeyPath;
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    })();
    if (!isSupportedMediaFile(fileName)) continue;

    const updatedMs = row.updated ? parseSiYuanTimestamp(row.updated) : 0;
    let bucket = byPath.get(cleanKeyPath);
    if (!bucket) {
      bucket = {
        rawPath: cleanKeyPath,
        url,
        name: fileName,
        latestUpdated: updatedMs,
        refsByDoc: new Map(),
      };
      byPath.set(cleanKeyPath, bucket);
    } else if (updatedMs > bucket.latestUpdated) {
      bucket.latestUpdated = updatedMs;
    }

    if (row.root_id) {
      const box = row.box || '';
      const notebookName = nbMap.get(box) ?? '';
      if (!bucket.refsByDoc.has(row.root_id)) {
        bucket.refsByDoc.set(row.root_id, {
          docId: row.root_id,
          docTitle: row.doc_title || '未命名文档',
          box,
          notebookName,
          hpath: row.hpath || '',
          updatedAtMs: updatedMs,
        });
      }
    }
  }

  return Array.from(byPath.values())
    .map((entry) => {
      const refs = Array.from(entry.refsByDoc.values()).sort(
        (a, b) => b.updatedAtMs - a.updatedAtMs,
      );
      const primaryNb = refs[0]?.notebookName || '笔记附件';
      return {
        key: `note:${entry.rawPath}`,
        source: 'note' as const,
        name: entry.name,
        album: primaryNb,
        url: entry.url,
        diskPath: `/data/${entry.rawPath}`,
        updated: entry.latestUpdated,
        isVideo: isVideoFile(entry.name),
        noteRefs: refs,
      };
    })
    .sort((a, b) => b.updated - a.updated);
}

function normalizeIncomingFile(file: File): { blob: Blob; fileName: string } {
  const rawName = file.name || '';
  const type = (file.type || '').toLowerCase();
  let ext = getFileExt(rawName);
  if (!ext) {
    if (type.includes('png')) ext = 'png';
    else if (type.includes('jpeg') || type.includes('jpg')) ext = 'jpg';
    else if (type.includes('webp')) ext = 'webp';
    else if (type.includes('gif')) ext = 'gif';
    else if (type.includes('avif')) ext = 'avif';
    else if (type.includes('bmp')) ext = 'bmp';
    else if (type.includes('svg')) ext = 'svg';
    else if (type.includes('mp4')) ext = 'mp4';
    else if (type.includes('webm')) ext = 'webm';
    else if (type.includes('quicktime')) ext = 'mov';
    else if (type.startsWith('image/')) ext = 'png';
    else if (type.startsWith('video/')) ext = 'mp4';
  }
  const candidate =
    rawName && getFileExt(rawName) ? rawName : stampPastedFileName(ext || 'png');
  return { blob: file, fileName: sanitizeFileName(candidate) };
}

export async function uploadMediaFiles(
  api: SiYuanClient,
  albumName: string,
  files: File[] | FileList,
  onProgress?: (done: number, total: number) => void,
): Promise<{
  uploadedKeys: string[];
  uploadedCount: number;
  skippedCount: number;
  firstError: string;
}> {
  const { readDir, mkdir, putFile } = requireFileApis(api);
  const all = Array.from(files);
  const accepted = all.filter(
    (f) => f && (isSupportedMediaFile(f.name) || /^(image|video)\//i.test(f.type || '')),
  );
  const skippedCount = all.length - accepted.length;
  if (accepted.length === 0) {
    return { uploadedKeys: [], uploadedCount: 0, skippedCount, firstError: '' };
  }

  const dirPath = `${GALLERY_ROOT}/${albumName}`;
  let entries = await readDir(dirPath);
  if (entries === null) {
    await mkdir(dirPath);
    entries = [];
  }
  const existingLower = new Set(entries.map((it) => it.name.toLowerCase()));

  const uploadedKeys: string[] = [];
  let firstError = '';
  for (let i = 0; i < accepted.length; i++) {
    onProgress?.(i + 1, accepted.length);
    const { blob, fileName } = normalizeIncomingFile(accepted[i]);
    const uniqueName = pickUniqueFileName(existingLower, fileName);
    existingLower.add(uniqueName.toLowerCase());
    const res = await putFile(`${dirPath}/${uniqueName}`, blob, uniqueName);
    if (res.ok) {
      uploadedKeys.push(albumItemKey(albumName, uniqueName));
    } else if (!firstError) {
      firstError = res.msg || uniqueName;
    }
  }

  return {
    uploadedKeys,
    uploadedCount: uploadedKeys.length,
    skippedCount,
    firstError,
  };
}

export async function collectNoteAssetToAlbum(
  api: SiYuanClient,
  item: GalleryMediaItem,
  targetAlbum: string,
): Promise<{ ok: boolean; newKey?: string; fileName?: string; error?: string }> {
  const { readDir, mkdir, putFile } = requireFileApis(api);
  try {
    const res = await fetch(item.url);
    if (!res.ok) {
      return { ok: false, error: `读取笔记图片失败 (${res.status})` };
    }
    const blob = await res.blob();
    const dirPath = `${GALLERY_ROOT}/${targetAlbum}`;
    let entries = await readDir(dirPath);
    if (entries === null) {
      await mkdir(dirPath);
      entries = [];
    }
    const existingLower = new Set(entries.map((it) => it.name.toLowerCase()));
    const uniqueName = pickUniqueFileName(existingLower, sanitizeFileName(item.name));
    const up = await putFile(`${dirPath}/${uniqueName}`, blob, uniqueName);
    if (!up.ok) {
      return { ok: false, error: up.msg || '写入相册失败' };
    }
    return {
      ok: true,
      newKey: albumItemKey(targetAlbum, uniqueName),
      fileName: uniqueName,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '收录失败' };
  }
}

export async function createAlbum(api: SiYuanClient, albumName: string): Promise<boolean> {
  const { mkdir } = requireFileApis(api);
  return mkdir(`${GALLERY_ROOT}/${albumName}`);
}

export async function renameAlbum(
  api: SiYuanClient,
  oldName: string,
  newName: string,
): Promise<boolean> {
  const { renameFile } = requireFileApis(api);
  return renameFile(`${GALLERY_ROOT}/${oldName}`, `${GALLERY_ROOT}/${newName}`);
}

export async function moveMediaFile(
  api: SiYuanClient,
  item: GalleryMediaItem,
  toAlbum: string,
): Promise<{ ok: boolean; newName?: string; newKey?: string; error?: string }> {
  const { readDir, mkdir, renameFile, putFile, removeFile } = requireFileApis(api);
  if (item.source !== 'album' || item.album === toAlbum) {
    return { ok: false, error: '已在目标相册中' };
  }
  const dirPath = `${GALLERY_ROOT}/${toAlbum}`;
  let entries = await readDir(dirPath);
  if (entries === null) {
    await mkdir(dirPath);
    entries = [];
  }
  const existingLower = new Set(entries.filter((e) => !e.isDir).map((e) => e.name.toLowerCase()));
  const newName = pickUniqueFileName(existingLower, item.name);
  const dstPath = `${dirPath}/${newName}`;

  let ok = await renameFile(item.diskPath, dstPath);
  if (!ok) {
    try {
      const res = await fetch(item.url);
      if (res.ok) {
        const blob = await res.blob();
        const up = await putFile(dstPath, blob, newName);
        if (up.ok) {
          await removeFile(item.diskPath);
          ok = true;
        }
      }
    } catch {
      ok = false;
    }
  }
  if (!ok) return { ok: false, error: '移动文件失败' };
  return { ok: true, newName, newKey: albumItemKey(toAlbum, newName) };
}

export async function renameMediaFile(
  api: SiYuanClient,
  item: GalleryMediaItem,
  newBaseName: string,
): Promise<{ ok: boolean; newName?: string; newKey?: string; error?: string }> {
  const { readDir, renameFile } = requireFileApis(api);
  if (item.source !== 'album') {
    return { ok: false, error: '仅相册文件支持重命名' };
  }
  const ext = getFileExt(item.name);
  const cleanBase = sanitizeFileName(newBaseName).replace(/\.[^.]+$/, (m) =>
    ext && m.toLowerCase() === `.${ext}` ? '' : m,
  );
  const candidate = `${cleanBase}${ext ? `.${ext}` : ''}`;
  if (candidate === item.name) {
    return { ok: true, newName: item.name, newKey: item.key };
  }
  const dirPath = `${GALLERY_ROOT}/${item.album}`;
  const entries = (await readDir(dirPath)) ?? [];
  const taken = new Set(
    entries
      .filter((e) => !e.isDir && e.name !== item.name)
      .map((e) => e.name.toLowerCase()),
  );
  if (taken.has(candidate.toLowerCase())) {
    return { ok: false, error: '相册中已存在同名文件' };
  }
  const ok = await renameFile(item.diskPath, `${dirPath}/${candidate}`);
  if (!ok) return { ok: false, error: '重命名失败' };
  return { ok: true, newName: candidate, newKey: albumItemKey(item.album, candidate) };
}

export async function executeBatchRenameFiles(
  api: SiYuanClient,
  plan: Array<{ item: GalleryMediaItem; newName: string }>,
): Promise<{
  renamed: Array<{ oldKey: string; newKey: string; newName: string }>;
  failedCount: number;
}> {
  const { readDir, renameFile } = requireFileApis(api);
  const changing = plan.filter((p) => p.item.source === 'album' && p.newName !== p.item.name);
  if (changing.length === 0) return { renamed: [], failedCount: 0 };

  const stamp = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const staged: Array<{
    item: GalleryMediaItem;
    tempPath: string;
    tempName: string;
    targetName: string;
  }> = [];
  let failedCount = 0;

  // Phase 1: Rename every changing file to a unique temp name to break cyclic/chained conflicts.
  for (let i = 0; i < changing.length; i++) {
    const { item, newName } = changing[i];
    const ext = getFileExt(item.name);
    const tempName = `__sph_rn_${stamp}_${i}${ext ? `.${ext}` : ''}`;
    const tempPath = albumDiskPath(item.album, tempName);
    const ok = await renameFile(item.diskPath, tempPath);
    if (ok) {
      staged.push({ item, tempPath, tempName, targetName: newName });
    } else {
      failedCount++;
    }
  }

  // Phase 2: Move each temp file to its final unique target name.
  const albumDirs = new Map<string, Set<string>>();
  const renamed: Array<{ oldKey: string; newKey: string; newName: string }> = [];

  for (const s of staged) {
    let taken = albumDirs.get(s.item.album);
    if (!taken) {
      const entries = (await readDir(`${GALLERY_ROOT}/${s.item.album}`)) ?? [];
      taken = new Set(entries.filter((e) => !e.isDir).map((e) => e.name.toLowerCase()));
      albumDirs.set(s.item.album, taken);
    }
    taken.delete(s.tempName.toLowerCase());
    const finalName = pickUniqueFileName(taken, s.targetName);
    const ok = await renameFile(s.tempPath, albumDiskPath(s.item.album, finalName));
    if (ok) {
      taken.add(finalName.toLowerCase());
      renamed.push({
        oldKey: s.item.key,
        newKey: albumItemKey(s.item.album, finalName),
        newName: finalName,
      });
    } else {
      // Best-effort rollback to original name if phase 2 fails
      await renameFile(s.tempPath, s.item.diskPath);
      failedCount++;
    }
  }

  return { renamed, failedCount };
}

export async function trashMediaFile(
  api: SiYuanClient,
  item: GalleryMediaItem,
): Promise<{ ok: boolean; record?: GalleryTrashRecord }> {
  const { mkdir, renameFile, putFile, removeFile } = requireFileApis(api);
  if (item.source !== 'album') return { ok: false };

  const trashDir = `${GALLERY_ROOT}/${GALLERY_TRASH_DIR}`;
  await mkdir(trashDir);
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const trashFile = `${id}__${item.name}`;
  const dstPath = `${trashDir}/${trashFile}`;

  let ok = await renameFile(item.diskPath, dstPath);
  if (!ok) {
    try {
      const res = await fetch(item.url);
      if (res.ok) {
        const blob = await res.blob();
        const up = await putFile(dstPath, blob, item.name);
        if (up.ok) {
          await removeFile(item.diskPath);
          ok = true;
        }
      }
    } catch {
      ok = false;
    }
  }
  if (!ok) return { ok: false };
  return {
    ok: true,
    record: {
      id,
      file: trashFile,
      name: item.name,
      album: item.album,
      at: Date.now(),
    },
  };
}

export async function restoreTrashFile(
  api: SiYuanClient,
  rec: GalleryTrashRecord,
): Promise<{ ok: boolean; restoredName?: string; newKey?: string; error?: string }> {
  const { readDir, mkdir, renameFile, putFile, removeFile } = requireFileApis(api);
  const album = rec.album || GALLERY_DEFAULT_ALBUM;
  const targetDir = `${GALLERY_ROOT}/${album}`;
  await mkdir(targetDir);
  const entries = (await readDir(targetDir)) ?? [];
  const existingLower = new Set(entries.filter((e) => !e.isDir).map((e) => e.name.toLowerCase()));
  const restoredName = pickUniqueFileName(existingLower, rec.name);
  const fromPath = trashDiskPath(rec.file);
  const toPath = `${targetDir}/${restoredName}`;

  let ok = await renameFile(fromPath, toPath);
  if (!ok) {
    try {
      const res = await fetch(encodeTrashUrl(rec.file));
      if (res.ok) {
        const blob = await res.blob();
        const up = await putFile(toPath, blob, restoredName);
        if (up.ok) {
          await removeFile(fromPath);
          ok = true;
        }
      }
    } catch {
      ok = false;
    }
  }
  if (!ok) return { ok: false, error: '还原文件失败' };
  return {
    ok: true,
    restoredName,
    newKey: albumItemKey(album, restoredName),
  };
}

export async function permanentDeleteTrashFile(
  api: SiYuanClient,
  rec: GalleryTrashRecord,
): Promise<boolean> {
  const { removeFile } = requireFileApis(api);
  return removeFile(trashDiskPath(rec.file));
}

export async function deleteAlbumFilesToTrash(
  api: SiYuanClient,
  album: GalleryAlbumSummary,
): Promise<{ records: GalleryTrashRecord[]; trashedOldKeys: string[]; removedDir: boolean }> {
  const { removeFile } = requireFileApis(api);
  const records: GalleryTrashRecord[] = [];
  const trashedOldKeys: string[] = [];

  for (const file of album.files) {
    const res = await trashMediaFile(api, file);
    if (res.ok && res.record) {
      records.push(res.record);
      trashedOldKeys.push(file.key);
    }
  }

  let removedDir = false;
  if (records.length === album.files.length) {
    removedDir = await removeFile(`${GALLERY_ROOT}/${album.name}`);
  }
  return { records, trashedOldKeys, removedDir };
}

export function buildMarkdownEmbed(item: GalleryMediaItem): string {
  const cleanUrl = item.url.split('?')[0];
  return `![${getBaseName(item.name)}](${cleanUrl})`;
}

export async function insertMediaToActiveNote(
  api: SiYuanClient,
  item: GalleryMediaItem,
): Promise<{ mode: 'inserted' | 'copied' | 'failed'; message: string }> {
  const md = buildMarkdownEmbed(item);
  try {
    let rootId = '';
    const maybeGetActive = (siyuanModule as Record<string, unknown>).getActiveEditor;
    if (typeof maybeGetActive === 'function') {
      const ed = (maybeGetActive as () => { protyle?: { block?: { rootID?: string } } } | null)();
      rootId = ed?.protyle?.block?.rootID ?? '';
    }
    if (!rootId && typeof document !== 'undefined') {
      const el = document.querySelector(
        '.layout__center .protyle:not(.fn__none) .protyle-wysiwyg[data-node-id]',
      ) as HTMLElement | null;
      rootId = el?.dataset?.nodeId ?? '';
    }
    if (rootId && api.appendMarkdownBlock) {
      const ok = await api.appendMarkdownBlock(rootId, md);
      if (ok) {
        return { mode: 'inserted', message: '已插入到当前笔记末尾' };
      }
    }
  } catch {
    // Fall back to clipboard
  }
  const copied = await copyToClipboard(md);
  if (copied) {
    return { mode: 'copied', message: '未找到正在编辑的笔记，已复制 Markdown' };
  }
  return { mode: 'failed', message: '未找到正在编辑的笔记' };
}

export async function fetchItemExif(
  item: GalleryMediaItem,
  signal?: AbortSignal,
): Promise<GalleryExifInfo | null> {
  if (item.isVideo || !isJpegFile(item.name)) return null;
  try {
    const res = await fetch(item.url, { headers: { Range: 'bytes=0-262143' }, signal });
    if (!res.ok && res.status !== 206) return null;
    const buf = await res.arrayBuffer();
    return parseExifBuffer(buf.slice(0, 262144));
  } catch {
    return null;
  }
}

export async function preloadMissingExif(
  items: GalleryMediaItem[],
  existingExif: Record<string, GalleryExifInfo>,
  onBatch: (found: Record<string, GalleryExifInfo>) => void,
  signal?: AbortSignal,
  maxCount = 60,
): Promise<void> {
  const targets = items
    .filter(
      (it) =>
        it.source !== 'trash' &&
        !it.isVideo &&
        isJpegFile(it.name) &&
        !Object.prototype.hasOwnProperty.call(existingExif, it.key),
    )
    .slice(0, maxCount);
  if (targets.length === 0) return;

  const found: Record<string, GalleryExifInfo> = {};
  const queue = targets.slice();
  const worker = async () => {
    while (queue.length > 0) {
      if (signal?.aborted) return;
      const item = queue.shift();
      if (!item) return;
      const exif = await fetchItemExif(item, signal);
      if (signal?.aborted) return;
      found[item.key] = exif ?? {};
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (!signal?.aborted && Object.keys(found).length > 0) {
    onBatch(found);
  }
}

export function relabelNoteAssetsWithNotebooks(
  items: GalleryMediaItem[],
  notebooks: SiYuanNotebook[],
): GalleryMediaItem[] {
  if (!notebooks || notebooks.length === 0) return items;
  const nbMap = new Map(notebooks.map((n) => [n.id, n.name]));
  const closedNbIds = new Set(notebooks.filter((n) => n.closed).map((n) => n.id));
  const out: GalleryMediaItem[] = [];
  for (const item of items) {
    if (item.source !== 'note') {
      out.push(item);
      continue;
    }
    const refs = item.noteRefs ?? [];
    if (refs.length === 0) {
      out.push(item);
      continue;
    }
    const openRefs = refs
      .filter((r) => !r.box || !closedNbIds.has(r.box))
      .map((r) => {
        const nextNb = nbMap.get(r.box) ?? r.notebookName;
        return nextNb === r.notebookName ? r : { ...r, notebookName: nextNb };
      });
    if (openRefs.length === 0) continue;
    const primaryNb = openRefs[0]?.notebookName || '笔记附件';
    out.push({
      ...item,
      album: primaryNb,
      noteRefs: openRefs,
    });
  }
  return out;
}

export async function fetchGalleryTotalCount(
  api: SiYuanClient,
  notebooks: SiYuanNotebook[] = [],
): Promise<number> {
  try {
    const likeClause = NOTE_MEDIA_EXTS.map((ext) => `LOWER(a.path) LIKE '%.${ext}%'`).join(' OR ');
    const stmt = `SELECT DISTINCT a.path AS path, b.box AS box FROM assets a INNER JOIN blocks b ON a.root_id = b.id AND b.type = 'd' WHERE (${likeClause}) LIMIT 5000`;
    const countCuratedReadOnly = async (): Promise<number> => {
      if (!api.readDir) return 0;
      const dirs = await api.readDir(GALLERY_ROOT);
      if (!dirs) return 0;
      const albumNames = dirs
        .filter((d) => d.isDir && d.name !== GALLERY_TRASH_DIR)
        .map((d) => d.name);
      const counts = await Promise.all(
        albumNames.map(async (name) => {
          const entries = await api.readDir!(`${GALLERY_ROOT}/${name}`);
          if (!entries) return 0;
          return entries.filter((it) => !it.isDir && isSupportedMediaFile(it.name)).length;
        }),
      );
      return counts.reduce((acc, n) => acc + n, 0);
    };
    const [curatedCount, noteRows] = await Promise.all([
      countCuratedReadOnly().catch(() => 0),
      api.sql<{ path: string; box?: string }>(stmt).catch(() => []),
    ]);
    const closedNbIds = new Set(notebooks.filter((n) => n.closed).map((n) => n.id));
    const notePaths = new Set<string>();
    for (const row of noteRows) {
      if (row.box && closedNbIds.has(row.box)) continue;
      const rawPath = String(row.path ?? '').trim();
      if (!rawPath || /^https?:\/\//i.test(rawPath) || rawPath.includes('public/sph-gallery/')) {
        continue;
      }
      const cleanPath = stripTrailingAssetQuery(rawPath).replace(/^\/+/, '');
      const seg = cleanPath.split('/').pop() || cleanPath;
      let fileName = seg;
      try {
        fileName = decodeURIComponent(seg);
      } catch {
        // keep raw segment
      }
      if (!isSupportedMediaFile(fileName)) continue;
      notePaths.add(cleanPath);
    }
    return curatedCount + notePaths.size;
  } catch {
    return 0;
  }
}

export async function fetchItemFileSize(
  item: GalleryMediaItem,
  signal?: AbortSignal,
): Promise<number | null> {
  try {
    // SiYuan serves `/assets/` with 404 on HEAD; use a 1-byte Range GET to read total size safely.
    const res = await fetch(item.url, { headers: { Range: 'bytes=0-0' }, signal });
    const status = res.status;
    const range = status === 206 ? res.headers.get('content-range') || '' : '';
    const rawLen = status === 200 ? res.headers.get('content-length') : null;
    void res.body?.cancel?.();

    if (status === 206) {
      const match = /\/(\d+)\s*$/.exec(range);
      if (match) {
        const total = Number(match[1]);
        if (Number.isFinite(total) && total >= 0) return total;
      }
      return null;
    }
    if (status === 200) {
      const len = rawLen ? Number(rawLen) : NaN;
      if (Number.isFinite(len) && len >= 0) return len;
    }
    return null;
  } catch {
    return null;
  }
}

export async function scanDuplicateImages(
  items: GalleryMediaItem[],
  cachedHashes: Record<string, string>,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{
  groups: GalleryDuplicateGroup[];
  newHashes: Record<string, string>;
  newFileSizes: Record<string, number>;
}> {
  const images = items.filter((it) => it.source === 'album' && isImageFile(it.name));
  const hashMap = new Map<string, GalleryMediaItem[]>();
  const newHashes: Record<string, string> = {};
  const newFileSizes: Record<string, number> = {};
  const queue = images.slice();
  let done = 0;

  const worker = async () => {
    while (queue.length > 0) {
      if (signal?.aborted) return;
      const item = queue.shift();
      if (!item) break;
      try {
        let hash = cachedHashes[item.key];
        if (!hash) {
          const res = await fetch(item.url, { signal });
          if (res.ok) {
            const buf = await res.arrayBuffer();
            if (signal?.aborted) return;
            const digest = await sha256Hex(buf);
            hash = `${buf.byteLength}:${digest}`;
            newHashes[item.key] = hash;
            newFileSizes[item.key] = buf.byteLength;
          }
        }
        if (hash) {
          const list = hashMap.get(hash) ?? [];
          list.push(item);
          hashMap.set(hash, list);
        }
      } catch {
        if (signal?.aborted) return;
        // Skip unreadable files cleanly
      }
      done++;
      onProgress?.(done, images.length);
    }
  };

  await Promise.all([worker(), worker(), worker()]);

  const groups: GalleryDuplicateGroup[] = [];
  for (const [hash, groupItems] of hashMap.entries()) {
    if (groupItems.length > 1) {
      groups.push({ hash, items: groupItems });
    }
  }
  return { groups, newHashes, newFileSizes };
}

export function isAiConfigured(ai?: Partial<GalleryAiConfig>): boolean {
  const endpoint = ai?.endpoint?.trim() ?? '';
  const model = ai?.model?.trim() ?? '';
  if (!endpoint || !model) return false;
  if (ai?.key?.trim()) return true;
  return /(^|\/\/)(localhost|127\.0\.0\.1)(:|\/|$)/i.test(endpoint);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片数据失败'));
    reader.readAsDataURL(blob);
  });
}

export async function analyzeImageWithAi(
  item: GalleryMediaItem,
  aiConfig: GalleryAiConfig,
  opts: { ocrOnly?: boolean } = {},
): Promise<GalleryAiVisionResult> {
  if (item.isVideo || !isImageFile(item.name)) {
    throw new Error('仅支持识别图片文件');
  }
  if (!isAiConfigured(aiConfig)) {
    throw new Error('请先配置 AI 识图接口');
  }
  const endpoint = (aiConfig.endpoint || DEFAULT_GALLERY_AI.endpoint).trim().replace(/\/+$/, '');
  const imgRes = await fetch(item.url);
  if (!imgRes.ok) {
    throw new Error('读取图片失败');
  }
  const blob = await imgRes.blob();
  if (blob.size > MAX_AI_IMAGE_BYTES) {
    throw new Error('图片超过 12MB，请先裁剪或压缩后再识别');
  }
  const dataUrl = await blobToDataUrl(blob);

  const prompt = opts.ocrOnly
    ? '请逐行原样提取这张图片中的所有文字，只返回 JSON：{"ocr":"提取到的文字，没有就是空字符串"}'
    : '请用中文分析这张图片，只返回一个 JSON 对象，不要 Markdown 代码块，格式：{"tags":["3到8个简短中文标签"],"description":"一句不超过60字的中文描述","ocr":"图中所有文字，没有就空字符串"}';

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), AI_TIMEOUT_MS) : null;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (aiConfig.key?.trim()) {
      headers.Authorization = `Bearer ${aiConfig.key.trim()}`;
    }
    const res = await fetch(`${endpoint}/chat/completions`, {
      method: 'POST',
      headers,
      signal: ctrl?.signal,
      body: JSON.stringify({
        model: aiConfig.model || DEFAULT_GALLERY_AI.model,
        temperature: 0.2,
        max_tokens: 900,
        messages: [
          { role: 'system', content: '你是图片整理助手，只输出 JSON。' },
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
      }),
    });
    const json = (await res.json().catch(() => null)) as {
      error?: { message?: string };
      message?: string;
      choices?: Array<{ message?: { content?: string | Array<{ text?: string } | string> } }>;
    } | null;
    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || `接口返回 HTTP ${res.status}`);
    }
    const rawContent = json?.choices?.[0]?.message?.content;
    const text = Array.isArray(rawContent)
      ? rawContent.map((c) => (typeof c === 'string' ? c : c.text || '')).join('')
      : typeof rawContent === 'string'
        ? rawContent
        : '';
    if (!text) throw new Error('AI 接口返回内容为空');
    const parsed = parseAiVisionJson(text);
    if (!parsed) throw new Error('AI 返回的内容不是合法 JSON');
    return parsed;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runOcrForItem(
  item: GalleryMediaItem,
  aiConfig: GalleryAiConfig,
): Promise<{ text: string; via: 'local' | 'ai' }> {
  if (item.isVideo || !isImageFile(item.name)) {
    throw new Error('仅支持识别图片文字');
  }
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : null;
  const TextDetectorCtor = win?.TextDetector as
    | (new () => { detect: (img: ImageBitmap) => Promise<Array<{ rawText?: string }>> })
    | undefined;
  if (typeof TextDetectorCtor === 'function' && typeof createImageBitmap === 'function') {
    try {
      const blob = await fetch(item.url).then((r) => r.blob());
      const bmp = await createImageBitmap(blob);
      const det = new TextDetectorCtor();
      const blocks = await det.detect(bmp);
      bmp.close?.();
      const text = blocks.map((b) => b.rawText || '').filter(Boolean).join('\n').trim();
      if (text) return { text, via: 'local' };
    } catch {
      // Fallback to AI Vision
    }
  }
  if (isAiConfigured(aiConfig)) {
    const res = await analyzeImageWithAi(item, aiConfig, { ocrOnly: true });
    return { text: res.ocr ?? '', via: 'ai' };
  }
  throw new Error('当前环境不支持本地 OCR，请先配置 AI 识图接口，或手动编辑文字');
}
