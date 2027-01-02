import React, { useMemo } from 'react';
import { ArrowRight, Check, ExternalLink } from 'lucide-react';
import { formatDurationMinutes } from '../domain/habitStats';
import { getActiveTasks, sortTasksByPriority } from '../domain/taskLogic';
import { getContrastForeground } from '../domain/themes';
import type { HabitCheckin, HabitItem, TaskItem, TaskPriority } from '../domain/types';
import { HabitIcon } from './EmojiPickerButton';

export interface DayActivityCardProps {
  selectedDate: string;
  todayStr: string;
  habits: HabitItem[];
  checkins: Record<string, Record<string, HabitCheckin>>;
  tasks: TaskItem[];
  embedded?: boolean;
  onToggleHabitDate: (habitId: string, dateStr: string) => void;
  onToggleTaskComplete: (taskId: string) => void;
  onOpenHabitDetail: (habitId: string) => void;
  onOpenDoc: (docId: string) => void;
  onManagePlan: () => void;
}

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

export function formatLocalDateFromMs(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DayActivityCard: React.FC<DayActivityCardProps> = ({
  selectedDate,
  todayStr,
  habits,
  checkins,
  tasks,
  embedded = false,
  onToggleHabitDate,
  onToggleTaskComplete,
  onOpenHabitDetail,
  onOpenDoc,
  onManagePlan,
}) => {
  const isToday = selectedDate === todayStr;
  const isFuture = selectedDate > todayStr;
  const monthNum = Number(selectedDate.slice(5, 7));
  const dayNum = Number(selectedDate.slice(8, 10));

  const heading = isToday ? '今日行动' : `${monthNum}月${dayNum}日 足迹`;

  const visibleHabitsForDate = useMemo(
    () => habits.filter((h) => !h.archived || Boolean(checkins[h.id]?.[selectedDate]?.done)),
    [habits, checkins, selectedDate],
  );

  const doneHabitsCount = useMemo(
    () => visibleHabitsForDate.filter((h) => Boolean(checkins[h.id]?.[selectedDate]?.done)).length,
    [visibleHabitsForDate, checkins, selectedDate],
  );

  const allActiveTasks = useMemo(
    () => (isToday ? sortTasksByPriority(getActiveTasks(tasks)) : []),
    [isToday, tasks],
  );
  const activeTasks = useMemo(() => allActiveTasks.slice(0, 6), [allActiveTasks]);
  const extraActiveTasksCount = Math.max(0, allActiveTasks.length - activeTasks.length);

  const completedOnDateTasks = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            !t.deleted &&
            t.completed &&
            typeof t.completedAt === 'number' &&
            formatLocalDateFromMs(t.completedAt) === selectedDate,
        )
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
    [tasks, selectedDate],
  );

  return (
    <section className={embedded ? 'flex flex-col gap-4' : 'sph-panel p-5 sm:p-6 flex flex-col gap-4'}>
      {embedded ? (
        <div className="flex items-center justify-end">
          <button
            type="button"
            className="sph-btn-ghost px-2 py-0.5 text-xs"
            onClick={onManagePlan}
          >
            <span>前往「计划与习惯」管理全部</span>
            <ArrowRight size={13} />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[16px] font-semibold tracking-wide">{heading}</h2>
          <button
            type="button"
            className="sph-btn-ghost px-2 py-1 text-xs"
            onClick={onManagePlan}
          >
            <span>管理全部</span>
            <ArrowRight size={13} />
          </button>
        </div>
      )}

      {/* Habits Section */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between text-xs" style={{ color: 'var(--sph-subtle)' }}>
          <span>习惯打卡</span>
          {!isFuture && visibleHabitsForDate.length > 0 && (
            <span className="sph-num-font">
              {doneHabitsCount}/{visibleHabitsForDate.length}
            </span>
          )}
        </div>

        {isFuture ? (
          <div className="text-xs py-1" style={{ color: 'var(--sph-muted)' }}>
            未来日期暂不支持提前打卡。
          </div>
        ) : visibleHabitsForDate.length === 0 ? (
          <div className="text-xs py-1" style={{ color: 'var(--sph-muted)' }}>
            还没有设置习惯，去「计划与习惯」添加一个吧。
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {visibleHabitsForDate.map((h) => {
              const entry = checkins[h.id]?.[selectedDate];
              const done = Boolean(entry?.done);
              const durationText =
                done && h.trackDuration && entry?.durationMinutes
                  ? ` · ${formatDurationMinutes(entry.durationMinutes)}`
                  : '';
              return (
                <button
                  key={h.id}
                  type="button"
                  aria-label={`${done ? '取消打卡' : isToday ? '打卡' : '补卡'} ${h.name}`}
                  aria-pressed={done}
                  title={isToday ? '点击打卡或取消' : '点击补卡或取消（右键查看详情）'}
                  onClick={() => onToggleHabitDate(h.id, selectedDate)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onOpenHabitDetail(h.id);
                  }}
                  className="sph-pill-btn px-3 py-1.5 text-xs font-medium"
                  style={
                    done
                      ? {
                          background: h.color,
                          color: getContrastForeground(h.color),
                          borderColor: 'transparent',
                          boxShadow: `0 6px 14px -6px color-mix(in oklab, ${h.color} 55%, transparent)`,
                        }
                      : undefined
                  }
                >
                  {done ? (
                    <Check size={12} strokeWidth={3} />
                  ) : (
                    <HabitIcon icon={h.icon} imgClassName="w-3.5 h-3.5 object-contain shrink-0" />
                  )}
                  <span>
                    {h.name}
                    {durationText}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tasks Section */}
      <div
        className="flex flex-col gap-2 pt-3.5"
        style={{ borderTop: '1px solid var(--sph-hairline)' }}
      >
        <div className="flex items-center justify-between text-xs" style={{ color: 'var(--sph-subtle)' }}>
          <span>{isToday ? '待办任务' : '当日完成任务'}</span>
          {isToday && allActiveTasks.length > 0 && (
            <span className="sph-num-font">{allActiveTasks.length} 项</span>
          )}
          {!isToday && !isFuture && completedOnDateTasks.length > 0 && (
            <span className="sph-num-font">{completedOnDateTasks.length} 项</span>
          )}
        </div>

        {isFuture ? (
          <div className="text-xs py-1" style={{ color: 'var(--sph-muted)' }}>
            轻量待办不设截止日期，切换回「今天」即可管理当前待办。
          </div>
        ) : isToday ? (
          activeTasks.length === 0 && completedOnDateTasks.length === 0 ? (
            <div className="text-xs py-1" style={{ color: 'var(--sph-muted)' }}>
              暂无待办事项，享受清净的一天。
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {activeTasks.map((t) => {
                const pm = PRIORITY_BADGE[t.priority];
                return (
                  <div
                    key={t.id}
                    className="flex items-center gap-2.5 px-2 py-1.5 -mx-2 rounded-xl text-[13px]"
                  >
                    <button
                      type="button"
                      aria-label={`完成任务 ${t.title}`}
                      onClick={() => onToggleTaskComplete(t.id)}
                      className="w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center"
                      style={{
                        border: '1.5px solid var(--sph-border-strong)',
                        background: 'var(--sph-surface-well)',
                        boxShadow: 'var(--sph-shadow-inset)',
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
                      onClick={onManagePlan}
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
                        onClick={() => onOpenDoc(t.linkedDocId!)}
                        className="p-1 rounded-md shrink-0 hover:opacity-80"
                        style={{ color: 'var(--sph-accent)' }}
                      >
                        <ExternalLink size={12} />
                      </button>
                    )}
                  </div>
                );
              })}

              {extraActiveTasksCount > 0 && (
                <button
                  type="button"
                  onClick={onManagePlan}
                  className="sph-btn-ghost self-start !px-2 !py-1 mt-1 text-xs"
                  style={{ color: 'var(--sph-accent)' }}
                >
                  <span>还有 {extraActiveTasksCount} 项待办，前往管理</span>
                  <ArrowRight size={12} />
                </button>
              )}

              {completedOnDateTasks.length > 0 && (
                <div className="flex flex-col gap-0.5 pt-2 mt-1" style={{ borderTop: '1px dashed var(--sph-hairline)' }}>
                  <div className="text-[11px] pb-0.5" style={{ color: 'var(--sph-subtle)' }}>
                    今日已完成 {completedOnDateTasks.length} 项
                  </div>
                  {completedOnDateTasks.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center gap-2.5 px-2 py-1 -mx-2 rounded-xl text-[12.5px]"
                      style={{ opacity: 0.65 }}
                    >
                      <button
                        type="button"
                        aria-label={`取消完成任务 ${t.title}`}
                        onClick={() => onToggleTaskComplete(t.id)}
                        className="w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center"
                        style={{
                          backgroundColor: 'var(--sph-anchor)',
                          border: '1.5px solid var(--sph-anchor)',
                          color: 'var(--sph-anchor-fg)',
                        }}
                      >
                        <Check size={10} strokeWidth={3} />
                      </button>
                      <span className="truncate flex-1 line-through">{t.title}</span>
                      {t.linkedDocId && (
                        <button
                          type="button"
                          aria-label={`打开关联笔记 ${t.linkedDocTitle || t.title}`}
                          onClick={() => onOpenDoc(t.linkedDocId!)}
                          className="p-1 rounded-md shrink-0 hover:opacity-80"
                          style={{ color: 'var(--sph-accent)' }}
                        >
                          <ExternalLink size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        ) : completedOnDateTasks.length === 0 ? (
          <div className="text-xs py-1" style={{ color: 'var(--sph-muted)' }}>
            这一天没有已完成的待办记录。
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {completedOnDateTasks.map((t) => (
              <div
                key={t.id}
                className="flex items-center gap-2.5 px-2 py-1.5 -mx-2 rounded-xl text-[13px]"
              >
                <span
                  className="w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center"
                  style={{
                    backgroundColor: 'var(--sph-anchor)',
                    color: 'var(--sph-anchor-fg)',
                  }}
                >
                  <Check size={10} strokeWidth={3} />
                </span>
                <span className="truncate flex-1">{t.title}</span>
                {t.linkedDocId && (
                  <button
                    type="button"
                    aria-label={`打开关联笔记 ${t.linkedDocTitle || t.title}`}
                    title={t.linkedDocTitle || '打开关联笔记'}
                    onClick={() => onOpenDoc(t.linkedDocId!)}
                    className="p-1 rounded-md shrink-0 hover:opacity-80"
                    style={{ color: 'var(--sph-accent)' }}
                  >
                    <ExternalLink size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
