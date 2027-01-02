import { describe, expect, it } from 'vitest';
import { parseExifBuffer, sha256Hex } from '../../src/domain/exifParser';
import {
  buildBatchRenamePlan,
  countActiveFilters,
  createDefaultGalleryMeta,
  distributeMasonryColumns,
  filterAndSortGalleryItems,
  groupItemsByMonth,
  moveGalleryMetaKey,
  normalizeGalleryMeta,
  normalizeNoteAssetUrl,
  parseAiVisionJson,
  pickUniqueFileName,
  pruneOrphanGalleryMeta,
  sanitizeFileName,
  validateAlbumName,
} from '../../src/domain/galleryLogic';
import {
  DEFAULT_GALLERY_FILTER,
  type GalleryMediaItem,
} from '../../src/domain/galleryTypes';

function makeAlbumItem(
  name: string,
  album: string,
  updated: number,
  isVideo = false,
): GalleryMediaItem {
  return {
    key: `${album}/${name}`,
    source: 'album',
    name,
    album,
    url: `/public/sph-gallery/${encodeURIComponent(album)}/${encodeURIComponent(name)}`,
    diskPath: `/data/public/sph-gallery/${album}/${name}`,
    updated,
    isVideo,
  };
}

function buildMinimalJpegWithExif(): ArrayBuffer {
  // Minimal little-endian TIFF/EXIF header with Make ("Canon") and Model ("Canon EOS R6")
  const tiff = new Uint8Array(96);
  const view = new DataView(tiff.buffer);
  // "II" little-endian
  tiff[0] = 0x49;
  tiff[1] = 0x49;
  view.setUint16(2, 0x002a, true);
  view.setUint32(4, 8, true); // IFD0 at offset 8

  // IFD0: 2 entries (Make + Model)
  view.setUint16(8, 2, true);
  // Entry 0: Make (0x010F), ASCII (2), count 6, offset 40
  view.setUint16(10, 0x010f, true);
  view.setUint16(12, 2, true);
  view.setUint32(14, 6, true);
  view.setUint32(18, 40, true);
  // Entry 1: Model (0x0110), ASCII (2), count 13, offset 48
  view.setUint16(22, 0x0110, true);
  view.setUint16(24, 2, true);
  view.setUint32(26, 13, true);
  view.setUint32(30, 48, true);
  // Next IFD = 0
  view.setUint32(34, 0, true);

  const enc = new TextEncoder();
  tiff.set(enc.encode('Canon\0'), 40);
  tiff.set(enc.encode('Canon EOS R6\0'), 48);

  const app1PayloadLen = 6 + tiff.length;
  const app1LenField = 2 + app1PayloadLen;
  const out = new Uint8Array(2 + 2 + app1LenField + 2);
  const ov = new DataView(out.buffer);
  out[0] = 0xff;
  out[1] = 0xd8; // SOI
  out[2] = 0xff;
  out[3] = 0xe1; // APP1
  ov.setUint16(4, app1LenField, false);
  out.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6); // Exif\0\0
  out.set(tiff, 12);
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9; // EOI
  return out.buffer;
}

describe('galleryLogic & exifParser', () => {
  it('sanitizes filenames, validates album names, and avoids collisions', () => {
    expect(sanitizeFileName('..bad:/name?.png ')).toBe('bad__name_.png');
    expect(validateAlbumName('_trash', [])).toBeTruthy();
    expect(validateAlbumName('旅行', ['旅行'])).toBe('已存在同名相册');
    expect(validateAlbumName('风光', ['旅行'])).toBeNull();

    const existing = new Set(['photo.png', 'photo-2.png']);
    expect(pickUniqueFileName(existing, 'photo.png')).toBe('photo-3.png');
  });

  it('normalizes SiYuan note asset URLs without double-encoding', () => {
    expect(normalizeNoteAssetUrl('assets/my photo.png')).toBe('/assets/my%20photo.png');
    expect(normalizeNoteAssetUrl('/assets/my%20photo.png?x=1')).toBe('/assets/my%20photo.png');
    expect(normalizeNoteAssetUrl('assets/中文/测试 图.webp')).toBe(
      '/assets/%E4%B8%AD%E6%96%87/%E6%B5%8B%E8%AF%95%20%E5%9B%BE.webp',
    );
  });

  it('distributes masonry items chronologically across shortest columns', () => {
    const a = makeAlbumItem('a.png', '默认相册', 400);
    const b = makeAlbumItem('b.png', '默认相册', 300);
    const c = makeAlbumItem('c.png', '默认相册', 200);
    const d = makeAlbumItem('d.png', '默认相册', 100);
    const cols = distributeMasonryColumns(
      [
        { item: a, index: 0 },
        { item: b, index: 1 },
        { item: c, index: 2 },
        { item: d, index: 3 },
      ],
      {
        [a.key]: [100, 200], // tall (ratio 2.0)
        [b.key]: [200, 100], // short (ratio 0.5)
        [c.key]: [200, 100], // short (ratio 0.5)
      },
      2,
    );
    expect(cols).toHaveLength(2);
    // First goes to col 0 (tall), second goes to col 1 (short), third also goes to col 1 because it is still shorter!
    expect(cols[0].map((e) => e.item.name)).toEqual(['a.png']);
    expect(cols[1].map((e) => e.item.name)).toEqual(['b.png', 'c.png', 'd.png']);
  });

  it('filters & searches across tags, description, OCR, EXIF, and note references', () => {
    const a = makeAlbumItem('img1.jpg', '旅行', 200);
    const b = makeAlbumItem('clip.mp4', '默认相册', 300, true);
    const noteItem: GalleryMediaItem = {
      key: 'note:assets/doc-pic.png',
      source: 'note',
      name: 'doc-pic.png',
      album: '学习笔记',
      url: '/assets/doc-pic.png',
      diskPath: '/data/assets/doc-pic.png',
      updated: 500,
      isVideo: false,
      noteRefs: [
        {
          docId: 'doc-1',
          docTitle: '架构设计文档',
          box: 'nb-1',
          notebookName: '学习笔记',
          hpath: '/Tech/Arch',
          updatedAtMs: 500,
        },
      ],
    };

    const meta = createDefaultGalleryMeta();
    meta.favorites[a.key] = true;
    meta.favorites[noteItem.key] = true;
    meta.tags[a.key] = ['日落'];
    meta.tags[noteItem.key] = ['架构'];
    meta.descriptions[a.key] = '海边落日余晖';
    meta.ocr[a.key] = 'HELLO SIYUAN';
    meta.exif[a.key] = { camera: 'Sony A7M4' };

    // Unified `all` scope merges curated albums + note assets
    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'all' },
        activeTag: '',
        search: '',
        filter: DEFAULT_GALLERY_FILTER,
        sort: 'new',
        view: 'masonry',
      }).map((it) => it.key),
    ).toEqual([noteItem.key, b.key, a.key]);

    // Source filter narrows unified `all` scope
    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'all' },
        activeTag: '',
        search: '',
        filter: { ...DEFAULT_GALLERY_FILTER, source: 'album' },
        sort: 'new',
        view: 'masonry',
      }).map((it) => it.key),
    ).toEqual([b.key, a.key]);

    // Cross-source favorites combine album and note items
    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'fav' },
        activeTag: '',
        search: '',
        filter: DEFAULT_GALLERY_FILTER,
        sort: 'new',
        view: 'masonry',
      }).map((it) => it.key),
    ).toEqual([noteItem.key, a.key]);

    // `albums` scope shows strictly curated album items
    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'albums' },
        activeTag: '',
        search: '',
        filter: DEFAULT_GALLERY_FILTER,
        sort: 'new',
        view: 'masonry',
      }).map((it) => it.key),
    ).toEqual([b.key, a.key]);

    // `notebook` scope filters note items by notebook id
    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'notebook', notebookId: 'nb-1' },
        activeTag: '架构',
        search: '',
        filter: DEFAULT_GALLERY_FILTER,
        sort: 'new',
        view: 'masonry',
      }),
    ).toEqual([noteItem]);

    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'all' },
        activeTag: '',
        search: 'siyuan',
        filter: DEFAULT_GALLERY_FILTER,
        sort: 'new',
        view: 'masonry',
      }),
    ).toEqual([a]);

    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'all' },
        activeTag: '',
        search: '',
        filter: { ...DEFAULT_GALLERY_FILTER, format: 'video' },
        sort: 'new',
        view: 'masonry',
      }),
    ).toEqual([b]);

    expect(
      filterAndSortGalleryItems([a, b], [], [noteItem], meta, {
        scope: { type: 'notes' },
        activeTag: '',
        search: '架构设计',
        filter: { ...DEFAULT_GALLERY_FILTER, notebookId: 'nb-1' },
        sort: 'new',
        view: 'masonry',
      }),
    ).toEqual([noteItem]);
  });

  it('groups timeline headers by updated date for new/old sort and EXIF taken date for shotNew/shotOld sort', () => {
    const item = makeAlbumItem('old-shot-new-upload.jpg', '相册A', Date.UTC(2027, 0, 2));
    const meta = createDefaultGalleryMeta();
    meta.exif[item.key] = { taken: Date.UTC(2021, 4, 10) };

    expect(groupItemsByMonth([item], meta, 'new')[0]?.label).toBe('2027年1月');
    expect(groupItemsByMonth([item], meta, 'old')[0]?.label).toBe('2027年1月');
    expect(groupItemsByMonth([item], meta, 'shotNew')[0]?.label).toBe('2021年5月');
    expect(groupItemsByMonth([item], meta, 'shotOld')[0]?.label).toBe('2021年5月');
  });

  it('builds collision-safe batch rename plans', () => {
    const a = makeAlbumItem('b.png', '相册A', 100);
    const b = makeAlbumItem('a.png', '相册A', 100);
    const bad = buildBatchRenamePlan([a, b], '固定名', 1, 3);
    expect(bad.error).toBeTruthy();

    const ok = buildBatchRenamePlan([a, b], '{album}-{n}', 1, 3);
    expect(ok.error).toBeNull();
    expect(ok.plan.map((p) => `${p.item.name}->${p.newName}`)).toEqual([
      'a.png->相册A-001.png',
      'b.png->相册A-002.png',
    ]);
  });

  it('migrates and prunes metadata keys while preserving note: and trash: keys', () => {
    let meta = createDefaultGalleryMeta();
    meta.favorites['A/1.png'] = true;
    meta.covers['A'] = 'A/1.png';
    meta.sizes['note:assets/x.png'] = [800, 600];
    meta.trash.push({ id: 't1', file: 't1__old.png', name: 'old.png', album: 'A', at: 1 });
    meta.tags['trash:t1'] = ['旧图'];
    meta.favorites['ghost/missing.png'] = true;

    meta = moveGalleryMetaKey(meta, 'A/1.png', 'B/2.png');
    expect(meta.favorites['B/2.png']).toBe(true);
    expect(meta.covers['A']).toBe('B/2.png');

    const pruned = pruneOrphanGalleryMeta(meta, new Set(['B/2.png']), new Set(['B']));
    expect(pruned.changed).toBe(true);
    expect(pruned.meta.favorites['ghost/missing.png']).toBeUndefined();
    expect(pruned.meta.sizes['note:assets/x.png']).toEqual([800, 600]);
    expect(pruned.meta.tags['trash:t1']).toEqual(['旧图']);
    expect(pruned.meta.covers['A']).toBeUndefined();
  });

  it('parses AI JSON wrapped in markdown fences', () => {
    const parsed = parseAiVisionJson('```json\n{"tags":["风景","海边"],"description":"夕阳海景","ocr":"2027"}\n```');
    expect(parsed).toEqual({
      tags: ['风景', '海边'],
      description: '夕阳海景',
      ocr: '2027',
    });
    expect(parseAiVisionJson('not json at all')).toBeNull();
  });

  it('normalizes gallery metadata, migrates legacy timeline view to masonry, and rejects non-object corruption', () => {
    const norm = normalizeGalleryMeta({ favorites: { 'a/1.png': true }, ui: { view: 'invalid' } });
    expect(norm.ui.view).toBe('masonry');
    expect(norm.favorites['a/1.png']).toBe(true);
    expect(normalizeGalleryMeta({ ui: { view: 'timeline' } }).ui.view).toBe('masonry');
    expect(() => normalizeGalleryMeta('corrupt')).toThrow();
  });

  it('parses minimal JPEG EXIF header and computes deterministic hash', async () => {
    const exif = parseExifBuffer(buildMinimalJpegWithExif());
    expect(exif?.camera).toBe('Canon EOS R6');

    const data = new TextEncoder().encode('hello-gallery').buffer;
    const h1 = await sha256Hex(data);
    const h2 = await sha256Hex(data);
    expect(h1).toBe(h2);
    expect(h1.length).toBeGreaterThanOrEqual(16);
  });

  it('supports cross-source favOnly/tag filters on notes scope and isolates source/notebookId cleanly', () => {
    const albumImg = makeAlbumItem('a.png', '默认相册', 100);
    const noteImg: GalleryMediaItem = {
      key: 'note:assets/n.png',
      source: 'note',
      name: 'n.png',
      album: '技术',
      url: '/assets/n.png',
      diskPath: '/data/assets/n.png',
      updated: 200,
      isVideo: false,
      noteRefs: [
        {
          docId: 'd1',
          docTitle: '文档',
          box: 'nb-1',
          notebookName: '技术',
          hpath: '/Doc',
          updatedAtMs: 200,
        },
      ],
    };
    const meta = createDefaultGalleryMeta();
    meta.favorites[noteImg.key] = true;
    meta.tags[noteImg.key] = ['笔记标签'];

    const filterWithFavAndNb = {
      ...DEFAULT_GALLERY_FILTER,
      source: 'note' as const,
      favOnly: true,
      tag: 'tagged' as const,
      notebookId: 'nb-1',
    };

    // Notes scope honors favOnly, tag, and notebookId cross-source filters
    expect(
      filterAndSortGalleryItems([albumImg], [], [noteImg], meta, {
        scope: { type: 'notes' },
        activeTag: '',
        search: '',
        filter: filterWithFavAndNb,
        sort: 'new',
        view: 'masonry',
      }),
    ).toEqual([noteImg]);

    // Badge count matches active scope strictly (notes excludes source; all excludes notebookId)
    expect(countActiveFilters(filterWithFavAndNb, 'notes')).toBe(3);
    expect(countActiveFilters(filterWithFavAndNb, 'all')).toBe(3);
    expect(countActiveFilters(filterWithFavAndNb, 'albums')).toBe(2);
  });

  it('avoids unselected disk filename collisions during batch rename planning', () => {
    const sel = makeAlbumItem('a.png', '默认相册', 100);
    const unselected = new Map<string, Set<string>>([
      ['默认相册', new Set(['照片-001.png'])],
    ]);
    const res = buildBatchRenamePlan([sel], '照片-{n}', 1, 3, unselected);
    expect(res.error).toBeNull();
    expect(res.plan[0].newName).toBe('照片-001-2.png');
  });

  it('applies filter.source before slicing to 60 items in recent scope', () => {
    const albumOld = makeAlbumItem('old-album.png', '默认相册', 100);
    const manyNewNotes: GalleryMediaItem[] = Array.from({ length: 65 }, (_, i) => ({
      key: `note:assets/n-${i}.png`,
      source: 'note' as const,
      name: `n-${i}.png`,
      album: '笔记',
      url: `/assets/n-${i}.png`,
      diskPath: `/data/assets/n-${i}.png`,
      updated: 1000 + i,
      isVideo: false,
    }));
    const meta = createDefaultGalleryMeta();

    const filtered = filterAndSortGalleryItems([albumOld], [], manyNewNotes, meta, {
      scope: { type: 'recent' },
      activeTag: '',
      search: '',
      filter: { ...DEFAULT_GALLERY_FILTER, source: 'album' },
      sort: 'new',
      view: 'masonry',
    });
    expect(filtered).toEqual([albumOld]);
  });
});
