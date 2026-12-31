import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';

export interface EmojiPickerButtonProps {
  value: string;
  onChange: (emoji: string) => void;
  ariaLabel?: string;
}

interface RawSiYuanEmojiItem {
  unicode?: string;
  description?: string;
  description_zh_cn?: string;
  description_ja_jp?: string;
  keywords?: string;
}

interface RawSiYuanEmojiGroup {
  id?: string;
  title?: string;
  title_zh_cn?: string;
  title_ja_jp?: string;
  items?: RawSiYuanEmojiItem[];
}

export interface EmojiEntry {
  value: string;
  kind: 'unicode' | 'image';
  label: string;
  searchText: string;
}

interface EmojiCategory {
  key: string;
  label: string;
  fullTitle: string;
  items: EmojiEntry[];
}

const SHORT_GROUP_LABELS: Record<string, string> = {
  custom: '自定义',
  people: '表情',
  nature: '自然',
  food: '饮食',
  activity: '活动',
  travel: '旅行',
  objects: '物体',
  symbols: '符号',
  flags: '旗帜',
};

const FALLBACK_GROUPS: Array<{ key: string; label: string; emojis: Array<[string, string]> }> = [
  {
    key: 'common',
    label: '常用',
    emojis: [
      ['✨', '闪光 常用 sparkle'],
      ['🔥', '火焰 连续 fire streak'],
      ['🎯', '目标 target goal'],
      ['⭐', '星星 star'],
      ['💡', '灵感 想法 idea'],
      ['✅', '完成 打卡 check done'],
      ['🌱', '成长 萌芽 sprout growth'],
      ['🚀', '起飞 冲刺 rocket'],
      ['📌', '图钉 重点 pin'],
      ['🏆', '奖杯 成就 trophy'],
      ['💎', '钻石 珍贵 diamond'],
      ['🌈', '彩虹 rainbow'],
      ['☀️', '太阳 早晨 sun morning'],
      ['🌙', '月亮 夜晚 moon night'],
      ['⚡', '闪电 能量 energy'],
      ['💧', '水滴 喝水 water droplet'],
    ],
  },
  {
    key: 'study',
    label: '学习',
    emojis: [
      ['📖', '阅读 书本 book read'],
      ['📚', '读书 书架 books study'],
      ['✍️', '写作 笔记 write note'],
      ['📝', '备忘 记录 memo note'],
      ['🧠', '思考 大脑 brain think'],
      ['🎓', '毕业 学习 graduate'],
      ['💻', '编程 电脑 code laptop'],
      ['🗣️', '口语 表达 speak'],
      ['🎧', '耳机 听书 podcast audio'],
      ['🔬', '科研 实验 science'],
      ['📐', '数学 三角尺 math'],
      ['🗂️', '整理 归档 archive'],
      ['🗞️', '新闻 资讯 news'],
      ['🎹', '练琴 音乐 piano'],
      ['🎨', '绘画 创作 art'],
      ['📊', '复盘 图表 chart'],
    ],
  },
  {
    key: 'sport',
    label: '运动',
    emojis: [
      ['🏃', '跑步 run'],
      ['🏋️‍♂️', '力量 举重 gym workout'],
      ['🧘', '瑜伽 冥想 yoga meditate'],
      ['🚴', '骑行 bike cycle'],
      ['🏊', '游泳 swim'],
      ['🚶', '散步 walk'],
      ['🤸', '拉伸 体操 stretch'],
      ['🏀', '篮球 basketball'],
      ['⚽', '足球 football'],
      ['🏸', '羽毛球 badminton'],
      ['💧', '喝水 water'],
      ['🥗', '健康 饮食 salad'],
      ['🍎', '水果 苹果 apple'],
      ['💊', '维生素 吃药 pill'],
      ['🩺', '体检 健康 health'],
      ['⏱️', '计时 专注 timer'],
    ],
  },
  {
    key: 'life',
    label: '生活',
    emojis: [
      ['🌅', '早起 日出 sunrise'],
      ['😴', '早睡 睡眠 sleep'],
      ['🛏️', '整理 床铺 bed'],
      ['🧹', '打扫 清洁 clean'],
      ['🧺', '洗衣 家务 laundry'],
      ['🍳', '做饭 早餐 cook'],
      ['☕', '咖啡 coffee'],
      ['🍵', '喝茶 tea'],
      ['🪴', '绿植 浇水 plant'],
      ['🐕', '遛狗 宠物 dog'],
      ['💰', '攒钱 记账 money'],
      ['🧾', '账单 支出 receipt'],
      ['🧴', '护肤 涂抹 skincare'],
      ['🪥', '刷牙 toothbrush'],
      ['📵', '断舍离 少刷手机 phone'],
      ['🏠', '家庭 home'],
    ],
  },
  {
    key: 'mind',
    label: '心流',
    emojis: [
      ['🙏', '感恩 祈祷 gratitude'],
      ['🕊️', '平静 和平 peace'],
      ['🌿', '放松 自然 herb'],
      ['🎵', '音乐 听歌 music'],
      ['📷', '摄影 拍照 camera'],
      ['💌', '书信 日记 letter'],
      ['❤️', '喜欢 关心 heart love'],
      ['😊', '开心 微笑 smile happy'],
      ['🫂', '陪伴 拥抱 hug'],
      ['🧩', '益智 拼图 puzzle'],
      ['♟️', '棋类 策略 chess'],
      ['✈️', '旅行 travel'],
      ['⛺', '露营 camp'],
      ['🌊', '大海 浪花 ocean'],
      ['🌸', '樱花 美好 blossom'],
      ['🕯️', '晚间 仪式 candle'],
    ],
  },
];

const COMMON_FAVORITES_CATEGORY: EmojiCategory = {
  key: 'common',
  label: '常用',
  fullTitle: '打卡常用推荐',
  items: FALLBACK_GROUPS[0].emojis.map(([value, keywords]) => ({
    value,
    kind: 'unicode' as const,
    label: keywords.split(' ')[0] || value,
    searchText: `${value} ${keywords}`.toLowerCase(),
  })),
};

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|svg|webp|bmp|ico)(\?.*)?$/i;
const HEX_CODEPOINT_RE = /^[0-9a-fA-F]+(?:-[0-9a-fA-F]+)*$/;

export function isImageIconValue(icon: string | undefined): boolean {
  if (!icon) return false;
  const trimmed = icon.trim();
  if (!trimmed) return false;
  return (
    trimmed.startsWith('/emojis/') ||
    (trimmed.startsWith('/') && trimmed.length > 1) ||
    /^https?:\/\//i.test(trimmed) ||
    IMAGE_EXT_RE.test(trimmed)
  );
}

export function siyuanUnicodeToEmoji(
  rawUnicode: string | undefined,
): { kind: 'unicode' | 'image'; value: string } | null {
  if (!rawUnicode || typeof rawUnicode !== 'string') return null;
  const raw = rawUnicode.trim();
  if (!raw) return null;

  if (HEX_CODEPOINT_RE.test(raw)) {
    try {
      const codePoints = raw.split('-').map((hex) => parseInt(hex, 16));
      if (codePoints.every((cp) => Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff)) {
        return { kind: 'unicode', value: String.fromCodePoint(...codePoints) };
      }
    } catch {
      return null;
    }
  }

  if (raw.startsWith('/') || /^https?:\/\//i.test(raw)) {
    return { kind: 'image', value: raw };
  }

  if (raw.includes('/') || IMAGE_EXT_RE.test(raw)) {
    return { kind: 'image', value: `/emojis/${raw}` };
  }

  return { kind: 'unicode', value: raw };
}

export function extractFirstGrapheme(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
    const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const iter = segmenter.segment(trimmed)[Symbol.iterator]();
    const first = iter.next();
    return first.done ? '' : first.value.segment;
  }
  return Array.from(trimmed)[0] ?? '';
}

let cachedSourceRef: unknown = null;
let cachedCategories: EmojiCategory[] | null = null;

function buildFallbackCategories(): EmojiCategory[] {
  return FALLBACK_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    fullTitle: g.label,
    items: g.emojis.map(([value, keywords]) => ({
      value,
      kind: 'unicode' as const,
      label: keywords.split(' ')[0] || value,
      searchText: `${value} ${keywords}`.toLowerCase(),
    })),
  }));
}

export function loadSiYuanEmojiCategories(): {
  categories: EmojiCategory[];
  fromSiYuan: boolean;
} {
  let rawGroups: RawSiYuanEmojiGroup[] | undefined;
  try {
    const win = window as unknown as { siyuan?: { emojis?: RawSiYuanEmojiGroup[] } };
    rawGroups = win?.siyuan?.emojis;
  } catch {
    rawGroups = undefined;
  }

  if (!Array.isArray(rawGroups) || rawGroups.length === 0) {
    return { categories: buildFallbackCategories(), fromSiYuan: false };
  }

  if (cachedSourceRef === rawGroups && cachedCategories) {
    return { categories: cachedCategories, fromSiYuan: true };
  }

  const parsed: EmojiCategory[] = [COMMON_FAVORITES_CATEGORY];
  for (let i = 0; i < rawGroups.length; i++) {
    const group = rawGroups[i];
    if (!group || !Array.isArray(group.items) || group.items.length === 0) continue;

    const items: EmojiEntry[] = [];
    for (const item of group.items) {
      const converted = siyuanUnicodeToEmoji(item?.unicode);
      if (!converted) continue;
      const descZh = typeof item?.description_zh_cn === 'string' ? item.description_zh_cn : '';
      const descEn = typeof item?.description === 'string' ? item.description : '';
      const descJa = typeof item?.description_ja_jp === 'string' ? item.description_ja_jp : '';
      const keywords = typeof item?.keywords === 'string' ? item.keywords : '';
      const label = descZh || descEn || converted.value;
      const searchText = `${converted.value} ${descZh} ${descEn} ${descJa} ${keywords}`.toLowerCase();
      items.push({
        value: converted.value,
        kind: converted.kind,
        label,
        searchText,
      });
    }

    if (items.length === 0) continue;
    const rawId = typeof group.id === 'string' ? group.id.trim() : '';
    const rawKey = rawId || `group-${i}`;
    const key = rawKey === 'common' ? `sy-common-${i}` : rawKey;
    const rawTitleZh = typeof group.title_zh_cn === 'string' ? group.title_zh_cn.trim() : '';
    const rawTitleEn = typeof group.title === 'string' ? group.title.trim() : '';
    const fullTitle = rawTitleZh || rawTitleEn || rawKey;
    const label = SHORT_GROUP_LABELS[rawId] || fullTitle;
    parsed.push({
      key,
      label,
      fullTitle,
      items,
    });
  }

  if (parsed.length <= 1) {
    return { categories: buildFallbackCategories(), fromSiYuan: false };
  }

  cachedSourceRef = rawGroups;
  cachedCategories = parsed;
  return { categories: parsed, fromSiYuan: true };
}

export interface HabitIconProps {
  icon?: string;
  className?: string;
  imgClassName?: string;
}

export const HabitIcon: React.FC<HabitIconProps> = ({
  icon,
  className,
  imgClassName = 'w-4 h-4 object-contain inline-block shrink-0',
}) => {
  const [failed, setFailed] = useState(false);
  const safeIcon = icon || '✨';

  useEffect(() => {
    setFailed(false);
  }, [safeIcon]);

  if (isImageIconValue(safeIcon) && !failed) {
    return (
      <img
        src={safeIcon}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
        className={imgClassName}
      />
    );
  }

  return (
    <span className={className} aria-hidden="true">
      {failed ? '✨' : safeIcon}
    </span>
  );
};

const MAX_SEARCH_RESULTS = 160;

export const EmojiPickerButton: React.FC<EmojiPickerButtonProps> = ({
  value,
  onChange,
  ariaLabel = '习惯图标',
}) => {
  const [open, setOpen] = useState(false);
  const [activeCatKey, setActiveCatKey] = useState<string>('common');
  const [searchQuery, setSearchQuery] = useState('');
  const [customDraft, setCustomDraft] = useState('');
  const [failedImgValues, setFailedImgValues] = useState<Set<string>>(() => new Set());
  const containerRef = useRef<HTMLDivElement | null>(null);

  const { categories, fromSiYuan } = useMemo(
    () => (open ? loadSiYuanEmojiCategories() : { categories: [COMMON_FAVORITES_CATEGORY], fromSiYuan: false }),
    [open],
  );

  const totalCatalogCount = useMemo(() => {
    const seen = new Set<string>();
    for (const cat of categories) {
      for (const item of cat.items) seen.add(item.value);
    }
    return seen.size;
  }, [categories]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  const activeCategory =
    categories.find((cat) => cat.key === activeCatKey) ?? categories[0];

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const displayedItems = useMemo(() => {
    if (!normalizedQuery) {
      return { items: activeCategory.items, totalMatches: activeCategory.items.length, truncated: false };
    }
    const seen = new Set<string>();
    const matches: EmojiEntry[] = [];
    for (const cat of categories) {
      for (const item of cat.items) {
        if (seen.has(item.value)) continue;
        if (item.searchText.includes(normalizedQuery)) {
          seen.add(item.value);
          matches.push(item);
        }
      }
    }
    return {
      items: matches.slice(0, MAX_SEARCH_RESULTS),
      totalMatches: matches.length,
      truncated: matches.length > MAX_SEARCH_RESULTS,
    };
  }, [activeCategory, categories, normalizedQuery]);

  const handleSelectEmoji = (emoji: string) => {
    onChange(emoji);
    setOpen(false);
  };

  const handleApplyCustom = () => {
    const glyph = extractFirstGrapheme(customDraft);
    if (!glyph) return;
    onChange(glyph);
    setCustomDraft('');
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="点击选择图标"
        onClick={() => setOpen((v) => !v)}
        className="sph-btn w-11 h-11 !p-0 text-[20px] leading-none shrink-0"
      >
        <HabitIcon icon={value || '✨'} imgClassName="w-6 h-6 object-contain" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="选择习惯图标"
          className="sph-popover absolute left-0 top-full mt-2 z-[20] w-[356px] max-w-[calc(100vw-3rem)] p-3.5 flex flex-col gap-2.5"
        >
          {/* Real-time search across full SiYuan emoji catalog */}
          <div className="relative">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--sph-subtle)' }}
            />
            <input
              type="text"
              aria-label="搜索思源 Emoji"
              placeholder={
                fromSiYuan
                  ? `搜索全部 ${totalCatalogCount} 个思源 Emoji（中英文）`
                  : '搜索 Emoji（中英文关键词）'
              }
              value={searchQuery}
              autoFocus
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  if (displayedItems.items.length > 0) {
                    handleSelectEmoji(displayedItems.items[0].value);
                  }
                }
              }}
              className="sph-input w-full py-1.5 pl-8 pr-7 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="清空 Emoji 搜索"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded"
                style={{ color: 'var(--sph-subtle)' }}
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Category Grid (hidden while searching) */}
          {!normalizedQuery && (
            <div className="sph-segmented !grid grid-cols-5 gap-1 p-1 w-full">
              {categories.map((cat) => {
                const active = cat.key === activeCategory.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    data-active={active}
                    title={cat.fullTitle}
                    onClick={() => setActiveCatKey(cat.key)}
                    className="sph-segmented-item px-1 py-1 text-[11px] font-medium whitespace-nowrap truncate"
                    style={active ? { color: 'var(--sph-accent)' } : undefined}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Match count hint when searching */}
          {normalizedQuery && (
            <div className="flex items-center justify-between px-0.5 text-[11px]" style={{ color: 'var(--sph-subtle)' }}>
              <span>
                {displayedItems.totalMatches === 0
                  ? '没有找到匹配的 Emoji'
                  : `找到 ${displayedItems.totalMatches} 个匹配${displayedItems.truncated ? `（显示前 ${MAX_SEARCH_RESULTS} 个）` : ''}`}
              </span>
              {displayedItems.items.length > 0 && <span>回车快速选用首个</span>}
            </div>
          )}

          {/* Scrollable 8-column emoji grid in recessed well */}
          <div className="sph-well p-2 h-[232px] overflow-y-auto">
            {displayedItems.items.length === 0 ? (
              <div
                className="h-full flex items-center justify-center text-xs text-center px-4"
                style={{ color: 'var(--sph-muted)' }}
              >
                换个中英文关键词试试，或在下方直接粘贴任意图标。
              </div>
            ) : (
              <div className="grid grid-cols-8 gap-1">
                {displayedItems.items.map((item, idx) => (
                  <button
                    key={`${item.value}-${idx}`}
                    type="button"
                    title={item.label}
                    aria-label={`选择图标 ${item.value}`}
                    aria-pressed={value === item.value}
                    onClick={() => handleSelectEmoji(item.value)}
                    className="sph-emoji-tile"
                  >
                    {item.kind === 'image' && !failedImgValues.has(item.value) ? (
                      <img
                        src={item.value}
                        alt={item.label}
                        loading="lazy"
                        onError={() =>
                          setFailedImgValues((prev) => new Set(prev).add(item.value))
                        }
                        className="w-5 h-5 object-contain"
                      />
                    ) : item.kind === 'image' ? (
                      <span aria-hidden="true">✨</span>
                    ) : (
                      item.value
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Fallback custom paste input */}
          <div
            className="flex items-center gap-2 pt-2"
            style={{ borderTop: '1px solid var(--sph-hairline)' }}
          >
            <input
              type="text"
              aria-label="自定义习惯图标"
              placeholder="或按 Win+. / 粘贴任意图标"
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  e.stopPropagation();
                  handleApplyCustom();
                }
              }}
              className="sph-input flex-1 min-w-0 py-1.5 px-2.5 text-xs"
            />
            <button
              type="button"
              className="sph-btn px-2.5 py-1.5 text-xs shrink-0"
              disabled={!extractFirstGrapheme(customDraft)}
              onClick={handleApplyCustom}
            >
              应用
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
