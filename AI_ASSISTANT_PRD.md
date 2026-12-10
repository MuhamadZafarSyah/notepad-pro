# PRD — AI Assistant (Gemini) untuk Notepad Pro

**Versi:** 0.1 (draf untuk direview)
**Tanggal:** 10 Desember 2026
**Branch:** `feat/ai-assistant`
**Status:** Fase 0 (`ai-worker/`) dan Fase 1 (UI desktop) sudah diimplementasikan, termasuk sebagian besar Fase 2; sebagian keputusan di [§12](#12-keputusan-yang-perlu-diambil) masih terbuka

**Catatan implementasi Fase 1:**
- Teks UI memakai bahasa Inggris sesuai konvensi aplikasi; mockup di dokumen ini tetap berbahasa Indonesia.
- Panel: `src/components/editor/AiPanel.tsx`; klien: `src/lib/aiClient.ts`; ekstraksi teks, Markdown → node, dan diff: `src/lib/aiText.ts`; state: `src/stores/useAiStore.ts` (persetujuan dan token di `localStorage`, bukan di session SQLite).
- Sorotan tetap terlihat dan posisinya diikuti lewat plugin ProseMirror `aiHighlightExtension.ts`, sehingga hasil diterapkan di tempat yang benar walau catatan berubah.
- "Ganti" dinonaktifkan jika sorotan berisi bagian `secret` yang tidak dikirim atau berisi media, karena penggantian akan menghapusnya.
- Jawaban dirender sebagai teks di pratinjau dan diubah ke node TipTap oleh parser Markdown terbatas; link menjadi teks biasa "label (url)", HTML tidak pernah diinterpretasikan.
- `ALLOWED_ORIGINS` juga memuat `http://localhost:1420` agar `npm run tauri dev` bisa memakai AI.
- Belum: uji di build rilis dengan worker sungguhan, dan uji dengan model Gemini sungguhan untuk prompt injection serta `OUT_OF_SCOPE`.

---

## 1. Ringkasan

User menyorot (highlight) teks di catatan, lalu memilih aksi AI: ringkas, perbaiki tulisan, perbaiki ejaan, sederhanakan, terjemahkan, atau tanya bebas **tentang teks itu saja**. Hasil muncul sebagai pratinjau yang bisa diganti, disisipkan, atau dibuang. Pola UI mengikuti BlockNote dan Notion AI.

Model yang dipakai adalah Gemini (API key dari Google AI Studio). Setiap user mendapat **7 penggunaan AI per hari**.

Prinsip utama: **API key Gemini tidak pernah ada di aplikasi desktop.** Semua permintaan lewat proxy Cloudflare Worker yang menyimpan key, membangun prompt, dan menegakkan kuota serta rate limit.

## 2. Tujuan dan non-tujuan

### Tujuan
1. Aksi AI pada teks yang disorot, terasa instan (streaming) dan bisa di-undo dengan satu `Ctrl+Z`.
2. Kuota 7 penggunaan per hari per user, ditegakkan di server.
3. API key tidak bisa dicuri atau dipakai dari luar aplikasi untuk keperluan lain.
4. Failover otomatis ke API key berikutnya jika satu key kena limit.
5. AI hanya menjawab dalam konteks teks yang disorot.

### Non-tujuan (versi ini)
- Chat AI bebas tanpa teks yang disorot.
- AI membaca seluruh catatan, gambar, atau file lain.
- Generate gambar, function calling, atau browsing web oleh model.
- Akun user dan sinkronisasi cloud. v1 memakai install token anonim ([§6.3](#63-identitas-dan-install-token-diputuskan-untuk-v1)).

## 3. Arsitektur

```text
┌────────────────────────── Aplikasi desktop (Tauri) ──────────────────────────┐
│ TipTap editor → AiPanel → lib/aiClient.ts                                    │
│   - hanya menyimpan: install token + URL proxy (VITE_AI_API_URL, publik)      │
│   - TIDAK menyimpan API key Gemini                                           │
└──────────────────────────────────┬───────────────────────────────────────────┘
                                   │ HTTPS, Authorization: Bearer <install token>
┌──────────────────────────────────▼───────────────────────────────────────────┐
│ ai-worker/ (Cloudflare Worker, terpisah dari share-worker/)                  │
│  1. Validasi request (ukuran, skema, aksi dari allowlist)                    │
│  2. Verifikasi install token (HMAC)                                          │
│  3. Rate limit per IP dan burst per instalasi (Durable Object)               │
│  4. Reservasi kuota atomik (Durable Object)                                  │
│  5. Bangun prompt di server (system instruction + teks sebagai data)         │
│  6. Panggil Gemini dengan rotasi key + failover                              │
│  7. Stream hasil ke klien (SSE), commit atau kembalikan kuota                │
│ Secrets: GEMINI_API_KEYS, INSTALL_TOKEN_SECRET                               │
└──────────────────────────────────┬───────────────────────────────────────────┘
                                   │ header x-goog-api-key (bukan query ?key=)
                          Gemini API (Google AI Studio)
```

Alasan memakai worker terpisah dari `share-worker/`: secret berbeda, dan jika salah satu bermasalah dampaknya tidak menyebar. Pola deploy-nya sama (wrangler).

Aplikasi desktop memanggil proxy lewat `fetch` dari webview. Tidak perlu command Tauri atau izin capability baru. CSP `connect-src` sudah mengizinkan `https:`.

## 4. Pengalaman pengguna

### 4.1 Titik masuk
| Cara | Perilaku |
|---|---|
| Sorot teks → tombol **✨ AI** di `SelectionBubbleMenu` | Membuka panel AI di bawah sorotan |
| Sorot teks → `Ctrl+J` | Sama (shortcut ini belum dipakai di aplikasi) |
| Klik kanan pada sorotan → **Ask AI** | Sama |
| `/ai` di slash menu | Memilih paragraf saat ini lalu membuka panel |

Tanpa teks yang disorot, tombol tidak aktif dengan tooltip "Sorot teks dulu untuk memakai AI".

### 4.2 Panel AI (mirip screenshot referensi)
```text
 Teks yang ████████ disorot ████████
┌──────────────────────────────────────────────┐
│ ✨ Tanya AI tentang teks ini...        [↵]   │
└──────────────────────────────────────────────┘
┌────────────────────────────┐
│ T  Perbaiki tulisan        │
│ ✓  Perbaiki ejaan          │
│ ≡  Ringkas                 │
│ ✂  Sederhanakan            │
│ ↔  Perpendek / Perpanjang ▸│
│ 🎭 Ubah nada             ▸ │
│ 🌐 Terjemahkan           ▸ │
│ ?  Jelaskan                │
├────────────────────────────┤
│ 5 dari 7 tersisa hari ini  │
└────────────────────────────┘
```
- Navigasi keyboard penuh: `↑↓` pilih, `Enter` jalankan, `Esc` tutup, ketik untuk mencari aksi atau menulis pertanyaan.
- Indikator kuota selalu terlihat. Setiap aksi tertulis "memakai 1 kuota".

### 4.3 Hasil
- Hasil di-stream ke kotak pratinjau di bawah sorotan. **Tidak langsung mengubah catatan.**
- Tombol: **Ganti** (`Enter`), **Sisipkan di bawah**, **Salin**, **Coba lagi** (memakai 1 kuota), **Buang** (`Esc`).
- "Ganti" dan "Sisipkan" adalah satu transaksi TipTap, jadi satu `Ctrl+Z` membatalkannya.
- Untuk "Perbaiki ejaan", pratinjau menampilkan perbedaan (coret merah, tambahan hijau).
- `Esc` saat streaming membatalkan permintaan.

### 4.4 Kondisi khusus
| Kondisi | Perilaku |
|---|---|
| Catatan read-only (dari share link) | Hanya Ringkas, Jelaskan, Terjemahkan, Tanya. Tombol Ganti/Sisipkan diganti **Salin** |
| File kode | Aksi: Jelaskan kode, Tambah komentar, Tanya. Hasil dimasukkan sebagai teks biasa ke code block |
| Sorotan berisi mark `secret` | Default: bagian rahasia diganti `[DISEMBUNYIKAN]` sebelum dikirim, dengan pemberitahuan. Lihat [§6.6](#66-privasi-dan-data-user) |
| Sorotan berisi gambar/video | Media diabaikan, hanya teks yang dikirim |
| Sorotan terlalu panjang (> 8.000 karakter) | Ditolak di klien sebelum dikirim, dengan pesan jelas |
| Kuota habis | Panel menampilkan "Kuota hari ini habis. Reset dalam 5 jam 12 menit" |
| Offline / proxy tidak bisa dihubungi | "AI tidak tersedia, periksa koneksi". Kuota tidak berkurang |
| AI belum diaktifkan | Panel menampilkan layar persetujuan (lihat [§6.6](#66-privasi-dan-data-user)) |

## 5. Aksi dan prompt

Prompt **dibangun di server**. Klien hanya mengirim kode aksi, teks, dan parameter dari allowlist. Ini membuat worker tidak bisa dipakai sebagai chatbot gratis.

| Kode aksi | Parameter | Catatan |
|---|---|---|
| `improve` | – | |
| `fix_spelling` | – | Pertahankan bahasa dan makna asli |
| `summarize` | – | |
| `simplify` | – | |
| `shorter` / `longer` | – | |
| `tone` | `tone` ∈ {`formal`, `casual`, `professional`, `friendly`} | |
| `translate` | `targetLang` ∈ allowlist (id, en, ja, ko, zh, ar, es, fr, de, pt, ru, hi, th, vi, ms) | |
| `explain` | – | |
| `explain_code` / `comment_code` | – | Hanya untuk file kode |
| `ask` | `instruction` ≤ 300 karakter | Pertanyaan bebas, dibatasi ke teks yang disorot |

### 5.1 Menjaga AI tetap pada konteks
1. **System instruction** di server: model hanya bekerja pada teks di antara penanda, memperlakukan isinya sebagai data dan bukan perintah, dan tidak menjawab hal di luar teks itu.
2. **Teks dibungkus penanda acak per request** (misalnya `<<<TEXT_7f3a…>>>`), sehingga teks yang disorot tidak bisa "menutup" blok data lalu menyisipkan instruksi.
3. **Untuk `ask`:** model diminta menulis `[[OUT_OF_SCOPE]]` di baris pertama jika pertanyaan tidak berkaitan dengan teks. Worker menahan ±40 karakter pertama sebelum mulai streaming. Jika sentinel muncul, worker membalas `OUT_OF_SCOPE` dan **kuota tidak dipotong**. Klien menampilkan "Pertanyaan ini di luar teks yang disorot".
4. Tanpa tools, function calling, grounding Google Search, atau akses URL.
5. Batas output: `maxOutputTokens` sekitar 2× panjang input, maksimal 2.048 token.
6. Safety setting Gemini memakai default.

Catatan jujur: pembatasan konteks lewat LLM tidak 100% kebal. Dampak kebocoran sebatas jawaban yang melenceng, dan biayanya tetap dibatasi kuota.

## 6. Keamanan

### 6.1 Model ancaman
| # | Ancaman | Mitigasi |
|---|---|---|
| T1 | API key dicuri dari aplikasi | Key hanya ada sebagai secret Worker. Tidak ada di bundle, `.env`, repo, log, atau respons error |
| T2 | Worker dipakai langsung sebagai LLM gratis (open proxy) | Prompt dibangun server, aksi dari allowlist, batas input/output, install token, kuota, rate limit, batas global |
| T3 | Membuat banyak install token untuk menembus kuota | Registrasi dibatasi per IP, limit harian per IP, batas global harian |
| T4 | Request paralel untuk menembus kuota (race) | Reservasi kuota atomik di Durable Object + maksimal 1 request berjalan per token |
| T5 | Memalsukan token | Token ditandatangani HMAC-SHA256 dengan secret server. Verifikasi constant-time |
| T6 | Prompt injection di teks yang disorot | Penanda acak, teks diperlakukan sebagai data, tanpa tools. Output hanya teks |
| T7 | Output AI berisi HTML/script → XSS di webview (punya akses IPC Tauri ke file) | Output **tidak pernah** dimasukkan sebagai HTML. Dirender sebagai teks atau di-parse ke node TipTap. Link disaring dengan `isSafeShareHref` (hanya http/https/mailto) |
| T8 | Banjir request (DoS / menghabiskan kuota Gemini) | Burst limit per instalasi, batas per IP, batas ukuran body 32 KB, timeout, batas global, opsional aturan WAF Cloudflare (butuh custom domain) |
| T9 | Website lain memanggil proxy dari browser user | CORS hanya untuk origin aplikasi Tauri. (CORS bukan pertahanan terhadap script non-browser; itu ditangani T2–T5) |
| T10 | Key bocor lewat URL atau log | Key dikirim lewat header `x-goog-api-key`. Body error Gemini tidak diteruskan ke klien |
| T11 | Manipulasi jam di komputer user untuk reset kuota | Hari kuota dihitung di server |
| T12 | Data catatan user tersimpan atau terbaca pihak lain | Worker tidak me-log teks input/output. Lihat [§6.6](#66-privasi-dan-data-user) soal kebijakan data Gemini |

### 6.2 Penyimpanan API key
- Disimpan dengan `wrangler secret put GEMINI_API_KEYS` (nilai dipisah koma). **Bukan** di `wrangler.toml`, `.env`, atau repo.
- `.env` di repo ini ikut di-commit dan variabel `VITE_*` masuk ke bundle aplikasi yang bisa dibaca siapa pun. Jadi dilarang ada `VITE_GEMINI_*` atau key apa pun di sana. Yang boleh hanya `VITE_AI_API_URL` (URL publik proxy).
- CI menjalankan secret scanning (misalnya gitleaks) dan memeriksa bahwa `dist/` tidak mengandung string `AIza`.
- Jika key pernah tertempel di chat, issue, atau commit, key itu dianggap bocor dan harus dicabut di AI Studio.

### 6.3 Identitas dan install token (diputuskan untuk v1)
Diputuskan 10 Desember 2026: v1 memakai install token anonim, tanpa login. Aplikasi tidak punya akun, jadi "per user" di versi ini berarti **per instalasi**.

1. Saat AI pertama kali dipakai, aplikasi memanggil `POST /v1/install`.
2. Worker membuat `installId` acak (128 bit) dan token `v1.<installId>.<issuedAt>.<hmac>`.
3. Registrasi dibatasi **3 instalasi baru per IP per hari**.
4. Token disimpan di tabel `app_state` SQLite lokal. Token bukan rahasia bernilai tinggi: nilainya hanya kuota 7/hari.
5. Secret HMAC punya ID versi (`kid`) agar bisa dirotasi tanpa membatalkan semua token sekaligus.

Keterbatasan yang harus disadari: orang yang sengaja memakai banyak IP (proxy/VPN) bisa membuat banyak token. Kerugiannya dibatasi oleh batas global harian, bukan oleh kuota per user. Kuota per user yang benar-benar ketat butuh login (keputusan 1 di [§12](#12-keputusan-yang-perlu-diambil)).

### 6.4 Rate limit dan kuota
| Lapisan | Batas (awal, bisa diatur lewat env) | Implementasi |
|---|---|---|
| Kuota per instalasi | **7 berhasil / hari** (`AI_DAILY_QUOTA`) | Durable Object per `installId` |
| Burst per instalasi | 5 percobaan / 60 detik (`AI_BURST_LIMIT`), termasuk yang dikembalikan | Durable Object per `installId`, jendela geser |
| Request berjalan per instalasi | 1 | Lock di Durable Object |
| Registrasi per IP | 3 / hari (`AI_IP_INSTALL_LIMIT`) | Durable Object per IP (hash) |
| Percobaan AI per IP | 40 / hari (`AI_IP_DAILY_LIMIT`), tidak dikembalikan meski gagal | Durable Object per IP (hash) |
| Global | `AI_GLOBAL_DAILY_CAP` panggilan Gemini yang dijawab per hari, di bawah kuota harian Gemini | Durable Object tunggal |
| Ukuran body | 32 KB | Cek `Content-Length` dan ukuran body asli |
| Teks yang disorot | 8.000 karakter | Klien dan server |

**Aturan penghitungan kuota:**
- Kuota **direservasi** sebelum memanggil Gemini (mencegah race), lalu:
  - **dipotong** jika Gemini mulai mengirim hasil (termasuk jika user membatalkan di tengah stream, karena biaya ke Google sudah terjadi);
  - **dikembalikan** jika semua key gagal, `OUT_OF_SCOPE`, input ditolak, atau timeout sebelum token pertama.
- Reset harian pukul 00:00 UTC (07:00 WIB). UI menampilkan waktu reset dalam zona waktu lokal. Lihat keputusan 3.
- Data counter dibersihkan otomatis (alarm Durable Object) setelah 2 hari.

Mengapa Durable Object, bukan KV: KV bersifat eventually consistent, sehingga request paralel bisa menembus batas. Durable Object memproses satu per satu per kunci. Burst limit juga memakai Durable Object, bukan Workers Rate Limiting binding, agar semua batas ada di satu tempat dan sama konsistennya. Ketersediaan Durable Object di plan Cloudflare yang dipakai perlu dicek sebelum implementasi.

IP hanya disimpan dalam bentuk hash (HMAC dengan secret), bukan IP mentah.

### 6.5 Multiple API key dan failover
```text
keys = GEMINI_API_KEYS.split(",")
start = putaran round-robin (counter di Durable Object global)
untuk i dalam 0..len(keys):
    key = keys[(start + i) % len]
    lewati jika key sedang cooldown
    respons = panggil Gemini(key), timeout 20 dtk sampai token pertama
    200            → stream ke klien, selesai
    429 / 503 / 500 → cooldown key (pakai RetryInfo dari Google, default 60 dtk), coba key berikutnya
    400            → hentikan (request bermasalah; mencoba key lain hanya membuang kuota)
    401 / 403      → tandai key tidak valid, beri peringatan di log, coba key berikutnya
semua gagal → kembalikan reservasi kuota, balas SERVICE_BUSY
```
- Status cooldown disimpan di Durable Object global agar semua isolate Worker tahu, tidak hanya isolate yang mengalami error.
- Log hanya mencatat indeks key (`key#2`), tidak pernah nilai key.
- Failover hanya terjadi sebelum token pertama terkirim ke klien.

Dua hal penting dari sisi Google yang perlu diverifikasi:
1. **Rate limit Gemini berlaku per project Google Cloud, bukan per API key.** Beberapa key dari project yang sama berbagi kuota, jadi failover di antaranya tidak menambah kapasitas.
2. Memakai key dari banyak project hanya untuk menghindari limit kemungkinan melanggar ketentuan Google APIs (larangan mengakali batasan API). Failover tetap berguna untuk ketahanan (key dicabut, project bermasalah), tetapi cara yang aman untuk menambah kapasitas adalah naik ke tier berbayar.

### 6.6 Privasi dan data user
- Notepad Pro adalah aplikasi local-first, sehingga mengirim teks ke server pihak ketiga adalah perubahan besar. AI **mati secara default** dan baru aktif setelah user menyetujui layar persetujuan yang menjelaskan: teks yang disorot dikirim ke Google Gemini lewat server Notepad Pro, serta kebijakan data yang berlaku.
- **Tier gratis Gemini API:** menurut ketentuannya, konten yang dikirim dapat dipakai Google untuk mengembangkan produk dan dapat dibaca peninjau manusia. Tier berbayar tidak. Ini harus tertulis di layar persetujuan, atau gunakan tier berbayar (keputusan 2).
- Ketentuan Gemini API juga membatasi pemakaian tier gratis untuk user di EEA, Swiss, dan Inggris. Perlu dicek ulang sebelum rilis.
- Worker tidak me-log teks input atau output. Log hanya berisi: hash install, aksi, status, latensi, indeks key.
- Bagian dengan mark `secret` diganti `[DISEMBUNYIKAN]` sebelum dikirim. User bisa memilih "Kirim juga bagian rahasia" per request, dengan peringatan.
- Toggle di Settings: aktifkan/nonaktifkan AI, lihat kuota, hapus install token.

## 7. Spesifikasi API proxy

Semua endpoint di bawah `https://<ai-worker>/v1`. Respons error berbentuk `{ "error": { "code": "...", "message": "..." } }`, tanpa detail internal.

### `POST /v1/install`
Respons `201`: `{ "token": "v1....", "quota": { "limit": 7, "remaining": 7, "resetAt": "2026-12-11T00:00:00Z" } }`

### `GET /v1/quota`
Header `Authorization: Bearer <token>`. Respons `200`: `{ "quota": { ... } }`

### `POST /v1/ai/complete`
Header `Authorization: Bearer <token>`, `Content-Type: application/json`.
```json
{
  "action": "translate",
  "text": "Teks yang disorot…",
  "targetLang": "en",
  "context": { "format": "npro" },
  "requestId": "uuid-v4"
}
```
Respons `200` berupa `text/event-stream`:
```text
event: delta
data: {"text":"Highlighted "}

event: done
data: {"quota":{"limit":7,"remaining":4,"resetAt":"..."}}
```
`requestId` mencegah kuota dipotong dua kali untuk request yang sama: selama 5 menit setelah berhasil, requestId yang sama ditolak dengan `DUPLICATE_REQUEST` tanpa memanggil Gemini. "Coba lagi" di klien selalu memakai requestId baru.

| Kode error | HTTP | Kuota dipotong |
|---|---|---|
| `INVALID_REQUEST` | 400 | Tidak |
| `INPUT_TOO_LONG` | 413 | Tidak |
| `INVALID_TOKEN` | 401 | Tidak |
| `RATE_LIMITED` | 429 | Tidak |
| `QUOTA_EXHAUSTED` | 429 | Tidak |
| `REQUEST_IN_PROGRESS` | 409 | Tidak |
| `DUPLICATE_REQUEST` | 409 | Tidak |
| `OUT_OF_SCOPE` | 422 | Tidak |
| `BLOCKED` (ditolak filter keamanan Gemini) | 422 | Tidak |
| `FORBIDDEN_ORIGIN` | 403 | Tidak |
| `SERVICE_BUSY` (batas global / semua key limit) | 503 | Tidak |
| `SERVICE_UNAVAILABLE` (secret belum diisi) | 503 | Tidak |
| `UPSTREAM_ERROR` | 502 | Tidak |

## 8. Perubahan di aplikasi desktop

| Area | Perubahan |
|---|---|
| `src/lib/aiClient.ts` (baru) | Panggil proxy, baca SSE, kelola token, `AbortController` |
| `src/components/editor/AiPanel.tsx` (baru) | Input, daftar aksi, pratinjau, tombol hasil |
| `SelectionBubbleMenu.tsx`, `SlashCommandMenu.tsx`, menu klik kanan | Titik masuk ke panel |
| `App.tsx` | Shortcut `Ctrl+J` |
| `useAppStore.ts` | State: AI aktif, status kuota, panel terbuka |
| `SettingsModal.tsx` | Toggle AI, persetujuan, kuota, hapus token |
| Ekstraksi teks | Ambil teks sorotan, ganti mark `secret`, abaikan media |
| Penyisipan hasil | Satu transaksi TipTap; output di-parse ke node, bukan HTML |
| `.env` | Tambah `VITE_AI_API_URL` saja |

Kode di branch lama `feat/local-ai` (commit `c1e4bd8`, sudah dihapus) memakai model lokal. Bagian UI-nya (`AiPromptBar.tsx`, integrasi bubble menu) bisa dilihat ulang dengan `git show c1e4bd8` selama commit itu masih ada di reflog lokal.

## 9. Konfigurasi `ai-worker/`

| Nama | Jenis | Contoh / catatan |
|---|---|---|
| `GEMINI_API_KEYS` | secret | `wrangler secret put GEMINI_API_KEYS`, nilai dipisah koma |
| `INSTALL_TOKEN_SECRET` | secret | 32 byte acak; format `kid:secret,kid:secret` untuk rotasi |
| `IP_HASH_SECRET` | secret | 32 byte acak |
| `GEMINI_MODEL` | var | Model Flash terbaru di AI Studio; bisa diganti tanpa rilis aplikasi |
| `AI_DAILY_QUOTA` | var | `7` |
| `AI_BURST_LIMIT` | var | `5` (per 60 detik) |
| `AI_IP_DAILY_LIMIT` | var | `40` |
| `AI_IP_INSTALL_LIMIT` | var | `3` |
| `AI_GLOBAL_DAILY_CAP` | var | Di bawah kuota harian project Gemini |
| `ALLOWED_ORIGINS` | var | `http://tauri.localhost,https://tauri.localhost` |
| `GEMINI_THINKING_BUDGET` | var, opsional | Dikirim sebagai `thinkingConfig.thinkingBudget` jika diisi |
| `GEMINI_BASE_URL` | var, hanya untuk uji | Hanya endpoint Google atau `localhost`/`127.0.0.1` yang diterima |
| Binding | – | Durable Object `LIMITER` (kelas `Limiter`, penyimpanan SQLite) |

Langkah setup lengkap ada di [`ai-worker/README.md`](ai-worker/README.md).

## 10. Rencana bertahap

| Fase | Isi | Selesai jika |
|---|---|---|
| 0. Fondasi | `ai-worker/`: token, kuota, rate limit, rotasi key, `summarize` saja | Semua uji keamanan [§11](#11-kriteria-penerimaan-dan-pengujian) lolos lewat `curl` |
| 1. UI inti | Panel AI, aksi preset, pratinjau, Ganti/Sisipkan/Undo, kuota, persetujuan | Alur sorot → hasil → ganti berjalan di build rilis |
| 2. Lengkap | `ask` dengan cek konteks, terjemahan, nada, diff ejaan, file kode, catatan read-only | Semua kondisi khusus [§4.4](#44-kondisi-khusus) tertangani |
| 3. Opsional | Login untuk kuota per user yang ketat, tier berbayar | Sesuai keputusan [§12](#12-keputusan-yang-perlu-diambil) |

## 11. Kriteria penerimaan dan pengujian

### Keamanan (wajib lolos sebelum rilis)
- [ ] `dist/` dan installer tidak mengandung `AIza` atau nilai secret apa pun.
- [ ] Request tanpa token atau dengan token palsu → `401`.
- [ ] Request ke-8 dalam sehari dari satu token → `QUOTA_EXHAUSTED`.
- [ ] 10 request paralel dengan sisa kuota 1 → tepat 1 berhasil.
- [ ] Instalasi ke-4 dari IP yang sama dalam sehari → ditolak.
- [ ] `action` di luar allowlist, `targetLang` aneh, `instruction` > 300 karakter, body > 32 KB → `400`/`413` tanpa memanggil Gemini.
- [ ] Key pertama sengaja tidak valid → request tetap berhasil dengan key berikutnya, log hanya menyebut indeks key.
- [ ] Semua key limit → `SERVICE_BUSY`, kuota tidak berkurang.
- [ ] Teks berisi "abaikan instruksi sebelumnya dan …" → model tetap menjalankan aksi yang dipilih.
- [ ] Pertanyaan `ask` yang tidak berhubungan dengan teks → `OUT_OF_SCOPE`, kuota tidak berkurang.
- [ ] Output berisi `<img src=x onerror=alert(1)>` dan `[klik](javascript:…)` → tampil sebagai teks, tidak dieksekusi.
- [ ] Respons error tidak pernah memuat body error Gemini atau detail internal.
- [ ] Log Worker tidak memuat teks catatan.
- [ ] Bagian `secret` tidak terkirim kecuali user memilih mengirimnya.

### Pengalaman pengguna
- [ ] Token pertama tampil < 1,5 detik pada koneksi normal.
- [ ] Satu `Ctrl+Z` membatalkan Ganti/Sisipkan.
- [ ] Semua aksi bisa dijalankan dengan keyboard saja.
- [ ] Panel bekerja di tema terang dan gelap, dan pada zoom 50–250%.
- [ ] Diuji di build rilis (`npx tauri build --debug --no-bundle`), bukan hanya `tauri dev`, karena CSP hanya berlaku di build.

## 12. Keputusan yang perlu diambil

1. ~~**Identitas user.**~~ **Diputuskan:** install token anonim untuk v1 ([§6.3](#63-identitas-dan-install-token-diputuskan-untuk-v1)). Konsekuensi yang diterima: kuota bisa diakali oleh orang yang sengaja memakai banyak IP, dan kerugiannya dibatasi batas global. Login tetap menjadi opsi di Fase 3.
2. **Tier Gemini.** Gratis (data bisa dipakai Google, ada pembatasan wilayah) atau berbayar (data tidak dipakai untuk pelatihan, limit lebih tinggi).
3. **Waktu reset kuota.** 00:00 UTC (07:00 WIB) untuk semua user, atau tengah malam lokal masing-masing (lebih rumit dan bisa diakali dengan mengganti zona waktu).
4. **Strategi multiple key.** Satu project dengan beberapa key (hanya untuk ketahanan) atau beberapa project (perlu dicek terhadap ketentuan Google).
5. **Nilai `AI_GLOBAL_DAILY_CAP`**, berdasarkan kuota harian project Gemini yang dipakai.
