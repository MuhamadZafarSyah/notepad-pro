import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { CODE_FILE_EXTENSIONS, detectLanguageFromFileName } from "./codeLanguages";
import type {
  ExternalFileContent,
  Group,
  Note,
  SavedMediaResult,
  SessionState,
  SystemFontFamily,
  WorkspaceState,
} from "../types/note";

export const api = {
  getWorkspaceState: () => invoke<WorkspaceState>("get_workspace_state"),
  createGroup: (name: string) => invoke<Group>("create_group", { name }),
  renameGroup: (id: string, name: string) => invoke<void>("rename_group", { id, name }),
  deleteGroup: (id: string) => invoke<void>("delete_group", { id }),
  reorderGroups: (orderedIds: string[]) => invoke<void>("reorder_groups", { orderedIds }),
  upsertNote: (note: Note) => invoke<void>("upsert_note", { note }),
  deleteNote: (id: string) => invoke<number>("delete_note", { id }),
  setNoteGroup: (noteId: string, groupId: string | null) =>
    invoke<void>("set_note_group", { noteId, groupId }),
  setNotePinned: (noteId: string, pinned: boolean) =>
    invoke<void>("set_note_pinned", { noteId, pinned }),
  saveSessionState: (session: SessionState) =>
    invoke<void>("save_session_state", { session }),
  listSystemFonts: () => invoke<SystemFontFamily[]>("list_system_fonts"),
  saveClipboardImage: () => invoke<SavedMediaResult | null>("save_clipboard_image"),
  readClipboardText: () => invoke<string | null>("read_clipboard_text"),
  writeClipboardText: (text: string) => invoke<void>("write_clipboard_text", { text }),
  saveBase64Image: (dataUrl: string) =>
    invoke<SavedMediaResult>("save_base64_image", { dataUrl }),
  checkFilesExist: (paths: string[]) =>
    invoke<Record<string, boolean>>("check_files_exist", { paths }),
  revealInExplorer: (path: string) => invoke<void>("reveal_in_explorer", { path }),
  openExternalUrl: (url: string) => invoke<void>("open_external_url", { url }),
  runMediaCleanup: () => invoke<number>("run_media_cleanup"),
  readImageAsDataUrl: (path: string) =>
    invoke<string>("read_image_as_data_url", { path }),
  readMediaFileBytes: (path: string) =>
    invoke<ArrayBuffer>("read_media_file_bytes", { path }),
  saveSharedMediaBytes: (ext: string, bytes: Uint8Array) =>
    invoke<SavedMediaResult>("save_shared_media_bytes", bytes, {
      headers: { "x-ext": ext },
    }),
  readExternalFile: (path: string) =>
    invoke<ExternalFileContent>("read_external_file", { path }),
  writeExternalFile: (path: string, format: string, content: string) =>
    invoke<void>("write_external_file", { path, format, content }),
  allowAssetPath: (path: string) => invoke<boolean>("allow_asset_path", { path }),
  deleteExternalFile: (path: string) => invoke<void>("delete_external_file", { path }),
  getStartupFiles: () => invoke<string[]>("get_startup_files"),
};

export function toAssetUrl(localPath: string): string {
  return convertFileSrc(localPath);
}

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "svg", "avif"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mov", "m4v", "ogg"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "m4a", "aac", "flac", "opus", "weba", "oga"]);
const NOTE_EXTS = new Set(["txt", "md", "npro", "wpnote", "log", "csv", ...CODE_FILE_EXTENSIONS]);

export function isRichNoteFormat(format: string): boolean {
  const lower = format.trim().toLowerCase();
  return lower === "npro" || lower === "wpnote";
}

export function getExtension(filePath: string): string {
  const idx = filePath.lastIndexOf(".");
  return idx >= 0 ? filePath.slice(idx + 1).toLowerCase() : "";
}

export function isImagePath(filePath: string): boolean {
  return IMAGE_EXTS.has(getExtension(filePath));
}

export function isVideoPath(filePath: string): boolean {
  return VIDEO_EXTS.has(getExtension(filePath));
}

export function isAudioPath(filePath: string): boolean {
  return AUDIO_EXTS.has(getExtension(filePath));
}

export function isNoteFilePath(filePath: string): boolean {
  return NOTE_EXTS.has(getExtension(filePath)) || detectLanguageFromFileName(filePath) !== null;
}

export function fileNameFromPath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  const idx = normalized.lastIndexOf("/");
  return idx >= 0 ? normalized.slice(idx + 1) : normalized;
}

export const EMPTY_DOC_JSON = JSON.stringify({
  type: "doc",
  content: [{ type: "paragraph" }],
});

interface TipTapNodeLike {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  content?: TipTapNodeLike[];
}

export function docJsonToPlainText(contentJson: string): string {
  try {
    const doc = JSON.parse(contentJson) as TipTapNodeLike;
    const lines: string[] = [];

    const extractText = (node: TipTapNodeLike): string => {
      if (node.type === "text") return node.text ?? "";
      if (node.type === "localImage") return "[Image]";
      if (node.type === "localVideo") return "[Video]";
      if (node.type === "localAudio") return "[Audio]";
      if (node.type === "youtubeEmbed") {
        const url = node.attrs?.url;
        return typeof url === "string" && url ? url : "[YouTube]";
      }
      if (node.type === "mediaRow") {
        return (node.content ?? []).map(extractText).join(" ");
      }
      if (node.type === "columnList") {
        return (node.content ?? []).map(extractText).join("\n");
      }
      if (node.type === "column") {
        return (node.content ?? []).map(extractText).join("\n");
      }
      if (!node.content) return "";
      return node.content.map(extractText).join("");
    };

    for (const child of doc.content ?? []) {
      lines.push(extractText(child));
    }
    return lines.join("\n");
  } catch {
    return "";
  }
}

export function docJsonHasMedia(contentJson: string): boolean {
  try {
    const doc = JSON.parse(contentJson) as TipTapNodeLike;
    const walk = (n: TipTapNodeLike): boolean => {
      if (
        n.type === "localImage" ||
        n.type === "localVideo" ||
        n.type === "localAudio" ||
        n.type === "youtubeEmbed"
      ) {
        return true;
      }
      return (n.content ?? []).some(walk);
    };
    return walk(doc);
  } catch {
    return false;
  }
}
