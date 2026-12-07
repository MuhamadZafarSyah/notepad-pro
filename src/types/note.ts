export interface Group {
  id: string;
  name: string;
  sortOrder: number;
  createdAt: string;
}

export type NoteFormat = "npro" | "wpnote" | "txt" | "md";

export interface Note {
  id: string;
  title: string;
  groupId: string | null;
  pinned: boolean;
  filePath: string | null;
  format: NoteFormat | string;
  contentJson: string;
  plainPreview: string;
  updatedAt: string;
  createdAt: string;
  readOnly?: boolean;
  shareExpiresAt?: number | null;
}

export type ThemeMode = "system" | "light" | "dark";

export interface SessionState {
  openTabIds: string[];
  activeTabId: string | null;
  sidebarOpen: boolean;
  theme: ThemeMode;
  wordWrap: boolean;
  statusBarVisible: boolean;
  autoSaveOnSwitch: boolean;
  zoomLevel: number;
  fontFamily: string;
  fontWeight: number;
  fontStyle: string;
  fontSize: number;
  dirtyNoteIds?: string[];
}

export interface WorkspaceState {
  groups: Group[];
  notes: Note[];
  session: SessionState;
}

export interface SavedMediaResult {
  id: string;
  path: string;
  width: number;
  height: number;
}

export interface ExternalFileContent {
  title: string;
  filePath: string;
  format: string;
  contentJson: string;
  plainPreview: string;
}

export interface FontStyleInfo {
  name: string;
  weight: number;
  style: "normal" | "italic" | string;
}

export interface SystemFontFamily {
  family: string;
  styles: FontStyleInfo[];
}

export type MediaMode = "reference" | "managed";

export interface EditorStats {
  line: number;
  col: number;
  charCount: number;
  mediaCount: number;
}
