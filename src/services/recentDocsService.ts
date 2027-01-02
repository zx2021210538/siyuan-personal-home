import {
  cleanSnippetMarkdown,
  extractDocIcon,
  extractTitleImageUrl,
  parseSiYuanTimestamp,
  parseTags,
} from '../domain/docPreview';
import { normalizeNoteAssetUrl } from '../domain/galleryLogic';
import type { DocPreviewItem, RecentReadRecord } from '../domain/types';
import { escapeSqlLike, escapeSqlString, type SiYuanClient, type SiYuanNotebook } from './siyuanApi';

const IMAGE_ASSET_REGEX = /\.(png|jpe?g|webp|gif|avif|svg)$/i;

interface DocRow {
  id: string;
  box: string;
  path?: string;
  hpath: string;
  content: string;
  tag: string;
  ial: string;
  updated: string;
}

export interface RecentDocsQuery {
  notebookId?: string | 'all';
  hideDailyNotes: boolean;
  hiddenNotebookIds?: string[];
  hiddenIds?: string[];
  keyword?: string;
  limit: number;
  offset: number;
}

function collectEffectiveHiddenIds(query: RecentDocsQuery): string[] {
  const combined = [
    ...(query.hiddenNotebookIds ?? []),
    ...(query.hiddenIds ?? []),
  ]
    .map((id) => (typeof id === 'string' ? id.trim() : ''))
    .filter((id) => id.length > 0);
  const unique = Array.from(new Set(combined));
  if (query.notebookId && query.notebookId !== 'all') {
    return unique.filter((id) => id !== query.notebookId);
  }
  return unique;
}

function isDocExcludedByHiddenIds(
  row: { id: string; box: string; path?: string },
  hiddenIds: string[],
): boolean {
  for (const hid of hiddenIds) {
    if (row.box === hid || row.id === hid) return true;
    if (row.path && (row.path.includes(`/${hid}/`) || row.path.endsWith(`/${hid}.sy`))) {
      return true;
    }
  }
  return false;
}

export async function resolveHiddenIdLabels(
  api: SiYuanClient,
  notebooks: SiYuanNotebook[],
  ids: string[],
): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const nbMap = new Map(notebooks.map((nb) => [nb.id, nb.name]));
  const docIdsToLookup: string[] = [];

  for (const raw of ids) {
    const id = raw.trim();
    if (!id) continue;
    const nbName = nbMap.get(id);
    if (nbName) {
      result[id] = nbName;
    } else {
      docIdsToLookup.push(id);
    }
  }

  if (docIdsToLookup.length > 0) {
    try {
      const inClause = docIdsToLookup.map((id) => `'${escapeSqlString(id)}'`).join(',');
      const rows = await api.sql<{ id: string; content: string; hpath: string }>(
        `SELECT id, content, hpath FROM blocks WHERE id IN (${inClause}) AND type = 'd' LIMIT ${docIdsToLookup.length}`,
      );
      for (const row of rows) {
        result[row.id] = row.content || row.hpath || row.id;
      }
    } catch {
      // fallback to raw IDs
    }
  }

  return result;
}

export class RecentReadTracker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    private readonly onRecord: (docId: string) => void | Promise<void>,
    private readonly dwellMs = 1500,
  ) {}

  onSwitchDoc(docId: string | null | undefined): void {
    if (this.disposed) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const cleanId = docId?.trim();
    if (!cleanId) return;

    this.timer = setTimeout(() => {
      this.timer = null;
      if (!this.disposed) {
        void this.onRecord(cleanId);
      }
    }, this.dwellMs);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}

async function enrichDocPreviews(
  api: SiYuanClient,
  notebooks: SiYuanNotebook[],
  rows: DocRow[],
  readAtMap?: Map<string, number>,
): Promise<DocPreviewItem[]> {
  if (rows.length === 0) return [];

  const notebookMap = new Map(notebooks.map((nb) => [nb.id, nb.name]));
  const docIds = rows.map((r) => r.id);
  const inClause = docIds.map((id) => `'${escapeSqlString(id)}'`).join(',');

  const [snippetRows, assetRows] = await Promise.all([
    api.sql<{ root_id: string; content: string; markdown: string }>(
      `SELECT root_id, content, markdown FROM (SELECT root_id, content, markdown, ROW_NUMBER() OVER (PARTITION BY root_id ORDER BY sort ASC) AS rn FROM blocks WHERE root_id IN (${inClause}) AND type IN ('p','h','c','m','t') AND content != '') WHERE rn <= 6 LIMIT ${docIds.length * 6}`,
    ),
    api.sql<{ root_id: string; path: string }>(
      `SELECT root_id, path FROM (SELECT root_id, path, ROW_NUMBER() OVER (PARTITION BY root_id ORDER BY id ASC) AS rn FROM assets WHERE root_id IN (${inClause}) AND (LOWER(path) LIKE '%.png' OR LOWER(path) LIKE '%.jpg' OR LOWER(path) LIKE '%.jpeg' OR LOWER(path) LIKE '%.webp' OR LOWER(path) LIKE '%.gif' OR LOWER(path) LIKE '%.avif' OR LOWER(path) LIKE '%.svg')) WHERE rn = 1 LIMIT ${docIds.length}`,
    ),
  ]);

  const snippetsByDoc = new Map<string, string[]>();
  for (const row of snippetRows) {
    const arr = snippetsByDoc.get(row.root_id) ?? [];
    if (arr.length < 6) {
      arr.push(row.markdown || row.content || '');
      snippetsByDoc.set(row.root_id, arr);
    }
  }

  const assetImgByDoc = new Map<string, string>();
  for (const row of assetRows) {
    if (!assetImgByDoc.has(row.root_id) && IMAGE_ASSET_REGEX.test(row.path)) {
      assetImgByDoc.set(row.root_id, row.path);
    }
  }

  return rows.map((row) => {
    const titleImg = extractTitleImageUrl(row.ial);
    const rawThumb = titleImg || assetImgByDoc.get(row.id) || null;
    const normalizedThumb =
      rawThumb && !/^https?:\/\//i.test(rawThumb) && !/^data:/i.test(rawThumb)
        ? normalizeNoteAssetUrl(rawThumb)
        : rawThumb;
    return {
      id: row.id,
      box: row.box,
      notebookName: notebookMap.get(row.box) ?? '',
      hpath: row.hpath,
      title: row.content || '未命名文档',
      icon: extractDocIcon(row.ial),
      snippet: cleanSnippetMarkdown(snippetsByDoc.get(row.id) ?? [], 360),
      thumbnailUrl: normalizedThumb,
      tags: parseTags(row.tag, 3),
      updatedAtMs: parseSiYuanTimestamp(row.updated),
      readAtMs: readAtMap?.get(row.id),
    };
  });
}

export async function fetchRecentModifiedDocs(
  api: SiYuanClient,
  notebooks: SiYuanNotebook[],
  query: RecentDocsQuery,
): Promise<{ items: DocPreviewItem[]; hasMore: boolean }> {
  const predicates: string[] = [`type = 'd'`];
  if (query.notebookId && query.notebookId !== 'all') {
    predicates.push(`box = '${escapeSqlString(query.notebookId)}'`);
  }
  const effectiveHiddenIds = collectEffectiveHiddenIds(query);
  if (effectiveHiddenIds.length > 0) {
    const excludedIn = effectiveHiddenIds.map((id) => `'${escapeSqlString(id)}'`).join(',');
    predicates.push(`box NOT IN (${excludedIn})`);
    predicates.push(`id NOT IN (${excludedIn})`);
    for (const hid of effectiveHiddenIds) {
      const safeLike = escapeSqlLike(hid);
      predicates.push(`path NOT LIKE '%/${safeLike}/%' ESCAPE '\\'`);
    }
  }
  if (query.hideDailyNotes) {
    predicates.push(
      `id NOT IN (SELECT root_id FROM attributes WHERE type = 'b' AND name LIKE 'custom-dailynote-%')`,
    );
  }
  const kw = query.keyword?.trim();
  if (kw) {
    const safeKw = escapeSqlLike(kw);
    predicates.push(
      `(content LIKE '%${safeKw}%' ESCAPE '\\' OR hpath LIKE '%${safeKw}%' ESCAPE '\\' OR tag LIKE '%${safeKw}%' ESCAPE '\\')`,
    );
  }

  const fetchLimit = query.limit + 1;
  const rows = await api.sql<DocRow>(
    `SELECT id, box, path, hpath, content, tag, ial, updated FROM blocks WHERE ${predicates.join(' AND ')} ORDER BY updated DESC LIMIT ${fetchLimit} OFFSET ${Math.max(0, query.offset)}`,
  );

  const hasMore = rows.length > query.limit;
  const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
  const items = await enrichDocPreviews(api, notebooks, pageRows);
  return { items, hasMore };
}

export async function fetchRecentReadDocs(
  api: SiYuanClient,
  notebooks: SiYuanNotebook[],
  records: RecentReadRecord[],
  query: RecentDocsQuery,
  onDeadIds?: (deadIds: Set<string>) => void,
): Promise<{ items: DocPreviewItem[]; hasMore: boolean }> {
  if (records.length === 0) {
    return { items: [], hasMore: false };
  }

  const allIds = records.map((r) => r.docId);
  const inClause = allIds.map((id) => `'${escapeSqlString(id)}'`).join(',');
  const [docRows, dailyAttrs] = await Promise.all([
    api.sql<DocRow>(
      `SELECT id, box, path, hpath, content, tag, ial, updated FROM blocks WHERE id IN (${inClause}) AND type = 'd' LIMIT ${allIds.length}`,
    ),
    query.hideDailyNotes
      ? api.sql<{ root_id: string }>(
          `SELECT DISTINCT root_id FROM attributes WHERE type = 'b' AND root_id IN (${inClause}) AND name LIKE 'custom-dailynote-%' LIMIT ${allIds.length}`,
        )
      : Promise.resolve([]),
  ]);

  const rowMap = new Map(docRows.map((r) => [r.id, r]));
  const hasClosedNotebook = notebooks.some((nb) => nb.closed);
  if (!hasClosedNotebook && onDeadIds) {
    const deadIds = new Set<string>();
    for (const rec of records) {
      if (!rowMap.has(rec.docId)) {
        deadIds.add(rec.docId);
      }
    }
    if (deadIds.size > 0) {
      onDeadIds(deadIds);
    }
  }

  const dailySet = new Set(dailyAttrs.map((a) => a.root_id));
  const effectiveHiddenIds = collectEffectiveHiddenIds(query);
  const kw = query.keyword?.trim().toLowerCase() ?? '';
  const readAtMap = new Map(records.map((r) => [r.docId, r.lastReadAt]));

  const filteredRows: DocRow[] = [];
  for (const rec of records) {
    const row = rowMap.get(rec.docId);
    if (!row) continue;
    if (query.notebookId && query.notebookId !== 'all' && row.box !== query.notebookId) continue;
    if (effectiveHiddenIds.length > 0 && isDocExcludedByHiddenIds(row, effectiveHiddenIds)) continue;
    if (query.hideDailyNotes && dailySet.has(row.id)) continue;
    if (
      kw &&
      !row.content.toLowerCase().includes(kw) &&
      !row.hpath.toLowerCase().includes(kw) &&
      !(row.tag ?? '').toLowerCase().includes(kw)
    ) {
      continue;
    }
    filteredRows.push(row);
  }

  const start = Math.max(0, query.offset);
  const pageRows = filteredRows.slice(start, start + query.limit);
  const hasMore = start + query.limit < filteredRows.length;
  const items = await enrichDocPreviews(api, notebooks, pageRows, readAtMap);
  return { items, hasMore };
}
