# Product Requirements Document (PRD)
## WinPad — Rich Media Desktop Notepad

**Versi Dokumen:** 1.0  
**Tanggal:** 4 Desember 2026  
**Target Platform:** Windows 10 / Windows 11 (Desktop x64)  

---

## 1. Ringkasan Eksekutif
**WinPad** adalah aplikasi catatan desktop untuk Windows yang mempertahankan **tampilan, kesederhanaan, dan kecepatan Windows 11 Notepad**, namun menambahkan kemampuan modern: **embed gambar & video secara inline** serta **grouping files** melalui sidebar yang dapat disembunyikan.

Aplikasi ini dirancang agar terasa akrab seperti Notepad bawaan Windows—bukan aplikasi kompleks dengan UI ramai seperti Word atau Notion—namun cukup mumpuni untuk mencatat dokumentasi visual, menyimpan cuplikan screenshot, dan mengelompokkan catatan kerja secara rapi.

---

## 2. Tujuan & Prinsip Desain
### 2.1 Tujuan Utama
1. Memberikan pengalaman membuka, mengetik, dan menyimpan catatan secepat Windows Notepad.
2. Mendukung penyisipan gambar dan video langsung di dalam alur teks (inline media blocks).
3. Menyediakan sistem pengelompokan file (*grouping*) tanpa merusak estetika minimalis Notepad.
4. Menghemat penyimpanan dengan pendekatan **Hybrid Media Handling** (referensi path langsung untuk file lokal, auto-save untuk gambar clipboard).

### 2.2 Prinsip UI/UX ("Notepad-First")
- **Tampilan Identik Windows 11 Notepad:**
  - Title bar dengan dukungan **Multi-Tab** (`+` tab baru, tombol close, indikator *unsaved* berupa titik `●`, *drag-to-reorder*).
  - **Menu Bar klasik & ringkas:** `File`, `Edit`, `Insert`, `View`, serta ikon `Settings` (⚙️) di sudut kanan atas.
  - **Tanpa Floating Toolbar yang Ramai:** Area ketik tetap polos dan bersih. Aksi media dilakukan lewat `Ctrl+V`, *drag-and-drop*, menu `Insert`, atau *context menu* (klik kanan).
  - **Status Bar di bagian bawah:** Menampilkan posisi kursor (`Ln X, Col Y`), jumlah karakter/media, tingkat zoom (`100%`), dan status penyimpanan.
  - **Theme Native Windows:** Mengikuti tema Light/Dark sistem (Fluent Design palette, font *Segoe UI Variable* untuk UI & *Consolas/Cascadia Mono* atau font pilihan untuk teks).
- **Sidebar Grouping yang Opsional (Toggleable):**
  - Tersembunyi secara default atau dibuka dengan ikon kecil di kiri atas / shortcut `Ctrl + B`, sehingga saat ditutup tampilan aplikasi benar-benar 100% mirip Windows Notepad.

---

## 3. Arsitektur Teknis (Rekomendasi)

### 3.1 Tech Stack
| Layer | Teknologi Rekomendasi | Alasan Pemilihan |
| :--- | :--- | :--- |
| **Desktop Shell & Backend** | **Tauri v2 (Rust)** | Ukuran installer kecil (~5–15 MB), konsumsi RAM jauh lebih ringan dari Electron, *cold start* cepat, akses penuh ke OS Windows (filesystem, clipboard binary, WebView2). |
| **Frontend Framework** | **React + TypeScript + Vite** | Ekosistem library rich-text editor terbaik dan paling stabil tersedia di React. |
| **Editor Engine** | **TipTap (ProseMirror)** | Mendukung custom node untuk `Image` dan `Video` inline, *drag-and-drop*, *paste handler*, dan serialisasi konten ke JSON dengan bersih. |
| **Styling & UI** | **Tailwind CSS (Fluent Design Tokens)** | Memudahkan replikasi pixel-accurate UI Windows 11 Notepad (warna, border, tab bar, menu dropdown, dark mode). |
| **Database Lokal** | **SQLite (`tauri-plugin-sql`)** | Menyimpan metadata file, struktur *grouping*, urutan tab aktif, dan indeks pencarian dengan cepat. |
| **State Management** | **Zustand** | Ringan untuk mengelola state tab aktif, sidebar open/close, dan sinkronisasi status editor. |

### 3.2 Diagram Arsitektur Data & Media

```text
+-------------------------------------------------------------------+
|                        Frontend (WebView2)                        |
|  [Tab Bar] [Menu Bar] [Sidebar Groups (Ctrl+B)] [TipTap Editor]   |
+---------------------------------+---------------------------------+
                                  | Tauri IPC / Commands
+---------------------------------v---------------------------------+
|                        Backend (Rust / Tauri)                     |
|  - File I/O (.wpnote, .txt, .md)                                  |
|  - Clipboard Binary Reader (Ctrl+V image -> PNG)                  |
|  - Asset Protocol (asset://localhost/<encoded-path>)              |
|  - SQLite Manager (Groups, Recent, Session Tabs, Media Index)     |
+-------------------+-----------------------------+-----------------+
                    |                             |
        +-----------v-----------+     +-----------v-----------+
        |  Local User Files     |     |  App Local Data       |
        |  (C:\Users\...\*.mp4) |     |  (%LOCALAPPDATA%)     |
        |  [Reference Only]     |     |  - app.db (SQLite)    |
        +-----------------------+     |  - media/*.png        |
                                      |  - drafts/*.wpnote    |
                                      +-----------------------+
```

### 3.3 Strategi Penyimpanan Dokumen & Kompatibilitas `.txt`
1. **Format Dokumen Native (`.wpnote`):**
   - Berbasis JSON (struktur dokumen TipTap + metadata versi). Menyimpan paragraf teks dan blok media (`image` / `video`) secara terstruktur.
   - Dokumen baru yang belum di-*Save As* ke folder user tetap tersimpan otomatis di cache internal (`%LOCALAPPDATA%\WinPad\drafts\`), sehingga saat aplikasi ditutup dan dibuka kembali, semua tab dan isinya langsung pulih (seperti fitur *Session Restore* di Notepad Windows 11).
2. **Kompatibilitas File `.txt` / `.md`:**
   - User dapat membuka file `.txt` dari Windows Explorer (*Open* / *Open With*).
   - Jika user hanya mengedit teks dan menekan `Ctrl+S`, file disimpan kembali sebagai `.txt` biasa.
   - Jika user menyisipkan gambar/video ke file `.txt`, aplikasi memberi pilihan cepat: *"File .txt tidak mendukung media. Simpan sebagai format WinPad (.wpnote)?"*.

### 3.4 Strategi Embed Media (Hybrid Architecture)
Aplikasi membedakan dua sumber media agar efisien namun tetap aman dari kehilangan data:

| Sumber Media | Mode | Perilaku Sistem |
| :--- | :--- | :--- |
| **File Lokal dari Komputer**<br>*(Menu Insert / File Picker / Drag & Drop dari Explorer)* | `reference` | **Tidak disalin.** Aplikasi hanya menyimpan `sourcePath` asli (mis. `D:\Bahan\demo.mp4`). File di-render langsung lewat Tauri `convertFileSrc()` (protokol `asset://`). |
| **Clipboard Paste (`Ctrl + V`)**<br>*(Screenshot `Win+Shift+S`, Copy Image dari Browser/App lain)* | `managed` | **Auto-save ke folder media internal.** Backend membaca binary gambar dari clipboard, menyimpannya ke `%LOCALAPPDATA%\WinPad\media\{uuid}.png`, lalu menyisipkan path tersebut ke editor. |

**Penanganan Edge Cases Media:**
- **Broken Link (File Lokal Dipindah/Dihapus):** Jika `sourcePath` tidak ditemukan saat catatan dibuka, blok media menampilkan kartu placeholder bertuliskan *"File tidak ditemukan: `<path>`"* beserta tombol **Relink File** dan **Hapus**.
- **Media Garbage Collection:** Gambar `managed` yang dihapus dari catatan (dan sudah tidak dirujuk oleh dokumen/draft mana pun) ditandai untuk dibersihkan secara berkala agar folder `media/` tidak membengkak.
- **Keamanan Asset Scope:** Protokol `asset://` dikonfigurasi secara aman melalui whitelist/registrasi path yang valid pada backend Rust saat file dipilih atau dimuat.

---

## 4. Spesifikasi Fitur Fungsional

### 4.1 MVP (Phase 1 — Rilis Awal)

#### A. Window, Tab, & Navigasi (Notepad Parity)
- **FR-01 Multi-Tab Interface:** Membuat tab baru (`Ctrl+N`), menutup tab (`Ctrl+W`), berpindah tab (`Ctrl+Tab`), mendeteksi perubahan belum tersimpan (`●`).
- **FR-02 Auto-Save Session:** Menutup aplikasi tanpa dialog konfirmasi paksa untuk tab draft; seluruh tab terbuka dipulihkan otomatis saat app dibuka lagi.
- **FR-03 Menu Bar & Shortcuts:** Mendukung shortcut standar Notepad (`Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S`, `Ctrl+Z/Y`, `Ctrl+F` Find & Replace, `Ctrl+ +`/`-` Zoom, `F5` Insert Timestamp).
- **FR-04 Status Bar:** Menampilkan `Ln`, `Col`, jumlah kata/blok media, status *Word Wrap*, dan persentase Zoom.

#### B. Editor & Embed Media
- **FR-05 Text Editing:** Pengetikan teks polos yang responsif, mendukung *Word Wrap*, tab indentasi, dan pencarian teks (`Ctrl+F`).
- **FR-06 Insert / Upload File Lokal:**
  - Lewat menu `Insert -> Image / Video`, atau tombol `+` tipis saat klik kanan, atau *Drag & Drop* langsung dari Windows Explorer ke area editor.
  - Format Gambar didukung: `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`.
  - Format Video didukung: `.mp4`, `.webm` (playback native WebView2 HTML5 `<video>`).
- **FR-07 Clipboard Paste Gambar (`Ctrl+V`):** Otomatis mendeteksi data gambar di clipboard, menyimpan ke folder `media/`, dan menampilkannya langsung di posisi kursor.
- **FR-08 Kontrol Blok Media Inline:**
  - **Gambar:** Bisa di-resize (tarik handle di sisi/sudut), klik 2x untuk preview ukuran penuh (*lightbox*), tombol hapus blok & tombol "Buka di Explorer".
  - **Video:** Pemutar video inline dengan kontrol standar (`play/pause`, `seek bar`, `volume`, `fullscreen`), plus informasi nama file & path saat di-hover.

#### C. Grouping Files (Workspace Sidebar)
- **FR-09 Toggleable Sidebar (`Ctrl+B`):** Panel kiri ringkas untuk melihat daftar catatan yang dikelola.
- **FR-10 Group Management:** Membuat, mengganti nama, dan menghapus Group (misal: *Kerjaan*, *Ide*, *Referensi Video*).
- **FR-11 Assign & Reorder:** Memindahkan catatan ke dalam Group (drag-and-drop atau menu klik kanan), serta fitur **Pin** catatan di bagian atas daftar.
- **FR-12 Quick Filter / Search:** Kotak pencarian kecil di bagian atas sidebar untuk memfilter catatan berdasarkan judul atau nama group.

---

### 4.2 Phase 2 (Pengembangan Lanjutan)
- **FR-13 Export Dokumen:** Export `.wpnote` ke **PDF** atau **Folder Markdown (`.md` + folder `assets/`)** untuk dibagikan ke komputer lain.
- **FR-14 Copy-to-Workspace Option:** Pengaturan opsional bagi user yang ingin agar file drag-and-drop juga ikut di-copy ke folder lokal agar portabel.
- **FR-15 Custom Font & Always-on-Top:** Pilihan jenis/ukuran font editor dan mode jendela selalu di atas (*Always on Top*).
- **FR-16 Catatan Terkunci (Passcode/PIN):** Mengunci group tertentu agar tidak bisa dibuka sembarangan.

---

## 5. Non-Functional Requirements (NFR)
1. **Performa & Kecepatan:**
   - Waktu startup (cold start) < **500 ms** pada SSD modern.
   - Penggunaan RAM saat idle (1–3 tab teks + beberapa gambar) diupayakan < **150 MB**.
   - Video berukuran besar (misal > 500 MB) tidak boleh dimuat ke RAM sekaligus—harus menggunakan *HTTP range / streaming* dari disk melalui asset protocol WebView.
2. **Keamanan & Privasi:**
   - **100% Offline & Local-First:** Tidak ada data catatan atau file user yang dikirim ke server eksternal.
   - Tidak menimpa file asli milik user saat me-render media berstatus `reference`.
3. **Reliabilitas:**
   - Debounced auto-save setiap ~500 ms setelah berhenti mengetik ke database/draft cache agar tidak ada data hilang jika aplikasi force-close.

---

## 6. Struktur Proyek Awal (Blueprint)

```text
winpad/
├── src/                          # Frontend (React + TypeScript)
│   ├── components/
│   │   ├── TitleTabBar.tsx       # Tab bar & window controls ala Windows 11 Notepad
│   │   ├── MenuBar.tsx           # File, Edit, Insert, View, Settings
│   │   ├── SidebarGroups.tsx     # Toggleable panel grouping files
│   │   ├── StatusBar.tsx         # Ln/Col, Zoom, Media count
│   │   └── editor/
│   │       ├── NoteEditor.tsx    # TipTap wrapper + drag/drop/paste handlers
│   │       ├── ImageBlock.tsx    # Custom node: resize, lightbox, broken-link UI
│   │       └── VideoBlock.tsx    # Custom node: HTML5 video player, broken-link UI
│   ├── stores/
│   │   └── useAppStore.ts        # Zustand store (tabs, groups, active note, UI state)
│   └── types/
│       └── note.ts               # Schema .wpnote & media metadata
├── src-tauri/                    # Backend (Rust)
│   ├── src/
│   │   ├── main.rs
│   │   ├── commands/
│   │   │   ├── fs_ops.rs         # Read/Write .wpnote & .txt, file exists check
│   │   │   ├── clipboard.rs      # Read clipboard image & save ke media/
│   │   │   └── media_gc.rs       # Cleanup orphan managed media files
│   │   └── db/
│   │       └── schema.sql        # SQLite tables: groups, notes, session_tabs
│   └── tauri.conf.json           # Asset protocol & window decorations config
└── package.json
```

---

## 7. Roadmap Implementasi (Estimasi Bertahap)
1. **Milestone 1 — Core Shell & Notepad UI:** Setup Tauri v2 + React + Tailwind; implementasi Custom Titlebar dengan Tab Bar, Menu Bar, Status Bar, dan Theme Light/Dark Windows 11.
2. **Milestone 2 — Text Editor & File I/O:** Integrasi TipTap, operasi `New / Open / Save / Save As` (`.txt` & `.wpnote`), Find & Replace, serta Auto-save Session.
3. **Milestone 3 — Hybrid Media Embed:** Implementasi `ImageBlock` & `VideoBlock`, *drag-and-drop* file lokal dengan `asset://` protocol, pembacaan clipboard binary (`Ctrl+V`) di Rust, dan UI *broken link*.
4. **Milestone 4 — Grouping Files & Polish:** Integrasi SQLite untuk sidebar *Grouping Files* (`Ctrl+B`), Pin & Search catatan, Media Garbage Collector, serta build installer `.msi` / `.exe` untuk Windows.
