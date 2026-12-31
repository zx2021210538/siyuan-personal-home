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
      expect(screen.getByText('个人主页设计笔记')).toBeInTheDocument();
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
      expect(screen.getByText('个人主页设计笔记')).toBeInTheDocument();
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

  it('SettingsModal validates backup schema BEFORE asking window.confirm and closes on Escape', async () => {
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

    await waitFor(() => expect(screen.getByText('个人主页设计笔记')).toBeInTheDocument());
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

    await waitFor(() => expect(screen.getByText('个人主页设计笔记')).toBeInTheDocument());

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
});
