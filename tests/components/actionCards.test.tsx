import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MiniCalendarCard } from '../../src/components/MiniCalendarCard';
import { DayActivityCard } from '../../src/components/DayActivityCard';
import { FullCalendarBoard } from '../../src/components/FullCalendarBoard';
import { HabitCard } from '../../src/components/HabitCard';
import { HabitDetailModal } from '../../src/components/HabitDetailModal';
import { TaskCard } from '../../src/components/TaskCard';
import {
  extractFirstGrapheme,
  isImageIconValue,
  loadSiYuanEmojiCategories,
} from '../../src/components/EmojiPickerButton';
import {
  DEFAULT_TASK_CATEGORIES,
  type HabitCheckin,
  type HabitItem,
  type TaskItem,
} from '../../src/domain/types';

describe('Action Cards (Task 8)', () => {
  it('MiniCalendarCard shows diary markers, todo badges, switches notebook and clicks date', () => {
    const onSelectNotebook = vi.fn();
    const onClickDate = vi.fn();
    const onChangeMonth = vi.fn();

    render(
      <MiniCalendarCard
        year={2026}
        month={11}
        todayStr="2026-11-22"
        weekStartDay={1}
        showTodoBadge={true}
        daysMap={{
          '2026-11-10': { date: '2026-11-10', hasDiary: true, diaryDocId: 'd1', hasUnfinishedTodo: true },
          '2026-11-22': { date: '2026-11-22', hasDiary: true, diaryDocId: 'd2', hasUnfinishedTodo: false },
        }}
        notebooks={[
          { id: 'nb-a', name: '日记本', icon: '', closed: false },
          { id: 'nb-b', name: '工作本', icon: '', closed: false },
        ]}
        activeNotebookId="nb-a"
        onChangeMonth={onChangeMonth}
        onSelectNotebook={onSelectNotebook}
        onClickDate={onClickDate}
        onJumpToday={vi.fn()}
      />,
    );

    expect(screen.getByTestId('cal-todo-badge-2026-11-10')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('切换日记本'), { target: { value: 'nb-b' } });
    expect(onSelectNotebook).toHaveBeenCalledWith('nb-b');

    fireEvent.click(screen.getByRole('button', { name: /2026-11-10/ }));
    expect(onClickDate).toHaveBeenCalledWith('2026-11-10');
  });

  it('HabitCard supports one-click checkin, inline duration tweak, daily/weekly streaks, and detail modal', () => {
    const habits: HabitItem[] = [
      {
        id: 'h-daily',
        name: '每日阅读',
        icon: '📖',
        color: '#3b82f6',
        frequencyType: 'daily',
        weeklyTarget: 7,
        trackDuration: true,
        defaultDurationMinutes: 30,
        createdAt: '2026-11-01',
        archived: false,
        sortOrder: 0,
        updatedAt: 100,
      },
      {
        id: 'h-weekly',
        name: '力量训练',
        icon: '🏋️',
        color: '#10b981',
        frequencyType: 'weekly',
        weeklyTarget: 3,
        trackDuration: false,
        createdAt: '2026-11-01',
        archived: false,
        sortOrder: 1,
        updatedAt: 100,
      },
    ];

    const checkins: Record<string, Record<string, HabitCheckin>> = {
      'h-daily': {
        '2026-11-21': { done: true, durationMinutes: 25, checkedAt: 1, updatedAt: 1 },
        '2026-11-22': { done: true, durationMinutes: 30, checkedAt: 2, updatedAt: 2 },
      },
      'h-weekly': {
        '2026-11-16': { done: true, checkedAt: 1, updatedAt: 1 },
        '2026-11-18': { done: true, checkedAt: 2, updatedAt: 2 },
        '2026-11-20': { done: true, checkedAt: 3, updatedAt: 3 },
      },
    };

    const onToggleToday = vi.fn();
    const onUpdateTodayDuration = vi.fn();
    const onOpenDetail = vi.fn();

    render(
      <HabitCard
        habits={habits}
        checkins={checkins}
        todayStr="2026-11-22"
        weekStartDay={1}
        onToggleToday={onToggleToday}
        onUpdateTodayDuration={onUpdateTodayDuration}
        onOpenDetail={onOpenDetail}
        onCreateHabit={vi.fn()}
      />,
    );

    expect(screen.getByText(/连续 2 天/)).toBeInTheDocument();
    expect(screen.getByText(/连续 1 周/)).toBeInTheDocument();
    // "已坚持" counts actual checked-in days (totalDays), NOT elapsed spanDays since createdAt
    expect(screen.getByText('已坚持 2 天')).toBeInTheDocument();
    expect(screen.getByText('已坚持 3 天')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '打卡 力量训练' }));
    expect(onToggleToday).toHaveBeenCalledWith('h-weekly');

    fireEvent.click(screen.getByRole('button', { name: '管理习惯 力量训练' }));
    expect(onOpenDetail).toHaveBeenCalledWith('h-weekly');

    // Inline duration edit
    fireEvent.click(screen.getByRole('button', { name: '修改 每日阅读 今日耗时' }));
    const durInput = screen.getByLabelText('今日耗时分钟');
    // Blurring an empty input must NOT overwrite duration with 0
    fireEvent.change(durInput, { target: { value: '' } });
    fireEvent.blur(durInput);
    expect(onUpdateTodayDuration).not.toHaveBeenCalled();

    // Re-open and commit valid value
    fireEvent.click(screen.getByRole('button', { name: '修改 每日阅读 今日耗时' }));
    const durInput2 = screen.getByLabelText('今日耗时分钟');
    fireEvent.change(durInput2, { target: { value: '45' } });
    fireEvent.keyDown(durInput2, { key: 'Enter' });
    expect(onUpdateTodayDuration).toHaveBeenCalledWith('h-daily', 45);
  });

  it('HabitDetailModal backfills unchecked days, selects checked days for editing without immediate uncheck, and closes on Escape', () => {
    const habit: HabitItem = {
      id: 'h-1',
      name: '每日阅读',
      icon: '📖',
      color: '#3b82f6',
      frequencyType: 'daily',
      weeklyTarget: 7,
      trackDuration: true,
      defaultDurationMinutes: 30,
      createdAt: '2026-11-01',
      archived: false,
      sortOrder: 1,
      updatedAt: 100,
    };
    const onSetDateCheckin = vi.fn();
    const onMoveOrder = vi.fn();
    const onClose = vi.fn();

    render(
      <HabitDetailModal
        habit={habit}
        checkins={{
          '2026-11-10': { done: true, durationMinutes: 40, note: '旧笔记', checkedAt: 1, updatedAt: 1 },
        }}
        todayStr="2026-11-22"
        weekStartDay={1}
        isFirst={false}
        isLast={false}
        onClose={onClose}
        onSetDateCheckin={onSetDateCheckin}
        onUpdateHabit={vi.fn()}
        onMoveOrder={onMoveOrder}
        onArchive={vi.fn()}
        onDelete={vi.fn()}
        onPickDoc={vi.fn()}
        onOpenDoc={vi.fn()}
      />,
    );

    // Clicking unchecked day backfills immediately
    expect(screen.getByText('已坚持天数')).toBeInTheDocument();
    expect(screen.getByText('1 天')).toBeInTheDocument();
    expect(screen.getByText('0m / 40m')).toHaveClass('whitespace-nowrap');

    fireEvent.click(screen.getByRole('button', { name: '补卡 2026-11-15' }));
    expect(onSetDateCheckin).toHaveBeenCalledWith('h-1', '2026-11-15', {
      done: true,
      durationMinutes: 30,
      note: undefined,
    });
    onSetDateCheckin.mockClear();

    // Clicking already-checked day selects it for editing without unchecking it
    fireEvent.click(screen.getByRole('button', { name: '补卡 2026-11-10' }));
    expect(onSetDateCheckin).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '取消打卡' }));
    expect(onSetDateCheckin).toHaveBeenCalledWith('h-1', '2026-11-10', {
      done: false,
      durationMinutes: undefined,
      note: '旧笔记',
    });

    fireEvent.click(screen.getByRole('button', { name: '上移习惯' }));
    expect(onMoveOrder).toHaveBeenCalledWith('h-1', 'up');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('TaskCard creates task on Enter without due date inputs, switches views, toggles completion, and cycles priority', () => {
    const tasks: TaskItem[] = [
      {
        id: 't-1',
        title: '整理论文实验数据',
        priority: 'high',
        categoryId: 'cat-study',
        completed: false,
        createdAt: 100,
        updatedAt: 100,
        sortOrder: 0,
        linkedDocId: 'doc-paper',
        linkedDocTitle: '实验记录',
      },
      {
        id: 't-done',
        title: '已完成的事项',
        priority: 'low',
        categoryId: 'cat-work',
        completed: true,
        completedAt: 200,
        createdAt: 50,
        updatedAt: 200,
        sortOrder: 1,
      },
    ];

    const onCreateTask = vi.fn();
    const onToggleComplete = vi.fn();
    const onUpdateTask = vi.fn();
    const onOpenDoc = vi.fn();

    render(
      <TaskCard
        tasks={tasks}
        categories={DEFAULT_TASK_CATEGORIES}
        onCreateTask={onCreateTask}
        onToggleComplete={onToggleComplete}
        onUpdateTask={onUpdateTask}
        onDeleteTask={vi.fn()}
        onClearCompleted={vi.fn()}
        onSaveCategories={vi.fn()}
        onPickDoc={vi.fn()}
        onOpenDoc={onOpenDoc}
      />,
    );

    // Ensure no date input exists (Anti-Goal: zero due dates) and quick-add is collapsed by default
    expect(document.querySelector('input[type="date"]')).toBeNull();
    expect(screen.queryByPlaceholderText(/输入新任务回车添加/)).toBeNull();

    // Expand quick-add bar via "+ 新建"
    fireEvent.click(screen.getByRole('button', { name: '新建任务' }));
    const input = screen.getByPlaceholderText(/输入新任务回车添加/);
    fireEvent.change(input, { target: { value: '梳理下周重点' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCreateTask).toHaveBeenCalledWith('梳理下周重点', 'medium', 'cat-work');

    fireEvent.click(screen.getByRole('button', { name: '切换 整理论文实验数据 优先级' }));
    expect(onUpdateTask).toHaveBeenCalledWith('t-1', { priority: 'medium' });

    fireEvent.click(screen.getByRole('button', { name: '打开关联笔记 实验记录' }));
    expect(onOpenDoc).toHaveBeenCalledWith('doc-paper');

    fireEvent.click(screen.getByRole('button', { name: /已完成 \(1\)/ }));
    expect(screen.getByText('已完成的事项')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '按维度分组' }));
    expect(screen.getAllByText('学习').length).toBeGreaterThan(0);

    // IME composing Enter should NOT submit a task
    onCreateTask.mockClear();
    fireEvent.change(input, { target: { value: 'pinyin' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onCreateTask).not.toHaveBeenCalled();

    // Escape collapses quick-add bar
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(screen.queryByPlaceholderText(/输入新任务回车添加/)).toBeNull();
  });

  it('TaskCard commits category rename only on blur/Enter and ignores blank renames', () => {
    const onSaveCategories = vi.fn();
    render(
      <TaskCard
        tasks={[]}
        categories={DEFAULT_TASK_CATEGORIES}
        onCreateTask={vi.fn()}
        onToggleComplete={vi.fn()}
        onUpdateTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onClearCompleted={vi.fn()}
        onSaveCategories={onSaveCategories}
        onPickDoc={vi.fn()}
        onOpenDoc={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '管理维度' }));
    const catInput = screen.getByLabelText('重命名维度 工作');
    fireEvent.change(catInput, { target: { value: '科研工作' } });
    // Should NOT save per keystroke
    expect(onSaveCategories).not.toHaveBeenCalled();

    fireEvent.blur(catInput);
    expect(onSaveCategories).toHaveBeenCalledTimes(1);
    expect(onSaveCategories.mock.calls[0][0][0].name).toBe('科研工作');
  });

  it('HabitCard emoji picker switches category, selects an emoji, and preserves compound emoji graphemes', () => {
    expect(extractFirstGrapheme('🏋️‍♂️多喝水')).toBe('🏋️‍♂️');
    expect(extractFirstGrapheme('   ')).toBe('');

    const onCreateHabit = vi.fn();
    render(
      <HabitCard
        habits={[]}
        checkins={{}}
        todayStr="2026-11-22"
        weekStartDay={1}
        onToggleToday={vi.fn()}
        onUpdateTodayDuration={vi.fn()}
        onOpenDetail={vi.fn()}
        onCreateHabit={onCreateHabit}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '新建' }));
    fireEvent.click(screen.getByRole('button', { name: '习惯图标' }));
    expect(screen.getByRole('dialog', { name: '选择习惯图标' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '运动' }));
    fireEvent.click(screen.getByRole('button', { name: '选择图标 🏃' }));
    expect(screen.queryByRole('dialog', { name: '选择习惯图标' })).toBeNull();

    // Re-open picker and apply a compound emoji via custom input
    fireEvent.click(screen.getByRole('button', { name: '习惯图标' }));
    const customInput = screen.getByLabelText('自定义习惯图标');
    fireEvent.change(customInput, { target: { value: '🏋️‍♂️训练' } });
    fireEvent.click(screen.getByRole('button', { name: '应用' }));

    fireEvent.change(screen.getByLabelText('习惯名称'), { target: { value: '力量训练' } });
    fireEvent.click(screen.getByRole('button', { name: '保存习惯' }));
    expect(onCreateHabit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: '力量训练',
        icon: '🏋️‍♂️',
      }),
    );
  });

  it('HabitDetailModal emoji picker Escape closes only the picker without closing the parent modal', () => {
    const habit: HabitItem = {
      id: 'h-emoji',
      name: '晨跑',
      icon: '🏃',
      color: '#10b981',
      frequencyType: 'daily',
      weeklyTarget: 7,
      trackDuration: false,
      createdAt: '2026-11-01',
      archived: false,
      sortOrder: 0,
      updatedAt: 100,
    };
    const onClose = vi.fn();

    render(
      <HabitDetailModal
        habit={habit}
        checkins={{}}
        todayStr="2026-11-22"
        weekStartDay={1}
        isFirst={true}
        isLast={true}
        onClose={onClose}
        onSetDateCheckin={vi.fn()}
        onUpdateHabit={vi.fn()}
        onMoveOrder={vi.fn()}
        onArchive={vi.fn()}
        onDelete={vi.fn()}
        onPickDoc={vi.fn()}
        onOpenDoc={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.click(screen.getByRole('button', { name: '习惯图标' }));
    expect(screen.getByRole('dialog', { name: '选择习惯图标' })).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '选择习惯图标' })).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // A second Escape now closes the parent modal normally
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('EmojiPickerButton loads full window.siyuan.emojis catalog, searches by Chinese/English keyword, and supports custom image emojis', () => {
    const win = window as unknown as {
      siyuan?: {
        emojis?: Array<{
          id: string;
          title: string;
          title_zh_cn: string;
          items: Array<{
            unicode: string;
            description: string;
            description_zh_cn: string;
            keywords: string;
          }>;
        }>;
      };
    };
    const prev = win.siyuan;
    win.siyuan = {
      emojis: [
        {
          id: 'custom',
          title: 'Custom',
          title_zh_cn: '自定义',
          items: [
            {
              unicode: 'my-pack/coffee.png',
              description: 'coffee',
              description_zh_cn: '手冲咖啡',
              keywords: 'cafe latte',
            },
          ],
        },
        {
          id: 'nature',
          title: 'Nature',
          title_zh_cn: '自然',
          items: [
            {
              unicode: '1f4a7',
              description: 'droplet',
              description_zh_cn: '水滴',
              keywords: 'water drink',
            },
          ],
        },
      ],
    };

    try {
      const onCreateHabit = vi.fn();
      const { rerender } = render(
        <HabitCard
          habits={[]}
          checkins={{}}
          todayStr="2026-11-22"
          weekStartDay={1}
          onToggleToday={vi.fn()}
          onUpdateTodayDuration={vi.fn()}
          onOpenDetail={vi.fn()}
          onCreateHabit={onCreateHabit}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: '新建' }));
      fireEvent.click(screen.getByRole('button', { name: '习惯图标' }));

      // SiYuan categories loaded
      expect(screen.getByRole('button', { name: '自定义' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '自然' })).toBeInTheDocument();

      // Search by English keyword across full catalog -> finds decoded droplet emoji
      const searchInput = screen.getByLabelText('搜索思源 Emoji');
      fireEvent.change(searchInput, { target: { value: 'droplet' } });
      expect(screen.getByRole('button', { name: '选择图标 💧' })).toBeInTheDocument();

      // Search by Chinese keyword -> finds custom SiYuan image emoji
      fireEvent.change(searchInput, { target: { value: '手冲' } });
      fireEvent.click(screen.getByRole('button', { name: '选择图标 /emojis/my-pack/coffee.png' }));

      fireEvent.change(screen.getByLabelText('习惯名称'), { target: { value: '早间咖啡' } });
      fireEvent.click(screen.getByRole('button', { name: '保存习惯' }));
      expect(onCreateHabit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '早间咖啡',
          icon: '/emojis/my-pack/coffee.png',
        }),
      );

      // Verify HabitCard renders custom image emoji as <img>
      rerender(
        <HabitCard
          habits={[
            {
              id: 'h-img',
              name: '早间咖啡',
              icon: '/emojis/my-pack/coffee.png',
              color: '#b85d36',
              frequencyType: 'daily',
              weeklyTarget: 7,
              trackDuration: false,
              createdAt: '2026-11-22',
              archived: false,
              sortOrder: 0,
              updatedAt: 100,
            },
          ]}
          checkins={{}}
          todayStr="2026-11-22"
          weekStartDay={1}
          onToggleToday={vi.fn()}
          onUpdateTodayDuration={vi.fn()}
          onOpenDetail={vi.fn()}
          onCreateHabit={onCreateHabit}
        />,
      );
      const img = document.querySelector('img[src="/emojis/my-pack/coffee.png"]');
      expect(img).not.toBeNull();
    } finally {
      win.siyuan = prev;
    }
  });

  it('HabitCard displays archived habits and restores them on click', () => {
    const onRestoreHabit = vi.fn();
    render(
      <HabitCard
        habits={[
          {
            id: 'h-arch',
            name: '旧习惯',
            icon: '📌',
            color: '#6b7280',
            frequencyType: 'daily',
            weeklyTarget: 7,
            trackDuration: false,
            createdAt: '2026-10-01',
            archived: true,
            sortOrder: 0,
            updatedAt: 100,
          },
        ]}
        checkins={{}}
        todayStr="2026-11-22"
        weekStartDay={1}
        onToggleToday={vi.fn()}
        onUpdateTodayDuration={vi.fn()}
        onOpenDetail={vi.fn()}
        onCreateHabit={vi.fn()}
        onRestoreHabit={onRestoreHabit}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /已归档 \(1\)/ }));
    fireEvent.click(screen.getByRole('button', { name: '恢复习惯 旧习惯' }));
    expect(onRestoreHabit).toHaveBeenCalledWith('h-arch');
  });

  it('HabitDetailModal supports editing color, unlinking doc, and two-step delete confirmation', () => {
    const onUpdateHabit = vi.fn();
    const onDelete = vi.fn();

    render(
      <HabitDetailModal
        habit={{
          id: 'h-edit',
          name: '晚间阅读',
          icon: '📖',
          color: '#3b82f6',
          frequencyType: 'daily',
          weeklyTarget: 7,
          trackDuration: false,
          createdAt: '2026-11-01',
          archived: false,
          sortOrder: 0,
          updatedAt: 100,
          linkedDocId: 'doc-123',
          linkedDocTitle: '书单',
        }}
        checkins={{}}
        todayStr="2026-11-22"
        weekStartDay={1}
        isFirst={true}
        isLast={true}
        onClose={vi.fn()}
        onSetDateCheckin={vi.fn()}
        onUpdateHabit={onUpdateHabit}
        onMoveOrder={vi.fn()}
        onArchive={vi.fn()}
        onDelete={onDelete}
        onPickDoc={vi.fn()}
        onOpenDoc={vi.fn()}
      />,
    );

    // Edit color
    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.click(screen.getByRole('button', { name: '选择颜色 #10b981' }));
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    expect(onUpdateHabit).toHaveBeenCalledWith(
      'h-edit',
      expect.objectContaining({ color: '#10b981' }),
    );

    // Unlink linked doc
    fireEvent.click(screen.getByRole('button', { name: '取消关联笔记' }));
    expect(onUpdateHabit).toHaveBeenCalledWith('h-edit', {
      linkedDocId: undefined,
      linkedDocTitle: undefined,
    });

    // Two-step delete confirmation
    fireEvent.click(screen.getByRole('button', { name: '删除' }));
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    expect(onDelete).toHaveBeenCalledWith('h-edit');
  });

  it('TaskCard supports explicit edit button, category switching in grouped view, unlinking doc, and two-step clear completed', () => {
    const onUpdateTask = vi.fn();
    const onClearCompleted = vi.fn();
    render(
      <TaskCard
        tasks={[
          {
            id: 't-1',
            title: '整理周报',
            priority: 'high',
            categoryId: 'cat-work',
            completed: false,
            createdAt: 100,
            updatedAt: 100,
            sortOrder: 0,
            linkedDocId: 'doc-9',
            linkedDocTitle: '周报模板',
          },
          {
            id: 't-done',
            title: '旧任务',
            priority: 'low',
            categoryId: 'cat-work',
            completed: true,
            completedAt: 200,
            createdAt: 50,
            updatedAt: 200,
            sortOrder: 1,
          },
        ]}
        categories={DEFAULT_TASK_CATEGORIES}
        onCreateTask={vi.fn()}
        onToggleComplete={vi.fn()}
        onUpdateTask={onUpdateTask}
        onDeleteTask={vi.fn()}
        onClearCompleted={onClearCompleted}
        onSaveCategories={vi.fn()}
        onPickDoc={vi.fn()}
        onOpenDoc={vi.fn()}
      />,
    );

    // Explicit edit button
    fireEvent.click(screen.getByRole('button', { name: '编辑任务 整理周报' }));
    const editInput = screen.getByDisplayValue('整理周报');
    fireEvent.change(editInput, { target: { value: '整理月报' } });
    fireEvent.keyDown(editInput, { key: 'Enter' });
    expect(onUpdateTask).toHaveBeenCalledWith('t-1', { title: '整理月报' });

    // Unlink doc
    fireEvent.click(screen.getByRole('button', { name: '取消关联笔记 整理周报' }));
    expect(onUpdateTask).toHaveBeenCalledWith('t-1', {
      linkedDocId: undefined,
      linkedDocTitle: undefined,
    });

    // Category switch still available in grouped view
    fireEvent.click(screen.getByRole('button', { name: '按维度分组' }));
    fireEvent.click(screen.getByRole('button', { name: '切换 整理周报 维度' }));
    expect(onUpdateTask).toHaveBeenCalledWith('t-1', { categoryId: 'cat-study' });

    // Two-step clear completed
    fireEvent.click(screen.getByRole('button', { name: /已完成 \(1\)/ }));
    fireEvent.click(screen.getByRole('button', { name: '清空已完成' }));
    expect(onClearCompleted).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '确认清空' }));
    expect(onClearCompleted).toHaveBeenCalledTimes(1);
  });

  it('MiniCalendarCard renders habit and task dots alongside diary todo badges', () => {
    render(
      <MiniCalendarCard
        year={2026}
        month={11}
        todayStr="2026-11-22"
        weekStartDay={1}
        showTodoBadge={true}
        daysMap={{
          '2026-11-10': { date: '2026-11-10', hasDiary: true, diaryDocId: 'd1', hasUnfinishedTodo: true },
        }}
        habitDaySummary={{
          '2026-11-10': { done: 2, total: 2 },
        }}
        taskDoneCounts={{
          '2026-11-10': 3,
        }}
        notebooks={[{ id: 'nb-a', name: '日记本', icon: '', closed: false }]}
        activeNotebookId="nb-a"
        onChangeMonth={vi.fn()}
        onSelectNotebook={vi.fn()}
        onClickDate={vi.fn()}
        onJumpToday={vi.fn()}
      />,
    );

    expect(screen.getByTestId('cal-habit-dot-2026-11-10')).toBeInTheDocument();
    expect(screen.getByTestId('cal-task-dot-2026-11-10')).toBeInTheDocument();
    expect(screen.getByTestId('cal-todo-badge-2026-11-10')).toBeInTheDocument();
    expect(screen.getByText('已打卡')).toBeInTheDocument();
    expect(screen.getByText('完成任务')).toBeInTheDocument();
  });

  it('DayActivityCard links habits and tasks for today and historical dates', () => {
    const onToggleHabitDate = vi.fn();
    const onToggleTaskComplete = vi.fn();
    const habits: HabitItem[] = [
      {
        id: 'h-water',
        name: '多喝水',
        icon: '💧',
        color: '#10b981',
        frequencyType: 'daily',
        weeklyTarget: 7,
        trackDuration: false,
        createdAt: '2026-11-01',
        archived: false,
        sortOrder: 0,
        updatedAt: 100,
      },
    ];
    const pastDoneTs = new Date(2026, 10, 15, 14, 30, 0).getTime();
    const tasks: TaskItem[] = [
      {
        id: 't-active',
        title: '整理读书笔记',
        priority: 'high',
        categoryId: 'cat-study',
        completed: false,
        createdAt: 100,
        updatedAt: 100,
        sortOrder: 0,
      },
      {
        id: 't-past',
        title: '提交月度总结',
        priority: 'medium',
        categoryId: 'cat-work',
        completed: true,
        completedAt: pastDoneTs,
        createdAt: 100,
        updatedAt: pastDoneTs,
        sortOrder: 1,
      },
    ];

    const { rerender } = render(
      <DayActivityCard
        selectedDate="2026-11-22"
        todayStr="2026-11-22"
        habits={habits}
        checkins={{}}
        tasks={tasks}
        onToggleHabitDate={onToggleHabitDate}
        onToggleTaskComplete={onToggleTaskComplete}
        onOpenHabitDetail={vi.fn()}
        onOpenDoc={vi.fn()}
        onManagePlan={vi.fn()}
      />,
    );

    expect(screen.getByText('今日行动')).toBeInTheDocument();
    expect(screen.getByText('整理读书笔记')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '打卡 多喝水' }));
    expect(onToggleHabitDate).toHaveBeenCalledWith('h-water', '2026-11-22');
    fireEvent.click(screen.getByRole('button', { name: '完成任务 整理读书笔记' }));
    expect(onToggleTaskComplete).toHaveBeenCalledWith('t-active');

    rerender(
      <DayActivityCard
        selectedDate="2026-11-15"
        todayStr="2026-11-22"
        habits={habits}
        checkins={{ 'h-water': { '2026-11-15': { done: true, checkedAt: 1, updatedAt: 1 } } }}
        tasks={tasks}
        onToggleHabitDate={onToggleHabitDate}
        onToggleTaskComplete={onToggleTaskComplete}
        onOpenHabitDetail={vi.fn()}
        onOpenDoc={vi.fn()}
        onManagePlan={vi.fn()}
      />,
    );

    expect(screen.getByText('11月15日 足迹')).toBeInTheDocument();
    expect(screen.getByText('提交月度总结')).toBeInTheDocument();
    expect(screen.queryByText('整理读书笔记')).toBeNull();
  });

  it('FullCalendarBoard shows concrete habit/task content on a non-filled today cell, jumps directly to diary, and opens Day Detail Modal', () => {
    const onOpenOrCreateDiary = vi.fn();
    const onToggleHabitDate = vi.fn();
    const onToggleTaskComplete = vi.fn();
    const habits: HabitItem[] = [
      {
        id: 'h-water',
        name: '多喝水',
        icon: '💧',
        color: '#10b981',
        frequencyType: 'daily',
        weeklyTarget: 7,
        trackDuration: false,
        createdAt: '2026-11-01',
        archived: false,
        sortOrder: 0,
        updatedAt: 100,
      },
    ];
    const todayDoneTs = new Date(2026, 10, 22, 10, 0, 0).getTime();
    const tasks: TaskItem[] = [
      {
        id: 't-done-today',
        title: '完成晨间复盘',
        priority: 'high',
        categoryId: 'cat-work',
        completed: true,
        completedAt: todayDoneTs,
        createdAt: 100,
        updatedAt: todayDoneTs,
        sortOrder: 0,
      },
      {
        id: 't-open',
        title: '整理周报',
        priority: 'medium',
        categoryId: 'cat-work',
        completed: false,
        createdAt: 100,
        updatedAt: 100,
        sortOrder: 1,
      },
    ];

    render(
      <FullCalendarBoard
        year={2026}
        month={11}
        todayStr="2026-11-22"
        weekStartDay={1}
        showTodoBadge={true}
        daysMap={{
          '2026-11-10': { date: '2026-11-10', hasDiary: true, diaryDocId: 'd-10', hasUnfinishedTodo: true },
        }}
        notebooks={[{ id: 'nb-a', name: '日记本', icon: '', closed: false }]}
        activeNotebookId="nb-a"
        habits={habits}
        checkins={{
          'h-water': { '2026-11-22': { done: true, checkedAt: 1, updatedAt: 1 } },
        }}
        tasks={tasks}
        onChangeMonth={vi.fn()}
        onSelectNotebook={vi.fn()}
        onOpenOrCreateDiary={onOpenOrCreateDiary}
        onJumpToday={vi.fn()}
        onToggleHabitDate={onToggleHabitDate}
        onToggleTaskComplete={onToggleTaskComplete}
        onOpenHabitDetail={vi.fn()}
        onOpenDoc={vi.fn()}
        onManagePlan={vi.fn()}
      />,
    );

    // Concrete content shown directly inside today's calendar cell
    expect(screen.getByText('多喝水')).toBeInTheDocument();
    expect(screen.getByText('完成晨间复盘')).toBeInTheDocument();
    expect(screen.getByText('待办 1 项')).toBeInTheDocument();
    // Day 22 uses badge class on number, not solid filled cell background
    expect(screen.getByText('22')).toHaveClass('sph-full-cal-day-badge-today');

    // Direct diary chip jumps straight to diary WITHOUT opening detail modal
    fireEvent.click(screen.getByRole('button', { name: '打开 2026-11-10 日记' }));
    expect(onOpenOrCreateDiary).toHaveBeenCalledWith('2026-11-10');
    expect(screen.queryByRole('dialog', { name: '2026-11-10 当日详情' })).toBeNull();

    // Write diary chip on unwritten day jumps straight to create diary
    fireEvent.click(screen.getByRole('button', { name: '写 2026-11-22 日记' }));
    expect(onOpenOrCreateDiary).toHaveBeenCalledWith('2026-11-22');
    expect(screen.queryByRole('dialog', { name: '2026-11-22 当日详情' })).toBeNull();

    // Clicking the day cell opens Day Detail Modal with full activity + Escape dismissal
    fireEvent.click(screen.getByRole('button', { name: /^2026-11-22/ }));
    expect(screen.getByRole('dialog', { name: '2026-11-22 当日详情' })).toBeInTheDocument();
    expect(screen.getByText('整理周报')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '2026-11-22 当日详情' })).toBeNull();
  });

  it('Regression: filtered clear-completed scopes to active category and resets confirmation on filter change', () => {
    const onClearCompleted = vi.fn();
    render(
      <TaskCard
        tasks={[
          {
            id: 't-work-done',
            title: '已完成工作项',
            priority: 'medium',
            categoryId: 'cat-work',
            completed: true,
            completedAt: 100,
            createdAt: 50,
            updatedAt: 100,
            sortOrder: 0,
          },
          {
            id: 't-life-done',
            title: '已完成生活项',
            priority: 'low',
            categoryId: 'cat-life',
            completed: true,
            completedAt: 100,
            createdAt: 50,
            updatedAt: 100,
            sortOrder: 1,
          },
        ]}
        categories={DEFAULT_TASK_CATEGORIES}
        onCreateTask={vi.fn()}
        onToggleComplete={vi.fn()}
        onUpdateTask={vi.fn()}
        onDeleteTask={vi.fn()}
        onClearCompleted={onClearCompleted}
        onSaveCategories={vi.fn()}
        onPickDoc={vi.fn()}
        onOpenDoc={vi.fn()}
      />,
    );

    // Filter to 工作, arm confirmation, switch to 生活 -> confirmation must reset
    fireEvent.click(screen.getByRole('button', { name: '工作' }));
    fireEvent.click(screen.getByRole('button', { name: /已完成 \(1\)/ }));
    fireEvent.click(screen.getByRole('button', { name: '清空已完成' }));
    expect(screen.getByRole('button', { name: '确认清空' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '生活' }));
    expect(screen.queryByRole('button', { name: '确认清空' })).toBeNull();

    // Confirming while filtered to 生活 passes 'cat-life'
    fireEvent.click(screen.getByRole('button', { name: '清空已完成' }));
    fireEvent.click(screen.getByRole('button', { name: '确认清空' }));
    expect(onClearCompleted).toHaveBeenCalledWith('cat-life');
  });

  it('Regression: FullCalendarBoard respects disableEscape and ignores nested button keyDown events', () => {
    const onOpenOrCreateDiary = vi.fn();
    render(
      <FullCalendarBoard
        year={2026}
        month={11}
        todayStr="2026-11-22"
        weekStartDay={1}
        showTodoBadge={false}
        disableEscape={true}
        daysMap={{
          '2026-11-10': { date: '2026-11-10', hasDiary: true, diaryDocId: 'd-10', hasUnfinishedTodo: false },
        }}
        notebooks={[{ id: 'nb-a', name: '日记本', icon: '', closed: false }]}
        activeNotebookId="nb-a"
        habits={[]}
        checkins={{}}
        tasks={[]}
        onChangeMonth={vi.fn()}
        onSelectNotebook={vi.fn()}
        onOpenOrCreateDiary={onOpenOrCreateDiary}
        onJumpToday={vi.fn()}
        onToggleHabitDate={vi.fn()}
        onToggleTaskComplete={vi.fn()}
        onOpenHabitDetail={vi.fn()}
        onOpenDoc={vi.fn()}
        onManagePlan={vi.fn()}
      />,
    );

    // Pressing Enter on nested diary button must NOT open Day Detail Modal
    const diaryBtn = screen.getByRole('button', { name: '打开 2026-11-10 日记' });
    fireEvent.keyDown(diaryBtn, { key: 'Enter' });
    expect(screen.queryByRole('dialog', { name: '2026-11-10 当日详情' })).toBeNull();

    // When disableEscape is true, Escape must keep Day Detail Modal open
    fireEvent.click(screen.getByRole('button', { name: /^2026-11-22/ }));
    expect(screen.getByRole('dialog', { name: '2026-11-22 当日详情' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: '2026-11-22 当日详情' })).toBeInTheDocument();
  });

  it('Regression: EmojiPickerButton handles malformed non-string group metadata and bare "/" safely', () => {
    expect(isImageIconValue('/')).toBe(false);
    expect(isImageIconValue('/emojis/custom.png')).toBe(true);

    const win = window as unknown as { siyuan?: { emojis?: unknown } };
    const prev = win.siyuan;
    win.siyuan = {
      emojis: [
        {
          id: 'common',
          title: 123,
          title_zh_cn: null,
          items: [{ unicode: '1f600', description: 'grin' }],
        },
        {
          id: 999,
          title: { bad: true },
          items: [{ unicode: '1f4a7', description_zh_cn: '水滴' }],
        },
      ],
    };
    try {
      const { categories, fromSiYuan } = loadSiYuanEmojiCategories();
      expect(fromSiYuan).toBe(true);
      const keys = categories.map((c) => c.key);
      expect(new Set(keys).size).toBe(keys.length);
    } finally {
      win.siyuan = prev;
    }
  });
});
