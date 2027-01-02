import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import {
  collectNoteAssetToAlbum,
  executeBatchRenameFiles,
  fetchGalleryTotalCount,
  fetchItemFileSize,
  loadCuratedAlbums,
  loadNoteAssets,
  relabelNoteAssetsWithNotebooks,
  restoreTrashFile,
  scanDuplicateImages,
  trashMediaFile,
  uploadMediaFiles,
} from '../../src/services/galleryService';
import { StorageService, type PluginDataAdapter } from '../../src/services/storageService';
import type { SiYuanClient } from '../../src/services/siyuanApi';
import { createDefaultGalleryMeta } from '../../src/domain/galleryLogic';

function makeMockApi(): SiYuanClient {
  return {
    sql: vi.fn().mockResolvedValue([]),
    lsNotebooks: vi.fn().mockResolvedValue([]),
    getNotebookConf: vi.fn().mockResolvedValue({ dailyNoteSavePath: '', dailyNoteTemplatePath: '' }),
    createDailyNote: vi.fn().mockResolvedValue({ id: 'd1' }),
    renderSprig: vi.fn().mockResolvedValue(''),
    createDocWithMd: vi.fn().mockResolvedValue('d2'),
    renderTemplate: vi.fn().mockResolvedValue({ content: '' }),
    prependBlock: vi.fn().mockResolvedValue(undefined),
    setBlockAttrs: vi.fn().mockResolvedValue(undefined),
    getLocalStorage: vi.fn().mockResolvedValue({}),
    setLocalStorageVal: vi.fn().mockResolvedValue(undefined),
    searchDocs: vi.fn().mockResolvedValue([]),
    readDir: vi.fn().mockResolvedValue(null),
    mkdir: vi.fn().mockResolvedValue(true),
    putFile: vi.fn().mockResolvedValue({ ok: true }),
    removeFile: vi.fn().mockResolvedValue(true),
    renameFile: vi.fn().mockResolvedValue(true),
    appendMarkdownBlock: vi.fn().mockResolvedValue(true),
  };
}

describe('galleryService & galleryMeta storage', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('auto-creates gallery root and default album while ignoring _trash directory', async () => {
    const api = makeMockApi();
    (api.readDir as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce([]);

    const first = await loadCuratedAlbums(api);
    expect(api.mkdir).toHaveBeenCalledWith('/data/public/sph-gallery');
    expect(api.mkdir).toHaveBeenCalledWith('/data/public/sph-gallery/默认相册');
    expect(first.albums.map((a) => a.name)).toEqual(['默认相册']);

    (api.readDir as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([
        { name: '_trash', isDir: true, updated: 1 },
        { name: '风景', isDir: true, updated: 1 },
      ])
      .mockResolvedValueOnce([
        { name: 'lake.png', isDir: false, updated: 1700000000000 },
        { name: 'notes.txt', isDir: false, updated: 1700000000000 },
      ]);
    const loaded = await loadCuratedAlbums(api);
    expect(loaded.albums.map((a) => a.name)).toEqual(['风景']);
    expect(loaded.allItems.map((i) => i.name)).toEqual(['lake.png']);
  });

  it('deduplicates note assets referenced by multiple documents', async () => {
    const api = makeMockApi();
    (api.sql as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      {
        path: 'assets/diagram.png',
        root_id: 'doc-1',
        doc_title: '文档一',
        box: 'nb-1',
        hpath: '/A/Doc1',
        updated: '20261201120000',
      },
      {
        path: 'assets/diagram.png',
        root_id: 'doc-2',
        doc_title: '文档二',
        box: 'nb-2',
        hpath: '/B/Doc2',
        updated: '20261202120000',
      },
      {
        path: 'public/sph-gallery/默认相册/ignored.png',
        root_id: 'doc-1',
        doc_title: '文档一',
        box: 'nb-1',
        hpath: '/A/Doc1',
        updated: '20261202120000',
      },
    ]);

    const items = await loadNoteAssets(api, [
      { id: 'nb-1', name: '工作', icon: '', closed: false },
      { id: 'nb-2', name: '生活', icon: '', closed: false },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].noteRefs?.map((r) => r.docId)).toEqual(['doc-2', 'doc-1']);
    expect(items[0].url).toBe('/assets/diagram.png');
  });

  it('uploads supported media with collision-safe names and skips unsupported files', async () => {
    const api = makeMockApi();
    (api.readDir as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { name: 'shot.png', isDir: false, updated: 1 },
    ]);
    const files = [
      new File(['abc'], 'shot.png', { type: 'image/png' }),
      new File(['xyz'], 'readme.pdf', { type: 'application/pdf' }),
    ];
    const res = await uploadMediaFiles(api, '默认相册', files);
    expect(res.uploadedCount).toBe(1);
    expect(res.skippedCount).toBe(1);
    expect(res.uploadedKeys).toEqual(['默认相册/shot-2.png']);
  });

  it('moves files to trash with copy+remove fallback and restores them cleanly', async () => {
    const api = makeMockApi();
    (api.renameFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce(false);
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      blob: async () => new Blob(['img'], { type: 'image/png' }),
    }) as unknown as typeof fetch;

    const trashed = await trashMediaFile(api, {
      key: '默认相册/a.png',
      source: 'album',
      name: 'a.png',
      album: '默认相册',
      url: '/public/sph-gallery/%E9%BB%98%E8%AE%A4%E7%9B%B8%E5%86%8C/a.png',
      diskPath: '/data/public/sph-gallery/默认相册/a.png',
      updated: 1,
      isVideo: false,
    });
    expect(trashed.ok).toBe(true);
    expect(api.putFile).toHaveBeenCalled();
    expect(api.removeFile).toHaveBeenCalled();

    (api.readDir as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { name: 'a.png', isDir: false, updated: 1 },
    ]);
    (api.renameFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce(true);
    const restored = await restoreTrashFile(api, trashed.record!);
    expect(restored.ok).toBe(true);
    expect(restored.restoredName).toBe('a-2.png');
  });

  it('collects a note asset into a curated album and detects duplicate images by hash', async () => {
    const api = makeMockApi();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      blob: async () => new Blob(['same-bytes'], { type: 'image/png' }),
      arrayBuffer: async () => new TextEncoder().encode('same-bytes').buffer,
    }) as unknown as typeof fetch;

    (api.readDir as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    const collected = await collectNoteAssetToAlbum(
      api,
      {
        key: 'note:assets/pic.png',
        source: 'note',
        name: 'pic.png',
        album: '笔记',
        url: '/assets/pic.png',
        diskPath: '/data/assets/pic.png',
        updated: 1,
        isVideo: false,
      },
      '灵感库',
    );
    expect(collected.ok).toBe(true);
    expect(collected.newKey).toBe('灵感库/pic.png');

    const dupRes = await scanDuplicateImages(
      [
        {
          key: 'A/1.png',
          source: 'album',
          name: '1.png',
          album: 'A',
          url: '/public/sph-gallery/A/1.png',
          diskPath: '/data/public/sph-gallery/A/1.png',
          updated: 1,
          isVideo: false,
        },
        {
          key: 'B/2.png',
          source: 'album',
          name: '2.png',
          album: 'B',
          url: '/public/sph-gallery/B/2.png',
          diskPath: '/data/public/sph-gallery/B/2.png',
          updated: 1,
          isVideo: false,
        },
      ],
      {},
    );
    expect(dupRes.groups).toHaveLength(1);
    expect(dupRes.groups[0].items).toHaveLength(2);
  });

  it('persists gallery-meta.json and includes it in backup export/import', async () => {
    const files = new Map<string, unknown>();
    const adapter: PluginDataAdapter = {
      async loadData(name) {
        const val = files.get(name);
        return val === undefined ? null : structuredClone(val);
      },
      async saveData(name, data) {
        files.set(name, structuredClone(data));
      },
    };
    const storage = new StorageService(adapter);
    const meta = createDefaultGalleryMeta();
    meta.favorites['默认相册/hero.png'] = true;
    await storage.saveGalleryMeta(meta);

    const bundle = await storage.exportAllData();
    expect(bundle.galleryMeta?.favorites['默认相册/hero.png']).toBe(true);

    files.clear();
    await storage.importAllData(bundle);
    const restored = await storage.loadGalleryMeta();
    expect(restored.favorites['默认相册/hero.png']).toBe(true);
  });

  it('serializes loadGalleryMeta behind queued saveGalleryMeta writes to avoid stale reads', async () => {
    let disk: unknown = { version: 1, favorites: { 'old/a.png': true } };
    let resolveSave!: () => void;
    let markSaveStarted!: () => void;
    const saveStarted = new Promise<void>((resolve) => {
      markSaveStarted = resolve;
    });
    const adapter: PluginDataAdapter = {
      async loadData() {
        return structuredClone(disk);
      },
      async saveData(_name, data) {
        markSaveStarted();
        await new Promise<void>((resolve) => {
          resolveSave = () => {
            disk = structuredClone(data);
            resolve();
          };
        });
      },
    };
    const storage = new StorageService(adapter);
    const updated = createDefaultGalleryMeta();
    updated.favorites['new/b.png'] = true;

    const savePromise = storage.saveGalleryMeta(updated);
    const loadPromise = storage.loadGalleryMeta();
    await saveStarted;
    resolveSave();
    await savePromise;
    const loaded = await loadPromise;
    expect(loaded.favorites['new/b.png']).toBe(true);
    expect(loaded.favorites['old/a.png']).toBeUndefined();
  });

  it('handles chained batch rename collisions via two-phase temp names', async () => {
    const diskFiles = new Set(['a.png', '照片-001.png', '照片-002.png']);
    const api = makeMockApi();
    (api.readDir as ReturnType<typeof vi.fn>).mockImplementation(async () =>
      Array.from(diskFiles).map((name) => ({ name, isDir: false, updated: 1 })),
    );
    (api.renameFile as ReturnType<typeof vi.fn>).mockImplementation(
      async (from: string, to: string) => {
        const fromName = from.split('/').pop()!;
        const toName = to.split('/').pop()!;
        if (!diskFiles.has(fromName) || diskFiles.has(toName)) return false;
        diskFiles.delete(fromName);
        diskFiles.add(toName);
        return true;
      },
    );

    const make = (name: string) => ({
      key: `默认相册/${name}`,
      source: 'album' as const,
      name,
      album: '默认相册',
      url: `/public/sph-gallery/默认相册/${encodeURIComponent(name)}`,
      diskPath: `/data/public/sph-gallery/默认相册/${name}`,
      updated: 1,
      isVideo: false,
    });

    const res = await executeBatchRenameFiles(api, [
      { item: make('a.png'), newName: '照片-001.png' },
      { item: make('照片-001.png'), newName: '照片-002.png' },
      { item: make('照片-002.png'), newName: '照片-003.png' },
    ]);
    expect(res.failedCount).toBe(0);
    expect(res.renamed.map((r) => r.newName)).toEqual([
      '照片-001.png',
      '照片-002.png',
      '照片-003.png',
    ]);
    expect(Array.from(diskFiles).sort()).toEqual(['照片-001.png', '照片-002.png', '照片-003.png']);
  });

  it('deduplicates query-string note assets and skips closed notebooks', async () => {
    const api = makeMockApi();
    (api.sql as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      {
        path: 'assets/shot.png?v=1',
        root_id: 'doc-1',
        doc_title: '文档一',
        box: 'nb-open',
        hpath: '/Open',
        updated: '20261202120000',
      },
      {
        path: 'assets/shot.png',
        root_id: 'doc-2',
        doc_title: '文档二',
        box: 'nb-open',
        hpath: '/Open2',
        updated: '20261201120000',
      },
      {
        path: 'assets/hidden.png',
        root_id: 'doc-3',
        doc_title: '关闭文档',
        box: 'nb-closed',
        hpath: '/Closed',
        updated: '20261203120000',
      },
    ]);
    const items = await loadNoteAssets(api, [
      { id: 'nb-open', name: '开启', icon: '', closed: false },
      { id: 'nb-closed', name: '关闭', icon: '', closed: true },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].name).toBe('shot.png');
    expect(items[0].noteRefs?.map((r) => r.docId)).toEqual(['doc-1', 'doc-2']);
  });

  it('fetches file size via Range GET 206 and falls back to 200 Content-Length (never HEAD)', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        status: 206,
        ok: true,
        headers: { get: (k: string) => (k.toLowerCase() === 'content-range' ? 'bytes 0-0/45678' : null) },
      })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        headers: { get: (k: string) => (k.toLowerCase() === 'content-length' ? '1234' : null) },
      });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const noteItem = {
      key: 'note:assets/a.png',
      source: 'note' as const,
      name: 'a.png',
      album: '技术',
      url: '/assets/a.png',
      diskPath: '/data/assets/a.png',
      updated: 1,
      isVideo: false,
    };
    expect(await fetchItemFileSize(noteItem)).toBe(45678);
    expect(fetchMock.mock.calls[0][1]).toEqual({ headers: { Range: 'bytes=0-0' } });
    expect(await fetchItemFileSize(noteItem)).toBe(1234);
  });

  it('relabels note assets when notebooks arrive late and counts dual-source gallery total', async () => {
    const raw = [
      {
        key: 'note:assets/a.png',
        source: 'note' as const,
        name: 'a.png',
        album: '笔记附件',
        url: '/assets/a.png',
        diskPath: '/data/assets/a.png',
        updated: 1,
        isVideo: false,
        noteRefs: [
          { docId: 'd1', docTitle: 'Doc', box: 'nb-1', notebookName: '', hpath: '/Doc', updatedAtMs: 1 },
        ],
      },
      {
        key: 'note:assets/closed.png',
        source: 'note' as const,
        name: 'closed.png',
        album: '笔记附件',
        url: '/assets/closed.png',
        diskPath: '/data/assets/closed.png',
        updated: 1,
        isVideo: false,
        noteRefs: [
          { docId: 'd2', docTitle: 'Closed', box: 'nb-closed', notebookName: '', hpath: '/Closed', updatedAtMs: 1 },
        ],
      },
    ];
    const relabeled = relabelNoteAssetsWithNotebooks(raw, [
      { id: 'nb-1', name: '技术本', icon: '', closed: false },
      { id: 'nb-closed', name: '已关闭', icon: '', closed: true },
    ]);
    expect(relabeled).toHaveLength(1);
    expect(relabeled[0].album).toBe('技术本');
    expect(relabeled[0].noteRefs?.[0].notebookName).toBe('技术本');

    const api = makeMockApi();
    (api.readDir as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([{ name: '默认相册', isDir: true, updated: 1 }])
      .mockResolvedValueOnce([{ name: 'p1.png', isDir: false, updated: 1 }]);
    (api.sql as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { path: 'assets/a.png', box: 'nb-1' },
      { path: 'assets/a.png?v=1', box: 'nb-1' },
      { path: 'assets/closed.png', box: 'nb-closed' },
      { path: 'public/sph-gallery/默认相册/p1.png', box: 'nb-1' },
    ]);
    const total = await fetchGalleryTotalCount(api, [
      { id: 'nb-1', name: '技术本', icon: '', closed: false },
      { id: 'nb-closed', name: '已关闭', icon: '', closed: true },
    ]);
    expect(total).toBe(2); // 1 curated + 1 unique open note asset

    // Pure read-only guarantee: missing gallery root must NOT invoke mkdir
    const readOnlyApi = makeMockApi();
    (readOnlyApi.readDir as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    (readOnlyApi.sql as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    expect(await fetchGalleryTotalCount(readOnlyApi, [])).toBe(0);
    expect(readOnlyApi.mkdir).not.toHaveBeenCalled();
  });

  it('fetchItemFileSize returns null for 206 missing/wildcard Content-Range and cancels 200 body', async () => {
    const cancelSpy = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        status: 206,
        ok: true,
        headers: {
          get: (k: string) =>
            k.toLowerCase() === 'content-range'
              ? 'bytes 0-0/*'
              : k.toLowerCase() === 'content-length'
                ? '1'
                : null,
        },
        body: { cancel: cancelSpy },
      })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        headers: { get: (k: string) => (k.toLowerCase() === 'content-length' ? '9876' : null) },
        body: { cancel: cancelSpy },
      });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const noteItem = {
      key: 'note:assets/b.png',
      source: 'note' as const,
      name: 'b.png',
      album: '技术',
      url: '/assets/b.png',
      diskPath: '/data/assets/b.png',
      updated: 1,
      isVideo: false,
    };
    expect(await fetchItemFileSize(noteItem)).toBeNull();
    expect(await fetchItemFileSize(noteItem)).toBe(9876);
    expect(cancelSpy).toHaveBeenCalledTimes(2);
  });
});
