import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { GalleryPage } from '../../src/components/gallery/GalleryPage';
import { GalleryImageEditorModal } from '../../src/components/gallery/GalleryImageEditorModal';
import { GalleryLightbox } from '../../src/components/gallery/GalleryLightbox';
import { createDefaultGalleryMeta } from '../../src/domain/galleryLogic';
import { StorageService, type PluginDataAdapter } from '../../src/services/storageService';
import type { SiYuanClient } from '../../src/services/siyuanApi';

function createMemoryStorage() {
  const files = new Map<string, unknown>();
  const adapter: PluginDataAdapter = {
    async loadData(name: string) {
      const val = files.get(name);
      return val === undefined ? null : structuredClone(val);
    },
    async saveData(name: string, data: unknown) {
      files.set(name, structuredClone(data));
    },
  };
  return { storage: new StorageService(adapter), files };
}

function createGalleryMockApi(): SiYuanClient {
  return {
    sql: vi.fn().mockImplementation(async (stmt: string) => {
      if (stmt.includes('FROM assets')) {
        return [
          {
            path: 'assets/arch.png',
            root_id: 'doc-arch-1',
            doc_title: '系统架构笔记',
            box: 'nb-1',
            hpath: '/Tech/Arch',
            updated: '20261220100000',
          },
        ];
      }
      return [];
    }),
    lsNotebooks: vi.fn().mockResolvedValue([{ id: 'nb-1', name: '技术', icon: '', closed: false }]),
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
    readDir: vi.fn().mockImplementation(async (path: string) => {
      if (path === '/data/public/sph-gallery') {
        return [{ name: '默认相册', isDir: true, updated: 1700000000000 }];
      }
      if (path === '/data/public/sph-gallery/默认相册') {
        return [
          { name: 'sunset.png', isDir: false, updated: 1700000002000 },
          { name: 'mountain.png', isDir: false, updated: 1700000001000 },
        ];
      }
      return [];
    }),
    mkdir: vi.fn().mockResolvedValue(true),
    putFile: vi.fn().mockResolvedValue({ ok: true }),
    removeFile: vi.fn().mockResolvedValue(true),
    renameFile: vi.fn().mockResolvedValue(true),
    appendMarkdownBlock: vi.fn().mockResolvedValue(true),
  };
}

describe('GalleryPage integration', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => '1024' },
      arrayBuffer: async () => new TextEncoder().encode('img-bytes').buffer,
      blob: async () => new Blob(['img-bytes'], { type: 'image/png' }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('defaults to masonry view, opens lightbox with keyboard navigation, and closes on Esc', async () => {
    const { storage } = createMemoryStorage();
    const api = createGalleryMockApi();
    const openDoc = vi.fn();
    const portalRoot = document.createElement('div');
    document.body.appendChild(portalRoot);

    render(
      <GalleryPage
        api={api}
        storage={storage}
        notebooks={[{ id: 'nb-1', name: '技术', icon: '', closed: false }]}
        openDoc={openDoc}
        portalContainer={portalRoot}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('sunset')).toBeInTheDocument();
      expect(screen.getByText('mountain')).toBeInTheDocument();
      // Parallel dual-source load surfaces note asset immediately in unified `全部图片`
      expect(screen.getByText('arch')).toBeInTheDocument();
    });

    // Header summarizes both sources clearly
    expect(screen.getByText('共 3 项（相册 2 · 笔记 1）')).toBeInTheDocument();

    // Default view tab should be 瀑布流 (with 3 unified modes, no separate 时间线) and switcher sits left of search
    const viewList = screen.getByRole('tablist', { name: '视图模式' });
    const tabs = within(viewList).getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(screen.getByRole('tab', { name: '瀑布流' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('tab', { name: '时间线' })).not.toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText(/搜索文件名/);
    expect(
      Boolean(viewList.compareDocumentPosition(searchInput) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    // Default masonry renders monthly timeline header (2023年11月 for timestamp 1700000002000)
    expect(screen.getByRole('heading', { name: '2023年11月' })).toBeInTheDocument();

    // Open lightbox on first item (arch is newest 2026-12-20, sunset is 2023-11)
    fireEvent.click(screen.getByText('arch'));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '图片灯箱预览' })).toBeInTheDocument();
    });
    expect(screen.getByText('1 / 3')).toBeInTheDocument();

    // Cross-source favorite on note image persists cleanly
    fireEvent.click(screen.getByRole('button', { name: '收藏 (L)' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '取消收藏 (L)' })).toBeInTheDocument();
    });

    // Navigate with ArrowRight across the end -> wraps around cleanly to 1 / 3
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.getByText('2 / 3')).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(screen.getByText('3 / 3')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '下一张' }));
    await waitFor(() => {
      expect(screen.getByText('1 / 3')).toBeInTheDocument();
    });

    // Escape while typing in + 标签 input blurs input without closing the lightbox
    const tagInput = screen.getByPlaceholderText('+ 标签');
    tagInput.focus();
    fireEvent.keyDown(tagInput, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: '图片灯箱预览' })).toBeInTheDocument();
    expect(document.activeElement).not.toBe(tagInput);

    // Escape outside input closes lightbox cleanly
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '图片灯箱预览' })).not.toBeInTheDocument();
    });

    portalRoot.remove();
  });

  it('uses 3-tier dual-source sidebar, opens tools menu for AI/duplicates, and jumps to source doc', async () => {
    const { storage } = createMemoryStorage();
    const api = createGalleryMockApi();
    const openDoc = vi.fn();
    const portalRoot = document.createElement('div');
    document.body.appendChild(portalRoot);

    render(
      <GalleryPage
        api={api}
        storage={storage}
        notebooks={[{ id: 'nb-1', name: '技术', icon: '', closed: false }]}
        openDoc={openDoc}
        portalContainer={portalRoot}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('sunset')).toBeInTheDocument();
      expect(screen.getByText('arch')).toBeInTheDocument();
    });

    // 3-tier sidebar labels clearly differentiate unified / curated / note index
    const sidebar = screen.getByLabelText('图库导航');
    expect(within(sidebar).getByText('总览（双源融合）')).toBeInTheDocument();
    expect(within(sidebar).getByText('我的相册')).toBeInTheDocument();
    expect(within(sidebar).getByText('笔记图库（只读）')).toBeInTheDocument();

    // Open AI Vision config modal via tidy `整理工具` popover
    fireEvent.click(screen.getByRole('button', { name: '整理工具' }));
    fireEvent.click(screen.getByRole('button', { name: 'AI 识图配置' }));
    await waitFor(() => {
      expect(screen.getByText('AI 识图与文字识别配置')).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: 'Escape' });

    // Open Duplicate Scanner modal via `整理工具` popover
    fireEvent.click(screen.getByRole('button', { name: '整理工具' }));
    fireEvent.click(screen.getByRole('button', { name: '重复图片查重' }));
    await waitFor(() => {
      expect(screen.getByText('重复图片查重')).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: 'Escape' });

    // Switch to `全部相册` (editable curated items only) and open Batch Rename modal
    fireEvent.click(within(sidebar).getByRole('button', { name: /全部相册/ }));
    await waitFor(() => {
      expect(screen.queryByText('arch')).not.toBeInTheDocument();
      expect(screen.getByText('sunset')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '选择' }));
    fireEvent.click(screen.getByRole('button', { name: '全选' }));
    fireEvent.click(screen.getByRole('button', { name: '重命名' }));
    await waitFor(() => {
      expect(screen.getByText('批量模板重命名')).toBeInTheDocument();
    });
    fireEvent.keyDown(window, { key: 'Escape' });

    // Filter note assets directly via notebook entry under `笔记图库（只读）`
    fireEvent.click(within(sidebar).getByRole('button', { name: /技术/ }));
    await waitFor(() => {
      expect(screen.getByText('arch')).toBeInTheDocument();
      expect(screen.queryByText('sunset')).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('arch'));
    await waitFor(() => {
      expect(screen.getByText('系统架构笔记')).toBeInTheDocument();
      expect(screen.getByText(/笔记图片为只读索引/)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('系统架构笔记'));
    expect(openDoc).toHaveBeenCalledWith('doc-arch-1');

    portalRoot.remove();
  });

  it('ignores paste and Lightbox shortcuts when hidden inside a background SiYuan tab (.fn__none)', async () => {
    const { storage } = createMemoryStorage();
    const api = createGalleryMockApi();
    const openDoc = vi.fn();
    const bgTab = document.createElement('div');
    bgTab.className = 'fn__none';
    const portalRoot = document.createElement('div');
    bgTab.appendChild(portalRoot);
    document.body.appendChild(bgTab);

    render(
      <GalleryPage
        api={api}
        storage={storage}
        notebooks={[{ id: 'nb-1', name: '技术', icon: '', closed: false }]}
        openDoc={openDoc}
        portalContainer={portalRoot}
      />,
      { container: portalRoot },
    );

    await waitFor(() => {
      expect(screen.getByText('sunset')).toBeInTheDocument();
    });

    // Open lightbox while temporarily visible, then hide tab via .fn__none
    bgTab.className = '';
    fireEvent.click(screen.getByText('sunset'));
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: '图片灯箱预览' })).toBeInTheDocument();
    });

    bgTab.className = 'fn__none';
    fireEvent.keyDown(window, { key: 'Delete' });
    fireEvent.keyDown(window, { key: 'Escape' });
    // Still mounted and NOT trashed/closed because tab is hidden
    expect(api.renameFile).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '图片灯箱预览' })).toBeInTheDocument();

    // Global paste in another tab must NOT trigger upload
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true }) as Event & {
      clipboardData: { files: File[]; items: never[] };
    };
    pasteEvent.clipboardData = {
      files: [new File(['x'], 'other.png', { type: 'image/png' })],
      items: [],
    };
    window.dispatchEvent(pasteEvent);
    expect(api.putFile).not.toHaveBeenCalled();

    bgTab.remove();
  });

  it('renders GalleryImageEditorModal controls and enforces two-step replace confirmation', async () => {
    const api = createGalleryMockApi();
    const portalRoot = document.createElement('div');
    document.body.appendChild(portalRoot);

    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-img');
    URL.revokeObjectURL = vi.fn();

    const onSaved = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <GalleryImageEditorModal
        open
        item={{
          key: '默认相册/sunset.png',
          source: 'album',
          name: 'sunset.png',
          album: '默认相册',
          url: '/public/sph-gallery/默认相册/sunset.png',
          diskPath: '/data/public/sph-gallery/默认相册/sunset.png',
          updated: 1,
          isVideo: false,
        }}
        api={api}
        portalContainer={portalRoot}
        onClose={onClose}
        onSaved={onSaved}
      />,
    );

    expect(screen.getByText('图片裁剪与编辑')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '左转 90°' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '右转 90°' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '替换原图' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '保存副本' })).toBeInTheDocument();

    // First click should arm confirmation rather than writing immediately
    fireEvent.click(screen.getByRole('button', { name: '替换原图' }));
    expect(api.putFile).not.toHaveBeenCalled();

    URL.createObjectURL = origCreateObjectUrl;
    URL.revokeObjectURL = origRevokeObjectUrl;
    portalRoot.remove();
  });

  it('does not autoPlay videos in GalleryLightbox (manual play)', () => {
    const portalRoot = document.createElement('div');
    document.body.appendChild(portalRoot);

    render(
      <GalleryLightbox
        open
        list={[
          {
            key: '默认相册/clip.mp4',
            source: 'album',
            name: 'clip.mp4',
            album: '默认相册',
            url: '/public/sph-gallery/默认相册/clip.mp4',
            diskPath: '/data/public/sph-gallery/默认相册/clip.mp4',
            updated: 1,
            isVideo: true,
          },
        ]}
        index={0}
        meta={createDefaultGalleryMeta()}
        albums={[]}
        portalContainer={portalRoot}
        onClose={vi.fn()}
        onChangeIndex={vi.fn()}
        onToggleFav={vi.fn()}
        onAddTag={vi.fn()}
        onRemoveTag={vi.fn()}
        onMoveToAlbum={vi.fn()}
        onCollectNoteAsset={vi.fn()}
        onInsertToNote={vi.fn()}
        onCopyLink={vi.fn()}
        onCopyMarkdown={vi.fn()}
        onOpenEditor={vi.fn()}
        onRename={vi.fn()}
        onTrash={vi.fn()}
        onRestore={vi.fn()}
        onPermanentDelete={vi.fn()}
        onEditDescription={vi.fn()}
        onEditOcr={vi.fn()}
        onAiAnalyze={vi.fn()}
        onRunOcr={vi.fn()}
        onRecordMeta={vi.fn()}
        onOpenDoc={vi.fn()}
      />,
    );

    const video = portalRoot.querySelector('video') as HTMLVideoElement;
    expect(video).toBeInTheDocument();
    expect(video.hasAttribute('autoplay')).toBe(false);
    expect(video.autoplay).toBe(false);
    portalRoot.remove();
  });

  it('progressively renders 60 cards initially, auto-appends on scroll, and supports Back-to-Top', async () => {
    const { storage } = createMemoryStorage();
    const baseApi = createGalleryMockApi();
    const manyEntries = Array.from({ length: 75 }, (_, i) => ({
      name: `photo-${String(i + 1).padStart(3, '0')}.png`,
      isDir: false,
      updated: 1700000000000 + i * 1000,
    }));
    const api: SiYuanClient = {
      ...baseApi,
      sql: vi.fn().mockResolvedValue([]),
      readDir: vi.fn().mockImplementation(async (dirPath: string) => {
        if (dirPath === '/data/public/sph-gallery') {
          return [{ name: '默认相册', isDir: true, updated: 1700000000000 }];
        }
        if (dirPath === '/data/public/sph-gallery/默认相册') {
          return manyEntries;
        }
        return [];
      }),
    };

    const portalRoot = document.createElement('div');
    document.body.appendChild(portalRoot);

    const { container } = render(
      <GalleryPage
        api={api}
        storage={storage}
        notebooks={[]}
        openDoc={vi.fn()}
        portalContainer={portalRoot}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('共 75 项（相册 75 · 笔记 0）')).toBeInTheDocument();
    });

    expect(container.querySelectorAll('figure.sph-gallery-card')).toHaveLength(60);
    expect(screen.getByText('正在加载更多…（60 / 75）')).toBeInTheDocument();

    const feed = container.querySelector('.sph-gallery-feed') as HTMLElement;
    const backTopBtn = screen.getByRole('button', { name: '回到顶部' });
    expect(backTopBtn).toHaveAttribute('data-visible', 'false');

    Object.defineProperty(feed, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(feed, 'clientHeight', { value: 500, configurable: true });
    Object.defineProperty(feed, 'scrollTop', { value: 1350, configurable: true, writable: true });
    fireEvent.scroll(feed);

    await waitFor(() => {
      expect(container.querySelectorAll('figure.sph-gallery-card')).toHaveLength(75);
      expect(screen.getByText('已显示全部 75 项')).toBeInTheDocument();
    });
    expect(backTopBtn).toHaveAttribute('data-visible', 'true');

    const scrollToSpy = vi.fn();
    feed.scrollTo = scrollToSpy;
    fireEvent.click(backTopBtn);
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    portalRoot.remove();
  });
});
