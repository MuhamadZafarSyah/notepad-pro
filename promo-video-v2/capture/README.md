# Capturing the real app

The app on screen in this film is the real Notepad Pro 2.0 frontend, not a drawing.

1. Copy `capture.html` to the repo root and `boot.ts` to `<repo>/capture/` (plus a monospace font as `capture/JetBrainsMono.ttf`, standing in for Consolas).
2. `npm install`, then `npx vite --port 1420` in the repo.
3. `node capture.mjs <film>/cap2 main`, then `... secret` and `... aot` (needs playwright-core; `lib.mjs` points at the Lemo-Opuscar copy).

`boot.ts` mocks Tauri IPC with demo notes; `lib.mjs` stubs the AI proxy with a streamed answer so the panel's real diff view appears without calling Gemini.
