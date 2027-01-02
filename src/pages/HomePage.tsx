import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookOpen,
  Calendar,
  Check,
  CheckSquare,
  Compass,
  ExternalLink,
  Feather,
  FileText,
  Image as ImageIcon,
  Palette,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { DocPickerModal } from '../components/DocPickerModal';
import { FullCalendarBoard } from '../components/FullCalendarBoard';
import { GalleryPage } from '../components/gallery/GalleryPage';
import { HabitIcon } from '../components/EmojiPickerButton';
import { HabitCard, type CreateHabitDraft } from '../components/HabitCard';
import { HabitDetailModal } from '../components/HabitDetailModal';
import { RecentDocsCard } from '../components/RecentDocsCard';
import { SettingsModal } from '../components/SettingsModal';
import { formatCompactWords, StatsHeatmapCard } from '../components/StatsHeatmapCard';
import { TaskCard } from '../components/TaskCard';
import { ThemeStudioModal } from '../components/ThemeStudioModal';
import { TodayDailyNoteCard } from '../components/TodayDailyNoteCard';
import type { ProtyleMountFn } from '../components/ReadOnlyProtyleView';
import {
  buildThemeCssVars,
  DEFAULT_THEME_ID,
  getContrastForeground,
  resolveActiveTheme,
} from '../domain/themes';
import { getActiveTasks, moveItemOrder, sortTasksByPriority } from '../domain/taskLogic';
import {
  DEFAULT_NOTE_CARD_PREFS,
  DEFAULT_SETTINGS,
  DEFAULT_TASK_CATEGORIES,
  type DocPreviewItem,
  type HabitItem,
  type HabitsStore,
  type HeatmapDay,
  type HomeSubTab,
  type HomeThemePreset,
  type MonthCalendarDay,
  type NoteCardDisplayPrefs,
  type OverviewStats,
  type PluginSettings,
  type RecentReadsStore,
  type RecentTabKey,
  type TaskCategory,
  type TaskItem,
  type TaskPriority,
  type TasksStore,
} from '../domain/types';
import {
  fetchMonthCalendarDays,
  fetchTodayDailyNote,
  openOrCreateDailyNote,
  resolveActiveDiaryNotebook,
} from '../services/dailyNoteService';
import {
  fetchRecentModifiedDocs,
  fetchRecentReadDocs,
  resolveHiddenIdLabels,
} from '../services/recentDocsService';
import {
  getRuntimeEditorFontFamily,
  type SiYuanClient,
  type SiYuanNotebook,
} from '../services/siyuanApi';
import { fetchOverviewStats, fetchYearHeatmap } from '../services/statsService';
import type { StorageService } from '../services/storageService';

export interface HomePageProps {
  api: SiYuanClient;
  storage: StorageService;
  openDoc: (docId: string) => void;
  mountProtyle?: ProtyleMountFn;
  subscribeSyncRefresh?: (cb: () => void) => () => void;
  todayOverride?: string;
  initialSubTab?: HomeSubTab;
}

const PAGE_SIZE = 18;
const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

const SUB_TABS: Array<{
  key: HomeSubTab;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}> = [
  { key: 'overview', label: '总览', icon: Compass },
  { key: 'notes', label: '笔记', icon: BookOpen },
  { key: 'gallery', label: '图库', icon: ImageIcon },
  { key: 'journal', label: '日记与日历', icon: Calendar },
  { key: 'plan', label: '计划与习惯', icon: CheckSquare },
];

const PRIORITY_BADGE: Record<TaskPriority, { label: string; color: string; bg: string }> = {
  high: {
    label: '高',
    color: 'var(--sph-priority-high)',
    bg: 'var(--sph-priority-high-bg)',
  },
  medium: {
    label: '中',
    color: 'var(--sph-priority-medium)',
    bg: 'var(--sph-priority-medium-bg)',
  },
  low: {
    label: '低',
    color: 'var(--sph-priority-low)',
    bg: 'var(--sph-priority-low-bg)',
  },
};

function getLocalTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatChineseDateHeader(todayStr: string): string {
  const [y, m, d] = todayStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return `${y} 年 ${m} 月 ${d} 日 · ${WEEKDAYS[dt.getDay()] ?? ''}`;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 12) return '早安';
  if (hour < 18) return '下午好';
  return '晚上好';
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export const HomePage: React.FC<HomePageProps> = ({
  api,
  storage,
  openDoc,
  mountProtyle,
  subscribeSyncRefresh,
  todayOverride,
  initialSubTab = 'overview',
}) => {
  const [liveTodayStr, setLiveTodayStr] = useState<string>(() => getLocalTodayStr());
  const todayStr = todayOverride || liveTodayStr;
  const currentYear = Number(todayStr.slice(0, 4));
  const currentMonth = Number(todayStr.slice(5, 7));

  const [activeSubTab, setActiveSubTab] = useState<HomeSubTab>(initialSubTab);
  const [hasVisitedGallery, setHasVisitedGallery] = useState<boolean>(
    initialSubTab === 'gallery',
  );
  const [taskViewMode, setTaskViewMode] = useState<'priority' | 'category'>('priority');
  const [taskFilterCat, setTaskFilterCat] = useState<string>('all');
  const [editorFontFamily, setEditorFontFamily] = useState<string>(() =>
    getRuntimeEditorFontFamily(),
  );

  const [settings, setSettings] = useState<PluginSettings>(DEFAULT_SETTINGS);
  const [notebooks, setNotebooks] = useState<SiYuanNotebook[]>([]);
  const [activeDiaryNotebookId, setActiveDiaryNotebookId] = useState<string>('');

  const [stats, setStats] = useState<OverviewStats>({
    totalDocs: 0,
    totalWords: 0,
    totalBlocks: 0,
    recent7DaysDocs: 0,
    yearDiaryDays: 0,
    galleryMediaCount: 0,
  });
  const [heatmapYear, setHeatmapYear] = useState<number>(currentYear);
  const [heatmapData, setHeatmapData] = useState<{
    days: HeatmapDay[];
    totalBlocks: number;
    activeDays: number;
  }>({ days: [], totalBlocks: 0, activeDays: 0 });

  const [todayDailyNote, setTodayDailyNote] = useState<DocPreviewItem | null>(null);
  const [todayLoading, setTodayLoading] = useState<boolean>(true);

  const [calYear, setCalYear] = useState<number>(currentYear);
  const [calMonth, setCalMonth] = useState<number>(currentMonth);
  const [calendarDays, setCalendarDays] = useState<Record<string, MonthCalendarDay>>({});

  const [recentTab, setRecentTab] = useState<RecentTabKey>('modified');
  const [recentNotebookId, setRecentNotebookId] = useState<string>('all');
  const [recentKeyword, setRecentKeyword] = useState<string>('');
  const [recentItems, setRecentItems] = useState<DocPreviewItem[]>([]);
  const [recentHasMore, setRecentHasMore] = useState<boolean>(false);
  const [recentLoading, setRecentLoading] = useState<boolean>(false);
  const [recentOffset, setRecentOffset] = useState<number>(0);

  const [tasksStore, setTasksStore] = useState<TasksStore>({
    version: 1,
    categories: DEFAULT_TASK_CATEGORIES,
    tasks: [],
  });
  const [habitsStore, setHabitsStore] = useState<HabitsStore>({
    version: 1,
    habits: [],
    checkins: {},
  });
  const [recentReadsStore, setRecentReadsStore] = useState<RecentReadsStore>({
    version: 1,
    records: [],
  });

  const [activeHabitId, setActiveHabitId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [themeStudioOpen, setThemeStudioOpen] = useState<boolean>(false);
  const [isNavScrolled, setIsNavScrolled] = useState<boolean>(false);
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [previewTheme, setPreviewTheme] = useState<HomeThemePreset | null>(null);
  const [hiddenIdLabels, setHiddenIdLabels] = useState<Record<string, string>>({});
  const [docPickerTarget, setDocPickerTarget] = useState<
    { kind: 'task'; id: string } | { kind: 'habit'; id: string } | { kind: 'hiddenDoc' } | null
  >(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [protyleRefreshNonce, setProtyleRefreshNonce] = useState<number>(0);
  const [galleryRefreshNonce, setGalleryRefreshNonce] = useState<number>(0);

  const recentReqIdRef = useRef(0);
  const diaryReqIdRef = useRef(0);
  const hasBootstrappedRef = useRef(false);
  const lastTodayDocSigRef = useRef<string>('');
  const notebooksRef = useRef<SiYuanNotebook[]>(notebooks);
  notebooksRef.current = notebooks;
  const keywordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollStageRef = useRef<HTMLDivElement | null>(null);
  const inFlightDailyDatesRef = useRef<Set<string>>(new Set());
  const latestQueryRef = useRef({
    todayStr,
    heatmapYear,
    calYear,
    calMonth,
    recentNotebookId,
    recentKeyword,
  });
  latestQueryRef.current = {
    todayStr,
    heatmapYear,
    calYear,
    calMonth,
    recentNotebookId,
    recentKeyword,
  };

  useEffect(() => {
    if (activeSubTab === 'gallery') {
      setHasVisitedGallery(true);
    }
  }, [activeSubTab]);

  useEffect(() => {
    if (scrollStageRef.current) {
      scrollStageRef.current.scrollTop = 0;
    }
    setIsNavScrolled(false);
  }, [activeSubTab]);

  useEffect(() => {
    return () => {
      if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    };
  }, []);

  const handleStageScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const scrolled = e.currentTarget.scrollTop > 8;
    setIsNavScrolled((prev) => (prev === scrolled ? prev : scrolled));
  }, []);

  const reportError = useCallback((err: unknown, fallback: string) => {
    setErrorBanner(err instanceof Error ? err.message : fallback);
  }, []);

  const safeRun = useCallback(
    async (fn: () => Promise<void>, fallbackMsg: string) => {
      try {
        await fn();
      } catch (err) {
        reportError(err, fallbackMsg);
      }
    },
    [reportError],
  );

  const activeNotebookName = useMemo(
    () => notebooks.find((n) => n.id === activeDiaryNotebookId)?.name ?? '',
    [notebooks, activeDiaryNotebookId],
  );

  const loadStoredData = useCallback(async () => {
    const errors: string[] = [];
    const [settingsRes, tasksRes, habitsRes, readsRes] = await Promise.allSettled([
      storage.loadSettings(),
      storage.loadTasks(),
      storage.loadHabits(),
      storage.loadRecentReads(),
    ]);

    const loadedSettings =
      settingsRes.status === 'fulfilled'
        ? settingsRes.value
        : (errors.push(
            settingsRes.reason instanceof Error
              ? settingsRes.reason.message
              : 'settings.json 读取失败',
          ),
          DEFAULT_SETTINGS);
    if (tasksRes.status === 'fulfilled') {
      setTasksStore(tasksRes.value);
    } else {
      errors.push(
        tasksRes.reason instanceof Error ? tasksRes.reason.message : 'tasks.json 读取失败',
      );
    }
    if (habitsRes.status === 'fulfilled') {
      setHabitsStore(habitsRes.value);
    } else {
      errors.push(
        habitsRes.reason instanceof Error ? habitsRes.reason.message : 'habits.json 读取失败',
      );
    }
    const loadedReads =
      readsRes.status === 'fulfilled'
        ? readsRes.value
        : (errors.push(
            readsRes.reason instanceof Error
              ? readsRes.reason.message
              : 'recent-reads.json 读取失败',
          ),
          { version: 1 as const, records: [] });

    setSettings(loadedSettings);
    setRecentTab(loadedSettings.recentTab);
    setRecentReadsStore(loadedReads);
    if (errors.length > 0) {
      setErrorBanner(errors.join('；'));
    }
    return { loadedSettings, loadedReads };
  }, [storage]);

  const loadDiaryAndStats = useCallback(
    async (
      nbId: string,
      nbName: string,
      hYear: number,
      cYear: number,
      cMonth: number,
      showTodoBadge: boolean,
      nbsOverride?: SiYuanNotebook[],
      targetTodayStr?: string,
    ): Promise<DocPreviewItem | null> => {
      const reqId = ++diaryReqIdRef.current;
      const effectiveToday = targetTodayStr || latestQueryRef.current.todayStr;
      setTodayLoading(true);
      try {
        const [ovStats, hm, calMap, todayDoc] = await Promise.all([
          fetchOverviewStats(api, nbId, effectiveToday, nbsOverride ?? notebooksRef.current),
          fetchYearHeatmap(api, hYear, nbId),
          fetchMonthCalendarDays(api, nbId, cYear, cMonth, showTodoBadge),
          fetchTodayDailyNote(api, nbId, effectiveToday, nbName),
        ]);
        if (reqId !== diaryReqIdRef.current) return null;
        setStats(ovStats);
        setHeatmapData(hm);
        setCalendarDays(calMap);
        setTodayDailyNote(todayDoc);
        return todayDoc;
      } finally {
        if (reqId === diaryReqIdRef.current) {
          setTodayLoading(false);
        }
      }
    },
    [api],
  );

  const loadRecentDocs = useCallback(
    async (
      tab: RecentTabKey,
      nbs: SiYuanNotebook[],
      reads: RecentReadsStore,
      hideDaily: boolean,
      hiddenNbIds: string[],
      hiddenIds: string[],
      nbFilter: string,
      kw: string,
      offset: number,
      append: boolean,
    ) => {
      const reqId = ++recentReqIdRef.current;
      setRecentLoading(true);
      try {
        const query = {
          notebookId: nbFilter,
          hideDailyNotes: hideDaily,
          hiddenNotebookIds: hiddenNbIds,
          hiddenIds,
          keyword: kw,
          limit: PAGE_SIZE,
          offset,
        };
        const res =
          tab === 'modified'
            ? await fetchRecentModifiedDocs(api, nbs, query)
            : await fetchRecentReadDocs(api, nbs, reads.records, query, (deadIds) => {
                void storage
                  .pruneRecentReads(deadIds)
                  .then(setRecentReadsStore)
                  .catch(() => undefined);
              });
        if (reqId !== recentReqIdRef.current) return;
        setRecentItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setRecentHasMore(res.hasMore);
        setRecentOffset(offset);
      } finally {
        if (reqId === recentReqIdRef.current) {
          setRecentLoading(false);
        }
      }
    },
    [api, storage],
  );

  const bootstrapAll = useCallback(
    async (isManual = false, todayStrOverride?: string) => {
      setRefreshing(true);
      setErrorBanner(null);
      try {
        const q = latestQueryRef.current;
        const effectiveToday = todayStrOverride || q.todayStr;
        const [{ loadedSettings, loadedReads }, nbs, localStore, resolvedFont] = await Promise.all([
          loadStoredData(),
          api.lsNotebooks(),
          api.getLocalStorage(),
          api.getEditorFontFamily
            ? api.getEditorFontFamily().catch(() => getRuntimeEditorFontFamily())
            : Promise.resolve(getRuntimeEditorFontFamily()),
        ]);
        if (resolvedFont) {
          setEditorFontFamily(resolvedFont);
        }
        setNotebooks(nbs);
        const localDailyNoteId =
          typeof localStore['local-dailynoteid'] === 'string'
            ? localStore['local-dailynoteid']
            : undefined;
        const resolvedNbId = resolveActiveDiaryNotebook(
          nbs,
          localDailyNoteId,
          loadedSettings.diaryNotebookId,
        );
        setActiveDiaryNotebookId(resolvedNbId);
        const resolvedNbName = nbs.find((n) => n.id === resolvedNbId)?.name ?? '';

        const [todayDoc] = await Promise.all([
          loadDiaryAndStats(
            resolvedNbId,
            resolvedNbName,
            q.heatmapYear,
            q.calYear,
            q.calMonth,
            loadedSettings.showDiaryTodoBadge,
            nbs,
            effectiveToday,
          ),
          loadRecentDocs(
            loadedSettings.recentTab,
            nbs,
            loadedReads,
            loadedSettings.hideDailyNotesInRecent,
            loadedSettings.hiddenRecentNotebookIds ?? [],
            loadedSettings.hiddenRecentIds ?? [],
            q.recentNotebookId,
            q.recentKeyword,
            0,
            false,
          ),
          resolveHiddenIdLabels(api, nbs, loadedSettings.hiddenRecentIds ?? []).then(setHiddenIdLabels),
        ]);
        const nextSig = `${todayDoc?.id ?? ''}:${todayDoc?.updatedAtMs ?? 0}`;
        if (hasBootstrappedRef.current) {
          setGalleryRefreshNonce((n) => n + 1);
          if (isManual || nextSig !== lastTodayDocSigRef.current) {
            setProtyleRefreshNonce((n) => n + 1);
          }
        } else {
          hasBootstrappedRef.current = true;
        }
        lastTodayDocSigRef.current = nextSig;
      } catch (err) {
        reportError(err, '加载个人主页数据时发生错误');
      } finally {
        setRefreshing(false);
      }
    },
    [api, loadDiaryAndStats, loadRecentDocs, loadStoredData, reportError],
  );

  useEffect(() => {
    void bootstrapAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!subscribeSyncRefresh) return;
    return subscribeSyncRefresh(() => {
      void bootstrapAll(false);
    });
  }, [subscribeSyncRefresh, bootstrapAll]);

  // Cross-midnight auto-refresh for long-running desktop sessions
  useEffect(() => {
    if (todayOverride) return;
    const checkDateRollover = () => {
      const next = getLocalTodayStr();
      if (next !== latestQueryRef.current.todayStr) {
        setLiveTodayStr(next);
        void bootstrapAll(false, next);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkDateRollover();
      }
    };
    const now = new Date();
    const nextMidnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      0,
      0,
      2,
    );
    const delayMs = Math.max(5_000, nextMidnight.getTime() - now.getTime());
    const timer = setTimeout(checkDateRollover, delayMs);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [todayOverride, liveTodayStr, bootstrapAll]);

  const handlePatchSettings = async (patch: Partial<PluginSettings>) => {
    await safeRun(async () => {
      const saved = await storage.updateSettings((curr) => ({
        ...curr,
        ...patch,
        version: 1,
      }));
      setSettings(saved);
      if (patch.showDiaryTodoBadge !== undefined) {
        const calMap = await fetchMonthCalendarDays(
          api,
          activeDiaryNotebookId,
          calYear,
          calMonth,
          saved.showDiaryTodoBadge,
        );
        setCalendarDays(calMap);
      }
    }, '保存设置失败');
  };

  const handleSelectDiaryNotebook = async (nbId: string) => {
    await safeRun(async () => {
      setActiveDiaryNotebookId(nbId);
      const nbName = notebooks.find((n) => n.id === nbId)?.name ?? '';
      await Promise.all([
        api.setLocalStorageVal('local-dailynoteid', nbId),
        handlePatchSettings({ diaryNotebookId: nbId }),
      ]);
      await loadDiaryAndStats(
        nbId,
        nbName,
        heatmapYear,
        calYear,
        calMonth,
        settings.showDiaryTodoBadge,
      );
    }, '切换日记本失败');
  };

  const handleChangeHeatmapYear = async (year: number) => {
    await safeRun(async () => {
      setHeatmapYear(year);
      const hm = await fetchYearHeatmap(api, year, activeDiaryNotebookId);
      setHeatmapData(hm);
    }, '加载年度热力图失败');
  };

  const handleChangeCalendarMonth = async (year: number, month: number) => {
    await safeRun(async () => {
      setCalYear(year);
      setCalMonth(month);
      const calMap = await fetchMonthCalendarDays(
        api,
        activeDiaryNotebookId,
        year,
        month,
        settings.showDiaryTodoBadge,
      );
      setCalendarDays(calMap);
    }, '加载月历失败');
  };

  const handleClickDiaryDate = async (dateStr: string) => {
    const lockKey = `${activeDiaryNotebookId}:${dateStr}`;
    if (inFlightDailyDatesRef.current.has(lockKey)) return;
    inFlightDailyDatesRef.current.add(lockKey);
    try {
      const docId = await openOrCreateDailyNote(api, activeDiaryNotebookId, dateStr, todayStr);
      openDoc(docId);
      await loadDiaryAndStats(
        activeDiaryNotebookId,
        activeNotebookName,
        heatmapYear,
        calYear,
        calMonth,
        settings.showDiaryTodoBadge,
      );
    } catch (err) {
      reportError(err, '打开或创建日记失败');
    } finally {
      inFlightDailyDatesRef.current.delete(lockKey);
    }
  };

  const handleChangeRecentTab = async (tab: RecentTabKey) => {
    if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    await safeRun(async () => {
      setRecentTab(tab);
      await handlePatchSettings({ recentTab: tab });
      const latestReads = tab === 'read' ? await storage.loadRecentReads() : recentReadsStore;
      if (tab === 'read') setRecentReadsStore(latestReads);
      await loadRecentDocs(
        tab,
        notebooks,
        latestReads,
        settings.hideDailyNotesInRecent,
        settings.hiddenRecentNotebookIds ?? [],
        settings.hiddenRecentIds ?? [],
        recentNotebookId,
        recentKeyword,
        0,
        false,
      );
    }, '加载最近笔记失败');
  };

  const handleToggleHideDailyNotes = async () => {
    if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    await safeRun(async () => {
      const nextVal = !settings.hideDailyNotesInRecent;
      await handlePatchSettings({ hideDailyNotesInRecent: nextVal });
      await loadRecentDocs(
        recentTab,
        notebooks,
        recentReadsStore,
        nextVal,
        settings.hiddenRecentNotebookIds ?? [],
        settings.hiddenRecentIds ?? [],
        recentNotebookId,
        recentKeyword,
        0,
        false,
      );
    }, '更新筛选条件失败');
  };

  const handleToggleHiddenNotebook = async (nbId: string) => {
    if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    await safeRun(async () => {
      const curr = settings.hiddenRecentNotebookIds ?? [];
      const exists = curr.includes(nbId);
      const nextIds = exists ? curr.filter((id) => id !== nbId) : [...curr, nbId];
      await handlePatchSettings({ hiddenRecentNotebookIds: nextIds });
      await loadRecentDocs(
        recentTab,
        notebooks,
        recentReadsStore,
        settings.hideDailyNotesInRecent,
        nextIds,
        settings.hiddenRecentIds ?? [],
        recentNotebookId,
        recentKeyword,
        0,
        false,
      );
    }, '更新隐藏笔记本设置失败');
  };

  const handleAddHiddenIds = async (incoming: string[]) => {
    if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    await safeRun(async () => {
      const curr = settings.hiddenRecentIds ?? [];
      const merged = Array.from(new Set([...curr, ...incoming.map((x) => x.trim()).filter(Boolean)]));
      await handlePatchSettings({ hiddenRecentIds: merged });
      const labels = await resolveHiddenIdLabels(api, notebooks, merged);
      setHiddenIdLabels(labels);
      await loadRecentDocs(
        recentTab,
        notebooks,
        recentReadsStore,
        settings.hideDailyNotesInRecent,
        settings.hiddenRecentNotebookIds ?? [],
        merged,
        recentNotebookId,
        recentKeyword,
        0,
        false,
      );
    }, '添加隐藏 ID 失败');
  };

  const handleRemoveHiddenId = async (targetId: string) => {
    if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    await safeRun(async () => {
      const curr = settings.hiddenRecentIds ?? [];
      const nextIds = curr.filter((id) => id !== targetId);
      await handlePatchSettings({ hiddenRecentIds: nextIds });
      await loadRecentDocs(
        recentTab,
        notebooks,
        recentReadsStore,
        settings.hideDailyNotesInRecent,
        settings.hiddenRecentNotebookIds ?? [],
        nextIds,
        recentNotebookId,
        recentKeyword,
        0,
        false,
      );
    }, '移除隐藏 ID 失败');
  };

  const handleChangeRecentNotebook = async (nbId: string) => {
    if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    await safeRun(async () => {
      setRecentNotebookId(nbId);
      await loadRecentDocs(
        recentTab,
        notebooks,
        recentReadsStore,
        settings.hideDailyNotesInRecent,
        settings.hiddenRecentNotebookIds ?? [],
        settings.hiddenRecentIds ?? [],
        nbId,
        recentKeyword,
        0,
        false,
      );
    }, '筛选笔记本失败');
  };

  const handleChangeRecentKeyword = (kw: string) => {
    setRecentKeyword(kw);
    if (keywordTimerRef.current) clearTimeout(keywordTimerRef.current);
    keywordTimerRef.current = setTimeout(() => {
      void safeRun(
        () =>
          loadRecentDocs(
            recentTab,
            notebooks,
            recentReadsStore,
            settings.hideDailyNotesInRecent,
            settings.hiddenRecentNotebookIds ?? [],
            settings.hiddenRecentIds ?? [],
            recentNotebookId,
            kw,
            0,
            false,
          ),
        '搜索最近笔记失败',
      );
    }, 200);
  };

  // --- Habits handlers ---
  const handleCreateHabit = async (draft: CreateHabitDraft) => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateHabits((curr) => {
        const activeCount = curr.habits.filter((h) => !h.deleted && !h.archived).length;
        const item: HabitItem = {
          id: generateId('habit'),
          name: draft.name,
          icon: draft.icon,
          color: draft.color,
          frequencyType: draft.frequencyType,
          weeklyTarget: draft.weeklyTarget,
          trackDuration: draft.trackDuration,
          defaultDurationMinutes: draft.defaultDurationMinutes,
          createdAt: todayStr,
          archived: false,
          sortOrder: activeCount,
          updatedAt: now,
        };
        return { ...curr, habits: [...curr.habits, item] };
      });
      setHabitsStore(nextStore);
    }, '创建习惯失败');
  };

  const handleToggleHabitDate = async (habitId: string, dateStr: string) => {
    if (dateStr > todayStr) return;
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateHabits((curr) => {
        const habit = curr.habits.find((h) => h.id === habitId);
        const map = { ...(curr.checkins[habitId] ?? {}) };
        const existing = map[dateStr];
        const nextDone = !existing?.done;
        map[dateStr] = {
          done: nextDone,
          durationMinutes: nextDone
            ? existing?.durationMinutes ??
              (habit?.trackDuration ? habit.defaultDurationMinutes ?? 30 : undefined)
            : undefined,
          note: existing?.note,
          checkedAt: now,
          updatedAt: now,
        };
        return {
          ...curr,
          checkins: { ...curr.checkins, [habitId]: map },
        };
      });
      setHabitsStore(nextStore);
    }, '习惯打卡保存失败');
  };

  const handleToggleHabitToday = async (habitId: string) => {
    await handleToggleHabitDate(habitId, todayStr);
  };

  const handleUpdateHabitTodayDuration = async (habitId: string, minutes: number) => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateHabits((curr) => {
        const map = { ...(curr.checkins[habitId] ?? {}) };
        const existing = map[todayStr];
        map[todayStr] = {
          done: true,
          durationMinutes: Math.max(0, minutes),
          note: existing?.note,
          checkedAt: existing?.checkedAt ?? now,
          updatedAt: now,
        };
        return {
          ...curr,
          checkins: { ...curr.checkins, [habitId]: map },
        };
      });
      setHabitsStore(nextStore);
    }, '更新耗时失败');
  };

  const handleSetHabitDateCheckin = async (
    habitId: string,
    dateStr: string,
    payload: { done: boolean; durationMinutes?: number; note?: string },
  ) => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateHabits((curr) => {
        const map = { ...(curr.checkins[habitId] ?? {}) };
        map[dateStr] = {
          done: payload.done,
          durationMinutes: payload.done ? payload.durationMinutes : undefined,
          note: payload.note,
          checkedAt: now,
          updatedAt: now,
        };
        return {
          ...curr,
          checkins: { ...curr.checkins, [habitId]: map },
        };
      });
      setHabitsStore(nextStore);
    }, '更新补卡记录失败');
  };

  const handleUpdateHabit = async (habitId: string, patch: Partial<HabitItem>) => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateHabits((curr) => ({
        ...curr,
        habits: curr.habits.map((h) => (h.id === habitId ? { ...h, ...patch, updatedAt: now } : h)),
      }));
      setHabitsStore(nextStore);
    }, '更新习惯失败');
  };

  const handleMoveHabitOrder = async (habitId: string, direction: 'up' | 'down') => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateHabits((curr) => {
        const visible = curr.habits.filter((h) => !h.deleted && !h.archived);
        const others = curr.habits.filter((h) => h.deleted || h.archived);
        const reordered = moveItemOrder(visible, habitId, direction, now);
        return { ...curr, habits: [...reordered, ...others] };
      });
      setHabitsStore(nextStore);
    }, '调整习惯顺序失败');
  };

  const handleArchiveHabit = async (habitId: string) => {
    await handleUpdateHabit(habitId, { archived: true });
    setActiveHabitId(null);
  };

  const handleRestoreHabit = async (habitId: string) => {
    await handleUpdateHabit(habitId, { archived: false });
  };

  const handleDeleteHabit = async (habitId: string) => {
    await handleUpdateHabit(habitId, { deleted: true });
    setActiveHabitId(null);
  };

  // --- Tasks handlers ---
  const handleCreateTask = async (title: string, priority: TaskPriority, categoryId: string) => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateTasks((curr) => {
        const item: TaskItem = {
          id: generateId('task'),
          title,
          priority,
          categoryId,
          completed: false,
          createdAt: now,
          updatedAt: now,
          sortOrder: curr.tasks.length,
        };
        return { ...curr, tasks: [...curr.tasks, item] };
      });
      setTasksStore(nextStore);
    }, '创建任务失败');
  };

  const handleToggleTaskComplete = async (taskId: string) => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateTasks((curr) => ({
        ...curr,
        tasks: curr.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                completed: !t.completed,
                completedAt: !t.completed ? now : undefined,
                updatedAt: now,
              }
            : t,
        ),
      }));
      setTasksStore(nextStore);
    }, '更新任务状态失败');
  };

  const handleUpdateTask = async (taskId: string, patch: Partial<TaskItem>) => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateTasks((curr) => ({
        ...curr,
        tasks: curr.tasks.map((t) => (t.id === taskId ? { ...t, ...patch, updatedAt: now } : t)),
      }));
      setTasksStore(nextStore);
    }, '更新任务失败');
  };

  const handleDeleteTask = async (taskId: string) => {
    await handleUpdateTask(taskId, { deleted: true });
  };

  const handleRestoreTask = async (taskId: string) => {
    await handleUpdateTask(taskId, { deleted: false });
  };

  const handleClearCompletedTasks = async (categoryId = 'all') => {
    await safeRun(async () => {
      const now = Date.now();
      const nextStore = await storage.updateTasks((curr) => ({
        ...curr,
        tasks: curr.tasks.map((t) =>
          t.completed && !t.deleted && (categoryId === 'all' || t.categoryId === categoryId)
            ? { ...t, deleted: true, updatedAt: now }
            : t,
        ),
      }));
      setTasksStore(nextStore);
    }, '清空已完成任务失败');
  };

  const handleSaveCategories = async (categories: TaskCategory[]) => {
    await safeRun(async () => {
      const nextStore = await storage.updateTasks((curr) => ({
        ...curr,
        categories,
      }));
      setTasksStore(nextStore);
    }, '保存任务维度失败');
  };

  // --- Backup handlers ---
  const handleExportJson = async () => {
    const bundle = await storage.exportAllData();
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `siyuan-personal-home-backup-${todayStr}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportJson = async (raw: unknown) => {
    await storage.importAllData(raw);
    await bootstrapAll(true);
  };

  const nonDeletedHabitsSorted = useMemo(
    () =>
      habitsStore.habits
        .filter((h) => !h.deleted)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [habitsStore.habits],
  );
  const visibleHabitsSorted = useMemo(
    () => nonDeletedHabitsSorted.filter((h) => !h.archived),
    [nonDeletedHabitsSorted],
  );
  const activeHabit = activeHabitId
    ? habitsStore.habits.find((h) => !h.deleted && h.id === activeHabitId) ?? null
    : null;
  const activeHabitIdx = activeHabit && !activeHabit.archived
    ? visibleHabitsSorted.findIndex((h) => h.id === activeHabit.id)
    : -1;

  const topActiveTasks = useMemo(
    () => sortTasksByPriority(getActiveTasks(tasksStore.tasks)).slice(0, 5),
    [tasksStore.tasks],
  );

  const noteCardPrefs = useMemo<NoteCardDisplayPrefs>(
    () => ({
      previewLines: settings.previewLines ?? DEFAULT_NOTE_CARD_PREFS.previewLines,
      showThumbnail: settings.showCardThumbnail ?? DEFAULT_NOTE_CARD_PREFS.showThumbnail,
      showTags: settings.showCardTags ?? DEFAULT_NOTE_CARD_PREFS.showTags,
      snippetJustify: settings.snippetJustify ?? DEFAULT_NOTE_CARD_PREFS.snippetJustify,
      snippetIndent: settings.snippetIndent ?? DEFAULT_NOTE_CARD_PREFS.snippetIndent,
      groupByDate: settings.groupNotesByDate ?? DEFAULT_NOTE_CARD_PREFS.groupByDate,
    }),
    [settings],
  );

  const handleChangeNoteCardPrefs = (patch: Partial<NoteCardDisplayPrefs>) => {
    const settingsPatch: Partial<PluginSettings> = {};
    if (patch.previewLines !== undefined) settingsPatch.previewLines = patch.previewLines;
    if (patch.showThumbnail !== undefined) settingsPatch.showCardThumbnail = patch.showThumbnail;
    if (patch.showTags !== undefined) settingsPatch.showCardTags = patch.showTags;
    if (patch.snippetJustify !== undefined) settingsPatch.snippetJustify = patch.snippetJustify;
    if (patch.snippetIndent !== undefined) settingsPatch.snippetIndent = patch.snippetIndent;
    if (patch.groupByDate !== undefined) settingsPatch.groupNotesByDate = patch.groupByDate;
    void handlePatchSettings(settingsPatch);
  };

  const activeTheme = useMemo(
    () => resolveActiveTheme(settings.activeThemeId, settings.customThemes),
    [settings.activeThemeId, settings.customThemes],
  );
  const effectiveTheme = previewTheme ?? activeTheme;

  const handleSelectTheme = (themeId: string) => {
    void handlePatchSettings({ activeThemeId: themeId });
  };

  const handleSaveCustomTheme = (saved: HomeThemePreset, activate: boolean) => {
    const curr = Array.isArray(settings.customThemes) ? settings.customThemes : [];
    const exists = curr.some((t) => t.id === saved.id);
    const nextList = exists ? curr.map((t) => (t.id === saved.id ? saved : t)) : [...curr, saved];
    void handlePatchSettings({
      customThemes: nextList,
      ...(activate ? { activeThemeId: saved.id } : {}),
    });
  };

  const handleDeleteCustomTheme = (themeId: string) => {
    const curr = Array.isArray(settings.customThemes) ? settings.customThemes : [];
    const nextList = curr.filter((t) => t.id !== themeId);
    const nextActiveId =
      settings.activeThemeId === themeId ? DEFAULT_THEME_ID : settings.activeThemeId;
    void handlePatchSettings({
      customThemes: nextList,
      activeThemeId: nextActiveId,
    });
  };

  const rootStyle = useMemo(() => {
    const vars: Record<string, string> = buildThemeCssVars(effectiveTheme);
    if (settings.followEditorFont && editorFontFamily) {
      const stack = editorFontFamily
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) =>
          /^['"].*['"]$/.test(p) ||
          /^(serif|sans-serif|monospace|cursive|fantasy|system-ui)$/i.test(p)
            ? p
            : `"${p}"`,
        )
        .join(', ');
      if (stack) {
        vars['--sph-font-editor'] = `${stack}, var(--b3-font-family-protyle, var(--sph-font-ui))`;
      }
    }
    return vars as React.CSSProperties;
  }, [effectiveTheme, settings.followEditorFont, editorFontFamily]);

  const doneHabitsOverviewCount = useMemo(
    () =>
      visibleHabitsSorted.filter((h) =>
        Boolean(habitsStore.checkins[h.id]?.[todayStr]?.done),
      ).length,
    [visibleHabitsSorted, habitsStore.checkins, todayStr],
  );
  const overviewHabitPct =
    visibleHabitsSorted.length > 0
      ? Math.round((doneHabitsOverviewCount / visibleHabitsSorted.length) * 100)
      : 0;
  const isPaneLockedTab = activeSubTab === 'notes' || activeSubTab === 'gallery';

  return (
    <div
      ref={setRootEl}
      data-sph-theme-mode={effectiveTheme.mode}
      className={`sph-root ${settings.followEditorFont ? '' : 'sph-font-ui-only'}`}
      style={rootStyle}
    >
      {/* Multi-orb Aurora Mesh Gradient Backdrop */}
      <div className="sph-aurora-backdrop" aria-hidden="true" />

      {/* Primary Scrollable Viewport Stage */}
      <div
        ref={scrollStageRef}
        onScroll={handleStageScroll}
        className={`sph-scroll-stage ${
          activeSubTab === 'journal'
            ? 'sph-scroll-stage-fit'
            : isPaneLockedTab
              ? 'sph-scroll-stage-panes'
              : ''
        }`}
      >
        {/* Left-Aligned Frameless Editorial Header Bar (sticks with frosted glass on scroll) */}
        <nav
          className="sph-nav-bar"
          data-scrolled={isNavScrolled ? 'true' : 'false'}
          aria-label="主导航"
        >
          <div className="sph-shell sph-nav-inner">
            <div className="sph-nav-tabs">
              <div className="sph-nav-tablist" role="tablist" aria-label="个人主页功能页签">
                {SUB_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isSelected = activeSubTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => setActiveSubTab(tab.key)}
                      className="sph-nav-tab"
                    >
                      <Icon size={14} strokeWidth={1.75} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="sph-nav-actions" role="group" aria-label="主页工具">
              <button
                type="button"
                className="sph-nav-icon-btn"
                aria-label="打开主题配色"
                title="主题配色"
                onClick={() => setThemeStudioOpen(true)}
              >
                <Palette size={15} strokeWidth={1.75} />
              </button>
              <button
                type="button"
                className="sph-nav-icon-btn"
                aria-label="刷新主页"
                title="刷新主页"
                disabled={refreshing}
                onClick={() => void bootstrapAll(true)}
              >
                <RefreshCw size={15} strokeWidth={1.75} className={refreshing ? 'animate-spin' : ''} />
              </button>
              <button
                type="button"
                className="sph-nav-icon-btn"
                aria-label="打开设置"
                title="插件设置"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings size={15} strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </nav>

        <main
          className={`sph-shell sph-main-container sph-main-stage ${
            activeSubTab === 'journal'
              ? 'sph-main-stage-fit gap-3'
              : isPaneLockedTab
                ? 'sph-main-stage-panes gap-4'
                : 'gap-6'
          } flex flex-col`}
        >
          {errorBanner && (
            <div
              className="rounded-full px-5 py-2.5 text-xs flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'color-mix(in oklab, var(--sph-danger) 12%, transparent)',
                border: '1px solid color-mix(in oklab, var(--sph-danger) 30%, transparent)',
                color: 'var(--sph-danger)',
              }}
            >
              <span>{errorBanner}</span>
              <button
                type="button"
                className="text-xs font-medium"
                style={{ color: 'var(--sph-danger)' }}
                onClick={() => setErrorBanner(null)}
              >
                关闭
              </button>
            </div>
          )}

          {/* TAB 1: OVERVIEW (Action-First Editorial Bento Studio) */}
          {activeSubTab === 'overview' && (
            <>
              {/* Editorial Greeting Header + Right 4 Stat Badges */}
              <header className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-col gap-1.5">
                  <p className="sph-editorial-eyebrow">
                    PERSONAL STUDIO · {formatChineseDateHeader(todayStr)}
                  </p>
                  <h1 className="sph-editorial-title">{getGreeting()}</h1>
                </div>

                <div className="flex flex-wrap items-center gap-2 max-w-full" aria-label="知识库概览指标">
                    <button
                      type="button"
                      onClick={() => setActiveSubTab('notes')}
                      title="文档总数 · 点击进入笔记"
                      className="sph-stat-badge sph-stat-badge-interactive"
                    >
                      <FileText size={13} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--sph-accent)', opacity: 0.9 }} />
                      <span style={{ color: 'var(--sph-muted)' }}>文档</span>
                      <span className="sph-num-font text-[13px] font-bold" style={{ color: 'var(--sph-text)' }}>
                        {stats.totalDocs.toLocaleString()}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>篇</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const target = rootEl?.querySelector('#sph-writing-footprint');
                        target?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
                      }}
                      title={`累计 ${stats.totalWords.toLocaleString()} 字 · 共 ${stats.totalBlocks.toLocaleString()} 块 · 点击定位写作足迹`}
                      className="sph-stat-badge sph-stat-badge-interactive"
                    >
                      <Feather size={13} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--sph-accent)', opacity: 0.9 }} />
                      <span style={{ color: 'var(--sph-muted)' }}>字数</span>
                      <span className="sph-num-font text-[13px] font-bold" style={{ color: 'var(--sph-text)' }}>
                        {formatCompactWords(stats.totalWords)}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>字</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveSubTab('notes')}
                      title="近 7 日活跃更新 · 点击查看最近笔记"
                      className="sph-stat-badge sph-stat-badge-interactive"
                    >
                      <Activity size={13} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--sph-accent)', opacity: 0.9 }} />
                      <span style={{ color: 'var(--sph-muted)' }}>近7日</span>
                      <span className="sph-num-font text-[13px] font-bold" style={{ color: 'var(--sph-text)' }}>
                        {String(stats.recent7DaysDocs)}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>篇</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveSubTab('gallery')}
                      title="图库媒体总数（相册 + 笔记图片） · 点击进入图库"
                      className="sph-stat-badge sph-stat-badge-interactive"
                    >
                      <ImageIcon size={13} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--sph-accent)', opacity: 0.9 }} />
                      <span style={{ color: 'var(--sph-muted)' }}>图库</span>
                      <span className="sph-num-font text-[13px] font-bold" style={{ color: 'var(--sph-text)' }}>
                        {String(stats.galleryMediaCount ?? 0)}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>项</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveSubTab('journal')}
                      title="今年日记天数 · 点击进入日记与日历"
                      className="sph-stat-badge sph-stat-badge-interactive"
                    >
                      <Calendar size={13} strokeWidth={1.75} className="shrink-0" style={{ color: 'var(--sph-accent)', opacity: 0.9 }} />
                      <span style={{ color: 'var(--sph-muted)' }}>今年日记</span>
                      <span className="sph-num-font text-[13px] font-bold" style={{ color: 'var(--sph-text)' }}>
                        {String(stats.yearDiaryDays)}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--sph-subtle)' }}>天</span>
                    </button>
                </div>
              </header>

              {/* Bento Row 1: Action-First Today Journal + Today's Rhythm */}
              <div className="sph-bento-grid">
                <div className="sph-bento-col-left h-full">
                  <div className="sph-order-today h-full">
                    <TodayDailyNoteCard
                      todayStr={todayStr}
                      dailyNote={todayDailyNote}
                      loading={todayLoading}
                      hasActiveNotebook={Boolean(activeDiaryNotebookId)}
                      mountProtyle={mountProtyle}
                      refreshNonce={protyleRefreshNonce}
                      onOpenDoc={openDoc}
                      onCreateToday={() => void handleClickDiaryDate(todayStr)}
                    />
                  </div>
                </div>

                <div className="sph-bento-col-right h-full">
                  <section className="sph-panel p-5 sm:p-6 flex flex-col gap-5 h-full">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-col gap-0.5">
                        <span className="sph-editorial-eyebrow">TODAY&apos;S RHYTHM</span>
                        <h2 className="sph-editorial-section-title">今日节奏</h2>
                      </div>
                      <button
                        type="button"
                        className="sph-btn !px-3 !py-1.5 text-xs shrink-0"
                        onClick={() => setActiveSubTab('plan')}
                      >
                        <span>管理全部</span>
                        <ArrowRight size={13} strokeWidth={1.75} />
                      </button>
                    </div>

                    {/* Quick Habits Strip + Slim Progress Anchor */}
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--sph-subtle)' }}>
                        <span>习惯打卡</span>
                        {visibleHabitsSorted.length > 0 && (
                          <span className="sph-num-font font-medium" style={{ color: 'var(--sph-muted)' }}>
                            {doneHabitsOverviewCount}/{visibleHabitsSorted.length} · {overviewHabitPct}%
                          </span>
                        )}
                      </div>

                      {visibleHabitsSorted.length > 0 && (
                        <div className="sph-well h-1.5 w-full rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${overviewHabitPct}%`,
                              backgroundColor: 'var(--sph-anchor)',
                            }}
                          />
                        </div>
                      )}

                      {visibleHabitsSorted.length === 0 ? (
                        <div className="text-xs" style={{ color: 'var(--sph-muted)' }}>
                          还没有设置习惯，去「计划与习惯」添加一个吧。
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {visibleHabitsSorted.map((h) => {
                            const done = Boolean(habitsStore.checkins[h.id]?.[todayStr]?.done);
                            return (
                              <button
                                key={h.id}
                                type="button"
                                onClick={() => void handleToggleHabitToday(h.id)}
                                className="sph-pill-btn px-3.5 py-1.5 text-xs font-medium"
                                style={
                                  done
                                    ? {
                                        background: h.color,
                                        color: getContrastForeground(h.color),
                                        borderColor: 'transparent',
                                        boxShadow: `0 8px 20px -6px color-mix(in oklab, ${h.color} 55%, transparent)`,
                                      }
                                    : undefined
                                }
                              >
                                {done ? (
                                  <Check size={12} strokeWidth={3} />
                                ) : (
                                  <HabitIcon
                                    icon={h.icon}
                                    imgClassName="w-3.5 h-3.5 object-contain shrink-0"
                                  />
                                )}
                                <span>{h.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Quick Priority Tasks */}
                    <div
                      className="flex flex-col gap-1.5 pt-4 mt-auto"
                      style={{ borderTop: '1px solid var(--sph-hairline)' }}
                    >
                      <div className="text-xs pb-1" style={{ color: 'var(--sph-subtle)' }}>
                        近期重点待办
                      </div>
                      {topActiveTasks.length === 0 ? (
                        <div className="text-xs py-1" style={{ color: 'var(--sph-muted)' }}>
                          暂无待办事项，享受清净的一天。
                        </div>
                      ) : (
                        topActiveTasks.map((t) => {
                          const pm = PRIORITY_BADGE[t.priority];
                          return (
                            <div
                              key={t.id}
                              className="flex items-center gap-2.5 px-2.5 py-2 -mx-2.5 rounded-full text-[13.5px] transition-colors hover:bg-[var(--sph-hover)]"
                            >
                              <button
                                type="button"
                                aria-label={`完成任务 ${t.title}`}
                                onClick={() => void handleToggleTaskComplete(t.id)}
                                className="w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center transition-all hover:scale-105"
                                style={{
                                  border: '1.5px solid var(--sph-border-strong)',
                                  background: 'var(--sph-surface-well)',
                                }}
                              />
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium shrink-0"
                                style={{ backgroundColor: pm.bg, color: pm.color }}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: pm.color }}
                                />
                                {pm.label}
                              </span>
                              <button
                                type="button"
                                onClick={() => setActiveSubTab('plan')}
                                title="前往「计划与习惯」管理待办"
                                className="text-left truncate flex-1 hover:opacity-75 transition-opacity"
                              >
                                {t.title}
                              </button>
                              {t.linkedDocId && (
                                <button
                                  type="button"
                                  aria-label={`打开关联笔记 ${t.linkedDocTitle || t.title}`}
                                  title={t.linkedDocTitle || '打开关联笔记'}
                                  onClick={() => openDoc(t.linkedDocId!)}
                                  className="p-1 rounded-full shrink-0 hover:opacity-80"
                                  style={{ color: 'var(--sph-accent)' }}
                                >
                                  <ExternalLink size={12} />
                                </button>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </section>
                </div>
              </div>

              {/* Bento Row 2: Full-Width Writing Footprint Glass Bento */}
              <div id="sph-writing-footprint">
                <StatsHeatmapCard
                  stats={stats}
                  heatmap={heatmapData.days}
                  totalBlocksInYear={heatmapData.totalBlocks}
                  activeDaysInYear={heatmapData.activeDays}
                  year={heatmapYear}
                  showHeatmap={settings.showHeatmap}
                  weekStartDay={settings.weekStartDay}
                  hideStats
                  onChangeYear={(y) => void handleChangeHeatmapYear(y)}
                  onToggleHeatmap={() => void handlePatchSettings({ showHeatmap: !settings.showHeatmap })}
                  onClickDate={(d) => void handleClickDiaryDate(d)}
                />
              </div>
            </>
          )}

          {/* TAB 2: NOTES (Glass Notebook Navigator Studio) */}
          {activeSubTab === 'notes' && (
            <RecentDocsCard
              navigatorMode
              viewMode={settings.recentViewMode ?? 'list'}
              onChangeViewMode={(mode) => void handlePatchSettings({ recentViewMode: mode })}
              displayPrefs={noteCardPrefs}
              onChangeDisplayPrefs={handleChangeNoteCardPrefs}
              activeTab={recentTab}
              onChangeTab={(tab) => void handleChangeRecentTab(tab)}
              items={recentItems}
              hasMore={recentHasMore}
              loading={recentLoading}
              hideDailyNotes={settings.hideDailyNotesInRecent}
              onToggleHideDailyNotes={() => void handleToggleHideDailyNotes()}
              hiddenNotebookIds={settings.hiddenRecentNotebookIds ?? []}
              hiddenIds={settings.hiddenRecentIds ?? []}
              hiddenIdsCount={(settings.hiddenRecentIds ?? []).length}
              onToggleHiddenNotebook={(nbId) => void handleToggleHiddenNotebook(nbId)}
              onOpenHiddenIdsSettings={() => setSettingsOpen(true)}
              diaryNotebookId={activeDiaryNotebookId}
              notebookId={recentNotebookId}
              notebooks={notebooks}
              onChangeNotebook={(nbId) => void handleChangeRecentNotebook(nbId)}
              keyword={recentKeyword}
              onChangeKeyword={(kw) => handleChangeRecentKeyword(kw)}
              onLoadMore={() =>
                void loadRecentDocs(
                  recentTab,
                  notebooks,
                  recentReadsStore,
                  settings.hideDailyNotesInRecent,
                  settings.hiddenRecentNotebookIds ?? [],
                  settings.hiddenRecentIds ?? [],
                  recentNotebookId,
                  recentKeyword,
                  recentOffset + PAGE_SIZE,
                  true,
                )
              }
              onOpenDoc={openDoc}
            />
          )}

          {/* TAB 2.5: GALLERY (Dual-Source Aurora Glassmorphism Gallery — kept alive once visited) */}
          {hasVisitedGallery && (
            <div className={activeSubTab === 'gallery' ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
              <GalleryPage
                api={api}
                storage={storage}
                notebooks={notebooks}
                openDoc={openDoc}
                portalContainer={rootEl}
                refreshNonce={galleryRefreshNonce}
                isActive={activeSubTab === 'gallery'}
                onTotalCountChange={(cnt) =>
                  setStats((curr) =>
                    curr.galleryMediaCount === cnt ? curr : { ...curr, galleryMediaCount: cnt },
                  )
                }
              />
            </div>
          )}

          {/* TAB 3: JOURNAL & CALENDAR (Single-Layer Frosted Glass Calendar Board) */}
          {activeSubTab === 'journal' && (
            <FullCalendarBoard
              year={calYear}
              month={calMonth}
              todayStr={todayStr}
              weekStartDay={settings.weekStartDay}
              showTodoBadge={settings.showDiaryTodoBadge}
              daysMap={calendarDays}
              notebooks={notebooks}
              activeNotebookId={activeDiaryNotebookId}
              habits={nonDeletedHabitsSorted}
              checkins={habitsStore.checkins}
              tasks={tasksStore.tasks}
              portalContainer={rootEl}
              disableEscape={Boolean(
                activeHabitId || docPickerTarget || settingsOpen || themeStudioOpen,
              )}
              onChangeMonth={(y, m) => void handleChangeCalendarMonth(y, m)}
              onSelectNotebook={(nbId) => void handleSelectDiaryNotebook(nbId)}
              onOpenOrCreateDiary={(d) => void handleClickDiaryDate(d)}
              onJumpToday={() => void handleChangeCalendarMonth(currentYear, currentMonth)}
              onToggleHabitDate={(id, d) => void handleToggleHabitDate(id, d)}
              onToggleTaskComplete={(id) => void handleToggleTaskComplete(id)}
              onOpenHabitDetail={(id) => setActiveHabitId(id)}
              onOpenDoc={openDoc}
              onManagePlan={() => setActiveSubTab('plan')}
            />
          )}

          {/* TAB 4: PLAN & HABITS */}
          {activeSubTab === 'plan' && (
            <div className="sph-plan-split">
              <HabitCard
                habits={habitsStore.habits}
                checkins={habitsStore.checkins}
                todayStr={todayStr}
                weekStartDay={settings.weekStartDay}
                onToggleToday={(id) => void handleToggleHabitToday(id)}
                onUpdateTodayDuration={(id, mins) => void handleUpdateHabitTodayDuration(id, mins)}
                onOpenDetail={(id) => setActiveHabitId(id)}
                onCreateHabit={(draft) => void handleCreateHabit(draft)}
                onRestoreHabit={(id) => void handleRestoreHabit(id)}
              />

              <TaskCard
                tasks={tasksStore.tasks}
                categories={tasksStore.categories}
                viewMode={taskViewMode}
                onChangeViewMode={setTaskViewMode}
                filterCat={taskFilterCat}
                onChangeFilterCat={setTaskFilterCat}
                onCreateTask={(title, pr, cat) => void handleCreateTask(title, pr, cat)}
                onToggleComplete={(id) => void handleToggleTaskComplete(id)}
                onUpdateTask={(id, patch) => void handleUpdateTask(id, patch)}
                onDeleteTask={(id) => void handleDeleteTask(id)}
                onRestoreTask={(id) => void handleRestoreTask(id)}
                onClearCompleted={(catId) => void handleClearCompletedTasks(catId)}
                onSaveCategories={(cats) => void handleSaveCategories(cats)}
                onPickDoc={(id) => setDocPickerTarget({ kind: 'task', id })}
                onOpenDoc={openDoc}
              />
            </div>
          )}
        </main>
      </div>

      {activeHabit && (
        <HabitDetailModal
          habit={activeHabit}
          checkins={habitsStore.checkins[activeHabit.id] ?? {}}
          todayStr={todayStr}
          weekStartDay={settings.weekStartDay}
          isFirst={Boolean(activeHabit.archived) || activeHabitIdx <= 0}
          isLast={Boolean(activeHabit.archived) || activeHabitIdx === visibleHabitsSorted.length - 1}
          disableEscape={Boolean(docPickerTarget)}
          onClose={() => setActiveHabitId(null)}
          onSetDateCheckin={(id, dateStr, payload) =>
            void handleSetHabitDateCheckin(id, dateStr, payload)
          }
          onUpdateHabit={(id, patch) => void handleUpdateHabit(id, patch)}
          onMoveOrder={(id, dir) => void handleMoveHabitOrder(id, dir)}
          onArchive={(id) => void handleArchiveHabit(id)}
          onDelete={(id) => void handleDeleteHabit(id)}
          onPickDoc={(id) => setDocPickerTarget({ kind: 'habit', id })}
          onOpenDoc={openDoc}
        />
      )}

      <DocPickerModal
        open={Boolean(docPickerTarget)}
        title={
          docPickerTarget?.kind === 'hiddenDoc'
            ? '选择要屏蔽的父文档（含其下全部子文档）'
            : '关联思源笔记'
        }
        onClose={() => setDocPickerTarget(null)}
        onSearch={(kw) => api.searchDocs(kw)}
        onSelect={(doc) => {
          if (!docPickerTarget) return;
          if (docPickerTarget.kind === 'task') {
            void handleUpdateTask(docPickerTarget.id, {
              linkedDocId: doc.id,
              linkedDocTitle: doc.title,
            });
          } else if (docPickerTarget.kind === 'habit') {
            void handleUpdateHabit(docPickerTarget.id, {
              linkedDocId: doc.id,
              linkedDocTitle: doc.title,
            });
          } else if (docPickerTarget.kind === 'hiddenDoc') {
            setHiddenIdLabels((prev) => ({ ...prev, [doc.id]: doc.title }));
            void handleAddHiddenIds([doc.id]);
          }
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={settings}
        activeTheme={activeTheme}
        notebooks={notebooks}
        diaryNotebookId={activeDiaryNotebookId}
        hiddenIdLabels={hiddenIdLabels}
        disableEscape={Boolean(docPickerTarget) || themeStudioOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenThemeStudio={() => {
          setSettingsOpen(false);
          setThemeStudioOpen(true);
        }}
        onChangeSettings={(patch) => void handlePatchSettings(patch)}
        onToggleHiddenNotebook={(nbId) => void handleToggleHiddenNotebook(nbId)}
        onAddHiddenIds={(ids) => void handleAddHiddenIds(ids)}
        onRemoveHiddenId={(id) => void handleRemoveHiddenId(id)}
        onPickHiddenDoc={() => setDocPickerTarget({ kind: 'hiddenDoc' })}
        onExportJson={handleExportJson}
        onImportJson={handleImportJson}
      />

      <ThemeStudioModal
        open={themeStudioOpen}
        activeTheme={activeTheme}
        customThemes={settings.customThemes ?? []}
        onClose={() => setThemeStudioOpen(false)}
        onSelectTheme={handleSelectTheme}
        onSaveCustomTheme={handleSaveCustomTheme}
        onDeleteCustomTheme={handleDeleteCustomTheme}
        onPreviewTheme={setPreviewTheme}
      />
    </div>
  );
};
