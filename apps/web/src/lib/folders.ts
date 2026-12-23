import type { Investigation } from './api';

const FOLDERS_KEY = 'osint.board.folders.v1';
const FOLDER_PREFIX = 'folder:';
const FAV_TAG = 'fav';

export function getBoardFolder(inv: Investigation): string | null {
  const tag = inv.tags.find((t) => t.startsWith(FOLDER_PREFIX));
  return tag ? tag.slice(FOLDER_PREFIX.length) : null;
}

export function isBoardFavorite(inv: Investigation): boolean {
  return inv.tags.includes(FAV_TAG);
}

export function withBoardFolder(tags: string[], folderName: string | null): string[] {
  const cleaned = tags.filter((t) => !t.startsWith(FOLDER_PREFIX));
  return folderName ? [...cleaned, `${FOLDER_PREFIX}${folderName}`] : cleaned;
}

export function toggleFavoriteTag(tags: string[]): string[] {
  return tags.includes(FAV_TAG) ? tags.filter((t) => t !== FAV_TAG) : [...tags, FAV_TAG];
}

export function loadStoredFolders(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(FOLDERS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
  } catch {
    return [];
  }
}

export function saveStoredFolders(folders: string[]) {
  if (typeof window === 'undefined') return;
  const unique = Array.from(new Set(folders.map((f) => f.trim()).filter(Boolean)));
  localStorage.setItem(FOLDERS_KEY, JSON.stringify(unique));
  window.dispatchEvent(new Event('osint:folders-changed'));
}

export function getAllFolders(investigations: Investigation[]): string[] {
  const stored = loadStoredFolders();
  const fromBoards = investigations.map(getBoardFolder).filter((f): f is string => Boolean(f));
  return Array.from(new Set([...stored, ...fromBoards]));
}
