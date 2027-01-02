import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDownUp,
  ArrowUp,
  BookOpen,
  Check,
  CheckSquare,
  ClipboardPaste,
  Clock,
  Copy,
  Crop,
  Edit3,
  ExternalLink,
  FilePlus2,
  Folder,
  FolderInput,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  ImageOff,
  LayoutDashboard,
  LayoutGrid,
  Link2,
  List,
  MoreHorizontal,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Undo2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import {
  collectAllGalleryTags,
  countActiveFilters,
  createDefaultGalleryMeta,
  deleteGalleryMetaKey,
  distributeMasonryColumns,
  encodeAlbumUrl,
  filterAndSortGalleryItems,
  formatGalleryDate,
  getBaseName,
  getSizeLevelIndex,
  groupItemsByMonth,
  isImageFile,
  moveGalleryMetaKey,
  pruneOrphanGalleryMeta,
  sizeLevelToPx,
  trashItemKey,
  validateAlbumName,
} from '../../domain/galleryLogic';
import {
  DEFAULT_GALLERY_FILTER,
  GALLERY_DEFAULT_ALBUM,
  type GalleryAiConfig,
  type GalleryAlbumSummary,
  type GalleryFilterState,
  type GalleryMediaItem,
  type GalleryMetaStore,
  type GalleryNavScope,
  type GallerySortKey,
  type GalleryViewMode,
} from '../../domain/galleryTypes';
import {
  analyzeImageWithAi,
  buildMarkdownEmbed,
  buildTrashMediaItems,
  collectNoteAssetToAlbum,
  copyToClipboard,
  createAlbum,
  deleteAlbumFilesToTrash,
  executeBatchRenameFiles,
  insertMediaToActiveNote,
  isAiConfigured,
  loadCuratedAlbums,
  loadNoteAssets,
  moveMediaFile,
  permanentDeleteTrashFile,
  preloadMissingExif,
  relabelNoteAssetsWithNotebooks,
  renameAlbum,
  renameMediaFile,
  restoreTrashFile,
  runOcrForItem,
  trashMediaFile,
  uploadMediaFiles,
} from '../../services/galleryService';
import type { SiYuanClient, SiYuanNotebook } from '../../services/siyuanApi';
import type { StorageService } from '../../services/storageService';
import { GalleryImageEditorModal } from './GalleryImageEditorModal';
import { GalleryLightbox } from './GalleryLightbox';
import {
  AiConfigModal,
  AlbumCoverPickerModal,
  BatchRenameModal,
  BatchTagModal,
  DuplicateScannerModal,
  GalleryConfirmModal,
  GalleryPromptModal,
  PickAlbumModal,
} from './GalleryToolsModals';
import { isActiveVisibleTab, isGalleryShortcutTargetActive } from './galleryDomUtils';

export interface GalleryPageProps {
  api: SiYuanClient;
  storage: StorageService;
  notebooks: SiYuanNotebook[];
  openDoc: (docId: string) => void;
  portalContainer: HTMLElement | null;
  refreshNonce?: number;
  isActive?: boolean;
  onTotalCountChange?: (count: number) => void;
}

const NOTEBOOK_DOT_COLORS = [
  '#3B82F6',
  '#10B981',
  '#8B5CF6',
  '#F59E0B',
  '#EC4899',
  '#06B6D4',
];

const SORT_OPTIONS: Array<{ key: GallerySortKey; label: string }> = [
  { key: 'new', label: '最新添加' },
  { key: 'old', label: '最早添加' },
  { key: 'shotNew', label: '拍摄时间（新→旧）' },
  { key: 'shotOld', label: '拍摄时间（旧→新）' },
  { key: 'name', label: '名称 A → Z' },
  { key: 'nameDesc', label: '名称 Z → A' },
];

const VIEW_OPTIONS: Array<{
  key: GalleryViewMode;
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
}> = [
  { key: 'masonry', label: '瀑布流', icon: LayoutDashboard },
  { key: 'grid', label: '网格', icon: LayoutGrid },
  { key: 'list', label: '列表', icon: List },
];

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'warn' | 'error';
}

interface ContextMenuState {
  x: number;
  y: number;
  kind: 'item' | 'album';
  item?: GalleryMediaItem;
  albumName?: string;
}

const GalleryContextMenu: React.FC<{
  x: number;
  y: number;
  portalContainer: HTMLElement;
  children: React.ReactNode;
}> = ({ x, y, portalContainer, children }) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>(() => {
    const rect = portalContainer.getBoundingClientRect();
    return {
      left: Math.max(8, x - rect.left),
      top: Math.max(8, y - rect.top),
    };
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = portalContainer.getBoundingClientRect();
    const w = el.offsetWidth || 196;
    const h = el.offsetHeight || 160;
    const rawLeft = x - rect.left;
    const rawTop = y - rect.top;
    setPos({
      left: Math.max(8, Math.min(rawLeft, Math.max(8, rect.width - w - 8))),
      top: Math.max(8, Math.min(rawTop, Math.max(8, rect.height - h - 8))),
    });
  }, [x, y, portalContainer]);

  return createPortal(
    <div
      ref={menuRef}
      className="sph-gallery-context"
      style={{ left: `${pos.left}px`, top: `${pos.top}px` }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    portalContainer,
  );
};

export const GalleryPage: React.FC<GalleryPageProps> = ({
  api,
  storage,
  notebooks,
  openDoc,
  portalContainer,
  refreshNonce = 0,
  isActive = true,
  onTotalCountChange,
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const sortPopoverRef = useRef<HTMLDivElement | null>(null);
  const filterPopoverRef = useRef<HTMLDivElement | null>(null);
  const toolsPopoverRef = useRef<HTMLDivElement | null>(null);
  const metaSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragCounterRef = useRef(0);
  const cacheVersionsRef = useRef<Map<string, number>>(new Map());
  const mountedRef = useRef(true);
  const dirtyMetaRef = useRef(false);
  const pendingMetaUpdatersRef = useRef<Array<(curr: GalleryMetaStore) => GalleryMetaStore>>([]);
  const latestMetaRef = useRef<GalleryMetaStore>(createDefaultGalleryMeta());
  const exifAbortRef = useRef<AbortController | null>(null);
  const aiAutoAbortRef = useRef<AbortController | null>(null);
  const notebooksRef = useRef<SiYuanNotebook[]>(notebooks);
  notebooksRef.current = notebooks;

  const [meta, setMeta] = useState<GalleryMetaStore>(() => createDefaultGalleryMeta());
  const [albums, setAlbums] = useState<GalleryAlbumSummary[]>([]);
  const [curatedItems, setCuratedItems] = useState<GalleryMediaItem[]>([]);
  const [noteItems, setNoteItems] = useState<GalleryMediaItem[]>([]);
  const [noteLoaded, setNoteLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notesLoading, setNotesLoading] = useState(true);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [scope, setScope] = useState<GalleryNavScope>({ type: 'all' });
  const [activeTag, setActiveTag] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<GalleryFilterState>(DEFAULT_GALLERY_FILTER);
  const [selectMode, setSelectMode] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(() => new Set());

  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [dragOverAlbum, setDragOverAlbum] = useState<string | null>(null);
  const [uploadState, setUploadState] = useState<{
    done: number;
    total: number;
    album: string;
  } | null>(null);
  const [aiAutoProgress, setAiAutoProgress] = useState<{ done: number; total: number } | null>(null);
  const [failedMediaKeys, setFailedMediaKeys] = useState<Set<string>>(() => new Set());
  const [feedScrolled, setFeedScrolled] = useState(false);
  const [showBackTop, setShowBackTop] = useState(false);
  const [renderLimit, setRenderLimit] = useState(60);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [stageWidth, setStageWidth] = useState(960);

  // Lightbox & Tool Modals
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [editorItem, setEditorItem] = useState<GalleryMediaItem | null>(null);
  const [dupOpen, setDupOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [batchRenameOpen, setBatchRenameOpen] = useState(false);
  const [batchTagOpen, setBatchTagOpen] = useState(false);
  const [pickAlbumState, setPickAlbumState] = useState<{
    title: string;
    subtitle?: string;
    excludeAlbum?: string;
    onPick: (albumName: string) => void;
  } | null>(null);
  const [coverPickerAlbum, setCoverPickerAlbum] = useState<GalleryAlbumSummary | null>(null);
  const [promptState, setPromptState] = useState<{
    title: string;
    label: string;
    initialValue?: string;
    placeholder?: string;
    multiline?: boolean;
    okLabel?: string;
    validate?: (v: string) => string | null;
    onConfirm: (v: string) => void | Promise<void>;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    okLabel?: string;
    danger?: boolean;
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  const anySubModalOpen = Boolean(
    editorItem ||
      dupOpen ||
      aiOpen ||
      batchRenameOpen ||
      batchTagOpen ||
      pickAlbumState ||
      coverPickerAlbum ||
      promptState ||
      confirmState,
  );

  const showToast = useCallback((message: string, tone: ToastState['tone'] = 'info') => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), message, tone });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 2800);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      exifAbortRef.current?.abort();
      aiAutoAbortRef.current?.abort();
      if (metaSaveTimerRef.current) {
        clearTimeout(metaSaveTimerRef.current);
        metaSaveTimerRef.current = null;
      }
      const pending = pendingMetaUpdatersRef.current.splice(0);
      if (pending.length > 0 && dirtyMetaRef.current) {
        dirtyMetaRef.current = false;
        void storage
          .updateGalleryMeta((disk) => pending.reduce((acc, fn) => fn(acc), disk))
          .catch(() => undefined);
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [storage]);

  const flushPendingMeta = useCallback(async (): Promise<void> => {
    if (metaSaveTimerRef.current) {
      clearTimeout(metaSaveTimerRef.current);
      metaSaveTimerRef.current = null;
    }
    const batch = pendingMetaUpdatersRef.current.splice(0);
    if (batch.length === 0) return;
    dirtyMetaRef.current = false;
    try {
      const persisted = await storage.updateGalleryMeta((disk) =>
        batch.reduce((acc, fn) => fn(acc), disk),
      );
      latestMetaRef.current = persisted;
      if (mountedRef.current) setMeta(persisted);
    } catch {
      // Keep optimistic in-memory state if flush fails transiently
    }
  }, [storage]);

  const updateMeta = useCallback(
    async (
      updater: (curr: GalleryMetaStore) => GalleryMetaStore,
      immediate = false,
    ): Promise<void> => {
      setMeta((curr) => {
        const next = updater(curr);
        latestMetaRef.current = next;
        return next;
      });
      if (metaSaveTimerRef.current) {
        clearTimeout(metaSaveTimerRef.current);
        metaSaveTimerRef.current = null;
      }
      if (immediate) {
        const batch = pendingMetaUpdatersRef.current.splice(0);
        batch.push(updater);
        dirtyMetaRef.current = false;
        try {
          const persisted = await storage.updateGalleryMeta((disk) =>
            batch.reduce((acc, fn) => fn(acc), disk),
          );
          latestMetaRef.current = persisted;
          if (mountedRef.current) setMeta(persisted);
        } catch (err) {
          if (mountedRef.current) {
            showToast(err instanceof Error ? err.message : '保存图库元数据失败', 'error');
          }
        }
      } else {
        pendingMetaUpdatersRef.current.push(updater);
        dirtyMetaRef.current = true;
        metaSaveTimerRef.current = setTimeout(() => {
          metaSaveTimerRef.current = null;
          void flushPendingMeta();
        }, 280);
      }
    },
    [storage, showToast, flushPendingMeta],
  );

  const decorateWithCacheVersion = useCallback((items: GalleryMediaItem[]): GalleryMediaItem[] => {
    return items.map((it) => {
      const v = cacheVersionsRef.current.get(it.key);
      if (!v || it.source !== 'album') return it;
      return {
        ...it,
        cacheVersion: v,
        url: encodeAlbumUrl(it.album, it.name, v),
      };
    });
  }, []);

  const refreshCurated = useCallback(
    async (silent = false): Promise<GalleryMediaItem[]> => {
      if (!silent) setLoading(true);
      setErrorMsg(null);
      try {
        await flushPendingMeta();
        const [loadedMeta, res] = await Promise.all([
          storage.loadGalleryMeta(),
          loadCuratedAlbums(api),
        ]);
        if (!silent && mountedRef.current) {
          setFailedMediaKeys((prev) => (prev.size === 0 ? prev : new Set()));
        }
        const decoratedAlbums = res.albums.map((a) => ({
          ...a,
          files: decorateWithCacheVersion(a.files),
        }));
        const decoratedItems = decoratedAlbums.flatMap((a) => a.files);
        if (mountedRef.current) {
          setAlbums(decoratedAlbums);
          setCuratedItems(decoratedItems);
        }

        let nextMeta = loadedMeta;
        if (!res.readFailed) {
          const activeKeys = new Set(decoratedItems.map((it) => it.key));
          const activeAlbumNames = new Set(decoratedAlbums.map((a) => a.name));
          const pruned = pruneOrphanGalleryMeta(loadedMeta, activeKeys, activeAlbumNames);
          nextMeta = pruned.meta;
          if (pruned.changed) {
            await storage.saveGalleryMeta(nextMeta).catch(() => undefined);
          }
        }
        latestMetaRef.current = nextMeta;
        if (mountedRef.current) {
          setMeta(nextMeta);
          setScope((curr) =>
            curr.type === 'album' && !decoratedAlbums.some((a) => a.name === curr.album)
              ? { type: 'all' }
              : curr,
          );
        }
        return decoratedItems;
      } catch (err) {
        if (mountedRef.current) {
          setErrorMsg(err instanceof Error ? err.message : '加载图库失败');
        }
        return [];
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    },
    [api, storage, decorateWithCacheVersion, flushPendingMeta],
  );

  const markMediaFailed = useCallback((key: string) => {
    setFailedMediaKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }, []);

  const refreshNoteAssets = useCallback(async (silent = false) => {
    if (!silent) setNotesLoading(true);
    setNotesError(null);
    try {
      const items = await loadNoteAssets(api, notebooksRef.current);
      if (mountedRef.current) {
        setNoteItems(items);
        setNoteLoaded(true);
        if (!silent) {
          setFailedMediaKeys((prev) => (prev.size === 0 ? prev : new Set()));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '扫描笔记图片失败';
      if (mountedRef.current) {
        setNotesError(msg);
        setNoteLoaded(true);
      }
      if (!silent) {
        showToast(msg, 'error');
      }
    } finally {
      if (mountedRef.current) setNotesLoading(false);
    }
  }, [api, showToast]);

  useEffect(() => {
    void Promise.allSettled([refreshCurated(false), refreshNoteAssets(false)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (refreshNonce > 0) {
      void Promise.allSettled([refreshCurated(true), refreshNoteAssets(true)]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshNonce]);

  // Re-measure stage width whenever Gallery becomes active again under keep-alive
  useEffect(() => {
    if (!isActive) return;
    const el = stageRef.current;
    if (el && el.clientWidth > 0) {
      setStageWidth(el.clientWidth);
    }
  }, [isActive]);

  // Track stage width with ResizeObserver for true masonry column count
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 0) setStageWidth(w);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset drag overlay reliably if drag ends outside window or drop is cancelled
  useEffect(() => {
    const resetDrag = () => {
      dragCounterRef.current = 0;
      setDropActive(false);
      setDragOverAlbum(null);
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('drop', resetDrag);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('drop', resetDrag);
    };
  }, []);

  useEffect(() => {
    if (!isActive) {
      setSortMenuOpen(false);
      setFilterMenuOpen(false);
      setToolsMenuOpen(false);
      setContextMenu(null);
    }
  }, [isActive]);

  // Dismiss popovers & context menu on outside click
  useEffect(() => {
    if (!sortMenuOpen && !filterMenuOpen && !toolsMenuOpen && !contextMenu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (sortMenuOpen && sortPopoverRef.current && !sortPopoverRef.current.contains(target)) {
        setSortMenuOpen(false);
      }
      if (filterMenuOpen && filterPopoverRef.current && !filterPopoverRef.current.contains(target)) {
        setFilterMenuOpen(false);
      }
      if (toolsMenuOpen && toolsPopoverRef.current && !toolsPopoverRef.current.contains(target)) {
        setToolsMenuOpen(false);
      }
      if (contextMenu) {
        setContextMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!isActive || !isActiveVisibleTab(stageRef.current)) return;
        setSortMenuOpen(false);
        setFilterMenuOpen(false);
        setToolsMenuOpen(false);
        setContextMenu(null);
      }
    };
    const onScroll = () => {
      if (contextMenu) setContextMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [sortMenuOpen, filterMenuOpen, toolsMenuOpen, contextMenu, isActive]);

  const resolvedNoteItems = useMemo(
    () => relabelNoteAssetsWithNotebooks(noteItems, notebooks),
    [noteItems, notebooks],
  );

  const unifiedItems = useMemo(
    () => [...curatedItems, ...resolvedNoteItems],
    [curatedItems, resolvedNoteItems],
  );

  useEffect(() => {
    if (!loading && noteLoaded && onTotalCountChange) {
      onTotalCountChange(unifiedItems.length);
    }
  }, [loading, noteLoaded, unifiedItems.length, onTotalCountChange]);

  const noteNotebooks = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of resolvedNoteItems) {
      const seenBoxes = new Set<string>();
      for (const ref of item.noteRefs ?? []) {
        if (!ref.box || seenBoxes.has(ref.box)) continue;
        seenBoxes.add(ref.box);
        counts.set(ref.box, (counts.get(ref.box) ?? 0) + 1);
      }
    }
    return notebooks
      .filter((nb) => !nb.closed && (counts.get(nb.id) ?? 0) > 0)
      .map((nb, idx) => ({
        id: nb.id,
        name: nb.name,
        count: counts.get(nb.id) ?? 0,
        color: NOTEBOOK_DOT_COLORS[idx % NOTEBOOK_DOT_COLORS.length],
      }));
  }, [resolvedNoteItems, notebooks]);

  // If the selected notebook closes or loses all images, bounce back to `notes`.
  useEffect(() => {
    if (
      scope.type === 'notebook' &&
      noteLoaded &&
      !noteNotebooks.some((nb) => nb.id === scope.notebookId)
    ) {
      setScope({ type: 'notes' });
    }
  }, [scope, noteLoaded, noteNotebooks]);

  const trashItems = useMemo(() => buildTrashMediaItems(meta.trash), [meta.trash]);

  const allTags = useMemo(
    () => collectAllGalleryTags(unifiedItems, meta),
    [unifiedItems, meta],
  );

  const favCount = useMemo(
    () => unifiedItems.filter((it) => Boolean(meta.favorites[it.key])).length,
    [unifiedItems, meta.favorites],
  );

  const activeFilterCount = useMemo(
    () => countActiveFilters(filter, scope.type),
    [filter, scope.type],
  );

  const visibleList = useMemo(
    () =>
      filterAndSortGalleryItems(curatedItems, trashItems, resolvedNoteItems, meta, {
        scope,
        activeTag,
        search,
        filter,
        sort: meta.ui.sort,
        view: meta.ui.view,
      }),
    [curatedItems, trashItems, resolvedNoteItems, meta, scope, activeTag, search, filter],
  );

  // Auto-close lightbox if visible list becomes empty after filter/move/delete
  useEffect(() => {
    if (lightboxOpen && visibleList.length === 0) {
      setLightboxOpen(false);
    } else if (lightboxOpen && lightboxIndex >= visibleList.length) {
      setLightboxIndex(Math.max(0, visibleList.length - 1));
    }
  }, [lightboxOpen, visibleList.length, lightboxIndex]);

  // Background EXIF prefetch when switching to shot-date sorting
  useEffect(() => {
    const needsExif = meta.ui.sort === 'shotNew' || meta.ui.sort === 'shotOld';
    if (!needsExif || unifiedItems.length === 0) return;
    exifAbortRef.current?.abort();
    const ctrl = new AbortController();
    exifAbortRef.current = ctrl;
    void preloadMissingExif(
      unifiedItems,
      latestMetaRef.current.exif,
      (found) => {
        if (!mountedRef.current || ctrl.signal.aborted) return;
        void updateMeta(
          (curr) => ({ ...curr, exif: { ...curr.exif, ...found } }),
          false,
        );
      },
      ctrl.signal,
    );
    return () => {
      ctrl.abort();
    };
  }, [meta.ui.view, meta.ui.sort, unifiedItems, updateMeta]);

  const switchScope = useCallback((nextScope: GalleryNavScope, clearTag = true) => {
    setScope(nextScope);
    if (clearTag) setActiveTag('');
    setSelectMode(false);
    setSelection(new Set());
  }, []);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = 0;
    }
    setFeedScrolled(false);
    setShowBackTop(false);
  }, [scope, activeTag]);

  useEffect(() => {
    setRenderLimit(60);
  }, [scope, activeTag, search, filter, meta.ui.sort, meta.ui.view]);

  const renderedList = useMemo(
    () => visibleList.slice(0, renderLimit),
    [visibleList, renderLimit],
  );
  const hasMoreRender = renderedList.length < visibleList.length;

  const loadMoreRendered = useCallback(() => {
    setRenderLimit((prev) =>
      prev < visibleList.length ? Math.min(visibleList.length, prev + 60) : prev,
    );
  }, [visibleList.length]);

  useEffect(() => {
    if (!isActive || !hasMoreRender) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreRendered();
        }
      },
      { root: null, rootMargin: '0px 0px 320px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isActive, hasMoreRender, renderedList.length, loadMoreRendered]);

  useEffect(() => {
    if (!isActive) return;
    const stageEl = feedRef.current?.closest?.('.sph-scroll-stage') as HTMLElement | null;
    if (!stageEl) return;
    const onStageScroll = () => {
      const feedEl = feedRef.current;
      const feedTop = feedEl?.scrollTop ?? 0;
      setShowBackTop(feedTop > 280 || stageEl.scrollTop > 280);
      if (hasMoreRender && stageEl.scrollHeight - stageEl.scrollTop - stageEl.clientHeight <= 320) {
        loadMoreRendered();
      }
    };
    stageEl.addEventListener('scroll', onStageScroll, { passive: true });
    return () => stageEl.removeEventListener('scroll', onStageScroll);
  }, [isActive, hasMoreRender, loadMoreRendered]);

  const scrollToTop = useCallback(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = reduced ? 'auto' : 'smooth';
    const feedEl = feedRef.current;
    if (feedEl && feedEl.scrollTop > 0) {
      if (typeof feedEl.scrollTo === 'function') {
        feedEl.scrollTo({ top: 0, behavior });
      } else {
        feedEl.scrollTop = 0;
      }
    }
    const stageEl = feedEl?.closest?.('.sph-scroll-stage') as HTMLElement | null;
    if (stageEl && stageEl.scrollTop > 0) {
      if (typeof stageEl.scrollTo === 'function') {
        stageEl.scrollTo({ top: 0, behavior });
      } else {
        stageEl.scrollTop = 0;
      }
    }
  }, []);

  const targetAlbumForUpload = useMemo(() => {
    if (scope.type === 'album') return scope.album;
    return albums[0]?.name ?? GALLERY_DEFAULT_ALBUM;
  }, [scope, albums]);

  const cardWidthPx = meta.ui.size || 240;
  const masonryGap = stageWidth < 600 ? 10 : 14;
  const masonryColumns = useMemo(() => {
    const raw = Math.floor((stageWidth + masonryGap) / (cardWidthPx + masonryGap));
    return Math.max(2, Math.min(6, raw));
  }, [stageWidth, cardWidthPx, masonryGap]);

  const masonryBuckets = useMemo(() => {
    const entries = renderedList.map((item, index) => ({ item, index }));
    return distributeMasonryColumns(entries, meta.sizes, masonryColumns);
  }, [renderedList, meta.sizes, masonryColumns]);

  const timelineGroups = useMemo(
    () => groupItemsByMonth(renderedList, meta, meta.ui.sort),
    [renderedList, meta],
  );

  const scopeTitle = useMemo(() => {
    if (scope.type === 'album') return scope.album;
    if (scope.type === 'albums') return '全部相册';
    if (scope.type === 'fav') return '收藏';
    if (scope.type === 'recent') return '最近添加';
    if (scope.type === 'notes') return '全部笔记图片';
    if (scope.type === 'notebook') {
      return noteNotebooks.find((n) => n.id === scope.notebookId)?.name ?? '笔记本图片';
    }
    if (scope.type === 'trash') return '回收站';
    return '全部图片';
  }, [scope, noteNotebooks]);

  const handleUploadFiles = useCallback(
    async (files: File[] | FileList, albumOverride?: string) => {
      const target = albumOverride || targetAlbumForUpload;
      setUploadState({ done: 0, total: files.length, album: target });
      try {
        const res = await uploadMediaFiles(api, target, files, (done, total) => {
          if (mountedRef.current) setUploadState({ done, total, album: target });
        });
        if (res.uploadedCount > 0) {
          showToast(`已上传 ${res.uploadedCount} 个文件到「${target}」`);
          const refreshedItems = await refreshCurated(true);
          if (mountedRef.current && (scope.type === 'notes' || scope.type === 'notebook' || scope.type === 'trash')) {
            setScope({ type: 'album', album: target });
          }
          const aiCfg = latestMetaRef.current.ai;
          if (aiCfg.auto && isAiConfigured(aiCfg)) {
            const addedKeys = new Set(res.uploadedKeys);
            const targets = refreshedItems
              .filter((it) => addedKeys.has(it.key) && isImageFile(it.name))
              .slice(0, 12);
            if (targets.length > 0 && mountedRef.current) {
              aiAutoAbortRef.current?.abort();
              const ctrl = new AbortController();
              aiAutoAbortRef.current = ctrl;
              setAiAutoProgress({ done: 0, total: targets.length });
              void (async () => {
                let done = 0;
                try {
                  for (const t of targets) {
                    if (!mountedRef.current || ctrl.signal.aborted) break;
                    try {
                      const aiRes = await analyzeImageWithAi(t, latestMetaRef.current.ai);
                      if (!mountedRef.current || ctrl.signal.aborted) break;
                      await updateMeta((curr) => {
                        const nextTags = { ...curr.tags };
                        if (aiRes.tags && aiRes.tags.length > 0) {
                          const existing = nextTags[t.key] ?? [];
                          nextTags[t.key] = Array.from(new Set([...existing, ...aiRes.tags])).slice(0, 20);
                        }
                        const nextDesc = { ...curr.descriptions };
                        if (aiRes.description) nextDesc[t.key] = aiRes.description;
                        const nextOcr = { ...curr.ocr };
                        if (aiRes.ocr) nextOcr[t.key] = aiRes.ocr;
                        return { ...curr, tags: nextTags, descriptions: nextDesc, ocr: nextOcr };
                      }, false);
                    } catch {
                      // Continue remaining files silently
                    }
                    done++;
                    if (mountedRef.current && !ctrl.signal.aborted) {
                      setAiAutoProgress({ done, total: targets.length });
                    }
                  }
                  if (mountedRef.current) {
                    showToast(
                      ctrl.signal.aborted ? '已中止新图片 AI 识别' : '新图片 AI 识别已完成',
                      ctrl.signal.aborted ? 'warn' : 'info',
                    );
                  }
                } finally {
                  if (aiAutoAbortRef.current === ctrl) aiAutoAbortRef.current = null;
                  if (mountedRef.current) setAiAutoProgress(null);
                }
              })();
            }
          }
        } else if (res.firstError) {
          showToast(`上传失败：${res.firstError}`, 'error');
        } else {
          showToast('仅支持图片和视频文件', 'warn');
        }
        if (res.skippedCount > 0 && res.uploadedCount > 0) {
          showToast(`已跳过 ${res.skippedCount} 个不支持的文件`, 'warn');
        }
      } finally {
        if (mountedRef.current) setUploadState(null);
      }
    },
    [api, targetAlbumForUpload, scope.type, showToast, refreshCurated, updateMeta],
  );

  // Global keyboard shortcuts ('/' search, 'Esc' exit select mode) & Ctrl+V paste upload
  useEffect(() => {
    if (!isActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightboxOpen || anySubModalOpen) return;
      if (!isGalleryShortcutTargetActive(stageRef.current)) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape' && selectMode && !typing) {
        setSelectMode(false);
        setSelection(new Set());
      }
    };
    const onPaste = (e: ClipboardEvent) => {
      if (lightboxOpen || anySubModalOpen) return;
      if (!isGalleryShortcutTargetActive(stageRef.current)) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || Boolean(target?.isContentEditable)) return;
      const files: File[] = [];
      const dt = e.clipboardData;
      if (dt?.files?.length) {
        for (const f of Array.from(dt.files)) {
          if (/^(image|video)\//i.test(f.type) || isImageFile(f.name)) files.push(f);
        }
      }
      if (files.length === 0 && dt?.items) {
        for (const it of Array.from(dt.items)) {
          if (it.kind === 'file' && /^(image|video)\//i.test(it.type)) {
            const f = it.getAsFile();
            if (f) files.push(f);
          }
        }
      }
      if (files.length > 0) {
        e.preventDefault();
        void handleUploadFiles(files);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, [isActive, lightboxOpen, anySubModalOpen, selectMode, handleUploadFiles]);

  const handlePasteButtonClick = async () => {
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        const files: File[] = [];
        for (const it of items) {
          const imgType = it.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await it.getType(imgType);
            const ext = imgType.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
            files.push(new File([blob], `clipboard.${ext}`, { type: imgType }));
          }
        }
        if (files.length > 0) {
          await handleUploadFiles(files);
          return;
        }
      }
      showToast('剪贴板中未检测到图片，可直接按 Ctrl+V 粘贴', 'warn');
    } catch {
      showToast('浏览器未授权读取剪贴板，请直接按 Ctrl+V 粘贴', 'warn');
    }
  };

  const handleRecordSize = useCallback(
    (itemKey: string, w: number, h: number) => {
      if (!w || !h) return;
      const existing = latestMetaRef.current.sizes[itemKey];
      if (existing && existing[0] === Math.round(w) && existing[1] === Math.round(h)) return;
      void updateMeta(
        (curr) => ({
          ...curr,
          sizes: { ...curr.sizes, [itemKey]: [Math.round(w), Math.round(h)] },
        }),
        false,
      );
    },
    [updateMeta],
  );

  const handleToggleFav = useCallback(
    (item: GalleryMediaItem) => {
      if (item.source === 'trash') return;
      updateMeta((curr) => {
        const nextFavs = { ...curr.favorites };
        if (nextFavs[item.key]) delete nextFavs[item.key];
        else nextFavs[item.key] = true;
        return { ...curr, favorites: nextFavs };
      }, true);
    },
    [updateMeta],
  );

  const handleAddTag = useCallback(
    (item: GalleryMediaItem, raw: string) => {
      const incoming = raw
        .split(/[\s,，、]+/)
        .map((s) => s.replace(/^#+/, '').trim().slice(0, 24))
        .filter(Boolean);
      if (incoming.length === 0) return;
      updateMeta((curr) => {
        const nextTags = { ...curr.tags };
        const merged = Array.from(new Set([...(nextTags[item.key] ?? []), ...incoming]));
        nextTags[item.key] = merged;
        return { ...curr, tags: nextTags };
      }, true);
    },
    [updateMeta],
  );

  const handleRemoveTag = useCallback(
    (item: GalleryMediaItem, tag: string) => {
      updateMeta((curr) => {
        const nextTags = { ...curr.tags };
        const filtered = (nextTags[item.key] ?? []).filter((t) => t !== tag);
        if (filtered.length > 0) nextTags[item.key] = filtered;
        else delete nextTags[item.key];
        return { ...curr, tags: nextTags };
      }, true);
      if (activeTag === tag) {
        const stillHas = unifiedItems.some(
          (it) => it.key !== item.key && (meta.tags[it.key] ?? []).includes(tag),
        );
        if (!stillHas) setActiveTag('');
      }
    },
    [updateMeta, activeTag, unifiedItems, meta.tags],
  );

  const handleMoveItem = useCallback(
    async (item: GalleryMediaItem, toAlbum: string) => {
      const res = await moveMediaFile(api, item, toAlbum);
      if (!res.ok || !res.newKey) {
        showToast(res.error || '移动失败', 'error');
        return;
      }
      await updateMeta((curr) => moveGalleryMetaKey(curr, item.key, res.newKey!), true);
      showToast(`已移动到「${toAlbum}」`);
      await refreshCurated(true);
    },
    [api, updateMeta, showToast, refreshCurated],
  );

  const handleTrashItems = useCallback(
    async (items: GalleryMediaItem[]): Promise<string[]> => {
      const trashed: Array<{ oldKey: string; record: GalleryMetaStore['trash'][number] }> = [];
      for (const item of items) {
        const res = await trashMediaFile(api, item);
        if (res.ok && res.record) {
          trashed.push({ oldKey: item.key, record: res.record });
        }
      }
      if (trashed.length > 0) {
        await updateMeta((curr) => {
          let next = curr;
          for (const t of trashed) {
            next = moveGalleryMetaKey(next, t.oldKey, trashItemKey(t.record.id));
          }
          return {
            ...next,
            trash: [...next.trash, ...trashed.map((t) => t.record)],
          };
        }, true);
        setSelection(new Set());
        await refreshCurated(true);
      }
      return trashed.map((t) => t.oldKey);
    },
    [api, updateMeta, refreshCurated],
  );

  const handleRestoreItem = useCallback(
    async (item: GalleryMediaItem) => {
      const rec = latestMetaRef.current.trash.find((r) => r.id === item.trashId);
      if (!rec) return;
      const res = await restoreTrashFile(api, rec);
      if (!res.ok || !res.newKey) {
        showToast(res.error || '还原失败', 'error');
        return;
      }
      await updateMeta(
        (curr) => ({
          ...moveGalleryMetaKey(curr, trashItemKey(rec.id), res.newKey!),
          trash: curr.trash.filter((t) => t.id !== rec.id),
        }),
        true,
      );
      showToast(`已还原到「${rec.album}」`);
      await refreshCurated(true);
    },
    [api, updateMeta, showToast, refreshCurated],
  );

  const handleBatchRestoreTrash = useCallback(
    async (items: GalleryMediaItem[]) => {
      const restored: Array<{ id: string; newKey: string }> = [];
      for (const it of items) {
        const rec = latestMetaRef.current.trash.find((r) => r.id === it.trashId);
        if (!rec) continue;
        const res = await restoreTrashFile(api, rec);
        if (res.ok && res.newKey) {
          restored.push({ id: rec.id, newKey: res.newKey });
        }
      }
      if (restored.length > 0) {
        const restoredIds = new Set(restored.map((r) => r.id));
        await updateMeta((curr) => {
          let next = curr;
          for (const r of restored) {
            next = moveGalleryMetaKey(next, trashItemKey(r.id), r.newKey);
          }
          return {
            ...next,
            trash: next.trash.filter((t) => !restoredIds.has(t.id)),
          };
        }, true);
        setSelection(new Set());
        showToast(`已还原 ${restored.length} 项到原相册`);
        await refreshCurated(true);
      } else {
        showToast('还原失败', 'error');
      }
    },
    [api, updateMeta, showToast, refreshCurated],
  );

  const handlePermanentDeleteItems = useCallback(
    async (items: GalleryMediaItem[]) => {
      let deletedCount = 0;
      const deletedIds = new Set<string>();
      for (const it of items) {
        const rec = latestMetaRef.current.trash.find((r) => r.id === it.trashId);
        if (!rec) continue;
        const ok = await permanentDeleteTrashFile(api, rec);
        if (ok) {
          deletedCount++;
          deletedIds.add(rec.id);
        }
      }
      if (deletedCount > 0) {
        await updateMeta((curr) => {
          let next = curr;
          for (const id of deletedIds) {
            next = deleteGalleryMetaKey(next, trashItemKey(id));
          }
          return {
            ...next,
            trash: next.trash.filter((t) => !deletedIds.has(t.id)),
          };
        }, true);
        setSelection(new Set());
        showToast(`已彻底删除 ${deletedCount} 项`);
      } else {
        showToast('删除失败', 'error');
      }
    },
    [api, updateMeta, showToast],
  );

  const handleCollectNoteAsset = useCallback(
    (item: GalleryMediaItem) => {
      setPickAlbumState({
        title: '收录到我的相册',
        subtitle: `将「${item.name}」复制到选定相册，不影响原笔记引用`,
        onPick: (albumName) => {
          void (async () => {
            const res = await collectNoteAssetToAlbum(api, item, albumName);
            if (res.ok) {
              showToast(`已收录到「${albumName}」`);
              await refreshCurated(true);
            } else {
              showToast(res.error || '收录失败', 'error');
            }
          })();
        },
      });
    },
    [api, showToast, refreshCurated],
  );

  const handleAiAnalyze = useCallback(
    async (item: GalleryMediaItem) => {
      if (!isAiConfigured(meta.ai)) {
        showToast('请先配置 AI 识图接口', 'warn');
        setAiOpen(true);
        return;
      }
      showToast('AI 正在识别图片…');
      try {
        const res = await analyzeImageWithAi(item, meta.ai);
        updateMeta((curr) => {
          const nextTags = { ...curr.tags };
          if (res.tags && res.tags.length > 0) {
            nextTags[item.key] = Array.from(new Set([...(nextTags[item.key] ?? []), ...res.tags])).slice(0, 20);
          }
          const nextDesc = { ...curr.descriptions };
          if (res.description) nextDesc[item.key] = res.description;
          const nextOcr = { ...curr.ocr };
          if (res.ocr) nextOcr[item.key] = res.ocr;
          return { ...curr, tags: nextTags, descriptions: nextDesc, ocr: nextOcr };
        }, true);
        showToast('AI 识别完成，已更新标签、描述与文字');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'AI 识别失败', 'error');
      }
    },
    [meta.ai, showToast, updateMeta],
  );

  const handleRunOcr = useCallback(
    async (item: GalleryMediaItem) => {
      showToast('正在识别图片文字…');
      try {
        const res = await runOcrForItem(item, meta.ai);
        updateMeta((curr) => {
          const nextOcr = { ...curr.ocr };
          if (res.text) nextOcr[item.key] = res.text;
          else delete nextOcr[item.key];
          return { ...curr, ocr: nextOcr };
        }, true);
        showToast(res.text ? '文字识别完成' : '未识别到文字');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'OCR 失败', 'warn');
        if (!isAiConfigured(meta.ai)) setAiOpen(true);
      }
    },
    [meta.ai, showToast, updateMeta],
  );

  const handleExecuteBatchRename = useCallback(
    async (plan: Array<{ item: GalleryMediaItem; newName: string }>) => {
      const { renamed, failedCount } = await executeBatchRenameFiles(api, plan);
      if (renamed.length > 0) {
        await updateMeta((curr) => {
          let next = curr;
          for (const r of renamed) {
            next = moveGalleryMetaKey(next, r.oldKey, r.newKey);
          }
          return next;
        }, true);
        setSelection((prev) => {
          const next = new Set(prev);
          for (const r of renamed) {
            if (next.has(r.oldKey)) {
              next.delete(r.oldKey);
              next.add(r.newKey);
            }
          }
          return next;
        });
      }
      if (failedCount > 0) {
        showToast(`已重命名 ${renamed.length} 项，${failedCount} 项失败`, 'warn');
      } else {
        showToast(`已重命名 ${renamed.length} 项`);
      }
      await refreshCurated(true);
    },
    [api, updateMeta, showToast, refreshCurated],
  );

  const handleCardClick = (item: GalleryMediaItem, idx: number) => {
    if (selectMode) {
      setSelection((prev) => {
        const next = new Set(prev);
        if (next.has(item.key)) next.delete(item.key);
        else next.add(item.key);
        return next;
      });
      return;
    }
    setLightboxIndex(idx);
    setLightboxOpen(true);
  };

  const handleAddAlbum = () => {
    setPromptState({
      title: '新建相册',
      label: '相册名称',
      placeholder: '例如：旅行摄影、设计灵感',
      okLabel: '创建',
      validate: (val) => validateAlbumName(val, albums.map((a) => a.name)),
      onConfirm: async (val) => {
        const name = val.trim();
        const ok = await createAlbum(api, name);
        if (!ok) throw new Error('创建相册目录失败');
        showToast(`已创建相册「${name}」`);
        await refreshCurated(true);
        setScope({ type: 'album', album: name });
      },
    });
  };

  const handleRenameAlbum = (oldName: string) => {
    setPromptState({
      title: '重命名相册',
      label: '新相册名称',
      initialValue: oldName,
      okLabel: '保存',
      validate: (val) =>
        validateAlbumName(
          val,
          albums.map((a) => a.name).filter((n) => n !== oldName),
        ),
      onConfirm: async (val) => {
        const newName = val.trim();
        if (newName === oldName) return;
        const ok = await renameAlbum(api, oldName, newName);
        if (!ok) throw new Error('重命名相册失败');
        const oldAlbum = albums.find((a) => a.name === oldName);
        await updateMeta((curr) => {
          let next = curr;
          for (const f of oldAlbum?.files ?? []) {
            next = moveGalleryMetaKey(next, f.key, `${newName}/${f.name}`);
          }
          if (curr.covers[oldName]) {
            const nextCovers = { ...next.covers };
            const movedCover = nextCovers[oldName].startsWith(`${oldName}/`)
              ? `${newName}/${nextCovers[oldName].slice(oldName.length + 1)}`
              : nextCovers[oldName];
            delete nextCovers[oldName];
            nextCovers[newName] = movedCover;
            next = { ...next, covers: nextCovers };
          }
          return next;
        }, true);
        if (scope.type === 'album' && scope.album === oldName) {
          setScope({ type: 'album', album: newName });
        }
        showToast(`已重命名为「${newName}」`);
        await refreshCurated(true);
      },
    });
  };

  const handleDeleteAlbum = (albumName: string) => {
    const album = albums.find((a) => a.name === albumName);
    if (!album) return;
    setConfirmState({
      title: `删除相册「${albumName}」？`,
      message:
        album.files.length > 0
          ? `相册内的 ${album.files.length} 个文件将安全移入回收站，可随时还原。`
          : '该空相册将被移除。',
      okLabel: '移入回收站并删除',
      danger: true,
      onConfirm: async () => {
        const res = await deleteAlbumFilesToTrash(api, album);
        await updateMeta((curr) => {
          let next = curr;
          res.records.forEach((rec, i) => {
            next = moveGalleryMetaKey(next, res.trashedOldKeys[i], trashItemKey(rec.id));
          });
          const nextCovers = { ...next.covers };
          delete nextCovers[albumName];
          return { ...next, covers: nextCovers, trash: [...next.trash, ...res.records] };
        }, true);
        if (scope.type === 'album' && scope.album === albumName) {
          setScope({ type: 'all' });
        }
        showToast(res.removedDir ? `已删除相册「${albumName}」` : '已清空相册内容到回收站');
        await refreshCurated(true);
      },
    });
  };

  const selectedItems = useMemo(
    () => visibleList.filter((it) => selection.has(it.key)),
    [visibleList, selection],
  );
  const selectedNonTrashItems = useMemo(
    () => selectedItems.filter((it) => it.source !== 'trash'),
    [selectedItems],
  );
  const selectedAlbumItems = useMemo(
    () => selectedItems.filter((it) => it.source === 'album'),
    [selectedItems],
  );
  const selectedNoteItems = useMemo(
    () => selectedItems.filter((it) => it.source === 'note'),
    [selectedItems],
  );

  const unselectedNamesByAlbum = useMemo(() => {
    const selectedSet = new Set(selectedAlbumItems.map((it) => it.key));
    const map = new Map<string, Set<string>>();
    for (const album of albums) {
      const names = new Set<string>();
      for (const f of album.files) {
        if (!selectedSet.has(f.key)) names.add(f.name.toLowerCase());
      }
      map.set(album.name, names);
    }
    return map;
  }, [albums, selectedAlbumItems]);

  const renderCard = (item: GalleryMediaItem, idx: number, isMasonry: boolean) => {
    const isFav = Boolean(meta.favorites[item.key]);
    const isSelected = selection.has(item.key);
    const sz = meta.sizes[item.key];
    const tags = meta.tags[item.key] ?? [];
    const aspectStyle =
      isMasonry && sz && sz[0] > 0 && sz[1] > 0
        ? { aspectRatio: `${sz[0]} / ${sz[1]}` }
        : undefined;

    return (
      <figure
        key={item.key}
        className={`sph-gallery-card ${isSelected ? 'is-selected' : ''} ${selectMode ? 'is-select-mode' : ''}`}
        draggable={item.source === 'album' && !selectMode}
        onDragStart={(e) => {
          if (item.source === 'album') {
            e.dataTransfer.setData('application/x-sph-gallery-key', item.key);
            e.dataTransfer.effectAllowed = 'move';
          }
        }}
        onClick={() => handleCardClick(item, idx)}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, kind: 'item', item });
        }}
      >
        <div className="sph-gallery-card-media" style={aspectStyle}>
          {failedMediaKeys.has(item.key) ? (
            <div className="sph-gallery-cover-ph w-full h-full min-h-[120px] flex flex-col items-center justify-center gap-1.5 text-[11px]">
              <ImageOff size={22} />
              <span>无法预览</span>
            </div>
          ) : item.isVideo ? (
            <>
              <video
                src={item.url}
                muted
                preload="metadata"
                playsInline
                className="w-full h-full object-cover block"
                onError={() => markMediaFailed(item.key)}
              />
              <span className="sph-gallery-play-badge">
                <Play size={18} />
              </span>
            </>
          ) : (
            <img
              src={item.url}
              alt={item.name}
              loading={idx < 16 ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={idx < 6 ? 'high' : undefined}
              draggable={false}
              className="sph-gallery-card-img"
              onError={() => markMediaFailed(item.key)}
              onLoad={(e) => {
                const im = e.currentTarget;
                if (im.naturalWidth > 0 && im.naturalHeight > 0) {
                  handleRecordSize(item.key, im.naturalWidth, im.naturalHeight);
                }
              }}
            />
          )}
        </div>

        <div className="sph-gallery-card-scrim" />

        {selectMode && (
          <span className={`sph-gallery-card-check ${isSelected ? 'is-checked' : ''}`}>
            {isSelected && <Check size={13} strokeWidth={3} />}
          </span>
        )}

        {item.source !== 'trash' && !selectMode && (
          <button
            type="button"
            className={`sph-gallery-card-fav ${isFav ? 'is-on' : ''}`}
            aria-label={isFav ? '取消收藏' : '收藏'}
            onClick={(e) => {
              e.stopPropagation();
              handleToggleFav(item);
            }}
          >
            <Heart size={14} fill={isFav ? 'currentColor' : 'none'} />
          </button>
        )}

        {item.source === 'note' && !selectMode && (
          <span className="sph-gallery-note-badge">
            <BookOpen size={11} />
            <span>{item.noteRefs?.length ?? 0} 篇</span>
          </span>
        )}

        <figcaption className="sph-gallery-card-cap">
          <span className="text-[12.5px] font-semibold truncate text-white">
            {getBaseName(item.name)}
          </span>
          <span className="text-[10.5px] truncate text-white/75">
            {item.source === 'note' ? `笔记 · ${item.album}` : item.album}
            {item.isVideo ? ' · 视频' : ''}
            {tags.length > 0 ? ` · ${tags.map((t) => `#${t}`).join(' ')}` : ''}
          </span>
        </figcaption>
      </figure>
    );
  };

  const renderRow = (item: GalleryMediaItem, idx: number) => {
    const isFav = Boolean(meta.favorites[item.key]);
    const isSelected = selection.has(item.key);
    const tags = meta.tags[item.key] ?? [];
    return (
      <div
        key={item.key}
        className={`sph-gallery-row ${isSelected ? 'is-selected' : ''}`}
        onClick={() => handleCardClick(item, idx)}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, kind: 'item', item });
        }}
      >
        {selectMode && (
          <span className={`sph-gallery-row-check ${isSelected ? 'is-checked' : ''}`}>
            {isSelected && <Check size={12} strokeWidth={3} />}
          </span>
        )}
        <span className="w-12 h-12 rounded-xl overflow-hidden shrink-0 sph-gallery-cover-ph relative flex items-center justify-center">
          {failedMediaKeys.has(item.key) ? (
            <ImageOff size={16} />
          ) : item.isVideo ? (
            <video
              src={item.url}
              muted
              preload="metadata"
              playsInline
              className="w-full h-full object-cover"
              onError={() => markMediaFailed(item.key)}
            />
          ) : (
            <img
              src={item.url}
              alt=""
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
              onError={() => markMediaFailed(item.key)}
            />
          )}
        </span>
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <span className="text-[13.5px] font-medium truncate">{item.name}</span>
          <span className="text-[11.5px] truncate" style={{ color: 'var(--sph-subtle)' }}>
            {item.source === 'note'
              ? `笔记 · ${item.album} · ${item.noteRefs?.length ?? 0} 篇引用`
              : item.album}
            {item.updated ? ` · ${formatGalleryDate(item.updated)}` : ''}
            {tags.length > 0 ? ` · ${tags.map((t) => `#${t}`).join(' ')}` : ''}
          </span>
        </div>
        {item.source !== 'trash' && !selectMode && (
          <button
            type="button"
            className="sph-btn-ghost !p-2"
            aria-label={isFav ? '取消收藏' : '收藏'}
            style={isFav ? { color: 'var(--sph-danger)' } : undefined}
            onClick={(e) => {
              e.stopPropagation();
              handleToggleFav(item);
            }}
          >
            <Heart size={15} fill={isFav ? 'currentColor' : 'none'} />
          </button>
        )}
      </div>
    );
  };

  const aiConfigured = isAiConfigured(meta.ai);
  const isUnifiedScope =
    scope.type === 'all' || scope.type === 'fav' || scope.type === 'recent';

  const isDraggingOverPage = (e: React.DragEvent) =>
    isActive &&
    e.dataTransfer.types.includes('Files') &&
    !e.dataTransfer.types.includes('application/x-sph-gallery-key');

  const headerMetaSummary = `共 ${unifiedItems.length} 项（相册 ${curatedItems.length} · 笔记 ${resolvedNoteItems.length}）`;

  return (
    <div
      className="sph-gallery-root flex flex-col gap-3.5 relative"
      onDragEnter={(e) => {
        if (!isDraggingOverPage(e)) return;
        e.preventDefault();
        dragCounterRef.current++;
        setDropActive(true);
      }}
      onDragOver={(e) => {
        if (!isDraggingOverPage(e)) return;
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!isDraggingOverPage(e)) return;
        dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
        if (dragCounterRef.current === 0) setDropActive(false);
      }}
      onDrop={(e) => {
        if (!isDraggingOverPage(e)) return;
        e.preventDefault();
        dragCounterRef.current = 0;
        setDropActive(false);
        if (e.dataTransfer.files?.length) {
          void handleUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleUploadFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {errorMsg && (
        <div
          className="sph-panel px-4 py-3 text-xs flex items-center justify-between gap-2"
          style={{ color: 'var(--sph-danger)' }}
        >
          <span>{errorMsg}</span>
          <button type="button" className="sph-btn !py-1 !px-2.5 text-xs" onClick={() => void refreshCurated(false)}>
            重试
          </button>
        </div>
      )}

      {/* Narrow-pane Horizontal Scope Strip */}
      <div className="sph-gallery-strip">
        <button
          type="button"
          className={`sph-pill-btn px-3 py-1.5 text-xs shrink-0 ${scope.type === 'all' && !activeTag ? 'is-active' : ''}`}
          onClick={() => switchScope({ type: 'all' })}
        >
          全部图片 {unifiedItems.length}
        </button>
        <button
          type="button"
          className={`sph-pill-btn px-3 py-1.5 text-xs shrink-0 ${scope.type === 'fav' ? 'is-active' : ''}`}
          onClick={() => switchScope({ type: 'fav' })}
        >
          收藏 {favCount}
        </button>
        <button
          type="button"
          className={`sph-pill-btn px-3 py-1.5 text-xs shrink-0 ${scope.type === 'recent' ? 'is-active' : ''}`}
          onClick={() => switchScope({ type: 'recent' })}
        >
          最近 {Math.min(unifiedItems.length, 60)}
        </button>
        <button
          type="button"
          className={`sph-pill-btn px-3 py-1.5 text-xs shrink-0 ${scope.type === 'albums' ? 'is-active' : ''}`}
          onClick={() => switchScope({ type: 'albums' })}
        >
          全部相册 {curatedItems.length}
        </button>
        <button
          type="button"
          className={`sph-pill-btn px-3 py-1.5 text-xs shrink-0 ${scope.type === 'notes' ? 'is-active' : ''}`}
          onClick={() => switchScope({ type: 'notes' })}
        >
          笔记图片 {noteLoaded ? resolvedNoteItems.length : '…'}
        </button>
        <button
          type="button"
          className={`sph-pill-btn px-3 py-1.5 text-xs shrink-0 ${scope.type === 'trash' ? 'is-active' : ''}`}
          onClick={() => switchScope({ type: 'trash' })}
        >
          回收站 {trashItems.length}
        </button>
        {albums.map((a) => (
          <button
            key={a.name}
            type="button"
            className={`sph-pill-btn px-3 py-1.5 text-xs shrink-0 ${scope.type === 'album' && scope.album === a.name ? 'is-active' : ''}`}
            onClick={() => switchScope({ type: 'album', album: a.name })}
          >
            {a.name} {a.files.length}
          </button>
        ))}
        <button type="button" className="sph-pill-btn px-2.5 py-1.5 text-xs shrink-0" onClick={handleAddAlbum}>
          <Plus size={13} />
          <span>新建相册</span>
        </button>
      </div>

      {/* Main Two-Column Open Glass Layout */}
      <div className="sph-gallery-split">
        {/* Left Sticky Frosted Sidebar: 3-Tier Dual-Source Architecture */}
        <aside className="sph-gallery-sidebar sph-panel p-3.5 flex flex-col gap-4" aria-label="图库导航">
          {/* Tier 1: Unified Overview (Dual-Source Stream) */}
          <nav className="flex flex-col gap-1" aria-label="图库分类">
            <div className="px-2 pb-0.5 text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
              总览（双源融合）
            </div>
            {[
              { type: 'all' as const, label: '全部图片', icon: ImageIcon, count: unifiedItems.length },
              { type: 'fav' as const, label: '收藏', icon: Heart, count: favCount },
              { type: 'recent' as const, label: '最近添加', icon: Clock, count: Math.min(unifiedItems.length, 60) },
            ].map((nav) => {
              const Icon = nav.icon;
              const isActive = scope.type === nav.type && !activeTag;
              return (
                <button
                  key={nav.type}
                  type="button"
                  onClick={() => switchScope({ type: nav.type })}
                  className={`sph-gallery-nav-item ${isActive ? 'is-active' : ''}`}
                >
                  <Icon size={15} strokeWidth={1.75} className="shrink-0" />
                  <span className="flex-1 text-left truncate">{nav.label}</span>
                  <span className="sph-gallery-nav-count">{nav.count}</span>
                </button>
              );
            })}
          </nav>

          {/* Tier 2: Curated Albums (Editable Local Storage) */}
          <div className="flex flex-col gap-1.5 pt-2.5" style={{ borderTop: '1px solid var(--sph-hairline)' }}>
            <div className="flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                我的相册
              </span>
              <button
                type="button"
                className="sph-btn-ghost !p-1 rounded-lg"
                title="新建相册"
                aria-label="新建相册"
                onClick={handleAddAlbum}
              >
                <Plus size={14} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => switchScope({ type: 'albums' })}
              className={`sph-gallery-nav-item ${scope.type === 'albums' && !activeTag ? 'is-active' : ''}`}
            >
              <Folder size={15} strokeWidth={1.75} className="shrink-0" />
              <span className="flex-1 text-left truncate">全部相册</span>
              <span className="sph-gallery-nav-count">{curatedItems.length}</span>
            </button>
            <div className="flex flex-col gap-1">
              {albums.map((album) => {
                const isActive = scope.type === 'album' && scope.album === album.name;
                const coverKey = meta.covers[album.name];
                const cover =
                  (coverKey && album.files.find((f) => f.key === coverKey)) ||
                  album.files.find((f) => isImageFile(f.name));
                return (
                  <div
                    key={album.name}
                    role="button"
                    tabIndex={0}
                    className={`sph-gallery-album-item group ${isActive ? 'is-active' : ''} ${
                      dragOverAlbum === album.name ? 'is-drop-target' : ''
                    }`}
                    onClick={() => switchScope({ type: 'album', album: album.name })}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget) return;
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        switchScope({ type: 'album', album: album.name });
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setContextMenu({ x: e.clientX, y: e.clientY, kind: 'album', albumName: album.name });
                    }}
                    onDragOver={(e) => {
                      if (
                        e.dataTransfer.types.includes('application/x-sph-gallery-key') ||
                        e.dataTransfer.types.includes('Files')
                      ) {
                        e.preventDefault();
                        e.stopPropagation();
                        setDragOverAlbum(album.name);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      setDragOverAlbum(null);
                    }}
                    onDrop={(e) => {
                      const movedKey = e.dataTransfer.getData('application/x-sph-gallery-key');
                      setDragOverAlbum(null);
                      if (movedKey) {
                        e.preventDefault();
                        e.stopPropagation();
                        const found = curatedItems.find((it) => it.key === movedKey);
                        if (found && found.album !== album.name) {
                          void handleMoveItem(found, album.name);
                        }
                        return;
                      }
                      if (e.dataTransfer.files?.length) {
                        e.preventDefault();
                        e.stopPropagation();
                        dragCounterRef.current = 0;
                        setDropActive(false);
                        void handleUploadFiles(e.dataTransfer.files, album.name);
                      }
                    }}
                  >
                    <span className="w-8 h-8 rounded-lg overflow-hidden shrink-0 flex items-center justify-center sph-gallery-cover-ph">
                      {cover ? (
                        <img src={cover.url} alt="" className="w-full h-full object-cover" />
                      ) : (
                        <Folder size={14} />
                      )}
                    </span>
                    <span className="min-w-0 flex-1 flex flex-col leading-tight">
                      <span className="text-[12.5px] font-medium truncate">{album.name}</span>
                      <span className="text-[10.5px] sph-num-font" style={{ color: 'var(--sph-subtle)' }}>
                        {album.files.length} 项
                      </span>
                    </span>
                    <button
                      type="button"
                      className="sph-btn-ghost !p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                      aria-label={`相册 ${album.name} 更多操作`}
                      onClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        setContextMenu({
                          x: rect.right,
                          y: rect.bottom + 4,
                          kind: 'album',
                          albumName: album.name,
                        });
                      }}
                    >
                      <MoreHorizontal size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => switchScope({ type: 'trash' })}
              className={`sph-gallery-nav-item ${scope.type === 'trash' && !activeTag ? 'is-active' : ''}`}
            >
              <Trash2 size={14} strokeWidth={1.75} className="shrink-0" />
              <span className="flex-1 text-left truncate">回收站</span>
              <span className="sph-gallery-nav-count">{trashItems.length}</span>
            </button>
          </div>

          {/* Tier 3: Note Assets (Read-Only Index by Notebook) */}
          <div className="flex flex-col gap-1.5 pt-2.5" style={{ borderTop: '1px solid var(--sph-hairline)' }}>
            <div className="flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                笔记图库（只读）
              </span>
              <button
                type="button"
                className="sph-btn-ghost !p-1 rounded-lg"
                title="重新扫描笔记图片"
                aria-label="重新扫描笔记图片"
                disabled={notesLoading}
                onClick={() => void refreshNoteAssets(false)}
              >
                <RefreshCw size={12} className={notesLoading ? 'animate-spin' : ''} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => switchScope({ type: 'notes' })}
              className={`sph-gallery-nav-item ${scope.type === 'notes' && !activeTag ? 'is-active' : ''}`}
            >
              <BookOpen size={15} strokeWidth={1.75} className="shrink-0" />
              <span className="flex-1 text-left truncate">全部笔记图片</span>
              <span className="sph-gallery-nav-count">
                {noteLoaded ? resolvedNoteItems.length : '…'}
              </span>
            </button>
            {noteNotebooks.length > 0 && (
              <div className="flex flex-col gap-0.5 pl-1">
                {noteNotebooks.map((nb) => {
                  const isActive = scope.type === 'notebook' && scope.notebookId === nb.id;
                  return (
                    <button
                      key={nb.id}
                      type="button"
                      onClick={() => switchScope({ type: 'notebook', notebookId: nb.id })}
                      className={`sph-gallery-nav-item !py-1.5 !text-[12.5px] ${isActive ? 'is-active' : ''}`}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: nb.color }}
                      />
                      <span className="flex-1 text-left truncate">{nb.name}</span>
                      <span className="sph-gallery-nav-count">{nb.count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Tier 4: Cross-Source Tags */}
          {allTags.length > 0 && (
            <div className="flex flex-col gap-1.5 pt-2.5" style={{ borderTop: '1px solid var(--sph-hairline)' }}>
              <div className="px-2 text-[11px] font-semibold tracking-wider" style={{ color: 'var(--sph-subtle)' }}>
                标签
              </div>
              <div className="flex flex-wrap gap-1.5 px-1">
                {allTags.map((t) => {
                  const active = activeTag === t.name;
                  return (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => {
                        setActiveTag(active ? '' : t.name);
                        if (scope.type === 'trash') setScope({ type: 'all' });
                      }}
                      className={`sph-pill-btn px-2.5 py-0.5 text-[11px] ${active ? 'is-active' : ''}`}
                    >
                      <span>#{t.name}</span>
                      <span className="opacity-60 sph-num-font">{t.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* Right Open Stage (no outer white card wrapper) */}
        <section className="sph-gallery-stage" ref={stageRef}>
          {/* Slim Frosted Control Bar */}
          <div className="sph-gallery-toolbar">
            <div className="sph-segmented shrink-0" role="tablist" aria-label="视图模式">
              {VIEW_OPTIONS.map((v) => {
                const Icon = v.icon;
                const active = meta.ui.view === v.key;
                return (
                  <button
                    key={v.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    title={v.label}
                    className={`sph-seg-btn !px-2.5 !py-1.5 ${active ? 'is-active' : ''}`}
                    onClick={() =>
                      updateMeta((curr) => ({ ...curr, ui: { ...curr.ui, view: v.key } }), true)
                    }
                  >
                    <Icon size={14} strokeWidth={1.8} />
                  </button>
                );
              })}
            </div>

            <label className="sph-gallery-search">
              <Search size={14} className="shrink-0" style={{ color: 'var(--sph-subtle)' }} />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  scope.type === 'notes'
                    ? '搜索文件名、引用文档、笔记本…'
                    : '搜索文件名、相册、标签、描述、OCR…'
                }
                spellCheck={false}
              />
              {search && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setSearch('')}
                  className="p-0.5 rounded-full hover:opacity-80"
                >
                  <X size={13} />
                </button>
              )}
            </label>

            <div className="flex flex-wrap items-center gap-2">
              {/* Sort popover */}
              <div className="relative" ref={sortPopoverRef}>
                <button
                  type="button"
                  className="sph-btn !py-1.5 !px-3 text-xs"
                  onClick={() => {
                    setSortMenuOpen((v) => !v);
                    setFilterMenuOpen(false);
                    setToolsMenuOpen(false);
                  }}
                >
                  <ArrowDownUp size={13} />
                  <span>排序</span>
                </button>
                {sortMenuOpen && (
                  <div className="sph-gallery-popover right-0 mt-1.5 w-48 p-1.5">
                    {SORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        className={`sph-gallery-menu-item ${meta.ui.sort === opt.key ? 'is-active' : ''}`}
                        onClick={() => {
                          updateMeta(
                            (curr) => ({ ...curr, ui: { ...curr.ui, sort: opt.key } }),
                            true,
                          );
                          setSortMenuOpen(false);
                        }}
                      >
                        <span className="flex-1 text-left">{opt.label}</span>
                        {meta.ui.sort === opt.key && <Check size={13} strokeWidth={2.5} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Filter popover */}
              <div className="relative" ref={filterPopoverRef}>
                <button
                  type="button"
                  className={`sph-btn !py-1.5 !px-3 text-xs ${activeFilterCount > 0 ? 'sph-btn-primary' : ''}`}
                  onClick={() => {
                    setFilterMenuOpen((v) => !v);
                    setSortMenuOpen(false);
                    setToolsMenuOpen(false);
                  }}
                >
                  <SlidersHorizontal size={13} />
                  <span>筛选{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
                </button>
                {filterMenuOpen && (
                  <div className="sph-gallery-popover right-0 mt-1.5 w-80 p-4 flex flex-col gap-3 text-xs">
                    {isUnifiedScope && (
                      <label className="flex flex-col gap-1">
                        <span style={{ color: 'var(--sph-muted)' }}>图片来源</span>
                        <select
                          className="sph-select w-full"
                          value={filter.source}
                          onChange={(e) =>
                            setFilter((f) => ({
                              ...f,
                              source: e.target.value as GalleryFilterState['source'],
                            }))
                          }
                        >
                          <option value="all">全部来源（相册 + 笔记）</option>
                          <option value="album">仅我的相册</option>
                          <option value="note">仅笔记图片</option>
                        </select>
                      </label>
                    )}
                    {scope.type === 'notes' && (
                      <label className="flex flex-col gap-1">
                        <span style={{ color: 'var(--sph-muted)' }}>所属笔记本</span>
                        <select
                          className="sph-select w-full"
                          value={filter.notebookId}
                          onChange={(e) =>
                            setFilter((f) => ({ ...f, notebookId: e.target.value }))
                          }
                        >
                          <option value="all">全部笔记本</option>
                          {notebooks.filter((n) => !n.closed).map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1">
                        <span style={{ color: 'var(--sph-muted)' }}>开始日期</span>
                        <input
                          type="date"
                          className="sph-input !py-1 !px-2 text-xs"
                          value={filter.from}
                          onChange={(e) => setFilter((f) => ({ ...f, from: e.target.value }))}
                        />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span style={{ color: 'var(--sph-muted)' }}>结束日期</span>
                        <input
                          type="date"
                          className="sph-input !py-1 !px-2 text-xs"
                          value={filter.to}
                          onChange={(e) => setFilter((f) => ({ ...f, to: e.target.value }))}
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="flex flex-col gap-1">
                        <span style={{ color: 'var(--sph-muted)' }}>格式</span>
                        <select
                          className="sph-select w-full !py-1 text-xs"
                          value={filter.format}
                          onChange={(e) =>
                            setFilter((f) => ({
                              ...f,
                              format: e.target.value as GalleryFilterState['format'],
                            }))
                          }
                        >
                          <option value="">全部格式</option>
                          <option value="image">仅图片</option>
                          <option value="video">仅视频</option>
                          <option value="jpg">JPG</option>
                          <option value="png">PNG</option>
                          <option value="webp">WEBP</option>
                          <option value="gif">GIF</option>
                          <option value="svg">SVG</option>
                        </select>
                      </label>
                      <label className="flex flex-col gap-1">
                        <span style={{ color: 'var(--sph-muted)' }}>尺寸</span>
                        <select
                          className="sph-select w-full !py-1 text-xs"
                          value={filter.dim}
                          onChange={(e) =>
                            setFilter((f) => ({
                              ...f,
                              dim: e.target.value as GalleryFilterState['dim'],
                            }))
                          }
                        >
                          <option value="">全部尺寸</option>
                          <option value="big">大图 (≥2400px)</option>
                          <option value="mid">中图 (1200–2399px)</option>
                          <option value="small">小图 (&lt;1200px)</option>
                        </select>
                      </label>
                    </div>
                    {scope.type !== 'trash' && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-2">
                          <label className="sph-switch">
                            <input
                              type="checkbox"
                              checked={filter.favOnly}
                              onChange={(e) =>
                                setFilter((f) => ({ ...f, favOnly: e.target.checked }))
                              }
                            />
                            <span className="sph-switch-track">
                              <span className="sph-switch-thumb" />
                            </span>
                          </label>
                          <span>仅看收藏</span>
                        </div>
                        <select
                          className="sph-select !py-1 text-xs"
                          value={filter.tag}
                          onChange={(e) =>
                            setFilter((f) => ({
                              ...f,
                              tag: e.target.value as GalleryFilterState['tag'],
                            }))
                          }
                        >
                          <option value="any">不限标签</option>
                          <option value="tagged">有标签</option>
                          <option value="untagged">无标签</option>
                        </select>
                      </div>
                    )}
                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        className="sph-btn-ghost text-xs"
                        onClick={() => setFilter(DEFAULT_GALLERY_FILTER)}
                      >
                        重置筛选
                      </button>
                      <button
                        type="button"
                        className="sph-btn sph-btn-primary !py-1 !px-3 text-xs"
                        onClick={() => setFilterMenuOpen(false)}
                      >
                        确定
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Card Size Slider */}
              {meta.ui.view !== 'list' && (
                <label className="sph-gallery-slider" title="调整卡片尺寸">
                  <ImageIcon size={13} style={{ color: 'var(--sph-subtle)' }} />
                  <input
                    type="range"
                    aria-label="调整卡片尺寸"
                    min={1}
                    max={5}
                    step={1}
                    value={getSizeLevelIndex(meta.ui.size)}
                    onChange={(e) => {
                      const px = sizeLevelToPx(Number(e.target.value));
                      updateMeta((curr) => ({ ...curr, ui: { ...curr.ui, size: px } }), false);
                    }}
                    className="w-20 accent-[var(--sph-anchor)]"
                  />
                </label>
              )}
            </div>
          </div>

          {/* Active Scope Title, Query Pills & Action Capsule */}
          <div className="sph-gallery-scope-bar flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-bold">{scopeTitle}</span>
              <span className="text-xs sph-num-font" style={{ color: 'var(--sph-subtle)' }}>
                {scope.type === 'all' && !search && !activeFilterCount && !activeTag
                  ? headerMetaSummary
                  : `${visibleList.length} 项`}
              </span>
              {activeTag && (
                <button
                  type="button"
                  className="sph-pill-btn px-2.5 py-0.5 text-[11px] is-active"
                  onClick={() => setActiveTag('')}
                >
                  #{activeTag} <X size={11} />
                </button>
              )}
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  className="sph-pill-btn px-2.5 py-0.5 text-[11px]"
                  onClick={() => setFilter(DEFAULT_GALLERY_FILTER)}
                >
                  清除筛选 ({activeFilterCount}) <X size={11} />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {scope.type === 'trash' && trashItems.length > 0 && (
                <button
                  type="button"
                  className="sph-btn !py-1 !px-3 text-xs"
                  style={{ color: 'var(--sph-danger)' }}
                  onClick={() =>
                    setConfirmState({
                      title: '清空回收站？',
                      message: `将永久删除回收站中的 ${trashItems.length} 个文件，此操作无法恢复。`,
                      okLabel: '清空回收站',
                      danger: true,
                      onConfirm: async () => {
                        await handlePermanentDeleteItems(trashItems);
                      },
                    })
                  }
                >
                  清空回收站
                </button>
              )}

              <div className="sph-utility-pill flex-wrap">
                <button
                  type="button"
                  className="sph-nav-util"
                  onClick={() => fileInputRef.current?.click()}
                  title={`上传图片/视频到「${targetAlbumForUpload}」`}
                >
                  <Upload size={14} strokeWidth={1.75} />
                  <span>上传</span>
                </button>
                <button
                  type="button"
                  className="sph-nav-util"
                  onClick={() => void handlePasteButtonClick()}
                  title="粘贴剪贴板图片（或直接按 Ctrl+V）"
                >
                  <ClipboardPaste size={14} strokeWidth={1.75} />
                  <span>粘贴</span>
                </button>
                <button
                  type="button"
                  className={`sph-nav-util ${selectMode ? 'is-active' : ''}`}
                  onClick={() => {
                    setSelectMode((v) => !v);
                    setSelection(new Set());
                  }}
                  title="批量选择"
                >
                  <CheckSquare size={14} strokeWidth={1.75} />
                  <span>{selectMode ? '完成' : '选择'}</span>
                </button>

                <div className="relative" ref={toolsPopoverRef}>
                  <button
                    type="button"
                    className={`sph-nav-util ${toolsMenuOpen ? 'is-active' : ''}`}
                    aria-expanded={toolsMenuOpen}
                    onClick={() => {
                      setToolsMenuOpen((v) => !v);
                      setSortMenuOpen(false);
                      setFilterMenuOpen(false);
                    }}
                    title="查重、AI 识图配置等维护工具"
                  >
                    <Wrench size={14} strokeWidth={1.75} />
                    <span>整理工具</span>
                    {aiConfigured && (
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: 'var(--sph-success)' }}
                        title="AI 识图已配置"
                      />
                    )}
                  </button>
                  {toolsMenuOpen && (
                    <div className="sph-gallery-popover right-0 mt-1.5 w-52 p-1.5 flex flex-col gap-0.5">
                      <button
                        type="button"
                        className="sph-gallery-menu-item"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setDupOpen(true);
                        }}
                      >
                        <Copy size={13} />
                        <span className="flex-1 text-left">重复图片查重</span>
                      </button>
                      <button
                        type="button"
                        className="sph-gallery-menu-item"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setAiOpen(true);
                        }}
                      >
                        <Sparkles size={13} />
                        <span className="flex-1 text-left">AI 识图配置</span>
                        {aiConfigured && (
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full"
                            style={{
                              backgroundColor: 'color-mix(in oklab, var(--sph-success) 16%, transparent)',
                              color: 'var(--sph-success)',
                            }}
                          >
                            已启用
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="sph-gallery-menu-item"
                        onClick={() => {
                          setToolsMenuOpen(false);
                          void refreshNoteAssets(false);
                        }}
                      >
                        <RefreshCw size={13} className={notesLoading ? 'animate-spin' : ''} />
                        <span className="flex-1 text-left">重新扫描笔记图片</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Batch Selection Bar */}
          {selectMode && (() => {
            const mixedSelection =
              selectedAlbumItems.length > 0 && selectedNoteItems.length > 0;
            const hiddenSelectedCount = Math.max(0, selection.size - selectedItems.length);
            return (
              <div className="sph-gallery-selbar">
                <span className="text-xs font-medium sph-num-font">
                  已选 <strong>{selectedItems.length}</strong> 项
                  {hiddenSelectedCount > 0 && (
                    <span className="ml-1 opacity-70">（另有 {hiddenSelectedCount} 项被筛选隐藏）</span>
                  )}
                </span>
                <button
                  type="button"
                  className="sph-btn-ghost text-xs"
                  onClick={() => setSelection(new Set(visibleList.map((it) => it.key)))}
                >
                  全选
                </button>
                <button
                  type="button"
                  className="sph-btn-ghost text-xs"
                  onClick={() =>
                    setSelection((prev) => {
                      const next = new Set(prev);
                      for (const it of visibleList) {
                        if (next.has(it.key)) next.delete(it.key);
                        else next.add(it.key);
                      }
                      return next;
                    })
                  }
                >
                  反选
                </button>
                {hiddenSelectedCount > 0 && (
                  <button
                    type="button"
                    className="sph-btn-ghost text-xs"
                    onClick={() => {
                      const visKeys = new Set(visibleList.map((it) => it.key));
                      setSelection((prev) => new Set(Array.from(prev).filter((k) => visKeys.has(k))));
                    }}
                  >
                    仅选当前可见
                  </button>
                )}
                <button
                  type="button"
                  className="sph-btn-ghost text-xs"
                  onClick={() => setSelection(new Set())}
                >
                  清空
                </button>

                {selectedNoteItems.length > 0 && (
                  <button
                    type="button"
                    className="sph-btn !py-1 !px-2.5 text-xs"
                    onClick={() =>
                      setPickAlbumState({
                        title: '批量收录到相册',
                        subtitle: `将选中的 ${selectedNoteItems.length} 项笔记图片复制到相册`,
                        onPick: (albumName) => {
                          void (async () => {
                            let okCount = 0;
                            for (const it of selectedNoteItems) {
                              const r = await collectNoteAssetToAlbum(api, it, albumName);
                              if (r.ok) okCount++;
                            }
                            showToast(`已收录 ${okCount} 项到「${albumName}」`);
                            setSelection(new Set());
                            await refreshCurated(true);
                          })();
                        },
                      })
                    }
                  >
                    <FolderPlus size={13} />
                    <span>
                      收录到相册{mixedSelection ? ` (${selectedNoteItems.length})` : ''}
                    </span>
                  </button>
                )}

                {selectedNonTrashItems.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="sph-btn !py-1 !px-2.5 text-xs"
                      onClick={() => {
                        updateMeta((curr) => {
                          const nextFavs = { ...curr.favorites };
                          for (const it of selectedNonTrashItems) nextFavs[it.key] = true;
                          return { ...curr, favorites: nextFavs };
                        }, true);
                        showToast(`已收藏 ${selectedNonTrashItems.length} 项`);
                      }}
                    >
                      <Heart size={13} />
                      <span>收藏</span>
                    </button>
                    <button
                      type="button"
                      className="sph-btn !py-1 !px-2.5 text-xs"
                      onClick={() => setBatchTagOpen(true)}
                    >
                      <Tag size={13} />
                      <span>标签</span>
                    </button>
                  </>
                )}

                {selectedAlbumItems.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="sph-btn !py-1 !px-2.5 text-xs"
                      onClick={() => setBatchRenameOpen(true)}
                    >
                      <Edit3 size={13} />
                      <span>
                        重命名{mixedSelection ? ` (${selectedAlbumItems.length})` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="sph-btn !py-1 !px-2.5 text-xs"
                      onClick={() =>
                        setPickAlbumState({
                          title: '批量移动到相册',
                          subtitle: `将选中的 ${selectedAlbumItems.length} 项移动到目标相册`,
                          onPick: (albumName) => {
                            void (async () => {
                              const moved: Array<{ oldKey: string; newKey: string }> = [];
                              for (const it of selectedAlbumItems) {
                                if (it.album === albumName) continue;
                                const r = await moveMediaFile(api, it, albumName);
                                if (r.ok && r.newKey) {
                                  moved.push({ oldKey: it.key, newKey: r.newKey });
                                }
                              }
                              if (moved.length > 0) {
                                await updateMeta((curr) => {
                                  let next = curr;
                                  for (const m of moved) {
                                    next = moveGalleryMetaKey(next, m.oldKey, m.newKey);
                                  }
                                  return next;
                                }, true);
                                await refreshCurated(true);
                              }
                              setSelection(new Set());
                              showToast(`已移动 ${moved.length} 项到「${albumName}」`);
                            })();
                          },
                        })
                      }
                    >
                      <FolderInput size={13} />
                      <span>
                        移动{mixedSelection ? ` (${selectedAlbumItems.length})` : ''}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="sph-btn !py-1 !px-2.5 text-xs"
                      style={{ color: 'var(--sph-danger)' }}
                      onClick={() => {
                        void handleTrashItems(selectedAlbumItems).then((keys) => {
                          showToast(`已移入回收站 ${keys.length} 项`);
                        });
                      }}
                    >
                      <Trash2 size={13} />
                      <span>
                        移入回收站{mixedSelection ? ` (${selectedAlbumItems.length})` : ''}
                      </span>
                    </button>
                  </>
                )}

                {scope.type === 'trash' && selectedItems.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="sph-btn !py-1 !px-2.5 text-xs"
                      onClick={() => void handleBatchRestoreTrash(selectedItems)}
                    >
                      <Undo2 size={13} />
                      <span>还原</span>
                    </button>
                    <button
                      type="button"
                      className="sph-btn !py-1 !px-2.5 text-xs"
                      style={{ color: 'var(--sph-danger)' }}
                      onClick={() =>
                        setConfirmState({
                          title: '彻底删除选中项？',
                          message: `将永久删除选中的 ${selectedItems.length} 个文件，无法恢复。`,
                          okLabel: '彻底删除',
                          danger: true,
                          onConfirm: () => handlePermanentDeleteItems(selectedItems),
                        })
                      }
                    >
                      <Trash2 size={13} />
                      <span>彻底删除</span>
                    </button>
                  </>
                )}
              </div>
            );
          })()}

          {/* Media Stage */}
          <div className="sph-feed-shell" data-scrolled={feedScrolled ? 'true' : 'false'}>
          <div
            ref={feedRef}
            className="sph-gallery-feed"
            onScroll={(e) => {
              const el = e.currentTarget;
              const nextScrolled = el.scrollTop > 4;
              setFeedScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled));
              const nextTop = el.scrollTop > 280;
              setShowBackTop((prev) => (prev === nextTop ? prev : nextTop));
              if (hasMoreRender && el.scrollHeight - el.scrollTop - el.clientHeight <= 320) {
                loadMoreRendered();
              }
            }}
          >
          {notesError && (scope.type === 'notes' || scope.type === 'notebook' || scope.type === 'all') && (
            <div
              className="sph-panel px-4 py-2.5 text-xs flex items-center justify-between gap-2"
              style={{ color: 'var(--sph-danger)' }}
            >
              <span>扫描笔记图片失败：{notesError}</span>
              <button
                type="button"
                className="sph-btn !py-1 !px-2.5 text-xs"
                onClick={() => void refreshNoteAssets(false)}
              >
                重试扫描
              </button>
            </div>
          )}

          {((loading || (isUnifiedScope && notesLoading)) && visibleList.length === 0) ||
          (notesLoading && (scope.type === 'notes' || scope.type === 'notebook')) ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
              {Array.from({ length: 8 }).map((_, i) => (
                <div
                  key={i}
                  className="sph-gallery-skel"
                  style={{ height: `${140 + ((i * 47) % 120)}px` }}
                />
              ))}
            </div>
          ) : visibleList.length === 0 ? (
            <div className="sph-panel p-12 flex flex-col items-center justify-center text-center gap-3">
              <div className="sph-icon-pill w-14 h-14 rounded-2xl flex items-center justify-center">
                {scope.type === 'notes' || scope.type === 'notebook' ? (
                  <BookOpen size={24} />
                ) : (
                  <ImageIcon size={24} />
                )}
              </div>
              <div className="text-base font-semibold">
                {scope.type === 'trash'
                  ? '回收站是空的'
                  : scope.type === 'notes' || scope.type === 'notebook'
                    ? '没有匹配的笔记图片'
                    : search || activeFilterCount > 0 || activeTag
                      ? '没有符合筛选条件的内容'
                      : scope.type === 'albums' || scope.type === 'album'
                        ? '这个相册还是空的'
                        : '把喜欢的画面收进这里吧'}
              </div>
              <p className="text-xs max-w-md leading-relaxed" style={{ color: 'var(--sph-muted)' }}>
                {scope.type === 'notes' || scope.type === 'notebook'
                  ? '写笔记时插入的本地图片会自动索引到这里（只读），点击可跳转原文档、收藏打标签，或收录到我的相册。'
                  : scope.type === 'trash'
                    ? '从我的相册删除的文件会暂时留在这里，随时可以还原。'
                    : scope.type === 'albums' || scope.type === 'album'
                      ? '上传、拖拽图片到此或按 Ctrl+V 粘贴剪贴板截图，都会存到独立目录 /data/public/sph-gallery；也可以去「笔记图库」一键收录。'
                      : '点击上方「上传」，或者直接把图片拖拽到这里、按 Ctrl+V 粘贴剪贴板截图，都会存到独立目录 /data/public/sph-gallery；写笔记时嵌入的图片也会自动汇流到这里。'}
              </p>
              {scope.type !== 'notes' &&
                scope.type !== 'notebook' &&
                scope.type !== 'trash' &&
                !search &&
                !activeFilterCount &&
                !activeTag && (
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      className="sph-btn sph-btn-primary text-xs"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <Upload size={14} />
                      <span>上传图片 / 视频</span>
                    </button>
                    <button
                      type="button"
                      className="sph-btn text-xs"
                      onClick={() => switchScope({ type: 'notes' })}
                    >
                      <BookOpen size={14} />
                      <span>浏览笔记图片</span>
                    </button>
                  </div>
                )}
            </div>
          ) : meta.ui.view === 'list' ? (
            <div className="flex flex-col gap-2">
              {renderedList.map((item, idx) => renderRow(item, idx))}
            </div>
          ) : meta.ui.view === 'grid' ? (
            <div
              className="sph-gallery-grid"
              style={{ ['--sph-gal-card-w' as string]: `${cardWidthPx}px` }}
            >
              {renderedList.map((item, idx) => renderCard(item, idx, false))}
            </div>
          ) : meta.ui.sort !== 'name' && meta.ui.sort !== 'nameDesc' ? (
            /* Default Masonry with Monthly Timeline Headings */
            <div className="flex flex-col gap-6">
              {timelineGroups.map((group) => {
                const cols = distributeMasonryColumns(group.items, meta.sizes, masonryColumns);
                return (
                  <div key={group.key} className="flex flex-col gap-3">
                    <div className="flex items-center gap-2 px-1">
                      <span
                        className="w-2 h-2 rounded-full"
                        style={{ backgroundColor: 'var(--sph-anchor)' }}
                      />
                      <h2 className="text-[15px] font-bold">{group.label}</h2>
                      <span className="text-xs sph-num-font" style={{ color: 'var(--sph-subtle)' }}>
                        {group.items.length} 项
                      </span>
                    </div>
                    <div
                      className="sph-gallery-masonry"
                      style={{
                        gridTemplateColumns: `repeat(${masonryColumns}, minmax(0, 1fr))`,
                        gap: `${masonryGap}px`,
                      }}
                    >
                      {cols.map((col, ci) => (
                        <div key={ci} className="flex flex-col" style={{ gap: `${masonryGap}px` }}>
                          {col.map((entry) => renderCard(entry.item, entry.index, true))}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Alphabetical Sort: Continuous Shortest-Column Masonry */
            <div
              className="sph-gallery-masonry"
              style={{
                gridTemplateColumns: `repeat(${masonryColumns}, minmax(0, 1fr))`,
                gap: `${masonryGap}px`,
              }}
            >
              {masonryBuckets.map((col, ci) => (
                <div key={ci} className="flex flex-col" style={{ gap: `${masonryGap}px` }}>
                  {col.map((entry) => renderCard(entry.item, entry.index, true))}
                </div>
              ))}
            </div>
          )}
          {hasMoreRender ? (
            <div ref={loadMoreSentinelRef} className="sph-feed-sentinel">
              正在加载更多…（{renderedList.length} / {visibleList.length}）
            </div>
          ) : (
            visibleList.length > 12 && (
              <div className="sph-feed-end">已显示全部 {visibleList.length} 项</div>
            )
          )}
          </div>
          <div className="sph-feed-edge-blur" aria-hidden="true">
            <span className="sph-feed-edge-blur-soft" />
            <span className="sph-feed-edge-blur-strong" />
          </div>
          <button
            type="button"
            className="sph-back-top-btn"
            aria-label="回到顶部"
            title="回到顶部"
            data-visible={showBackTop ? 'true' : 'false'}
            tabIndex={showBackTop ? 0 : -1}
            onClick={scrollToTop}
          >
            <ArrowUp size={16} strokeWidth={2} />
          </button>
          </div>
        </section>
      </div>

      {/* Drag & Drop Upload Overlay (portaled into .sph-root so container-type doesn't clip it) */}
      {dropActive &&
        (() => {
          const overlay = (
            <div className="sph-gallery-drop-overlay">
              <div className="sph-modal px-10 py-8 flex flex-col items-center gap-2.5 text-center">
                <div className="sph-icon-pill w-14 h-14 rounded-2xl flex items-center justify-center">
                  <Upload size={26} />
                </div>
                <div className="text-base font-bold">松手即上传</div>
                <div className="text-xs" style={{ color: 'var(--sph-muted)' }}>
                  将保存到相册「{targetAlbumForUpload}」
                </div>
              </div>
            </div>
          );
          return portalContainer ? createPortal(overlay, portalContainer) : overlay;
        })()}

      {/* Unified Bottom Notification Stack (upload progress / AI auto-tag / toast) */}
      {(uploadState || aiAutoProgress || toast) &&
        portalContainer &&
        createPortal(
          <div className="sph-gallery-toast-stack">
            {uploadState && (
              <div className="sph-gallery-toast">
                <span>
                  正在上传 {uploadState.done}/{uploadState.total} 到「{uploadState.album}」…
                </span>
              </div>
            )}
            {aiAutoProgress && (
              <div className="sph-gallery-toast">
                <span>
                  AI 识别中 {aiAutoProgress.done}/{aiAutoProgress.total}…
                </span>
                <button
                  type="button"
                  className="text-[11px] font-semibold underline opacity-85 hover:opacity-100"
                  onClick={() => aiAutoAbortRef.current?.abort()}
                >
                  中止
                </button>
              </div>
            )}
            {toast && (
              <div className="sph-gallery-toast" role="status">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor:
                      toast.tone === 'error'
                        ? 'var(--sph-danger)'
                        : toast.tone === 'warn'
                          ? 'var(--sph-priority-medium)'
                          : 'var(--sph-success)',
                  }}
                />
                <span>{toast.message}</span>
              </div>
            )}
          </div>,
          portalContainer,
        )}

      {/* Context Menu */}
      {contextMenu && portalContainer && (
        <GalleryContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          portalContainer={portalContainer}
        >
            {contextMenu.kind === 'album' && contextMenu.albumName && (
              <>
                <button
                  type="button"
                  className="sph-gallery-menu-item"
                  onClick={() => {
                    const al = contextMenu.albumName!;
                    setContextMenu(null);
                    setScope({ type: 'album', album: al });
                    fileInputRef.current?.click();
                  }}
                >
                  <Upload size={13} />
                  <span>上传到此相册</span>
                </button>
                <button
                  type="button"
                  className="sph-gallery-menu-item"
                  onClick={() => {
                    const found = albums.find((a) => a.name === contextMenu.albumName);
                    setContextMenu(null);
                    if (found) setCoverPickerAlbum(found);
                  }}
                >
                  <ImageIcon size={13} />
                  <span>更换封面</span>
                </button>
                <button
                  type="button"
                  className="sph-gallery-menu-item"
                  onClick={() => {
                    const al = contextMenu.albumName!;
                    setContextMenu(null);
                    handleRenameAlbum(al);
                  }}
                >
                  <Edit3 size={13} />
                  <span>重命名相册</span>
                </button>
                <button
                  type="button"
                  className="sph-gallery-menu-item"
                  style={{ color: 'var(--sph-danger)' }}
                  onClick={() => {
                    const al = contextMenu.albumName!;
                    setContextMenu(null);
                    handleDeleteAlbum(al);
                  }}
                >
                  <Trash2 size={13} />
                  <span>删除相册</span>
                </button>
              </>
            )}

            {contextMenu.kind === 'item' && contextMenu.item && (() => {
              const it = contextMenu.item!;
              if (it.source === 'trash') {
                return (
                  <>
                    <button
                      type="button"
                      className="sph-gallery-menu-item"
                      onClick={() => {
                        setContextMenu(null);
                        void handleRestoreItem(it);
                      }}
                    >
                      <Undo2 size={13} />
                      <span>还原到原相册</span>
                    </button>
                    <button
                      type="button"
                      className="sph-gallery-menu-item"
                      style={{ color: 'var(--sph-danger)' }}
                      onClick={() => {
                        setContextMenu(null);
                        setConfirmState({
                          title: '彻底删除？',
                          message: `「${it.name}」将被永久删除，无法恢复。`,
                          okLabel: '彻底删除',
                          danger: true,
                          onConfirm: () => handlePermanentDeleteItems([it]),
                        });
                      }}
                    >
                      <Trash2 size={13} />
                      <span>彻底删除</span>
                    </button>
                  </>
                );
              }
              return (
                <>
                  {it.source === 'note' && it.noteRefs && it.noteRefs.length > 0 && (
                    <button
                      type="button"
                      className="sph-gallery-menu-item"
                      onClick={() => {
                        setContextMenu(null);
                        openDoc(it.noteRefs![0].docId);
                      }}
                    >
                      <ExternalLink size={13} />
                      <span>打开来源笔记</span>
                    </button>
                  )}
                  {it.source === 'note' && (
                    <button
                      type="button"
                      className="sph-gallery-menu-item"
                      onClick={() => {
                        setContextMenu(null);
                        handleCollectNoteAsset(it);
                      }}
                    >
                      <FolderPlus size={13} />
                      <span>收录到我的相册</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="sph-gallery-menu-item"
                    onClick={() => {
                      setContextMenu(null);
                      void insertMediaToActiveNote(api, it).then((r) =>
                        showToast(r.message, r.mode === 'failed' ? 'error' : r.mode === 'copied' ? 'warn' : 'info'),
                      );
                    }}
                  >
                    <FilePlus2 size={13} />
                    <span>插入当前笔记</span>
                  </button>
                  <button
                    type="button"
                    className="sph-gallery-menu-item"
                    onClick={() => {
                      setContextMenu(null);
                      void copyToClipboard(buildMarkdownEmbed(it)).then((ok) =>
                        showToast(ok ? '已复制 Markdown' : '复制失败', ok ? 'info' : 'error'),
                      );
                    }}
                  >
                    <Copy size={13} />
                    <span>复制 Markdown</span>
                  </button>
                  <button
                    type="button"
                    className="sph-gallery-menu-item"
                    onClick={() => {
                      setContextMenu(null);
                      void copyToClipboard(it.url.split('?')[0]).then((ok) =>
                        showToast(ok ? '已复制图片链接' : '复制失败', ok ? 'info' : 'error'),
                      );
                    }}
                  >
                    <Link2 size={13} />
                    <span>复制链接</span>
                  </button>
                  <button
                    type="button"
                    className="sph-gallery-menu-item"
                    onClick={() => {
                      setContextMenu(null);
                      handleToggleFav(it);
                    }}
                  >
                    <Heart size={13} fill={meta.favorites[it.key] ? 'currentColor' : 'none'} />
                    <span>{meta.favorites[it.key] ? '取消收藏' : '收藏'}</span>
                  </button>
                  {it.source === 'album' && (
                    <>
                      {!it.isVideo && (
                        <>
                          <button
                            type="button"
                            className="sph-gallery-menu-item"
                            onClick={() => {
                              setContextMenu(null);
                              setEditorItem(it);
                            }}
                          >
                            <Crop size={13} />
                            <span>裁剪编辑…</span>
                          </button>
                          <button
                            type="button"
                            className="sph-gallery-menu-item"
                            onClick={() => {
                              setContextMenu(null);
                              updateMeta(
                                (curr) => ({ ...curr, covers: { ...curr.covers, [it.album]: it.key } }),
                                true,
                              );
                              showToast(`已设为「${it.album}」封面`);
                            }}
                          >
                            <ImageIcon size={13} />
                            <span>设为相册封面</span>
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        className="sph-gallery-menu-item"
                        onClick={() => {
                          setContextMenu(null);
                          setPickAlbumState({
                            title: '移动到相册',
                            excludeAlbum: it.album,
                            onPick: (al) => void handleMoveItem(it, al),
                          });
                        }}
                      >
                        <FolderInput size={13} />
                        <span>移动到…</span>
                      </button>
                      <button
                        type="button"
                        className="sph-gallery-menu-item"
                        onClick={() => {
                          setContextMenu(null);
                          setPromptState({
                            title: '重命名文件',
                            label: '新文件名（不含扩展名）',
                            initialValue: getBaseName(it.name),
                            okLabel: '保存',
                            onConfirm: async (val) => {
                              const r = await renameMediaFile(api, it, val);
                              if (!r.ok || !r.newKey) throw new Error(r.error || '重命名失败');
                              await updateMeta((curr) => moveGalleryMetaKey(curr, it.key, r.newKey!), true);
                              showToast('已重命名');
                              await refreshCurated(true);
                            },
                          });
                        }}
                      >
                        <Edit3 size={13} />
                        <span>重命名…</span>
                      </button>
                      <button
                        type="button"
                        className="sph-gallery-menu-item"
                        style={{ color: 'var(--sph-danger)' }}
                        onClick={() => {
                          setContextMenu(null);
                          void handleTrashItems([it]).then((keys) => {
                            if (keys.length > 0) showToast('已移入回收站');
                          });
                        }}
                      >
                        <Trash2 size={13} />
                        <span>移入回收站</span>
                      </button>
                    </>
                  )}
                </>
              );
            })()}
        </GalleryContextMenu>
      )}

      {/* Lightbox */}
      <GalleryLightbox
        open={lightboxOpen}
        list={visibleList}
        index={lightboxIndex}
        meta={meta}
        albums={albums}
        portalContainer={portalContainer}
        disableKeyboard={anySubModalOpen}
        onClose={() => setLightboxOpen(false)}
        onChangeIndex={setLightboxIndex}
        onToggleFav={handleToggleFav}
        onAddTag={handleAddTag}
        onRemoveTag={handleRemoveTag}
        onMoveToAlbum={(it, al) => void handleMoveItem(it, al)}
        onCollectNoteAsset={handleCollectNoteAsset}
        onInsertToNote={(it) =>
          void insertMediaToActiveNote(api, it).then((r) =>
            showToast(r.message, r.mode === 'failed' ? 'error' : r.mode === 'copied' ? 'warn' : 'info'),
          )
        }
        onCopyLink={(it) =>
          void copyToClipboard(it.url.split('?')[0]).then((ok) =>
            showToast(ok ? '已复制图片链接' : '复制失败', ok ? 'info' : 'error'),
          )
        }
        onCopyMarkdown={(it) =>
          void copyToClipboard(buildMarkdownEmbed(it)).then((ok) =>
            showToast(ok ? '已复制 Markdown' : '复制失败', ok ? 'info' : 'error'),
          )
        }
        onOpenEditor={(it) => setEditorItem(it)}
        onRename={(it) =>
          setPromptState({
            title: '重命名文件',
            label: '新文件名（不含扩展名）',
            initialValue: getBaseName(it.name),
            okLabel: '保存',
            onConfirm: async (val) => {
              const r = await renameMediaFile(api, it, val);
              if (!r.ok || !r.newKey) throw new Error(r.error || '重命名失败');
              const renamedKey = r.newKey;
              await updateMeta((curr) => moveGalleryMetaKey(curr, it.key, renamedKey), true);
              showToast('已重命名');
              const refreshed = await refreshCurated(true);
              const nextMeta = latestMetaRef.current;
              const nextVisible = filterAndSortGalleryItems(
                refreshed,
                buildTrashMediaItems(nextMeta.trash),
                resolvedNoteItems,
                nextMeta,
                {
                  scope,
                  activeTag,
                  search,
                  filter,
                  sort: nextMeta.ui.sort,
                  view: nextMeta.ui.view,
                },
              );
              const foundIdx = nextVisible.findIndex((x) => x.key === renamedKey);
              if (foundIdx >= 0) setLightboxIndex(foundIdx);
            },
          })
        }
        onTrash={(it) =>
          handleTrashItems([it]).then((keys) => {
            if (keys.length > 0) showToast('已移入回收站');
          })
        }
        onRestore={(it) => void handleRestoreItem(it)}
        onPermanentDelete={(it) =>
          setConfirmState({
            title: '彻底删除？',
            message: `「${it.name}」将被永久删除，无法恢复。`,
            okLabel: '彻底删除',
            danger: true,
            onConfirm: () => handlePermanentDeleteItems([it]),
          })
        }
        onEditDescription={(it) =>
          setPromptState({
            title: '编辑图片描述',
            label: '描述文字（参与搜索）',
            initialValue: meta.descriptions[it.key] ?? '',
            multiline: true,
            onConfirm: (val) => {
              updateMeta((curr) => {
                const next = { ...curr.descriptions };
                if (val.trim()) next[it.key] = val.trim();
                else delete next[it.key];
                return { ...curr, descriptions: next };
              }, true);
              showToast('已保存描述');
            },
          })
        }
        onEditOcr={(it) =>
          setPromptState({
            title: '编辑图片文字（OCR）',
            label: '识别文字（参与搜索）',
            initialValue: meta.ocr[it.key] ?? '',
            multiline: true,
            onConfirm: (val) => {
              updateMeta((curr) => {
                const next = { ...curr.ocr };
                if (val.trim()) next[it.key] = val.trim();
                else delete next[it.key];
                return { ...curr, ocr: next };
              }, true);
              showToast('已保存文字');
            },
          })
        }
        onAiAnalyze={(it) => void handleAiAnalyze(it)}
        onRunOcr={(it) => void handleRunOcr(it)}
        onRecordMeta={(key, patch) => {
          updateMeta((curr) => ({
            ...curr,
            sizes: patch.size ? { ...curr.sizes, [key]: patch.size } : curr.sizes,
            fileSizes:
              patch.fileSize != null
                ? { ...curr.fileSizes, [key]: patch.fileSize }
                : curr.fileSizes,
            exif: patch.exif ? { ...curr.exif, [key]: patch.exif } : curr.exif,
          }));
        }}
        onOpenDoc={openDoc}
      />

      {/* Image Editor */}
      <GalleryImageEditorModal
        open={Boolean(editorItem)}
        item={editorItem}
        api={api}
        portalContainer={portalContainer}
        onClose={() => setEditorItem(null)}
        onSaved={async (mode, it, newName) => {
          if (mode === 'replace') {
            cacheVersionsRef.current.set(it.key, Date.now());
            setFailedMediaKeys((prev) => {
              if (!prev.has(it.key)) return prev;
              const next = new Set(prev);
              next.delete(it.key);
              return next;
            });
            await updateMeta((curr) => {
              const nextSizes = { ...curr.sizes };
              const nextExif = { ...curr.exif };
              const nextHashes = { ...curr.hashes };
              const nextFileSizes = { ...curr.fileSizes };
              delete nextSizes[it.key];
              delete nextExif[it.key];
              delete nextHashes[it.key];
              delete nextFileSizes[it.key];
              return {
                ...curr,
                sizes: nextSizes,
                exif: nextExif,
                hashes: nextHashes,
                fileSizes: nextFileSizes,
              };
            }, true);
            showToast('已替换原图');
          } else {
            showToast(`已保存副本：${newName ?? ''}`);
          }
          await refreshCurated(true);
        }}
      />

      {/* Duplicate Scanner */}
      <DuplicateScannerModal
        open={dupOpen}
        items={curatedItems}
        cachedHashes={meta.hashes}
        portalContainer={portalContainer}
        onClose={() => setDupOpen(false)}
        onSaveHashes={(newHashes, newFileSizes) => {
          void updateMeta(
            (curr) => ({
              ...curr,
              hashes: { ...curr.hashes, ...newHashes },
              fileSizes: { ...curr.fileSizes, ...newFileSizes },
            }),
            true,
          );
        }}
        onTrashItems={handleTrashItems}
      />

      {/* AI Vision Config */}
      <AiConfigModal
        open={aiOpen}
        config={meta.ai}
        portalContainer={portalContainer}
        onClose={() => setAiOpen(false)}
        onSave={(nextAi: GalleryAiConfig) => {
          updateMeta((curr) => ({ ...curr, ai: nextAi }), true);
          showToast('AI 识图配置已保存');
        }}
      />

      {/* Batch Rename */}
      <BatchRenameModal
        open={batchRenameOpen}
        items={selectedAlbumItems}
        unselectedNamesByAlbum={unselectedNamesByAlbum}
        portalContainer={portalContainer}
        onClose={() => setBatchRenameOpen(false)}
        onExecute={handleExecuteBatchRename}
      />

      {/* Batch Tag */}
      <BatchTagModal
        open={batchTagOpen}
        count={selectedNonTrashItems.length}
        portalContainer={portalContainer}
        onClose={() => setBatchTagOpen(false)}
        onApply={(tags, mode) => {
          updateMeta((curr) => {
            const nextTags = { ...curr.tags };
            for (const it of selectedNonTrashItems) {
              const cur = nextTags[it.key] ?? [];
              const merged =
                mode === 'add'
                  ? Array.from(new Set([...cur, ...tags]))
                  : mode === 'remove'
                    ? cur.filter((t) => !tags.includes(t))
                    : Array.from(new Set(tags));
              if (merged.length > 0) nextTags[it.key] = merged;
              else delete nextTags[it.key];
            }
            return { ...curr, tags: nextTags };
          }, true);
          showToast(`已更新 ${selectedNonTrashItems.length} 项标签`);
        }}
      />

      {/* Pick Album Modal (Move / Collect) */}
      <PickAlbumModal
        open={Boolean(pickAlbumState)}
        title={pickAlbumState?.title ?? ''}
        subtitle={pickAlbumState?.subtitle}
        albums={albums}
        covers={meta.covers}
        excludeAlbum={pickAlbumState?.excludeAlbum}
        portalContainer={portalContainer}
        onClose={() => setPickAlbumState(null)}
        onPick={(al) => pickAlbumState?.onPick(al)}
      />

      {/* Cover Picker */}
      <AlbumCoverPickerModal
        open={Boolean(coverPickerAlbum)}
        album={coverPickerAlbum}
        currentCoverKey={coverPickerAlbum ? meta.covers[coverPickerAlbum.name] : undefined}
        portalContainer={portalContainer}
        onClose={() => setCoverPickerAlbum(null)}
        onPickCover={(albumName, key) => {
          updateMeta((curr) => ({ ...curr, covers: { ...curr.covers, [albumName]: key } }), true);
          showToast(`已更新「${albumName}」封面`);
        }}
      />

      {/* Generic Prompt Modal */}
      <GalleryPromptModal
        open={Boolean(promptState)}
        title={promptState?.title ?? ''}
        label={promptState?.label ?? ''}
        initialValue={promptState?.initialValue}
        placeholder={promptState?.placeholder}
        multiline={promptState?.multiline}
        okLabel={promptState?.okLabel}
        validate={promptState?.validate}
        portalContainer={portalContainer}
        onClose={() => setPromptState(null)}
        onConfirm={(val) => promptState?.onConfirm(val)}
      />

      {/* Generic Confirm Modal */}
      <GalleryConfirmModal
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        message={confirmState?.message ?? ''}
        okLabel={confirmState?.okLabel}
        danger={confirmState?.danger}
        portalContainer={portalContainer}
        onClose={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
      />
    </div>
  );
};
