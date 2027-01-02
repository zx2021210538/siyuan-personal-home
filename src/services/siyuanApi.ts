import { fetchSyncPost } from 'siyuan';
import { normalizeEpochMs } from '../domain/galleryLogic';

export interface SiYuanDirEntry {
  name: string;
  isDir: boolean;
  updated: number;
}

export interface SiYuanNotebook {
  id: string;
  name: string;
  icon: string;
  closed: boolean;
}

export interface SiYuanNotebookConf {
  dailyNoteSavePath: string;
  dailyNoteTemplatePath: string;
}

export interface SearchDocHit {
  id: string;
  box: string;
  hpath: string;
  content: string;
}

export interface SiYuanClient {
  sql<T = Record<string, unknown>>(stmt: string): Promise<T[]>;
  lsNotebooks(): Promise<SiYuanNotebook[]>;
  getNotebookConf(notebookId: string): Promise<SiYuanNotebookConf>;
  createDailyNote(notebookId: string): Promise<{ id: string }>;
  renderSprig(template: string): Promise<string>;
  createDocWithMd(notebookId: string, path: string, markdown: string): Promise<string>;
  renderTemplate(id: string, path: string): Promise<{ content: string }>;
  prependBlock(parentId: string, dom: string): Promise<void>;
  setBlockAttrs(id: string, attrs: Record<string, string>): Promise<void>;
  getLocalStorage(): Promise<Record<string, unknown>>;
  setLocalStorageVal(key: string, val: unknown): Promise<void>;
  getEditorFontFamily?(): Promise<string>;
  searchDocs(keyword: string): Promise<SearchDocHit[]>;
  readDir?(path: string): Promise<SiYuanDirEntry[] | null>;
  mkdir?(path: string): Promise<boolean>;
  putFile?(path: string, file: Blob, fileName?: string): Promise<{ ok: boolean; msg?: string }>;
  removeFile?(path: string): Promise<boolean>;
  renameFile?(path: string, newPath: string): Promise<boolean>;
  appendMarkdownBlock?(parentId: string, markdown: string): Promise<boolean>;
}

interface SiYuanFontConf {
  editor?: { fontFamily?: string };
  appearance?: {
    globalFontFamilies?: Array<{ family?: string }>;
  };
}

function extractConfiguredFontFamily(conf?: SiYuanFontConf): string {
  const candidates: string[] = [];
  const editorFont = conf?.editor?.fontFamily?.trim();
  if (editorFont) candidates.push(editorFont);
  const globalFonts = conf?.appearance?.globalFontFamilies;
  if (Array.isArray(globalFonts)) {
    for (const item of globalFonts) {
      const fam = item?.family?.trim();
      if (fam && !candidates.includes(fam)) {
        candidates.push(fam);
      }
    }
  }
  return candidates.join(', ');
}

export function getRuntimeEditorFontFamily(): string {
  try {
    const win = window as unknown as {
      siyuan?: { config?: SiYuanFontConf };
    };
    return extractConfiguredFontFamily(win?.siyuan?.config);
  } catch {
    // ignore non-browser env
  }
  return '';
}

export function escapeSqlString(val: string): string {
  return val.replace(/'/g, "''");
}

export function escapeSqlLike(val: string): string {
  return escapeSqlString(val.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_'));
}

async function postApi<T>(url: string, data?: Record<string, unknown>): Promise<T> {
  const res = await fetchSyncPost(url, data ?? {});
  if (res.code !== 0) {
    throw new Error(res.msg || `SiYuan API error (${res.code}) at ${url}`);
  }
  return res.data as T;
}

export function createSiYuanClient(): SiYuanClient {
  return {
    async sql<T = Record<string, unknown>>(stmt: string): Promise<T[]> {
      const data = await postApi<T[] | null>('/api/query/sql', { stmt });
      return Array.isArray(data) ? data : [];
    },

    async lsNotebooks(): Promise<SiYuanNotebook[]> {
      const data = await postApi<{ notebooks?: SiYuanNotebook[] }>('/api/notebook/lsNotebooks');
      return Array.isArray(data?.notebooks) ? data.notebooks : [];
    },

    async getNotebookConf(notebookId: string): Promise<SiYuanNotebookConf> {
      const data = await postApi<{ conf?: Partial<SiYuanNotebookConf> }>(
        '/api/notebook/getNotebookConf',
        { notebook: notebookId },
      );
      return {
        dailyNoteSavePath:
          data?.conf?.dailyNoteSavePath || '/daily note/{{now | date "2006/01"}}/{{now | date "2006-01-02"}}',
        dailyNoteTemplatePath: data?.conf?.dailyNoteTemplatePath || '',
      };
    },

    async createDailyNote(notebookId: string): Promise<{ id: string }> {
      return postApi<{ id: string }>('/api/filetree/createDailyNote', {
        notebook: notebookId,
      });
    },

    async renderSprig(template: string): Promise<string> {
      return postApi<string>('/api/template/renderSprig', { template });
    },

    async createDocWithMd(notebookId: string, path: string, markdown: string): Promise<string> {
      return postApi<string>('/api/filetree/createDocWithMd', {
        notebook: notebookId,
        path,
        markdown,
      });
    },

    async renderTemplate(id: string, path: string): Promise<{ content: string }> {
      return postApi<{ content: string }>('/api/template/render', { id, path });
    },

    async prependBlock(parentId: string, dom: string): Promise<void> {
      await postApi('/api/block/prependBlock', {
        dataType: 'dom',
        data: dom,
        parentID: parentId,
      });
    },

    async setBlockAttrs(id: string, attrs: Record<string, string>): Promise<void> {
      await postApi('/api/attr/setBlockAttrs', { id, attrs });
    },

    async getLocalStorage(): Promise<Record<string, unknown>> {
      const data = await postApi<Record<string, unknown> | null>('/api/storage/getLocalStorage');
      return data ?? {};
    },

    async setLocalStorageVal(key: string, val: unknown): Promise<void> {
      await postApi('/api/storage/setLocalStorageVal', { key, val });
    },

    async getEditorFontFamily(): Promise<string> {
      const runtime = getRuntimeEditorFontFamily();
      if (runtime) return runtime;
      try {
        const data = await postApi<{ conf?: SiYuanFontConf }>('/api/system/getConf');
        return extractConfiguredFontFamily(data?.conf);
      } catch {
        return '';
      }
    },

    async searchDocs(keyword: string): Promise<SearchDocHit[]> {
      const safe = escapeSqlLike(keyword.trim());
      const where = safe
        ? `type = 'd' AND (content LIKE '%${safe}%' ESCAPE '\\' OR hpath LIKE '%${safe}%' ESCAPE '\\')`
        : `type = 'd'`;
      return this.sql<SearchDocHit>(
        `SELECT id, box, hpath, content FROM blocks WHERE ${where} ORDER BY updated DESC LIMIT 30`,
      );
    },

    async readDir(path: string): Promise<SiYuanDirEntry[] | null> {
      try {
        const res = await fetchSyncPost('/api/file/readDir', { path });
        if (!res || res.code !== 0 || !Array.isArray(res.data)) return null;
        return (res.data as Array<Record<string, unknown>>)
          .filter((it) => it && it.name && !String(it.name).startsWith('.'))
          .map((it) => ({
            name: String(it.name),
            isDir: Boolean(it.isDir),
            updated: normalizeEpochMs(Number(it.updated) || 0),
          }));
      } catch {
        return null;
      }
    },

    async mkdir(path: string): Promise<boolean> {
      const fd = new FormData();
      fd.append('path', path);
      fd.append('isDir', 'true');
      try {
        const res = await fetch('/api/file/putFile', { method: 'POST', body: fd });
        const json = (await res.json().catch(() => null)) as { code?: number } | null;
        return Boolean(json && json.code === 0);
      } catch {
        return false;
      }
    },

    async putFile(path: string, file: Blob, fileName?: string): Promise<{ ok: boolean; msg?: string }> {
      const fd = new FormData();
      fd.append('path', path);
      fd.append('isDir', 'false');
      const fallbackName = file instanceof File && file.name ? file.name : 'image';
      fd.append('file', file, fileName || fallbackName);
      try {
        const res = await fetch('/api/file/putFile', { method: 'POST', body: fd });
        const json = (await res.json().catch(() => null)) as { code?: number; msg?: string } | null;
        if (json && json.code === 0) return { ok: true };
        return { ok: false, msg: json?.msg || '上传失败' };
      } catch (err) {
        return { ok: false, msg: err instanceof Error ? err.message : '上传失败' };
      }
    },

    async removeFile(path: string): Promise<boolean> {
      try {
        const res = await fetchSyncPost('/api/file/removeFile', { path });
        return Boolean(res && res.code === 0);
      } catch {
        return false;
      }
    },

    async renameFile(path: string, newPath: string): Promise<boolean> {
      try {
        const res = await fetchSyncPost('/api/file/renameFile', { path, newPath });
        return Boolean(res && res.code === 0);
      } catch {
        return false;
      }
    },

    async appendMarkdownBlock(parentId: string, markdown: string): Promise<boolean> {
      try {
        const res = await fetchSyncPost('/api/block/appendBlock', {
          dataType: 'markdown',
          data: markdown,
          parentID: parentId,
        });
        return Boolean(res && res.code === 0);
      } catch {
        return false;
      }
    },
  };
}
