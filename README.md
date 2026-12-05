# Notepad Pro

**The notepad you know. With everything it was missing.**

Notepad Pro is a desktop notepad for Windows that keeps the speed and simplicity of the classic Notepad, and adds what plain text can't do: images, video and audio inside your notes, a `/` command menu, syntax highlighting for code files, a sidebar with groups, and read-only share links.

Built with **Tauri v2 (Rust)** and **React + TypeScript**, so the installer stays small and the app starts fast.

[**Download the latest release**](https://github.com/MuhamadZafarSyah/notepad-pro/releases/latest) · Windows 10 / 11 (x64)

---

## Features

### Rich media, not just plain text
- Paste a screenshot straight from the clipboard with `Ctrl+V`.
- Drag and drop images, video and audio into a note, or use **Insert** / right-click.
- Resize media, align it left / center / right, play video and audio inline, and open images in a lightbox.

### Type `/` for blocks
- Headings, checklists, tables, quotes, code blocks, image / video / audio.
- Select text for a floating toolbar: bold, italic, underline, links, text color and highlight.

### Notepad shortcuts you already know
- `Ctrl+N` / `Ctrl+T` new tab, `Ctrl+W` close, `Ctrl+Tab` and `Ctrl+1…9` to switch tabs.
- `Ctrl+F` find, `Ctrl+H` replace, `F5` insert time/date, `Ctrl` `+` / `-` / `0` zoom.
- Status bar with `Ln / Col`, character and media count, and zoom level.
- Each tab keeps its own undo history.

### Developer-ready
- Open source files (`.ts`, `.tsx`, `.py`, `.rs`, `.go`, `.json`, `.sql`, `Dockerfile`, `.env`, …) with syntax highlighting for 45+ languages.
- Code files stay plain text on disk when you save them.

### Sidebar: groups, pins and search
- Toggle the sidebar with `Ctrl+\`, or hover the left edge to peek at it while it is closed.
- Create, rename and reorder groups, and drag notes between them.
- Pin important notes to the top and filter everything with instant search.

### Share notes as a link
- **Share → Copy link** creates an `npro://share/…` link. When someone pastes it (`Ctrl+V`) into their Notepad Pro, the note opens **read-only**, and they can make an editable copy.
- Short text-only notes are encoded in the link itself and never touch a server.
- Notes with media, or very long notes, are encrypted on your device with **AES-256-GCM**, uploaded to a share relay, and expire automatically after 1 hour, 24 hours, 7 days or 30 days. The decryption key stays in the link and is never sent to the server.
- You can also **Export HTML** (a standalone page with images embedded) or **Export PDF** (`Ctrl+P`).

### Local-first
- Notes are stored on your computer: a local SQLite database plus `.npro` files, which open with a double-click in File Explorer.
- `.txt` and `.md` files open and save as plain text. A `.txt` note that gets media is upgraded to `.npro`.
- Light, dark or system theme, and any installed system font.
- Updates install from inside the app (**Settings**).

---

## File formats

| Format | What it holds |
|---|---|
| `.npro` | Notepad Pro note: rich text and media blocks, stored as JSON. Older `.wpnote` files still open. |
| `.txt`, `.md` | Plain text. |
| Code files | Plain text, shown with syntax highlighting. |

Images pasted from the clipboard are saved to the app's local `media` folder. Images, video and audio you insert from disk are linked by path, not copied, so moving the original file breaks the link.

---

## Tech stack

| Layer | Technology |
|---|---|
| Desktop shell and backend | Tauri v2 (Rust), SQLite (`rusqlite`), clipboard via `arboard` |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4 |
| Editor | TipTap (ProseMirror), lowlight for syntax highlighting |
| State | Zustand |
| Share relay | Cloudflare Worker + R2 (`share-worker/`) |
| Releases | GitHub Actions + `tauri-action`, signed updater artifacts |

---

## Development

### Requirements
- Node.js 20+
- Rust (stable) and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/) for Windows (WebView2, MSVC build tools)

### Run locally

```bash
npm install
npm run tauri dev
```

### Build an installer

```bash
npm run tauri build
```

### Project structure

```text
src/                  React frontend
  components/         title bar, menu bar, sidebar, modals, editor
  components/editor/  TipTap editor, media blocks, slash menu, code blocks
  lib/                Tauri API bridge, share links, cloud share, HTML export, updater
  stores/             Zustand app store
  share/              read-only web viewer (share.html)
src-tauri/            Rust backend: SQLite, file I/O, clipboard, media, fonts
share-worker/         Cloudflare Worker for encrypted share uploads
.github/workflows/    release build and share-viewer deployment
```

### Encrypted cloud sharing (optional)

Text-only share links work without any setup. To share notes with media, deploy the relay in `share-worker/`:

1. Create a Cloudflare R2 bucket and set its name in `share-worker/wrangler.toml`.
2. Deploy the worker with `npx wrangler deploy` from `share-worker/`.
3. Set the worker URL for the app build in `.env`:

   ```env
   VITE_SHARE_API_URL=https://<your-worker>.workers.dev
   ```

The worker only stores encrypted blobs, rejects uploads over 50 MiB, and deletes expired shares on an hourly schedule.

### Releasing

Push a tag that starts with `v` (for example `v1.5.1`). The release workflow builds the Windows installer, signs the updater artifacts and publishes a GitHub release that the in-app updater picks up. It needs the `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` repository secrets.

---

## Author

Made by [Muhamad Zafar Syah](https://github.com/MuhamadZafarSyah).
