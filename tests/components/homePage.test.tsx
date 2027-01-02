import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { HomePage } from '../../src/pages/HomePage';
import { StorageService, type PluginDataAdapter } from '../../src/services/storageService';
import { getRuntimeEditorFontFamily, type SiYuanClient } from '../../src/services/siyuanApi';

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

function createMockApi(): SiYuanClient {
  return {
    sql: vi.fn().mockImplementation(async (stmt: string) => {
      if (stmt.includes("type = 'd'") && stmt.includes('updated >=')) return [{ cnt: 5 }];
      if (stmt.includes("type = 'd'") && stmt.includes('COUNT(*)')) return [{ cnt: 50 }];
      if (stmt.includes('SUM(length)')) return [{ totalWords: 12000, totalBlocks: 400 }];
      if (stmt.includes("type = 'd'") && stmt.includes('ORDER BY updated DESC')) {
        return [
          {
            id: 'doc-recent-1',
            box: 'nb-a',
            hpath: '/Notes/Plan',
            content: '个人主页设计笔记',
            tag: '#插件#',
            ial: '',
            updated: '20261122140000',
          },
        ];
      }
      if (stmt.includes('COUNT(DISTINCT name)') && stmt.includes("box = 'nb-b'")) {
        return [{ cnt: 225 }];
      }
      if (stmt.includes('COUNT(DISTINCT name)') && stmt.includes("box = 'nb-a'")) {
        return [{ cnt: 108 }];
      }
      return [];
    }),
    lsNotebooks: vi.fn().mockResolvedValue([
      { id: 'nb-a', name: '日记本A', icon: '', closed: false },
      { id: 'nb-b', name: '日记本B', icon: '', closed: false },
    ]),
    getNotebookConf: vi.fn().mockResolvedValue({
      dailyNoteSavePath: '/daily/{{now | date "2006-01-02"}}',
      dailyNoteTemplatePath: '',
    }),
    createDailyNote: vi.fn().mockResolvedValue({ id: 'created-today-id' }),
    renderSprig: vi.fn().mockResolvedValue('/daily/2026-11-20'),
    createDocWithMd: vi.fn().mockResolvedValue('created-past-id'),
    renderTemplate: vi.fn().mockResolvedValue({ content: '' }),
    prependBlock: vi.fn().mockResolvedValue(undefined),
    setBlockAttrs: vi.fn().mockResolvedValue(undefined),
    getLocalStorage: vi.fn().mockResolvedValue({ 'local-dailynoteid': 'nb-a' }),
    setLocalStorageVal: vi.fn().mockResolvedValue(undefined),
    getEditorFontFamily: vi.fn().mockResolvedValue('LXGW WenKai GB'),
    searchDocs: vi.fn().mockResolvedValue([]),
    readDir: vi.fn().mockResolvedValue([]),
  };
}

describe('HomePage integration (Task 9 + multi-tab studio)', () => {
  it('applies SiYuan editor font, switches across 4 sub-tabs, links diary notebook switching, persists tasks, and reloads on sync-end', async () => {
    const { storage, files } = createMemoryStorage();
    const api = createMockApi();
    const openDoc = vi.fn();
    let triggerSync: (() => void) | null = null;
    const subscribeSyncRefresh = (cb: () => void) => {
      triggerSync = cb;
      return () => {
        triggerSync = null;
      };
    };

    const { container } = render(
      <HomePage
        api={api}
        storage={storage}
        openDoc={openDoc}
        subscribeSyncRefresh={subscribeSyncRefresh}
        todayOverride="2026-11-22"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('108')).toBeInTheDocument();
      const styleAttr = container.querySelector('.sph-root')?.getAttribute('style') ?? '';
      expect(styleAttr).toContain('"LXGW WenKai GB"');
      expect(styleAttr).toContain('var(--b3-font-family-protyle, var(--sph-font-ui))');
    });

    // Switch to "日记与日历" tab and switch diary notebook -> syncs local-dailynoteid & updates stats
    fireEvent.click(screen.getByRole('tab', { name: '日记与日历' }));
    fireEvent.change(screen.getByLabelText('切换日记本'), { target: { value: 'nb-b' } });
    await waitFor(() => {
      expect(api.setLocalStorageVal).toHaveBeenCalledWith('local-dailynoteid', 'nb-b');
    });

    fireEvent.click(screen.getByRole('tab', { name: '总览' }));
    await waitFor(() => {
      expect(screen.getByText('225')).toBeInTheDocument();
    });

    // Switch to "计划与习惯" tab and create task
    fireEvent.click(screen.getByRole('tab', { name: '计划与习惯' }));
    fireEvent.click(screen.getByRole('button', { name: '新建任务' }));
    const taskInput = screen.getByPlaceholderText(/输入新任务回车添加/);
    fireEvent.change(taskInput, { target: { value: '集成测试任务' } });
    fireEvent.keyDown(taskInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('集成测试任务')).toBeInTheDocument();
    });

    // Simulate external sync writing a new task on disk and emitting sync-end
    const diskTasks = structuredClone(files.get('tasks.json')) as {
      version: 1;
      categories: unknown[];
      tasks: unknown[];
    };
    diskTasks.tasks.push({
      id: 'remote-t',
      title: '来自另一台设备的任务',
      priority: 'high',
      categoryId: 'cat-work',
      completed: false,
      createdAt: Date.now() + 1000,
      updatedAt: Date.now() + 1000,
      sortOrder: 99,
    });
    files.set('tasks.json', diskTasks);

    await act(async () => {
      triggerSync?.();
    });
    await waitFor(() => {
      expect(screen.getByText('来自另一台设备的任务')).toBeInTheDocument();
    });

    // Open Settings modal and check followEditorFont switch
    fireEvent.click(screen.getByRole('button', { name: '打开设置' }));
    expect(screen.getByText('个人主页设置')).toBeInTheDocument();
    expect(screen.getByText('跟随思源编辑器字体')).toBeInTheDocument();
  });

  it('prevents duplicate daily note creation on rapid double click and isolates single corrupt storage file', async () => {
    const { storage, files } = createMemoryStorage();
    files.set('recent-reads.json', 'CORRUPT_NOT_JSON');

    let resolveCreate: ((val: string) => void) | null = null;
    const api = createMockApi();
    (api.createDocWithMd as ReturnType<typeof vi.fn>).mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveCreate = resolve;
        }),
    );

    render(
      <HomePage
        api={api}
        storage={storage}
        openDoc={vi.fn()}
        todayOverride="2026-11-22"
      />,
    );

    // Despite recent-reads.json being corrupt, page still loads other modules and shows warning banner
    await waitFor(() => {
      expect(screen.getByText('108')).toBeInTheDocument();
      expect(screen.getByText(/recent-reads\.json/)).toBeInTheDocument();
    });

    // Click heatmap cell for 2026-11-15 rapidly twice
    const pastBtn = screen.getByRole('button', { name: /^2026-11-15/ });
    fireEvent.click(pastBtn);
    fireEvent.click(pastBtn);

    await waitFor(() => {
      expect(api.createDocWithMd).toHaveBeenCalledTimes(1);
    });
    await act(async () => {
      resolveCreate?.('new-past-doc');
    });
  });

  it('SettingsModal validates backup schema, shows in-modal overwrite confirmation (no window.confirm), and closes on Escape', async () => {
    const { storage } = createMemoryStorage();
    const api = createMockApi();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(
      <HomePage
        api={api}
        storage={storage}
        openDoc={vi.fn()}
        todayOverride="2026-11-22"
      />,
    );

    await waitFor(() => expect(screen.getByText('108')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: '打开设置' }));
    expect(screen.getByText('个人主页设置')).toBeInTheDocument();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = new File(['{"version":999}'], 'bad.json', { type: 'application/json' });
    Object.defineProperty(badFile, 'text', { value: async () => '{"version":999}' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    await waitFor(() => {
      expect(screen.getByText(/版本或插件标识不匹配/)).toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();

    const goodBundle = await storage.exportAllData();
    const goodText = JSON.stringify(goodBundle);
    const goodFile = new File([goodText], 'good.json', { type: 'application/json' });
    Object.defineProperty(goodFile, 'text', { value: async () => goodText });
    fireEvent.change(fileInput, { target: { files: [goodFile] } });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '确认覆盖恢复' })).toBeInTheDocument();
    });
    expect(confirmSpy).not.toHaveBeenCalled();

    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-export');
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      fireEvent.click(screen.getByRole('button', { name: '导出 JSON 备份' }));
      await waitFor(() => {
        expect(screen.getByText(/为防误分享泄露，API Key已剔除/)).toBeInTheDocument();
      });
    } finally {
      clickSpy.mockRestore();
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('个人主页设置')).toBeNull();
    confirmSpy.mockRestore();
  });

  it('getRuntimeEditorFontFamily reads appearance.globalFontFamilies when editor.fontFamily is empty', () => {
    const win = window as unknown as {
      siyuan?: {
        config?: {
          editor?: { fontFamily?: string };
          appearance?: { globalFontFamilies?: Array<{ family?: string }> };
        };
      };
    };
    const prev = win.siyuan;
    win.siyuan = {
      config: {
        editor: { fontFamily: '' },
        appearance: {
          globalFontFamilies: [{ family: 'LXGW WenKai GB' }],
        },
      },
    };
    try {
      expect(getRuntimeEditorFontFamily()).toBe('LXGW WenKai GB');
    } finally {
      win.siyuan = prev;
    }
  });

  it('ThemeStudioModal switches independent light/dark presets and saves custom palettes to settings', async () => {
    const { storage, files } = createMemoryStorage();
    const api = createMockApi();

    const { container } = render(
      <HomePage
        api={api}
        storage={storage}
        openDoc={vi.fn()}
        todayOverride="2026-11-22"
      />,
    );

    await waitFor(() => expect(screen.getByText('108')).toBeInTheDocument());

    // Open Theme Studio from top nav
    fireEvent.click(screen.getByRole('button', { name: '打开主题配色' }));
    expect(screen.getByText('独立主题配色')).toBeInTheDocument();

    // Switch to dark preset "静夜墨石"
    fireEvent.click(screen.getByText('静夜墨石'));
    await waitFor(() => {
      expect(container.querySelector('.sph-root')?.getAttribute('data-sph-theme-mode')).toBe('dark');
      expect(container.querySelector('.sph-root')?.getAttribute('style')).toContain('#15181E');
    });

    // Create & save a custom theme
    fireEvent.click(screen.getByRole('button', { name: /基于当前主题自定义/ }));
    const nameInput = screen.getByLabelText('自定义主题名称');
    fireEvent.change(nameInput, { target: { value: '我的午夜蓝' } });
    fireEvent.change(screen.getByLabelText('主题强调色 色值'), { target: { value: '#10B981' } });
    fireEvent.click(screen.getByRole('button', { name: /保存并启用/ }));

    await waitFor(() => {
      expect(screen.getByText('我的午夜蓝')).toBeInTheDocument();
      const saved = files.get('settings.json') as { customThemes?: Array<{ name: string; colors: { accent: string } }> };
      expect(saved.customThemes?.some((t) => t.name === '我的午夜蓝' && t.colors.accent === '#10B981')).toBe(true);
    });
  });

  it('Overview header renders 4 compact stat mini-badges without the banner or habit/task pill, and navigates on click', async () => {
    const { storage } = createMemoryStorage();
    const api = createMockApi();

    const { container } = render(
      <HomePage
        api={api}
        storage={storage}
        openDoc={vi.fn()}
        todayOverride="2026-11-22"
      />,
    );

    await waitFor(() => expect(screen.getByText('108')).toBeInTheDocument());

    const badgesGroup = screen.getByLabelText('知识库概览指标');
    expect(badgesGroup).toBeInTheDocument();
    expect(badgesGroup).toHaveTextContent('文档');
    expect(badgesGroup).toHaveTextContent('字数');
    expect(badgesGroup).toHaveTextContent('近7日');
    expect(badgesGroup).toHaveTextContent('图库');
    expect(badgesGroup).toHaveTextContent('今年日记');

    expect(screen.queryByText(/今日习惯/)).toBeNull();
    expect(screen.queryByText('近期笔记')).toBeNull();
    expect(container.querySelector('.sph-stats-strip')).toBeNull();

    // Clicking 图库 switches to 图库 tab and keeps Gallery state alive on switch back
    fireEvent.click(screen.getByRole('button', { name: /图库/ }));
    expect(screen.getByRole('tab', { name: '图库' })).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(screen.getByText('共 0 项（相册 0 · 笔记 0）')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('tab', { name: '总览' }));

    // Clicking 文档 switches to 笔记 tab where recent notes live
    fireEvent.click(screen.getByRole('button', { name: /文档/ }));
    expect(screen.getByRole('tab', { name: '笔记' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('个人主页设计笔记')).toBeInTheDocument();

    // Back to 总览 and click 今年日记 -> switches to 日记与日历 tab
    fireEvent.click(screen.getByRole('tab', { name: '总览' }));
    fireEvent.click(screen.getByRole('button', { name: /今年日记/ }));
    expect(screen.getByRole('tab', { name: '日记与日历' })).toHaveAttribute('aria-selected', 'true');
  });

  it('Left-aligned frameless editorial header bar stays flush with content, toggles glass on scroll, and resets on tab switch', async () => {
    const { storage } = createMemoryStorage();
    const api = createMockApi();

    const { container } = render(
      <HomePage
        api={api}
        storage={storage}
        openDoc={vi.fn()}
        todayOverride="2026-11-22"
      />,
    );

    await waitFor(() => expect(screen.getByText('108')).toBeInTheDocument());

    const nav = screen.getByRole('navigation', { name: '主导航' });
    const scrollStage = container.querySelector('.sph-scroll-stage') as HTMLElement;
    const mainEl = container.querySelector('.sph-main-container') as HTMLElement;
    expect(scrollStage).toContainElement(nav);
    expect(nav).toHaveAttribute('data-scrolled', 'false');

    // Houses all 5 tabs and 3 utility icon buttons inside the single editorial bar
    expect(nav).toContainElement(screen.getByRole('tab', { name: '总览' }));
    expect(nav).toContainElement(screen.getByRole('tab', { name: '笔记' }));
    expect(nav).toContainElement(screen.getByRole('tab', { name: '图库' }));
    expect(nav).toContainElement(screen.getByRole('tab', { name: '日记与日历' }));
    expect(nav).toContainElement(screen.getByRole('tab', { name: '计划与习惯' }));
    expect(nav).toContainElement(screen.getByRole('button', { name: '打开主题配色' }));
    expect(nav).toContainElement(screen.getByRole('button', { name: '刷新主页' }));
    expect(nav).toContainElement(screen.getByRole('button', { name: '打开设置' }));

    // Transitions to frosted-glass sticky bar once scrolled past 8px
    Object.defineProperty(scrollStage, 'scrollTop', { value: 40, configurable: true, writable: true });
    fireEvent.scroll(scrollStage);
    expect(nav).toHaveAttribute('data-scrolled', 'true');

    // Clicking a tab directly switches tab and resets scroll + frameless resting bar
    fireEvent.click(screen.getByRole('tab', { name: '日记与日历' }));
    expect(screen.getByRole('tab', { name: '日记与日历' })).toHaveAttribute('aria-selected', 'true');
    expect(nav).toHaveAttribute('data-scrolled', 'false');

    // DayDetailModal portals into .sph-root outside .sph-main-container and .sph-scroll-stage
    fireEvent.click(screen.getByRole('button', { name: /^2026-11-22/ }));
    const dialog = screen.getByRole('dialog', { name: '2026-11-22 当日详情' });
    const root = container.querySelector('.sph-root') as HTMLElement;
    expect(root).toContainElement(dialog);
    expect(scrollStage).not.toContainElement(dialog);
    expect(mainEl).not.toContainElement(dialog);
  });

  it('activates light-mono as default theme and guards nested button Enter inside ThemeStudioModal', async () => {
    const { storage } = createMemoryStorage();
    const api = createMockApi();

    const { container } = render(
      <HomePage
        api={api}
        storage={storage}
        openDoc={vi.fn()}
        todayOverride="2026-11-22"
      />,
    );

    await waitFor(() => expect(screen.getByText('108')).toBeInTheDocument());
    expect(container.querySelector('.sph-root')?.getAttribute('style') ?? '').toContain('#F5F6F8');

    // Open Theme Studio, create a custom theme, then press Enter on its Delete button -> must NOT re-select theme
    fireEvent.click(screen.getByRole('button', { name: '打开主题配色' }));
    fireEvent.click(screen.getByRole('button', { name: /基于当前主题自定义/ }));
    fireEvent.change(screen.getByLabelText('自定义主题名称'), { target: { value: '临时测试主题' } });
    fireEvent.click(screen.getByRole('button', { name: /保存并启用/ }));
    await waitFor(() => expect(screen.getByText('临时测试主题')).toBeInTheDocument());

    // Switch back to default so the custom theme is NOT active
    fireEvent.click(screen.getByText('素白极简'));
    await waitFor(() => {
      const card = screen.getByText('素白极简').closest('[role="button"]');
      expect(card).toHaveAttribute('aria-pressed', 'true');
    });

    const delBtn = screen.getByRole('button', { name: '删除自定义主题 临时测试主题' });
    fireEvent.keyDown(delBtn, { key: 'Enter' });
    expect(delBtn.closest('[role="button"]')).toHaveAttribute('aria-pressed', 'false');
  });
});
