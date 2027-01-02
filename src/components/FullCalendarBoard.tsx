import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, PenLine, X } from 'lucide-react';
import { getActiveTasks } from '../domain/taskLogic';
import type {
  HabitCheckin,
  HabitItem,
  MonthCalendarDay,
  TaskItem,
  WeekStartDay,
} from '../domain/types';
import type { SiYuanNotebook } from '../services/siyuanApi';
import { DayActivityCard, formatLocalDateFromMs } from './DayActivityCard';
import { isActiveVisibleTab } from './domVisibility';
import { HabitIcon } from './EmojiPickerButton';

export interface FullCalendarBoardProps {
  year: number;
  month: number; // 1..12
  todayStr: string;
  weekStartDay: WeekStartDay;
  showTodoBadge: boolean;
  daysMap: Record<string, MonthCalendarDay>;
  notebooks: SiYuanNotebook[];
  activeNotebookId: string;
  habits: HabitItem[];
  checkins: Record<string, Record<string, HabitCheckin>>;
  tasks: TaskItem[];
  onChangeMonth: (year: number, month: number) => void;
  onSelectNotebook: (notebookId: string) => void;
  onOpenOrCreateDiary: (dateStr: string) => void;
  onJumpToday: () => void;
  onToggleHabitDate: (habitId: string, dateStr: string) => void;
  onToggleTaskComplete: (taskId: string) => void;
  onOpenHabitDetail: (habitId: string) => void;
  onOpenDoc: (docId: string) => void;
  onManagePlan: () => void;
  portalContainer?: HTMLElement | null;
  disableEscape?: boolean;
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

function formatFullDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return `${y} 年 ${m} 月 ${d} 日 · ${WEEKDAYS[dt.getDay()] ?? ''}`;
}

export const FullCalendarBoard: React.FC<FullCalendarBoardProps> = ({
  year,
  month,
  todayStr,
  weekStartDay,
  showTodoBadge,
  daysMap,
  notebooks,
  activeNotebookId,
  habits,
  checkins,
  tasks,
  onChangeMonth,
  onSelectNotebook,
  onOpenOrCreateDiary,
  onJumpToday,
  onToggleHabitDate,
  onToggleTaskComplete,
  onOpenHabitDetail,
  onOpenDoc,
  onManagePlan,
  portalContainer,
  disableEscape = false,
}) => {
  const boardRef = useRef<HTMLElement | null>(null);
  const ymPickerRef = useRef<HTMLDivElement | null>(null);
  const [detailDate, setDetailDate] = useState<string | null>(null);
  const [ymPickerOpen, setYmPickerOpen] = useState(false);
  const [pickerYear, setPickerYear] = useState(year);
  const openNotebooks = notebooks.filter((nb) => !nb.closed);
  const weekHeaders =
    weekStartDay === 1
      ? ['一', '二', '三', '四', '五', '六', '日']
      : ['日', '一', '二', '三', '四', '五', '六'];

  useEffect(() => {
    setPickerYear(year);
  }, [year]);

  useEffect(() => {
    if (!ymPickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (ymPickerRef.current && !ymPickerRef.current.contains(e.target as Node)) {
        setYmPickerOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isActiveVisibleTab(boardRef.current)) {
        e.stopPropagation();
        setYmPickerOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [ymPickerOpen]);

  useEffect(() => {
    if (!detailDate || disableEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isActiveVisibleTab(boardRef.current)) {
        e.stopPropagation();
        setDetailDate(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailDate, disableEscape]);

  const cells = useMemo(() => {
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const leading = (firstDow - weekStartDay + 7) % 7;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const list: Array<{ date: string; day: number; isWeekend: boolean } | null> = [];
    for (let i = 0; i < leading; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
      const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      list.push({ date, day: d, isWeekend: dow === 0 || dow === 6 });
    }
    while (list.length % 7 !== 0) list.push(null);
    return list;
  }, [year, month, weekStartDay]);

  const completedTasksByDate = useMemo(() => {
    const map = new Map<string, TaskItem[]>();
    for (const t of tasks) {
      if (t.deleted || !t.completed || typeof t.completedAt !== 'number') continue;
      const d = formatLocalDateFromMs(t.completedAt);
      const list = map.get(d) ?? [];
      list.push(t);
      map.set(d, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0));
    }
    return map;
  }, [tasks]);

  const activeTaskCount = useMemo(() => getActiveTasks(tasks).length, [tasks]);

  const monthPrefix = `${year}-${String(month).padStart(2, '0')}-`;

  const monthlyStats = useMemo(() => {
    let diaryCount = 0;
    for (const [d, info] of Object.entries(daysMap)) {
      if (d.startsWith(monthPrefix) && info?.hasDiary) diaryCount += 1;
    }
    let checkinCount = 0;
    for (const h of habits) {
      const map = checkins[h.id];
      if (!map) continue;
      for (const [d, entry] of Object.entries(map)) {
        if (d.startsWith(monthPrefix) && entry?.done) checkinCount += 1;
      }
    }
    let taskDoneCount = 0;
    for (const [d, list] of completedTasksByDate.entries()) {
      if (d.startsWith(monthPrefix)) taskDoneCount += list.length;
    }
    return { diaryCount, checkinCount, taskDoneCount };
  }, [daysMap, habits, checkins, completedTasksByDate, monthPrefix]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
    onChangeMonth(dt.getUTCFullYear(), dt.getUTCMonth() + 1);
  };

  const detailInfo = detailDate ? daysMap[detailDate] : undefined;
  const detailHasDiary = Boolean(detailInfo?.hasDiary);
  const detailHasTodo = showTodoBadge && Boolean(detailInfo?.hasUnfinishedTodo);

  const rowCount = Math.max(4, Math.ceil(cells.length / 7));

  const dayDetailModal = detailDate ? (
    <div
      className="sph-backdrop absolute inset-0 z-[990] flex items-center justify-center p-4"
      onClick={() => setDetailDate(null)}
      style={{ overscrollBehavior: 'contain' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${detailDate} 当日详情`}
        className="sph-modal w-full max-w-lg max-h-[calc(100%-2rem)] overflow-y-auto p-6 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
        style={{ overscrollBehavior: 'contain' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="text-base font-semibold sph-num-font truncate">
              {formatFullDateLabel(detailDate)}
            </h3>
            {detailDate === todayStr && (
              <span
                className="px-2 py-0.5 rounded-full text-[11px] font-medium shrink-0"
                style={{
                  backgroundColor: 'var(--sph-accent-soft)',
                  color: 'var(--sph-accent)',
                }}
              >
                今天
              </span>
            )}
          </div>
          <button
            type="button"
            className="sph-btn-ghost !p-1.5"
            aria-label="关闭当日详情"
            onClick={() => setDetailDate(null)}
          >
            <X size={15} />
          </button>
        </div>

        {/* Direct Diary Action Row */}
        <div className="sph-well px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs min-w-0" style={{ color: 'var(--sph-muted)' }}>
            <BookOpen size={14} style={{ color: 'var(--sph-accent)' }} className="shrink-0" />
            <span className="truncate">
              {detailHasDiary
                ? detailHasTodo
                  ? '这一天已有日记（含未完成待办）'
                  : '这一天已有日记'
                : '这一天还没有日记'}
            </span>
          </div>
          <button
            type="button"
            className="sph-btn sph-btn-primary px-3.5 py-1.5 text-xs shrink-0"
            onClick={() => {
              onOpenOrCreateDiary(detailDate);
              setDetailDate(null);
            }}
          >
            {detailHasDiary ? <BookOpen size={12} /> : <PenLine size={12} />}
            <span>{detailHasDiary ? '打开当日日记' : '按模板写日记'}</span>
          </button>
        </div>

        {/* Full Habits & Tasks Activity for Selected Date */}
        <DayActivityCard
          embedded
          selectedDate={detailDate}
          todayStr={todayStr}
          habits={habits}
          checkins={checkins}
          tasks={tasks}
          onToggleHabitDate={onToggleHabitDate}
          onToggleTaskComplete={onToggleTaskComplete}
          onOpenHabitDetail={onOpenHabitDetail}
          onOpenDoc={onOpenDoc}
          onManagePlan={() => {
            setDetailDate(null);
            onManagePlan();
          }}
        />
      </div>
    </div>
  ) : null;

  return (
    <section ref={boardRef} className="flex flex-col gap-3 flex-1 min-h-0">
      {/* Editorial Calendar Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 shrink-0">
        <div className="flex flex-col gap-1">
          <span className="sph-editorial-eyebrow">CHRONICLE &amp; CALENDAR</span>
          <div className="flex flex-wrap items-baseline gap-3">
            <div className="relative" ref={ymPickerRef}>
              <button
                type="button"
                aria-expanded={ymPickerOpen}
                aria-label="选择年份与月份"
                title="点击快速跳转任意年月"
                onClick={() => {
                  setPickerYear(year);
                  setYmPickerOpen((v) => !v);
                }}
                className="sph-editorial-title sph-num-font inline-flex items-center gap-1.5 rounded-2xl px-1.5 -mx-1.5 hover:bg-[var(--sph-hover)] transition-colors"
              >
                <span>
                  {year} 年 {month} 月
                </span>
                <ChevronDown size={18} strokeWidth={2} style={{ color: 'var(--sph-subtle)' }} />
              </button>
              {ymPickerOpen && (
                <div className="sph-popover absolute left-0 top-full mt-2 w-64 p-3.5 z-[30] flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      className="sph-btn-ghost !p-1.5"
                      aria-label="上一年"
                      onClick={() => setPickerYear((y) => y - 1)}
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <span className="text-sm font-semibold sph-num-font">{pickerYear} 年</span>
                    <button
                      type="button"
                      className="sph-btn-ghost !p-1.5"
                      aria-label="下一年"
                      onClick={() => setPickerYear((y) => y + 1)}
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
                      const active = pickerYear === year && m === month;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            onChangeMonth(pickerYear, m);
                            setYmPickerOpen(false);
                          }}
                          className={`sph-pill-btn !justify-center py-1.5 text-xs sph-num-font ${active ? 'is-active' : ''}`}
                        >
                          {m}月
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <span className="text-xs sph-num-font" style={{ color: 'var(--sph-muted)' }}>
              日记 {monthlyStats.diaryCount} 篇 · 打卡 {monthlyStats.checkinCount} 次 · 完成任务 {monthlyStats.taskDoneCount} 项
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="切换日记本"
            className="sph-select max-w-[180px]"
            value={activeNotebookId}
            onChange={(e) => onSelectNotebook(e.target.value)}
            disabled={openNotebooks.length === 0}
          >
            {openNotebooks.length === 0 ? (
              <option value="">暂无已打开笔记本</option>
            ) : (
              openNotebooks.map((nb) => (
                <option key={nb.id} value={nb.id}>
                  {nb.name}
                </option>
              ))
            )}
          </select>

          <div className="sph-segmented">
            <button
              type="button"
              className="sph-segmented-item sph-btn-ghost !p-1.5"
              aria-label="上个月"
              onClick={() => shiftMonth(-1)}
            >
              <ChevronLeft size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="sph-segmented-item sph-btn-ghost px-3 py-1 text-xs"
              onClick={onJumpToday}
            >
              今天
            </button>
            <button
              type="button"
              className="sph-segmented-item sph-btn-ghost !p-1.5"
              aria-label="下个月"
              onClick={() => shiftMonth(1)}
            >
              <ChevronRight size={15} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </header>

      {/* Single-Layer Soft Airy Gridless Glass Calendar */}
      <div className="sph-cal-sheet">
        <div className="sph-cal-sheet-head">
          {weekHeaders.map((w) => {
            const isWeekendHeader = w === '六' || w === '日';
            return (
              <div
                key={w}
                className="text-left pl-2.5 py-1 text-[11px] font-semibold tracking-[0.14em] select-none"
                style={{
                  color: 'var(--sph-subtle)',
                  opacity: isWeekendHeader ? 0.85 : 1,
                }}
              >
                {w}
              </div>
            );
          })}
        </div>

        <div
          className="sph-full-cal-grid"
          style={{ '--sph-cal-rows': String(rowCount) } as React.CSSProperties}
        >
          {cells.map((cell, idx) => {
            if (!cell) {
              return <div key={`empty-${idx}`} className="sph-full-cal-cell-empty" />;
            }
            const info = daysMap[cell.date];
            const isToday = cell.date === todayStr;
            const hasDiary = Boolean(info?.hasDiary);
            const hasTodo = showTodoBadge && Boolean(info?.hasUnfinishedTodo);
            const checkedHabits = habits.filter((h) => Boolean(checkins[h.id]?.[cell.date]?.done));
            const dayTasks = completedTasksByDate.get(cell.date) ?? [];
            const hasActivity = hasDiary || checkedHabits.length > 0 || dayTasks.length > 0;
            const maxVisibleTasks =
              rowCount >= 6
                ? 1
                : checkedHabits.length > 0 && isToday && activeTaskCount > 0
                  ? 1
                  : 2;
            const extraTasks = Math.max(0, dayTasks.length - maxVisibleTasks);

            return (
              <div
                key={cell.date}
                role="button"
                tabIndex={0}
                aria-label={`${cell.date}${hasDiary ? ' 已有日记' : ''}`}
                onClick={() => setDetailDate(cell.date)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetailDate(cell.date);
                  }
                }}
                className={`sph-full-cal-cell ${cell.isWeekend ? 'sph-full-cal-cell-weekend' : ''} ${isToday ? 'sph-full-cal-cell-today' : ''}`}
              >
                {/* Top Row: Day number badge + Direct Diary Chip */}
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`sph-num-font text-[13px] leading-none ${
                      isToday ? 'sph-full-cal-day-badge-today' : 'font-medium pl-0.5'
                    }`}
                    style={
                      !isToday
                        ? {
                            color: 'var(--sph-text)',
                            opacity: hasActivity ? 1 : cell.isWeekend ? 0.68 : 0.78,
                          }
                        : undefined
                    }
                  >
                    {cell.day}
                  </span>

                  {hasDiary ? (
                    <button
                      type="button"
                      aria-label={`打开 ${cell.date} 日记`}
                      title={hasTodo ? '打开当日日记（含未完成待办）' : '打开当日日记'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenOrCreateDiary(cell.date);
                      }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] font-medium shrink-0 transition-opacity hover:opacity-80"
                      style={{
                        backgroundColor: 'var(--sph-accent-soft)',
                        color: 'var(--sph-accent)',
                      }}
                    >
                      <BookOpen size={10} />
                      <span className="hidden sm:inline">日记</span>
                      {hasTodo && (
                        <span
                          data-testid={`cal-todo-badge-${cell.date}`}
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: 'var(--sph-priority-medium)' }}
                        />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label={`写 ${cell.date} 日记`}
                      title="按模板创建当日日记"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenOrCreateDiary(cell.date);
                      }}
                      className="sph-cal-write-btn inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] shrink-0"
                      style={{
                        backgroundColor: 'var(--sph-hover)',
                        color: 'var(--sph-muted)',
                      }}
                    >
                      <PenLine size={10} />
                      <span className="hidden md:inline">写日记</span>
                    </button>
                  )}
                </div>

                {/* Tier 2: Single-line Habits Row (Icons / Pill + Overflow Badge) */}
                {checkedHabits.length > 0 &&
                  (checkedHabits.length === 1 ? (
                    <div
                      title={`${checkedHabits[0].name} · 已打卡`}
                      className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] leading-tight min-w-0 shrink-0"
                      style={{
                        backgroundColor: `color-mix(in oklab, ${checkedHabits[0].color} 15%, transparent)`,
                        color: 'var(--sph-text)',
                      }}
                    >
                      <HabitIcon
                        icon={checkedHabits[0].icon}
                        imgClassName="w-3 h-3 object-contain shrink-0"
                        className="text-[11px] leading-none shrink-0"
                      />
                      <span className="truncate">{checkedHabits[0].name}</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 overflow-hidden shrink-0">
                      {checkedHabits.slice(0, 4).map((h) => (
                        <span
                          key={h.id}
                          title={`${h.name} · 已打卡`}
                          className="w-5 h-5 rounded-full inline-flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: `color-mix(in oklab, ${h.color} 17%, transparent)`,
                          }}
                        >
                          <HabitIcon
                            icon={h.icon}
                            imgClassName="w-3 h-3 object-contain shrink-0"
                            className="text-[11.5px] leading-none"
                          />
                        </span>
                      ))}
                      {checkedHabits.length > 4 && (
                        <span
                          title="点击查看全部已打卡习惯"
                          className="px-1.5 py-0.5 rounded-full text-[9.5px] sph-num-font font-medium shrink-0"
                          style={{
                            backgroundColor: 'var(--sph-surface-well)',
                            color: 'var(--sph-muted)',
                          }}
                        >
                          +{checkedHabits.length - 4}
                        </span>
                      )}
                    </div>
                  ))}

                {/* Tier 3: Compact Completed Task Strips + Overflow Badge */}
                {(dayTasks.length > 0 || (isToday && activeTaskCount > 0)) && (
                  <div className="flex flex-col gap-1 mt-auto min-w-0 overflow-hidden">
                    {dayTasks.slice(0, maxVisibleTasks).map((t) => (
                      <div
                        key={t.id}
                        title={`已完成：${t.title}`}
                        className="flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] leading-tight min-w-0"
                        style={{
                          backgroundColor: 'var(--sph-surface-well)',
                          color: 'var(--sph-muted)',
                        }}
                      >
                        <Check size={9} strokeWidth={2.5} className="shrink-0" style={{ color: 'var(--sph-accent)' }} />
                        <span className="truncate">{t.title}</span>
                      </div>
                    ))}
                    {(extraTasks > 0 || (isToday && activeTaskCount > 0)) && (
                      <div className="flex items-center gap-1 flex-wrap">
                        {isToday && activeTaskCount > 0 && (
                          <span
                            className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] leading-none sph-num-font font-medium"
                            style={{
                              backgroundColor: 'var(--sph-accent-soft)',
                              color: 'var(--sph-accent)',
                            }}
                          >
                            待办 {activeTaskCount} 项
                          </span>
                        )}
                        {extraTasks > 0 && (
                          <span
                            title="点击查看全部当日详情"
                            className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] leading-none sph-num-font font-medium"
                            style={{
                              backgroundColor: 'var(--sph-surface-well)',
                              color: 'var(--sph-muted)',
                            }}
                          >
                            +{extraTasks}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Lightweight Footer Hint */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 text-[11px] px-0.5 shrink-0"
        style={{ color: 'var(--sph-subtle)' }}
      >
        <span>点击日期格查看当日全部打卡与任务详情 · 点击右上「日记 / 写日记」直达日记</span>
        {showTodoBadge && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: 'var(--sph-priority-medium)' }} />
            <span>日记含未完成待办</span>
          </span>
        )}
      </div>

      {/* Lightweight Day Detail Modal (portaled into .sph-root to escape main containment & z-index: 1 stage) */}
      {dayDetailModal && (portalContainer ? createPortal(dayDetailModal, portalContainer) : dayDetailModal)}
    </section>
  );
};
