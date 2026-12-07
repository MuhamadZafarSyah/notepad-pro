# Landing Page PRD & Design System — Notepad Pro

**Versi Dokumen:** 1.0  
**Tanggal:** 7 Desember 2026  
**Produk:** Notepad Pro (`v1.5.1`)  
**Target Tech Stack Landing Page:** HTML5 + Tailwind CSS + Vanilla JavaScript (Static, Zero-Framework)  
**Tujuan Dokumen:** Blueprint lengkap Product Requirements Document (PRD) dan Design System yang siap dimasukkan ke **Stitch** untuk pembuatan mockup UI (Desktop & Mobile, Dark & Light Mode), lalu diimplementasikan menjadi landing page statis.

---

## Bagian 1 — Product Requirements Document (PRD)

### 1.1 Ringkasan Produk & Positioning
**Notepad Pro** adalah aplikasi desktop Windows 10/11 (x64) yang mempertahankan kesederhanaan, tampilan familiar, dan kecepatan **Windows 11 Notepad**, namun menambahkan fitur modern yang dibutuhkan sehari-hari: rich media (gambar, video, audio dengan tata letak side-by-side fleksibel), slash command (`/`), syntax highlighting untuk 45+ bahasa pemrograman, sidebar groups, draft persisten saat aplikasi ditutup, serta berbagi catatan terenkripsi (**AES-256-GCM**).

- **Tagline Utama:** *"The notepad you know. With everything it was missing."*
- **Alternatif Sub-headline (ID/EN):**  
  *"Desktop notepad secepat Windows Notepad — kini dengan gambar & video side-by-side, `/` blocks, syntax highlighting 45+ bahasa, dan local-first storage."*
- **Tech Credibility Strip:** `v1.5.1` · `Windows 10 / 11 (x64)` · `Built with Tauri v2 + Rust` · `Local-First (SQLite + .npro)`

### 1.2 Target Pengguna (Audience)
1. **Pengguna Windows harian** yang menyukai kecepatan Windows Notepad, tapi sering frustrasi karena tidak bisa menempelkan screenshot (`Ctrl+V`) atau menyisipkan catatan visual.
2. **Developer & Technical Writer** yang butuh membuka file kode (`.ts`, `.py`, `.rs`, `.json`, `.sql`, `Dockerfile`, `.env`) secara instan tanpa membuka IDE berat, sambil tetap menyimpan file sebagai plain text murni.
3. **Privacy-minded Note Takers** yang menginginkan catatan tersimpan lokal di disk (`.npro`, `.txt`, `.md`, SQLite) tanpa wajib login atau cloud lock-in, namun tetap bisa membagikan catatan read-only lewat link terenkripsi.

### 1.3 Tujuan Landing Page & Metrik Keberhasilan
1. **Memahami nilai produk dalam < 5 detik:** Pengunjung langsung melihat bahwa ini adalah evolusi Windows Notepad — familiar, cepat, namun jauh lebih mampu.
2. **Menampilkan UI nyata secara interaktif:** Hero menghadirkan mockup jendela Notepad Pro yang dapat diklik (berpindah tab, toggle Light/Dark, mencoba slash menu `/`) menggunakan Vanilla JS ringan.
3. **Konversi Download yang jelas:** Mengarahkan pengguna ke installer Windows terbaru (`https://github.com/MuhamadZafarSyah/notepad-pro/releases/latest`) atau eksplorasi source code (`https://github.com/MuhamadZafarSyah/notepad-pro`).

### 1.4 Scope & Arsitektur Teknologi Landing Page
- **Pure HTML5 (`index.html`):** Semantik (`header`, `main`, `section`, `footer`), SEO meta tags & Open Graph lengkap.
- **Tailwind CSS (v4 CLI atau CDN):** Utility-first dengan CSS custom properties (`--np-*`) yang diselaraskan langsung dengan token desain aplikasi asli.
- **Vanilla JavaScript (`main.js`):** Tanpa React/framework berat, ukuran total aset minimal (< 50 KB di luar font/gambar), Lighthouse Performance target ≥ 95.

### 1.5 Struktur Halaman & Kebutuhan Fungsional per Section

#### Section 1: Sticky Top Navigation Bar
- **Konten Kiri:** Logo/Ikon Notepad Pro + teks wordmark `Notepad Pro` + badge versi kecil `v1.5.1`.
- **Konten Tengah (Desktop):** Anchor links ringkas: `Features`, `Shortcuts`, `Formats & Security`, `Download`.
- **Konten Kanan:**
  - Tombol **Theme Toggle** (Sun/Moon icon — langsung mengganti tema landing page & interactive hero window antara Light Mode dan Dark Mode).
  - Link ikon/teks **GitHub** (secondary).
  - Tombol CTA **Download** (primary accent button).
- **Mobile (`< 768px`):** Hamburger toggle yang membuka menu dropdown bersih.

#### Section 2: Hero Section + Interactive App Window Preview
- **Layout:** Centered vertical stack (Headline → Subheadline → Dual CTA → Trust Metadata → Interactive App Window Frame), supaya window preview Notepad Pro mendapat ruang lebar penuh (`max-w-5xl`) dan detail tab/editor terbaca jelas.
- **Copy:**
  - **Badge/Eyebrow:** `Windows 10 / 11 (x64) · Open Source · Tauri v2`
  - **H1:** `The notepad you know. With everything it was missing.`
  - **Subheadline:** `Keep the instant launch and clean chrome of Windows Notepad — add clipboard screenshots, side-by-side media, slash blocks, 45+ code languages, and zero-knowledge sharing.`
  - **Primary CTA:** `Download for Windows` (mengarah ke `releases/latest` + info `Windows 10/11 x64 · Installer .exe / .msi`)
  - **Secondary CTA:** `View on GitHub`
- **Interactive Window Preview (Vanilla JS):**
  - Mereplikasi chrome asli Notepad Pro:
    - **Title Tab Bar:** Toggle Sidebar (`Ctrl+\`), 3 tab interaktif yang bisa diklik:
      1. `launch-notes.npro` (menampilkan rich text + **2 gambar side-by-side** hasil resize 50% + checklist interaktif).
      2. `App.tsx` (menampilkan **syntax highlighting** kode TypeScript/React + status bar `UTF-8 (TSX)`).
      3. `Untitled ●` (menampilkan draft dengan indikator dirty dot `●` + hint *"Type `/` or paste image..."*).
    - **Menu Bar:** `File · Edit · Insert · View` + ikon `Share` & `Settings` (visual autentik, klik `Theme` atau tab mengubah tampilan).
    - **Optional Sidebar Peek (toggleable di preview):** Menampilkan 2 group (`Work`, `Snippets`), search filter mini, dan pinned note icon.
    - **Status Bar Bawah:** Dinamis berubah sesuai tab aktif (contoh: `Ln 14, Col 28 | 412 characters | 2 media | 100% | Word Wrap | UTF-8 (NPRO)`).

#### Section 3: Core Features Bento Grid (6 Kartu)
Grid 12-kolom responsif (`grid-cols-1 md:grid-cols-12`, gap `16px`/`20px`), menonjolkan fitur nyata aplikasi:

1. **Rich Media & Word-Like Side-by-Side Layout** *(Span 7 kolom)*
   - Paste screenshot langsung (`Ctrl+V`) atau drag-and-drop gambar, video, dan audio.
   - Resize ke `≤ 50%` untuk otomatis sejajar kiri-kanan (side-by-side), geser posisi lewat drag-and-drop, tekan `Enter` untuk turun baris, serta klik gambar untuk Lightbox preview.
   - *Visual slot:* Mini diagram/preview dua kartu gambar berdampingan dengan handle resize `48%` + `48%`.
2. **Type `/` for Rich Blocks** *(Span 5 kolom)*
   - Ketik `/` untuk membuka menu blok: Headings (`H1–H6`), Checklist, Tabel, Quote, Code Block, Image, Video, dan Audio.
   - Block teks yang diseleksi memunculkan floating toolbar ringkas (Bold, Italic, Underline, Link, Text Color, Highlight).
   - *Visual slot:* Mini UI popover slash command menu.
3. **Developer-Ready Code Mode (45+ Languages)** *(Span 5 kolom)*
   - Buka `.ts`, `.tsx`, `.py`, `.rs`, `.go`, `.json`, `.sql`, `Dockerfile`, `.env` dengan syntax highlighting berbasis `lowlight`.
   - Saat disimpan (`Ctrl+S`), file kode tetap tersimpan sebagai **plain text murni** di disk tanpa format tambahan.
4. **Sidebar Groups & Persistent Drafts** *(Span 7 kolom)*
   - Toggle sidebar lewat `Ctrl+\` atau arahkan kursor ke tepi kiri untuk *peek*. Buat grup, drag catatan antar grup, pin ke atas, dan cari instan.
   - **Drafts Never Lost:** Menutup aplikasi dengan tab belum disimpan tetap menjaga seluruh isi & urutan tab saat dibuka lagi — persis seperti Windows Notepad.
5. **Local-First & Zero-Knowledge Encrypted Share** *(Span 7 kolom)*
   - Buat link `npro://share/...` untuk dibuka secara read-only oleh penerima.
   - Catatan teks pendek dikodekan langsung di dalam URL (tanpa server). Catatan bermedia dienkripsi di perangkat dengan **AES-256-GCM** (kunci dekripsi hanya ada di fragment link) dengan masa aktif 1 jam, 24 jam, 7 hari, atau 30 hari.
   - Tersedia juga **Export Standalone HTML** dan **Export PDF** (`Ctrl+P`).
6. **Flexible Search & Replace Across Tabs** *(Span 5 kolom)*
   - `Ctrl+F` dan `Ctrl+H` dengan highlight real-time, navigasi match `Enter` / `Shift+Enter`, serta auto-focus kembali ke kotak pencarian saat berpindah tab dan menekan `Ctrl+F`.

#### Section 4: Familiar Shortcuts & File Formats
- **Dua Kolom Ringkas (50% / 50%):**
  - **Kolom Kiri — Shortcuts You Already Know:** Grid pill `<kbd>` interaktif (bisa difilter tab: `Navigation`, `Editing`, `View`):
    - `Ctrl+T` / `Ctrl+N` New tab · `Ctrl+W` Close tab · `Ctrl+Tab` Switch tab · `Ctrl+1…9` Jump tab
    - `Ctrl+F` Find · `Ctrl+H` Replace · `F5` Insert timestamp · `Ctrl+S` Save
    - `Ctrl+\` Toggle sidebar · `/` Block menu · `Ctrl+V` Paste screenshot · `Ctrl +/-/0` Zoom
  - **Kolom Kanan — Clean File Formats:** Tabel ringkas 3 baris:
    - `.npro` (`.wpnote` kompatibel) — Dokumen rich text & media JSON lokal, bisa dibuka langsung via double-click File Explorer.
    - `.txt`, `.md` — Plain text standar (otomatis upgrade ke `.npro` jika disisipi media).
    - `45+ Code Extensions` — Plain text dengan syntax highlighting saat dibuka di editor.

#### Section 5: Why Tauri v2 + Local-First (3 Trust Pillars)
3 kartu horizontal minimal:
1. **Tiny & Instant (Tauri v2 + Rust):** Menggunakan WebView2 bawaan Windows + backend Rust & SQLite — cold start instan, RAM ringan, tanpa bloat Chromium terbundel.
2. **100% Local-First:** Semua catatan ada di komputer Anda (`SQLite` + file `.npro` / folder `media` lokal). Tidak butuh akun untuk menulis.
3. **Signed In-App Updates:** Pembaruan versi aplikasi ditandatangani (signed updater artifacts) dan bisa dipasang langsung dari menu **Settings** di dalam aplikasi.

#### Section 6: Bottom CTA & Minimal Footer
- **CTA Box:** *"Write fast. Keep everything local."* — tombol utama `Download Notepad Pro v1.5.1` + link `Release Notes on GitHub`.
- **Footer:** Nama project `Notepad Pro`, link `GitHub Repository`, `Releases`, `Report Issue`, credit `Made by Muhamad Zafar Syah`.

### 1.6 Interaktivitas JavaScript yang Dibutuhkan (Vanilla JS)
| Interaksi | Behavior |
| :--- | :--- |
| **Theme Switcher** | Toggle class `.dark` pada `<html>`, simpan ke `localStorage` (default mengikuti `prefers-color-scheme` atau Dark Mode sebagai hero showcase). |
| **Hero Tab Switcher** | Klik salah satu tab di mockup window (`launch-notes.npro`, `App.tsx`, `Untitled`) mengganti konten area editor & teks Status Bar (`Ln/Col`, format, media count). |
| **Hero Sidebar Toggle** | Klik ikon sidebar di mockup window membuka/menutup panel sidebar preview secara smooth. |
| **Shortcut Category Filter** | Pill filter (`All`, `Tabs`, `Editor`, `Media`) memfilter chip shortcut di Section 4 tanpa reload. |
| **Smooth Scroll & Mobile Menu** | Toggle drawer mobile nav + smooth anchor scroll. |

---

## Bagian 2 — Design System (Selaras dengan Aplikasi Desktop Notepad Pro)

Design system ini diturunkan langsung dari token CSS asli aplikasi (`src/index.css`) dengan adaptasi ruang & hierarki editorial untuk web landing page.

### 2.1 Prinsip Visual
1. **Windows 11 Fluent Craft:** Permukaan berlapis halus (`chrome` → `canvas` → `surface`), sudut membulat presisi (`6px–12px`), dan garis tepi `1px solid` yang tegas namun lembut — bukan gradient neon berlebihan.
2. **Dual Theme Parity:** Mendukung penuh **Dark Mode** dan **Light Mode** menggunakan satu set CSS variables (`--np-*`).
3. **Typography-First Clarity:** Kontras tinggi, jarak baris nyaman, serta pemakaian font monospace untuk label teknis, shortcut `<kbd>`, status bar, dan snippet kode.

### 2.2 Color Tokens

#### Light Mode (`:root`)
| Token | Hex / Value | Peran di Landing Page |
| :--- | :--- | :--- |
| `--np-chrome` | `#f3f3f3` | Background title bar mockup, status bar, header tabel, chip `<kbd>` |
| `--np-canvas` | `#ffffff` | Background utama halaman & kanvas editor mockup |
| `--np-surface` | `#f9f9f9` | Background card fitur (Bento), container CTA, dropdown menu |
| `--np-border` | `#e5e5e5` | Hairline border (`1px`) untuk semua card, divider, dan frame |
| `--np-hover` | `rgba(0, 0, 0, 0.05)` | Hover state tombol ghost, tab tidak aktif, baris tabel |
| `--np-active` | `rgba(0, 0, 0, 0.08)` | Active/pressed state kontrol |
| `--np-text` | `#1a1a1a` | Teks utama & heading |
| `--np-muted` | `#5f5f5f` | Subheadline, deskripsi fitur, label sekunder |
| `--np-accent` | `#0067c0` | Tombol CTA utama, link aktif, indikator fokus, highlight caret |
| `--np-accent-hover` | `#005a9e` | Hover tombol CTA utama |
| `--np-accent-fg` | `#ffffff` | Teks di atas tombol `--np-accent` |

#### Dark Mode (`.dark` — Default Showcase)
| Token | Hex / Value | Peran di Landing Page |
| :--- | :--- | :--- |
| `--np-chrome` | `#202020` | Background title bar mockup, status bar, header tabel, chip `<kbd>` |
| `--np-canvas` | `#272727` | Background area editor mockup & elevated layer |
| `--np-page-bg` | `#181818` | Background halaman luar agar jendela `#272727` kontras di hero *(ekstensi landing page)* |
| `--np-surface` | `#2c2c2c` | Background card fitur (Bento), container CTA, popover menu |
| `--np-border` | `#383838` | Hairline border (`1px`) untuk semua card, divider, dan frame |
| `--np-hover` | `rgba(255, 255, 255, 0.06)` | Hover state tombol ghost & tab |
| `--np-active` | `rgba(255, 255, 255, 0.10)` | Active state kontrol |
| `--np-text` | `#f3f3f3` | Teks utama & heading |
| `--np-muted` | `#a8a8a8` | Subheadline, deskripsi fitur, label sekunder |
| `--np-accent` | `#4cc2ff` | Tombol CTA utama, link aktif, caret highlight, aksen Windows 11 Dark |
| `--np-accent-hover` | `#70ceff` | Hover tombol CTA utama |
| `--np-accent-fg` | `#0b1926` | Teks di atas tombol `--np-accent` |

#### Semantic & Status Colors
- **Unsaved / Modified Dot (`●`):** `#f59e0b` (Amber) atau `--np-accent`
- **Success / Encrypted Badge:** `#10b981` (Light: `#059669`)
- **Find Match Highlight (Preview):** Background `rgba(255, 212, 59, 0.35)` / Active `rgba(255, 146, 43, 0.72)`
- **Code Syntax Accent Tokens (Dark Preview):** Keyword `#ff7b72`, String `#a5d6ff`, Function `#d2a8ff`, Comment `#8b949e`

### 2.3 Typography

#### Font Families
- **UI & Display Sans:** `"Segoe UI Variable", "Segoe UI", "Inter", system-ui, -apple-system, sans-serif`
- **Monospace (Code, Shortcuts, Status Bar):** `"Cascadia Mono", "Consolas", "JetBrains Mono", ui-monospace, monospace`

#### Type Scale
| Token / Role | Desktop Size | Mobile Size | Weight | Line Height | Letter Spacing |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Hero H1** | `48px` (`3rem`) | `34px` (`2.125rem`) | `600` (Semibold) | `1.12` | `-0.025em` |
| **Section H2** | `32px` (`2rem`) | `26px` (`1.625rem`) | `600` (Semibold) | `1.2` | `-0.02em` |
| **Card Title H3** | `18px` (`1.125rem`) | `17px` | `600` (Semibold) | `1.35` | `-0.01em` |
| **Hero Subtitle** | `18px` (`1.125rem`) | `16px` | `400` (Regular) | `1.6` | `0` |
| **Body Default** | `15px` (`0.9375rem`) | `15px` | `400` (Regular) | `1.6` | `0` |
| **UI / Nav / Tab** | `13px` (`0.8125rem`) | `13px` | `500` (Medium) | `1.4` | `0` |
| **Meta / Status / Kbd** | `12px` (`0.75rem`) | `11.5px` | `500` (Medium) | `1.4` | `0.01em` |

### 2.4 Spacing, Grid & Layout Breakpoints
- **Max Container Width:** `1120px` (`max-w-6xl`), padding horizontal `16px` (mobile) / `24px` (tablet+) / `32px` (desktop).
- **Breakpoints (Tailwind Standard):**
  - Mobile: `< 640px` (single column stack, interactive window horizontal scroll-safe atau compact view)
  - Tablet: `768px` (`md:`)
  - Desktop: `1024px` (`lg:`) & `1280px` (`xl:`)
- **Vertical Rhythm:**
  - Navbar height: `60px`
  - Hero top/bottom padding: `72px` top / `64px` bottom
  - Section spacing (`py`): `72px` (mobile: `56px`)
  - Bento card internal padding: `24px`
  - Bento grid gap: `16px`

### 2.5 Radius, Borders & Elevation
- **Border Radius:**
  - Buttons / Inputs / Badges: `6px` (`rounded-md`)
  - Tab Chrome (Top only): `7px 7px 0 0` (`rounded-t-[7px]`)
  - Bento Cards / Panels: `10px` (`rounded-[10px]`)
  - Hero App Window Frame: `12px` (`rounded-xl`)
  - Pills / Status Badges: `9999px` (`rounded-full`)
- **Borders:** `1px solid var(--np-border)` — wajib konsisten di seluruh card dan frame untuk memberi kesan presisi desktop native.
- **Shadows (Soft Fluent Elevation):**
  - App Window Hero Shadow (Dark): `0 24px 64px -16px rgba(0, 0, 0, 0.55), 0 0 0 1px var(--np-border)`
  - App Window Hero Shadow (Light): `0 24px 60px -16px rgba(15, 23, 42, 0.14), 0 0 0 1px var(--np-border)`
  - Popover / Slash Menu Preview Shadow: `0 10px 30px -8px rgba(0, 0, 0, 0.35)`

### 2.6 Component Specifications

1. **Primary Button (`.btn-primary`)**
   - Background: `var(--np-accent)`, Text: `var(--np-accent-fg)`
   - Padding: `10px 18px` (Hero: `12px 22px`), Radius: `6px`, Font: `14px` weight `600`
   - Hover: background bergeser ke `--np-accent-hover`, micro-scale `active:scale-[0.98]`
2. **Secondary / Ghost Button (`.btn-secondary`)**
   - Background: `var(--np-surface)`, Border: `1px solid var(--np-border)`, Text: `var(--np-text)`
   - Hover: background `var(--np-hover)`
3. **Keyboard Shortcut Keycap (`<kbd>`)**
   - Font: Monospace `12px`, Background: `var(--np-chrome)`, Border: `1px solid var(--np-border)`, Bottom border `2px` untuk kesan tombol fisik tipis, Padding: `2px 7px`, Radius: `5px`
4. **Bento Feature Card (`.feature-card`)**
   - Background: `var(--np-surface)`, Border: `1px solid var(--np-border)`, Radius: `10px`, Padding: `24px`
   - Header: Ikon `18px` dalam badge kotak kecil `32x32px` dengan border `--np-border` + Judul H3 + Deskripsi 2-3 baris (`--np-muted`) + Visual mini preview UI di bagian bawah card.
   - Hover: Subtle border brightening (`border-color` sedikit lebih kontras) tanpa lompatan layout berlebihan (`transition-colors duration-150`).
5. **Interactive App Window Frame (`.np-window-frame`)**
   - Meniru persis struktur vertikal desktop app:
     1. `TitleTabBar` (`38px`, background `--np-chrome`)
     2. `MenuBar` (`34px`, background `--np-chrome` / border-b `--np-border`)
     3. Body flex row (`SidebarGroups` `220px` collapsible + `Editor Canvas` `--np-canvas`)
     4. `StatusBar` (`25px`, background `--np-chrome`, border-t `--np-border`, font `11.5px`)

### 2.7 Motion & Micro-interactions
- **Easing Curve:** `cubic-bezier(0.16, 1, 0.3, 1)` (mengikuti animasi blok & tab pada `src/index.css`).
- **Durasi:** `150ms` untuk hover/tab switch, `220ms` untuk dropdown/sidebar open-close.
- **Aksesibilitas:** Hormati `@media (prefers-reduced-motion: reduce)` dan pastikan `:focus-visible` memakai `outline: 2px solid var(--np-accent); outline-offset: 2px;`.

---

## Bagian 3 — Prompt & Panduan Input untuk Stitch (UI Mockup)

Salin blok prompt di bawah ini ke **Stitch** bila ingin langsung menghasilkan mockup visual Desktop (`1440px`) dan Mobile (`390px`) yang selaras dengan PRD & Design System di atas:

> **Stitch UI Mockup Prompt:**
> Design a clean, lightweight, minimalist product landing page for **Notepad Pro (v1.5.1)** — *"The notepad you know. With everything it was missing."* — a Windows 10/11 desktop notepad built with Tauri v2 and Rust that looks like native Windows 11 Notepad while supporting side-by-side rich media, `/` slash blocks, 45+ language syntax highlighting, sidebar groups, persistent unsaved drafts, and AES-256-GCM encrypted share links.
>
> **Visual Style & Design System:**
> - **Aesthetic:** Windows 11 Fluent Minimalist meets developer tool craft. Crisp `1px` hairline borders, subtle layered surfaces, zero neon blobs or generic SaaS clutter.
> - **Default Showcase Theme (Dark Mode):** Page background `#181818`, Window Chrome `#202020`, Editor Canvas `#272727`, Card Surface `#2c2c2c`, Hairline Border `#383838`, Primary Text `#f3f3f3`, Muted Text `#a8a8a8`, Primary Accent `#4cc2ff` (with `#0b1926` button text). Also include a Light/Dark theme toggle in the navbar (Light tokens: `#ffffff` canvas, `#f3f3f3` chrome, `#f9f9f9` surface, `#e5e5e5` border, `#1a1a1a` text, `#0067c0` accent).
> - **Typography:** `Segoe UI Variable` / `Inter` for headings and body (`48px` semibold H1, `-0.025em` tracking), `Cascadia Mono` / `JetBrains Mono` for keyboard shortcuts `<kbd>`, status bar, and code snippets.
>
> **Page Layout Structure (6 concise sections):**
> 1. **Sticky Navbar (`60px`):** Brand icon + `Notepad Pro` + `v1.5.1` pill on left; links (`Features`, `Shortcuts`, `Formats`) in center; Light/Dark theme toggle, `GitHub` link, and `#4cc2ff` `Download` button on right.
> 2. **Hero + Interactive Desktop App Mockup:** Centered badge (`Windows 10/11 x64 · Open Source · Tauri v2`), H1 *"The notepad you know. With everything it was missing."*, concise subtitle, `Download for Windows` primary CTA + `View on GitHub` secondary button. Below it, a wide realistic Notepad Pro window frame showing: multi-tab title bar (`launch-notes.npro` active, `App.tsx`, `Untitled` with dirty dot), classic menu bar (`File Edit Insert View`), optional collapsible left sidebar with groups (`Work`, `Snippets`) and pinned note, editor canvas showing formatted heading, checklist, and two side-by-side resized media cards (`48%` + `48%`), and a crisp bottom status bar (`Ln 14, Col 28 | 412 characters | 2 media | 100% | Word Wrap | UTF-8 (NPRO)`).
> 3. **6-Card Bento Grid Features (`12-column`):** (1) Rich Media & Side-by-Side Layout (`Ctrl+V` / drag-drop / resize <=50% flows side-by-side), (2) `/` Slash Command Menu & Floating Text Bar, (3) 45+ Code Languages (saves as pure plain text), (4) Sidebar Groups & Persistent Unsaved Drafts across restarts, (5) Local-First & AES-256-GCM Encrypted `npro://share/...` Links + HTML/PDF Export, (6) Instant `Ctrl+F` / `Ctrl+H` Find & Replace across tabs. Include subtle mini-UI previews inside the larger bento cards.
> 4. **Shortcuts & File Formats (2 columns):** Left side displays clean `<kbd>` shortcut chips (`Ctrl+T`, `Ctrl+\`, `Ctrl+V`, `/`, `Ctrl+F`, `F5`) with category filter pills; right side shows a compact 3-row table for `.npro`, `.txt/.md`, and Code files.
> 5. **3-Column Technical Trust Row:** Tiny & Fast (Tauri v2 + Rust + SQLite), 100% Local-First (no login required), Signed In-App Updates.
> 6. **Final Download CTA Card & Minimal Footer:** Direct download button for `v1.5.1` + GitHub links + `Made by Muhamad Zafar Syah`.
