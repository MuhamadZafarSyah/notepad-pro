# Demo Diagram Mermaid — Notepad Pro

Buka file ini lalu aktifkan **Markdown Preview** (`Ctrl+Shift+M` atau tombol buku di kanan atas) untuk melihat diagram di bawah ter-render otomatis.

## 1. Flowchart — Alur Kerja Notepad Pro

```mermaid
flowchart TD
    A[Buka Notepad Pro] --> B{Pilih Mode}
    B -->|Tulis Catatan| C[Editor Rich Media]
    B -->|Buka File .md| D[Syntax & Markdown]
    C --> E[Sisipkan Gambar / Video / YouTube]
    D --> F[Aktifkan Markdown Preview]
    F --> G[Diagram Mermaid Ter-render SVG]
```

## 2. Sequence Diagram — Share Note Terenkripsi

```mermaid
sequenceDiagram
    actor User as Pengguna
    participant App as Notepad Pro
    participant Share as Share Viewer

    User->>App: Klik Share (Read-Only)
    App->>App: Enkripsi AES-256-GCM lokal
    App-->>User: Link npro://share/...
    User->>Share: Kirim link ke penerima
    Share->>Share: Dekripsi di sisi klien
```

## 3. State Diagram — Status Catatan

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> Dirty: Edit teks / media
    Dirty --> Saved: Ctrl+S / Auto-save
    Saved --> Dirty: Perubahan baru
    Saved --> [*]
```
