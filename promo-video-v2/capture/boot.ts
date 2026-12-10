// Capture harness: runs the real Notepad Pro frontend in a browser with mocked Tauri IPC and demo data.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";

const now = new Date().toISOString();
const t = (text: string, marks?: unknown[]) => (marks ? { type: "text", text, marks } : { type: "text", text });
const p = (...c: unknown[]) => ({ type: "paragraph", content: c });
const h = (level: number, text: string) => ({ type: "heading", attrs: { level }, content: [t(text)] });
const doc = (...c: unknown[]) => JSON.stringify({ type: "doc", content: c });
const code = (language: string, text: string) => JSON.stringify({ type: "doc", content: [{ type: "codeBlock", attrs: { language }, content: [t(text)] }] });
const task = (checked: boolean, text: string) => ({ type: "taskItem", attrs: { checked }, content: [p(t(text))] });

export const DRAFT = "Today we ship the new version wich is realy importent and alot more helpfull for everyone who writes long messy notes every day and";
const MERMAID = [
  "# Weekly sync",
  "",
  "Release flow we agreed on:",
  "",
  "```mermaid",
  "flowchart LR",
  "  A[Idea] --> B[Draft]",
  "  B --> C[Review]",
  "  C -->|changes| B",
  "  C --> D[Release]",
  "```",
  "",
  "- Ship v2.0 on Wednesday",
  "- Record the demo",
].join("\n");

const W = "g-work", P = "g-personal";
const note = (id: string, title: string, format: string, contentJson: string, groupId: string | null, pinned = false, filePath: string | null = null) =>
  ({ id, title, groupId, pinned, filePath, format, contentJson, plainPreview: title, updatedAt: now, createdAt: now });

const seed = (window as any).__CAPTURE_SEED__ ?? {};
const notes = [
  note("n1", "Launch notes v2", "npro", seed.n1 ?? doc(h(1, "Launch notes v2"), p(t(DRAFT)), p(t("Staging API key: "), t("sk-live-9f2c81a7d4e0b6", [{ type: "secret" }]))), W, true, "C:\\Users\\zafar\\Documents\\Launch notes v2.npro"),
  note("n2", "Weekly sync", "md", code("markdown", MERMAID), W, false, "C:\\Users\\zafar\\Documents\\Weekly sync.md"),
  note("n3", "API notes", "npro", doc(h(2, "Notes API v2"), p(t("GET /v2/notes  ·  50 per page")), p(t("Header: Authorization: Bearer <token>")), { type: "taskList", content: [task(true, "Check pagination"), task(false, "Test expired tokens")] }), W, true),
  note("n4", "Sync agenda", "npro", doc(h(2, "Sync agenda"), p(t("Demo, blockers, release date"))), W),
  note("n5", "Client meeting", "npro", doc(h(2, "Client meeting"), p(t("Wants export to PDF"))), W),
  note("n6", "Grocery list", "npro", doc(h(2, "Grocery list"), p(t("Coffee, oat milk, eggs"))), P),
  note("n7", "queries", "sql", code("sql", "SELECT id, title FROM notes\nWHERE pinned = 1\nORDER BY updated_at DESC;"), P, false, "C:\\Users\\zafar\\Documents\\queries.sql"),
  note("n8", "Book ideas", "npro", doc(h(2, "Book ideas"), p(t("A notepad that thinks"))), P),
];
const ws = {
  groups: [{ id: W, name: "Work", sortOrder: 0, createdAt: now }, { id: P, name: "Personal", sortOrder: 1, createdAt: now }],
  notes,
  session: {
    openTabIds: seed.tabs ?? ["n1", "n2", "n3"], activeTabId: seed.active ?? "n1", sidebarOpen: seed.sidebar ?? true, theme: "dark",
    wordWrap: true, statusBarVisible: true, autoSaveOnSwitch: false, zoomLevel: seed.zoom ?? 100, fontFamily: "Consolas",
    fontWeight: 400, fontStyle: "normal", fontSize: 14, dirtyNoteIds: [],
  },
};

localStorage.setItem("npro.ai.noticeSeen", "1");
localStorage.setItem("npro.ai.token", "v1.demo");
mockWindows("main");
mockIPC((cmd, args) => {
  (window as any).__IPC_LOG__ = [...((window as any).__IPC_LOG__ ?? []), cmd];
  switch (cmd) {
    case "get_workspace_state": return ws;
    case "list_system_fonts": return [];
    case "get_startup_files": return [];
    case "check_files_exist": return Object.fromEntries(((args as any)?.paths ?? []).map((p: string) => [p, true]));
    case "read_clipboard_text": return null;
    case "save_clipboard_image": return null;
    case "run_media_cleanup": return 0;
    case "delete_note": return 0;
    case "allow_asset_path": return true;
    case "plugin:window|is_maximized": return false;
    case "plugin:window|is_always_on_top": return (window as any).__AOT__ ?? false;
    case "plugin:window|set_always_on_top": (window as any).__AOT__ = (args as any)?.value; return null;
    default: return null;
  }
});
await import("../src/main.tsx");
