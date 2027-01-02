import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  cyclePriority,
  getActiveTasks,
  getCompletedTasks,
  groupTasksByCategory,
  moveItemOrder,
  sortTasksByPriority,
} from '../domain/taskLogic';
import type { TaskCategory, TaskItem, TaskPriority } from '../domain/types';

export interface TaskCardProps {
  tasks: TaskItem[];
  categories: TaskCategory[];
  viewMode?: 'priority' | 'category';
  onChangeViewMode?: (mode: 'priority' | 'category') => void;
  filterCat?: string;
  onChangeFilterCat?: (catId: string) => void;
  onCreateTask: (title: string, priority: TaskPriority, categoryId: string) => void;
  onToggleComplete: (taskId: string) => void;
  onUpdateTask: (taskId: string, patch: Partial<TaskItem>) => void;
  onDeleteTask: (taskId: string) => void;
  onRestoreTask?: (taskId: string) => void;
  onClearCompleted: (categoryId?: string) => void;
  onSaveCategories: (categories: TaskCategory[]) => void;
  onPickDoc: (taskId: string) => void;
  onOpenDoc: (docId: string) => void;
}

const PRIORITY_META: Record<TaskPriority, { label: string; color: string; bg: string }> = {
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

const CAT_COLORS = ['#3b82f6', '#8b5cf6', '#10b981', '#d97706', '#e11d48', '#6b7280'];

export const TaskCard: React.FC<TaskCardProps> = ({
  tasks,
  categories,
  viewMode: viewModeProp,
  onChangeViewMode,
  filterCat: filterCatProp,
  onChangeFilterCat,
  onCreateTask,
  onToggleComplete,
  onUpdateTask,
  onDeleteTask,
  onRestoreTask,
  onClearCompleted,
  onSaveCategories,
  onPickDoc,
  onOpenDoc,
}) => {
  const validCategories = useMemo(
    () => categories.filter((c) => !c.deleted).sort((a, b) => a.sortOrder - b.sortOrder),
    [categories],
  );
  const categoryMap = useMemo(
    () => new Map(validCategories.map((c) => [c.id, c])),
    [validCategories],
  );

  const [localViewMode, setLocalViewMode] = useState<'priority' | 'category'>('priority');
  const [localFilterCat, setLocalFilterCat] = useState<string>('all');
  const viewMode = viewModeProp ?? localViewMode;
  const filterCat = filterCatProp ?? localFilterCat;
  const setViewMode = (mode: 'priority' | 'category') => {
    setLocalViewMode(mode);
    onChangeViewMode?.(mode);
  };
  const setFilterCat = (catId: string) => {
    setLocalFilterCat(catId);
    onChangeFilterCat?.(catId);
  };

  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newPriority, setNewPriority] = useState<TaskPriority>('medium');
  const [newCategoryId, setNewCategoryId] = useState<string>('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [confirmingClearCompleted, setConfirmingClearCompleted] = useState(false);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);
  const [undoTask, setUndoTask] = useState<{ id: string; title: string } | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const completedTasks = useMemo(
    () => getCompletedTasks(tasks, filterCat),
    [tasks, filterCat],
  );

  useEffect(() => {
    setConfirmingClearCompleted(false);
  }, [completedTasks.length, filterCat]);

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');

  const [managingCats, setManagingCats] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [catNameDrafts, setCatNameDrafts] = useState<Record<string, string>>({});

  const validCatIds = useMemo(() => new Set(validCategories.map((c) => c.id)), [validCategories]);
  const effectiveNewCategoryId =
    (newCategoryId && validCatIds.has(newCategoryId) ? newCategoryId : '') ||
    (filterCat !== 'all' && validCatIds.has(filterCat) ? filterCat : '') ||
    validCategories[0]?.id ||
    'cat-work';

  const activeTasks = useMemo(
    () => sortTasksByPriority(getActiveTasks(tasks, filterCat)),
    [tasks, filterCat],
  );
  const categoryGroups = useMemo(
    () =>
      groupTasksByCategory(
        getActiveTasks(tasks, filterCat),
        filterCat === 'all'
          ? validCategories
          : validCategories.filter((c) => c.id === filterCat),
      ).filter((g) => g.tasks.length > 0),
    [tasks, validCategories, filterCat],
  );

  const handleAddTask = () => {
    const trimmed = newTitle.trim();
    if (!trimmed) return;
    onCreateTask(trimmed, newPriority, effectiveNewCategoryId);
    setNewTitle('');
  };

  const renderTaskRow = (task: TaskItem) => {
    const pMeta = PRIORITY_META[task.priority];
    const cat = categoryMap.get(task.categoryId) ?? validCategories[0];
    const isEditing = editingTaskId === task.id;

    return (
      <div
        key={task.id}
        className="group sph-doc-card px-5 py-4 flex items-center gap-3 text-[14px]"
        style={{ opacity: task.completed ? 0.56 : 1 }}
      >
        <button
          type="button"
          aria-label={`完成任务 ${task.title}`}
          onClick={() => onToggleComplete(task.id)}
          className="w-[20px] h-[20px] rounded-full flex items-center justify-center shrink-0 transition-all"
          style={
            task.completed
              ? {
                  backgroundColor: 'var(--sph-anchor)',
                  border: '1.5px solid var(--sph-anchor)',
                  color: 'var(--sph-anchor-fg)',
                  boxShadow: 'var(--sph-shadow-anchor)',
                }
              : {
                  background: 'var(--sph-surface-well)',
                  border: '1.5px solid var(--sph-border-strong)',
                  boxShadow: 'var(--sph-shadow-inset)',
                  color: 'var(--sph-anchor-fg)',
                }
          }
        >
          {task.completed && <Check size={12} strokeWidth={3} />}
        </button>

        <button
          type="button"
          aria-label={`切换 ${task.title} 优先级`}
          title={`优先级：${pMeta.label}（点击切换）`}
          onClick={() => onUpdateTask(task.id, { priority: cyclePriority(task.priority) })}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium shrink-0 transition-opacity hover:opacity-80"
          style={{ backgroundColor: pMeta.bg, color: pMeta.color }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: pMeta.color }}
          />
          {pMeta.label}
        </button>

        {isEditing ? (
          <input
            type="text"
            value={editingTitle}
            autoFocus
            onChange={(e) => setEditingTitle(e.target.value)}
            onBlur={() => {
              const trimmed = editingTitle.trim();
              if (trimmed && trimmed !== task.title) {
                onUpdateTask(task.id, { title: trimmed });
              }
              setEditingTaskId(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                const trimmed = editingTitle.trim();
                if (trimmed && trimmed !== task.title) {
                  onUpdateTask(task.id, { title: trimmed });
                }
                setEditingTaskId(null);
              }
              if (e.key === 'Escape') setEditingTaskId(null);
            }}
            className="sph-input flex-1 py-0.5 text-[13.5px]"
          />
        ) : (
          <span
            onDoubleClick={() => {
              setEditingTaskId(task.id);
              setEditingTitle(task.title);
            }}
            className={`flex-1 min-w-0 truncate ${task.completed ? 'line-through' : ''}`}
            title="双击修改标题"
          >
            {task.title}
          </span>
        )}

        {cat && (
          <button
            type="button"
            aria-label={`切换 ${task.title} 维度`}
            title="点击切换维度"
            onClick={() => {
              if (validCategories.length <= 1) return;
              const idx = validCategories.findIndex((c) => c.id === cat.id);
              const nextCat = validCategories[(idx + 1) % validCategories.length];
              onUpdateTask(task.id, { categoryId: nextCat.id });
            }}
            className="px-2.5 py-0.5 rounded-full text-[11px] shrink-0 transition-opacity hover:opacity-80"
            style={{
              backgroundColor: 'var(--sph-wash)',
              color: 'var(--sph-muted)',
            }}
          >
            {cat.name}
          </button>
        )}

        {task.linkedDocId && (
          <>
            <button
              type="button"
              aria-label={`打开关联笔记 ${task.linkedDocTitle || task.title}`}
              title={task.linkedDocTitle || '打开关联笔记'}
              onClick={() => onOpenDoc(task.linkedDocId!)}
              className="p-1 rounded-md shrink-0 hover:opacity-80"
              style={{ color: 'var(--sph-accent)' }}
            >
              <ExternalLink size={13} />
            </button>
            <button
              type="button"
              aria-label={`取消关联笔记 ${task.title}`}
              title="取消关联笔记"
              onClick={() =>
                onUpdateTask(task.id, {
                  linkedDocId: undefined,
                  linkedDocTitle: undefined,
                })
              }
              className="sph-action-reveal p-1 rounded-md shrink-0"
              style={{ color: 'var(--sph-muted)' }}
            >
              <Unlink size={13} />
            </button>
          </>
        )}

        <button
          type="button"
          aria-label={`编辑任务 ${task.title}`}
          title="编辑标题"
          onClick={() => {
            setEditingTaskId(task.id);
            setEditingTitle(task.title);
          }}
          className="sph-action-reveal p-1 rounded-md shrink-0"
          style={{ color: 'var(--sph-muted)' }}
        >
          <Pencil size={13} />
        </button>

        <button
          type="button"
          aria-label={`关联笔记 ${task.title}`}
          title="关联思源笔记"
          onClick={() => onPickDoc(task.id)}
          className="sph-action-reveal p-1 rounded-md shrink-0"
          style={{ color: 'var(--sph-muted)' }}
        >
          <Link2 size={13} />
        </button>

        <button
          type="button"
          aria-label={`删除任务 ${task.title}`}
          title="删除任务"
          onClick={() => {
            onDeleteTask(task.id);
            if (onRestoreTask) {
              setUndoTask({ id: task.id, title: task.title });
              if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
              undoTimerRef.current = setTimeout(() => setUndoTask(null), 5000);
            }
          }}
          className="sph-action-reveal p-1 rounded-md shrink-0"
          style={{ color: 'var(--sph-muted)' }}
        >
          <Trash2 size={13} />
        </button>
      </div>
    );
  };

  const handleAddCategory = () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    const now = Date.now();
    const nextCat: TaskCategory = {
      id: `cat-${now}`,
      name: trimmed,
      color: CAT_COLORS[validCategories.length % CAT_COLORS.length],
      sortOrder: validCategories.length,
      updatedAt: now,
    };
    onSaveCategories([...categories, nextCat]);
    setNewCatName('');
  };

  const handleMoveCat = (id: string, dir: 'up' | 'down') => {
    const now = Date.now();
    const deleted = categories.filter((c) => c.deleted);
    const reordered = moveItemOrder(validCategories, id, dir, now);
    onSaveCategories([...reordered, ...deleted]);
  };

  const handleDeleteCat = (id: string) => {
    if (validCategories.length <= 1) return;
    const now = Date.now();
    onSaveCategories(
      categories.map((c) => (c.id === id ? { ...c, deleted: true, updatedAt: now } : c)),
    );
    if (filterCat === id) setFilterCat('all');
    if (newCategoryId === id) setNewCategoryId('');
  };

  const commitCatRename = (cat: TaskCategory) => {
    const draft = catNameDrafts[cat.id];
    setCatNameDrafts((prev) => {
      const next = { ...prev };
      delete next[cat.id];
      return next;
    });
    if (draft === undefined) return;
    const trimmed = draft.trim();
    if (!trimmed || trimmed === cat.name) return;
    const now = Date.now();
    onSaveCategories(
      categories.map((c) => (c.id === cat.id ? { ...c, name: trimmed, updatedAt: now } : c)),
    );
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2 min-h-[34px]">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-[17px] font-semibold tracking-wide">轻量任务</h2>
          <span className="text-xs sph-num-font" style={{ color: 'var(--sph-muted)' }}>
            {activeTasks.length} 项待办
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="sph-segmented">
            <button
              type="button"
              data-active={viewMode === 'priority'}
              onClick={() => setViewMode('priority')}
              className="sph-segmented-item px-2.5 py-1 text-xs font-medium"
            >
              按优先级
            </button>
            <button
              type="button"
              data-active={viewMode === 'category'}
              onClick={() => setViewMode('category')}
              className="sph-segmented-item px-2.5 py-1 text-xs font-medium"
            >
              按维度
            </button>
          </div>
          <button
            type="button"
            className="sph-btn-ghost !p-1.5"
            aria-label="管理维度"
            title="管理维度"
            onClick={() => {
              setManagingCats((v) => {
                if (v) setConfirmDeleteCatId(null);
                return !v;
              });
            }}
          >
            <Settings2 size={14} />
          </button>
          <button
            type="button"
            aria-label={creating ? '取消新建任务' : '新建任务'}
            className="sph-btn px-3 py-1 text-xs"
            onClick={() => setCreating((v) => !v)}
          >
            <Plus size={13} />
            <span>{creating ? '取消' : '新建'}</span>
          </button>
        </div>
      </div>

      {/* Category filter pills (Row 2 aligned with HabitCard progress bar) */}
      <div className="min-h-[28px] flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFilterCat('all')}
          className="sph-pill-btn px-3.5 py-1 text-xs font-medium"
          style={
            filterCat === 'all'
              ? {
                  background: 'var(--sph-anchor)',
                  color: 'var(--sph-anchor-fg)',
                  borderColor: 'transparent',
                  boxShadow: 'var(--sph-shadow-anchor)',
                }
              : { color: 'var(--sph-muted)' }
          }
        >
          全部
        </button>
        {validCategories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setFilterCat(cat.id)}
            className="sph-pill-btn px-3.5 py-1 text-xs font-medium"
            style={
              filterCat === cat.id
                ? {
                    background: 'var(--sph-anchor)',
                    color: 'var(--sph-anchor-fg)',
                    borderColor: 'transparent',
                    boxShadow: 'var(--sph-shadow-anchor)',
                  }
                : { color: 'var(--sph-muted)' }
            }
          >
            {cat.name}
          </button>
        ))}
      </div>

      {/* Collapsible creation card matching HabitCard style (strictly no due dates) */}
      {creating && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleAddTask();
          }}
          className="sph-panel p-5 flex flex-col gap-3.5"
        >
          <input
            type="text"
            placeholder="输入新任务回车添加..."
            value={newTitle}
            autoFocus
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (!e.nativeEvent.isComposing) handleAddTask();
              }
              if (e.key === 'Escape') setCreating(false);
            }}
            className="sph-input w-full"
          />

          <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="sph-segmented" role="group" aria-label="新任务优先级">
                {(['high', 'medium', 'low'] as const).map((p) => {
                  const active = newPriority === p;
                  return (
                    <button
                      key={p}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setNewPriority(p)}
                      className="sph-segmented-item inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium"
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{ backgroundColor: PRIORITY_META[p].color }}
                      />
                      <span>{PRIORITY_META[p].label}</span>
                    </button>
                  );
                })}
              </div>

              <select
                aria-label="新任务维度"
                value={effectiveNewCategoryId}
                onChange={(e) => setNewCategoryId(e.target.value)}
                className="sph-select !py-1 !pl-2.5 !pr-7 !text-xs"
              >
                {validCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              aria-label="添加任务"
              className="sph-btn sph-btn-primary px-4 py-1.5"
            >
              添加任务
            </button>
          </div>
        </form>
      )}

      {/* Inline category manager */}
      {managingCats && (
        <div className="sph-panel p-3.5 flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold">维度管理</span>
            <button
              type="button"
              className="sph-btn-ghost !p-1"
              onClick={() => {
                setConfirmDeleteCatId(null);
                setManagingCats(false);
              }}
            >
              <X size={13} />
            </button>
          </div>
          <div className="flex flex-col gap-1.5">
            {validCategories.map((cat, idx) => (
              <div key={cat.id} className="flex items-center gap-1.5">
                <input
                  type="text"
                  aria-label={`重命名维度 ${cat.name}`}
                  value={catNameDrafts[cat.id] ?? cat.name}
                  onChange={(e) =>
                    setCatNameDrafts((prev) => ({ ...prev, [cat.id]: e.target.value }))
                  }
                  onBlur={() => commitCatRename(cat)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      commitCatRename(cat);
                    }
                    if (e.key === 'Escape') {
                      setCatNameDrafts((prev) => {
                        const next = { ...prev };
                        delete next[cat.id];
                        return next;
                      });
                    }
                  }}
                  className="sph-input flex-1 py-1 text-xs"
                />
                <button
                  type="button"
                  className="sph-btn !p-1"
                  disabled={idx === 0}
                  onClick={() => handleMoveCat(cat.id, 'up')}
                >
                  <ArrowUp size={11} />
                </button>
                <button
                  type="button"
                  className="sph-btn !p-1"
                  disabled={idx === validCategories.length - 1}
                  onClick={() => handleMoveCat(cat.id, 'down')}
                >
                  <ArrowDown size={11} />
                </button>
                {confirmDeleteCatId === cat.id ? (
                  <>
                    <button
                      type="button"
                      className="sph-btn !px-2 !py-0.5 text-[11px] shrink-0"
                      style={{
                        color: 'var(--sph-danger)',
                        borderColor: 'color-mix(in oklab, var(--sph-danger) 35%, transparent)',
                      }}
                      onClick={() => {
                        setConfirmDeleteCatId(null);
                        handleDeleteCat(cat.id);
                      }}
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      className="sph-btn-ghost !px-1.5 !py-0.5 text-[11px] shrink-0"
                      onClick={() => setConfirmDeleteCatId(null)}
                    >
                      取消
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={`删除维度 ${cat.name}`}
                    className="sph-btn !p-1"
                    disabled={validCategories.length <= 1}
                    onClick={() => setConfirmDeleteCatId(cat.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="flex gap-1.5 pt-1">
            <input
              type="text"
              placeholder="新增维度名称..."
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) handleAddCategory();
              }}
              className="sph-input flex-1 py-1 text-xs"
            />
            <button type="button" className="sph-btn sph-btn-primary px-3" onClick={handleAddCategory}>
              新增
            </button>
          </div>
        </div>
      )}

      {/* Lightweight 5s Undo Strip after task deletion */}
      {undoTask && onRestoreTask && (
        <div className="sph-well px-4 py-2 flex items-center justify-between gap-2 text-xs">
          <span className="truncate" style={{ color: 'var(--sph-muted)' }}>
            已删除任务「{undoTask.title}」
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              className="sph-btn !py-0.5 !px-2.5 text-xs"
              style={{ color: 'var(--sph-accent)' }}
              onClick={() => {
                if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
                onRestoreTask(undoTask.id);
                setUndoTask(null);
              }}
            >
              <RotateCcw size={11} />
              <span>撤销</span>
            </button>
            <button
              type="button"
              className="sph-btn-ghost !p-1"
              aria-label="关闭撤销提示"
              onClick={() => setUndoTask(null)}
            >
              <X size={12} />
            </button>
          </div>
        </div>
      )}

      {/* Task list */}
      {activeTasks.length === 0 ? (
        <div className="sph-panel py-10 px-4 text-center text-[13px]" style={{ color: 'var(--sph-muted)' }}>
          当前没有待办事项，轻松一下或随时在上方记一条。
        </div>
      ) : viewMode === 'priority' ? (
        <div className="flex flex-col gap-3">{activeTasks.map(renderTaskRow)}</div>
      ) : (
        <div className="flex flex-col gap-5">
          {categoryGroups.map((group) => (
            <div key={group.category.id} className="flex flex-col gap-2.5">
              <div
                className="text-xs font-semibold px-1 flex items-center gap-2"
                style={{ color: 'var(--sph-muted)' }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: group.category.color }}
                />
                <span>{group.category.name}</span>
                <span className="sph-num-font" style={{ color: 'var(--sph-subtle)' }}>
                  ({group.tasks.length})
                </span>
                <span className="flex-1 h-px ml-1" style={{ backgroundColor: 'var(--sph-hairline)' }} />
              </div>
              <div className="flex flex-col gap-3">{group.tasks.map(renderTaskRow)}</div>
            </div>
          ))}
        </div>
      )}

      {/* Completed collapsible section */}
      {completedTasks.length > 0 && (
        <div className="pt-2">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() =>
                setShowCompleted((v) => {
                  const next = !v;
                  if (!next) setConfirmingClearCompleted(false);
                  return next;
                })
              }
              className="sph-btn-ghost px-1 py-0.5 text-xs"
            >
              {showCompleted ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <span>已完成 ({completedTasks.length})</span>
            </button>
            {showCompleted &&
              (confirmingClearCompleted ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmingClearCompleted(false);
                      onClearCompleted(filterCat);
                    }}
                    className="sph-btn !px-2.5 !py-0.5 text-xs"
                    style={{
                      color: 'var(--sph-danger)',
                      borderColor: 'color-mix(in oklab, var(--sph-danger) 35%, transparent)',
                    }}
                  >
                    确认清空
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingClearCompleted(false)}
                    className="sph-btn-ghost px-1.5 py-0.5 text-xs"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmingClearCompleted(true)}
                  className="sph-btn-ghost px-1.5 py-0.5 text-xs"
                >
                  清空已完成
                </button>
              ))}
          </div>
          {showCompleted && (
            <div className="flex flex-col gap-2.5 mt-2.5">{completedTasks.map(renderTaskRow)}</div>
          )}
        </div>
      )}
    </section>
  );
};
