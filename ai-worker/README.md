# ai-worker — proxy AI Notepad Pro

Cloudflare Worker yang menjadi satu-satunya jalan dari aplikasi desktop ke Gemini. Worker ini menyimpan API key, membangun prompt, dan menegakkan kuota serta rate limit. Desain lengkapnya ada di [`../AI_ASSISTANT_PRD.md`](../AI_ASSISTANT_PRD.md).

```text
Aplikasi desktop ──HTTPS + install token──▶ ai-worker ──x-goog-api-key──▶ Gemini API
```

## Setup (sekali saja)

Semua perintah dijalankan di PowerShell, dari folder `ai-worker/`.

### 1. Siapkan API key Gemini
1. Buka https://aistudio.google.com/apikey, lalu klik **Create API key**.
2. Di halaman **Rate limits** AI Studio, catat batas *requests per day* model Flash. Nilai `AI_GLOBAL_DAILY_CAP` di langkah 4 harus di bawah angka ini.
3. Catat nama model yang tersedia. Default-nya `gemini-3.1-flash-lite` (paling cepat dan murah); `gemini-flash-latest` lebih pintar tapi lebih lambat. Jangan pakai `gemini-2.5-flash`: model itu sudah deprecated.
4. Disarankan: di Google Cloud Console → **APIs & Services → Credentials**, buka key tersebut, lalu set **API restrictions** ke *Generative Language API* saja. Kalau key bocor, key itu tidak bisa dipakai untuk API Google lain.

Rate limit Gemini berlaku **per project**, bukan per key. Beberapa key dari project yang sama tetap berbagi limit. Lihat PRD §6.5.

### 2. Pastikan Durable Objects tersedia
Login ke dashboard Cloudflare dengan akun yang sama dengan R2. Buka **Workers & Pages → Plans** dan pastikan Durable Objects (SQLite) tersedia di plan-mu.

### 3. Install dan login
```powershell
npm install
npx wrangler login
```

### 4. Sesuaikan `wrangler.toml`
| Variabel | Isi |
|---|---|
| `GEMINI_MODEL` | Nama model dari langkah 1.3 |
| `AI_GLOBAL_DAILY_CAP` | Di bawah batas harian project Gemini-mu |
| Lainnya | Biarkan default kecuali ada alasan khusus |

### 5. Deploy pertama
```powershell
npx wrangler deploy
```
Catat URL yang muncul, misalnya `https://notepad-pro-ai.<subdomain>.workers.dev`. Sebelum secret diisi, endpoint AI membalas `503 SERVICE_UNAVAILABLE`. Itu normal.

### 6. Isi secret
Dua secret acak dibuat dan langsung dikirim ke Cloudflare tanpa tampil di layar:
```powershell
function New-Secret { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) }
"k1:$(New-Secret)" | npx wrangler secret put INSTALL_TOKEN_SECRET
New-Secret | npx wrangler secret put IP_HASH_SECRET
```

API key Gemini dimasukkan secara interaktif. Tempel key-nya saat diminta, dipisah koma tanpa spasi atau tanda kutip (`AIza...,AIza...`):
```powershell
npx wrangler secret put GEMINI_API_KEYS
```

Jangan simpan nilai-nilai ini di `.env`, `wrangler.toml`, repo, atau chat. File `.env` di repo ikut di-commit, dan variabel `VITE_*` terbaca oleh siapa pun yang punya aplikasinya.

### 7. Uji coba
```powershell
$AI = "https://notepad-pro-ai.<subdomain>.workers.dev"
Invoke-RestMethod "$AI/health"
$inst = Invoke-RestMethod -Method Post "$AI/v1/install"
$body = @{ action = "summarize"; text = "Notepad Pro adalah aplikasi catatan desktop untuk Windows yang menyimpan catatan secara lokal dan mendukung gambar, video, serta audio."; requestId = [guid]::NewGuid().ToString() } | ConvertTo-Json
(Invoke-WebRequest -UseBasicParsing -Method Post "$AI/v1/ai/complete" -Headers @{ Authorization = "Bearer $($inst.token)" } -ContentType "application/json" -Body $body).Content
```
Hasil yang benar berupa beberapa baris `event: delta` lalu `event: done` dengan `"remaining":6`. Satu jaringan (alamat IPv4, atau blok /64 untuk IPv6) boleh membuat 15 instalasi per hari (`AI_IP_INSTALL_LIMIT`).

### 9. Rate limit di Cloudflare (disarankan)
Worker sudah membatasi kuota AI, tapi permintaan yang tidak memakai AI (`/health`, `/v1/quota`, token palsu) tetap dihitung ke jatah request harian Cloudflare. Tambahkan satu aturan di dashboard: **domain/akun → Security → WAF → Rate limiting rules → Create rule**, cocokkan hostname worker, batas misalnya **60 request per 10 detik per IP**, aksi **Block**. Plan gratis mengizinkan satu aturan.

Untuk melihat log (hanya metadata, tanpa isi catatan):
```powershell
npx wrangler tail
```

### 8. Hubungkan ke aplikasi
Tambahkan URL worker (bukan key) ke `.env` di root repo:
```env
VITE_AI_API_URL=https://notepad-pro-ai.<subdomain>.workers.dev
```

## Rotasi secret
- **API key Gemini:** jalankan lagi `npx wrangler secret put GEMINI_API_KEYS` dengan daftar baru, lalu hapus key lama di AI Studio.
- **INSTALL_TOKEN_SECRET:** isi `k2:<baru>,k1:<lama>`. Token baru ditandatangani dengan `k2`, token lama tetap berlaku. Setelah beberapa waktu isi `k2:<baru>` saja; token `k1` jadi tidak berlaku dan aplikasi harus mendaftar ulang.

## Pengembangan
| Perintah | Fungsi |
|---|---|
| `npm test` | Uji unit (kuota, token, validasi, prompt) |
| `npm run test:e2e` | Menjalankan worker dengan `wrangler dev` dan server Gemini palsu, lalu menguji checklist keamanan PRD §11 |
| `npm run typecheck` | Type-check |
| `npm run dev` | Worker lokal; salin `.dev.vars.example` ke `.dev.vars` dulu |

`GEMINI_BASE_URL` hanya menerima endpoint Google atau `localhost`/`127.0.0.1`, sehingga salah konfigurasi tidak bisa mengirim API key ke server lain.

## Batasan yang diketahui
- Kuota berlaku per instalasi, bukan per orang. Orang yang sengaja memakai banyak IP bisa membuat banyak token; kerugiannya dibatasi `AI_GLOBAL_DAILY_CAP`.
- Ketahanan terhadap prompt injection dan penolakan pertanyaan di luar konteks baru diuji dengan Gemini palsu. Perilaku model sungguhan perlu diuji setelah deploy.
