import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { MonthCalendarDay, WeekStartDay } from '../domain/types';
import type { SiYuanNotebook } from '../services/siyuanApi';

export interface MiniCalendarCardProps {
  year: number;
  month: number; // 1..12
  todayStr: string;
  selectedDate?: string;
  weekStartDay: WeekStartDay;
  showTodoBadge: boolean;
  daysMap: Record<string, MonthCalendarDay>;
  habitDaySummary?: Record<string, { done: number; total: number }>;
  taskDoneCounts?: Record<string, number>;
  notebooks: SiYuanNotebook[];
  activeNotebookId: string;
  expanded?: boolean;
  onChangeMonth: (year: number, month: number) => void;
  onSelectNotebook: (notebookId: string) => void;
  onClickDate: (dateStr: string) => void;
  onJumpToday: () => void;
}

export const MiniCalendarCard: React.FC<MiniCalendarCardProps> = ({
  year,
  month,
  todayStr,
  selectedDate,
  weekStartDay,
  showTodoBadge,
  daysMap,
  habitDaySummary,
  taskDoneCounts,
  notebooks,
  activeNotebookId,
  expanded = false,
  onChangeMonth,
  onSelectNotebook,
  onClickDate,
  onJumpToday,
}) => {
  const openNotebooks = notebooks.filter((nb) => !nb.closed);
  const weekHeaders =
    weekStartDay === 1
      ? ['一', '二', '三', '四', '五', '六', '日']
      : ['日', '一', '二', '三', '四', '五', '六'];

  const cells = useMemo(() => {
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    const leading = (firstDow - weekStartDay + 7) % 7;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const list: Array<{ date: string; day: number } | null> = [];
    for (let i = 0; i < leading; i++) list.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      list.push({ date, day: d });
    }
    return list;
  }, [year, month, weekStartDay]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(Date.UTC(year, month - 1 + delta, 1));
    onChangeMonth(dt.getUTCFullYear(), dt.getUTCMonth() + 1);
  };

  return (
    <section className="sph-panel p-5 sm:p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-[16px] font-semibold tracking-wide">日记月历</h2>
          <span className="text-xs sph-num-font" style={{ color: 'var(--sph-muted)' }}>
            {year}年{month}月
          </span>
        </div>

        <div className="sph-segmented">
          <button
            type="button"
            className="sph-btn-ghost !p-1 !rounded-[8px]"
            aria-label="上个月"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            type="button"
            className="sph-btn-ghost px-2 py-0.5 text-xs !rounded-[8px]"
            onClick={onJumpToday}
          >
            今天
          </button>
          <button
            type="button"
            className="sph-btn-ghost !p-1 !rounded-[8px]"
            aria-label="下个月"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <select
          aria-label="切换日记本"
          className="sph-select flex-1 min-w-0"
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
      </div>

      <div className="sph-well p-3 grid grid-cols-7 gap-1.5 text-center">
        {weekHeaders.map((w) => (
          <div
            key={w}
            className="text-[11px] font-medium py-1.5 select-none"
            style={{ color: 'var(--sph-subtle)' }}
          >
            {w}
          </div>
        ))}

        {cells.map((cell, idx) => {
          if (!cell) {
            return <div key={`empty-${idx}`} className={expanded ? 'h-11' : 'h-9'} />;
          }
          const info = daysMap[cell.date];
          const isToday = cell.date === todayStr;
          const isSelected = selectedDate === cell.date && !isToday;
          const hasDiary = Boolean(info?.hasDiary);
          const hasTodo = showTodoBadge && Boolean(info?.hasUnfinishedTodo);
          const habitInfo = habitDaySummary?.[cell.date];
          const habitDone = habitInfo?.done ?? 0;
          const habitTotal = habitInfo?.total ?? 0;
          const taskDone = taskDoneCounts?.[cell.date] ?? 0;
          const titleParts = [cell.date];
          if (hasDiary) titleParts.push('已有日记');
          if (habitDone > 0) titleParts.push(`习惯打卡 ${habitDone}${habitTotal > 0 ? `/${habitTotal}` : ''}`);
          if (taskDone > 0) titleParts.push(`完成任务 ${taskDone} 项`);
          if (hasTodo) titleParts.push('含未完成待办');

          return (
            <button
              key={cell.date}
              type="button"
              aria-label={`${cell.date}${hasDiary ? ' 已有日记' : ''}`}
              title={titleParts.join(' · ')}
              onClick={() => onClickDate(cell.date)}
              className={`sph-cal-day sph-num-font relative ${expanded ? 'h-11 text-[13.5px]' : 'h-9 text-[12.5px]'} flex flex-col items-center justify-center ${isToday ? 'sph-cal-today' : ''}`}
              style={{
                backgroundColor: isToday
                  ? 'var(--sph-accent)'
                  : isSelected
                    ? 'var(--sph-card)'
                    : hasDiary
                      ? 'var(--sph-accent-soft)'
                      : 'transparent',
                color: isToday
                  ? 'var(--sph-accent-fg)'
                  : hasDiary || isSelected
                    ? 'var(--sph-accent)'
                    : 'var(--sph-text)',
                fontWeight: isToday || hasDiary || isSelected ? 600 : 400,
                border: isSelected ? '1.5px solid var(--sph-accent)' : '1.5px solid transparent',
                boxShadow: isSelected ? 'var(--sph-shadow-btn)' : undefined,
              }}
            >
              <span className="leading-none">{cell.day}</span>
              {(habitDone > 0 || taskDone > 0 || isToday) && (
                <span className="flex items-center justify-center gap-[3px] mt-1 h-1.5">
                  {habitDone > 0 && (
                    <span
                      data-testid={`cal-habit-dot-${cell.date}`}
                      className="w-1 h-1 rounded-full"
                      style={{
                        backgroundColor: isToday ? 'var(--sph-accent-fg)' : '#10b981',
                        opacity: isToday ? 0.95 : habitTotal > 0 && habitDone < habitTotal ? 0.6 : 1,
                      }}
                    />
                  )}
                  {taskDone > 0 && (
                    <span
                      data-testid={`cal-task-dot-${cell.date}`}
                      className="w-1 h-1 rounded-full"
                      style={{
                        backgroundColor: isToday ? 'var(--sph-accent-fg)' : '#3b82f6',
                        opacity: isToday ? 0.8 : 0.95,
                      }}
                    />
                  )}
                  {isToday && habitDone === 0 && taskDone === 0 && (
                    <span
                      className="w-1 h-1 rounded-full"
                      style={{ backgroundColor: 'var(--sph-accent-fg)', opacity: 0.9 }}
                    />
                  )}
                </span>
              )}
              {hasTodo && (
                <span
                  data-testid={`cal-todo-badge-${cell.date}`}
                  title="日记含未完成待办"
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  style={{ backgroundColor: '#d97706' }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div
        className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] pt-2.5"
        style={{ color: 'var(--sph-subtle)', borderTop: '1px solid var(--sph-hairline)' }}
      >
        <span className="inline-flex items-center gap-1.5">
          <span
            className="w-2.5 h-2.5 rounded-full inline-block"
            style={{ backgroundColor: 'var(--sph-accent-soft)' }}
          />
          <span>已有日记</span>
        </span>
        {habitDaySummary && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#10b981' }} />
            <span>已打卡</span>
          </span>
        )}
        {taskDoneCounts && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#3b82f6' }} />
            <span>完成任务</span>
          </span>
        )}
        {showTodoBadge && (
          <span className="inline-flex items-center gap-1.5 ml-auto">
            <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: '#d97706' }} />
            <span>含未完成待办</span>
          </span>
        )}
      </div>
    </section>
  );
};
