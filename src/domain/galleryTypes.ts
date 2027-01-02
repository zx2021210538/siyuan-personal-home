export const GALLERY_ROOT = '/data/public/sph-gallery';
export const GALLERY_URL_ROOT = '/public/sph-gallery';
export const GALLERY_DEFAULT_ALBUM = '默认相册';
export const GALLERY_TRASH_DIR = '_trash';
export const GALLERY_SIZE_LEVELS = [160, 220, 280, 360, 460] as const;

export type GalleryViewMode = 'masonry' | 'grid' | 'list';
export type GallerySortKey = 'new' | 'old' | 'name' | 'nameDesc' | 'shotNew' | 'shotOld';

export type GalleryNavScope =
  | { type: 'all' }
  | { type: 'fav' }
  | { type: 'recent' }
  | { type: 'albums' }
  | { type: 'album'; album: string }
  | { type: 'trash' }
  | { type: 'notes' }
  | { type: 'notebook'; notebookId: string };

export interface GalleryFilterState {
  source: 'all' | 'album' | 'note';
  from: string; // YYYY-MM-DD or ''
  to: string; // YYYY-MM-DD or ''
  format: '' | 'image' | 'video' | 'jpg' | 'png' | 'webp' | 'gif' | 'avif' | 'svg';
  dim: '' | 'big' | 'mid' | 'small';
  favOnly: boolean;
  tag: 'any' | 'tagged' | 'untagged';
  notebookId: string; // 'all' or notebook id (note assets scope)
}

export const DEFAULT_GALLERY_FILTER: GalleryFilterState = {
  source: 'all',
  from: '',
  to: '',
  format: '',
  dim: '',
  favOnly: false,
  tag: 'any',
  notebookId: 'all',
};

export interface GalleryExifGps {
  lat: number;
  lng: number;
  alt?: number | null;
}

export interface GalleryExifInfo {
  camera?: string;
  lens?: string;
  taken?: number; // epoch ms
  shutter?: string;
  aperture?: string;
  iso?: number;
  focal?: string;
  gps?: GalleryExifGps;
}

export interface GalleryTrashRecord {
  id: string;
  file: string;
  name: string;
  album: string;
  at: number; // epoch ms
}

export interface GalleryAiConfig {
  endpoint: string;
  key: string;
  model: string;
  auto: boolean;
}

export const DEFAULT_GALLERY_AI: GalleryAiConfig = {
  endpoint: 'https://api.openai.com/v1',
  key: '',
  model: 'gpt-4o-mini',
  auto: false,
};

export interface GalleryUiPrefs {
  view: GalleryViewMode;
  size: number;
  sort: GallerySortKey;
}

export const DEFAULT_GALLERY_UI: GalleryUiPrefs = {
  view: 'masonry',
  size: 240,
  sort: 'new',
};

export interface GalleryMetaStore {
  version: 1;
  favorites: Record<string, boolean>;
  tags: Record<string, string[]>;
  sizes: Record<string, [number, number]>;
  covers: Record<string, string>;
  descriptions: Record<string, string>;
  ocr: Record<string, string>;
  exif: Record<string, GalleryExifInfo>;
  fileSizes: Record<string, number>;
  hashes: Record<string, string>;
  trash: GalleryTrashRecord[];
  ai: GalleryAiConfig;
  ui: GalleryUiPrefs;
}

export interface GalleryNoteDocRef {
  docId: string;
  docTitle: string;
  box: string;
  notebookName: string;
  hpath: string;
  updatedAtMs: number;
}

export interface GalleryMediaItem {
  key: string;
  source: 'album' | 'trash' | 'note';
  name: string;
  album: string; // curated album name, original album for trash, or notebook name for note asset
  url: string;
  diskPath: string;
  updated: number; // epoch ms
  isVideo: boolean;
  trashId?: string;
  trashFile?: string;
  noteRefs?: GalleryNoteDocRef[];
  cacheVersion?: number;
}

export interface GalleryAlbumSummary {
  name: string;
  files: GalleryMediaItem[];
}

export interface GalleryDuplicateGroup {
  hash: string;
  items: GalleryMediaItem[];
}

export interface GalleryQueryOptions {
  scope: GalleryNavScope;
  activeTag: string;
  search: string;
  filter: GalleryFilterState;
  sort: GallerySortKey;
  view: GalleryViewMode;
}

export interface GalleryTimelineGroup {
  key: string; // YYYY-MM
  label: string; // YYYY年M月
  items: Array<{ item: GalleryMediaItem; index: number }>;
}

export interface GalleryRenamePlanEntry {
  item: GalleryMediaItem;
  newName: string;
}

export interface GalleryAiVisionResult {
  tags?: string[];
  description?: string;
  ocr?: string;
}
