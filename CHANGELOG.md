# Changelog

## 0.1.2 — 2026-12-19

### Changed
- Export VoIP diganti nama: `createLevviVoIP` menjadi `createVoIP`. Nama lama tetap tersedia sebagai alias. README bagian VoIP diselaraskan (`createVoIP` dari `zeusync-baileys`).

## 0.1.1 — 2026-12-19

### Changed
- Nama file di `lib/cjs/Build/` tidak lagi memakai akhiran `.test`: `advanced.cjs`, `audit-regressions.cjs`, `message-builder.cjs`, `advanced-types.ts`. Script `npm test` dan `tsconfig.json` disesuaikan; isi dan perilaku tidak berubah.

## 0.1.0 (lanjutan)

### Fixed
- View-once (dan media terbungkus lain seperti ephemeral) yang dikirim tidak pernah sampai dan tidak menerima ACK: `getMediaType` hanya memeriksa field top-level, sehingga node `<enc>` terkirim tanpa atribut `mediatype` dan WhatsApp membuangnya diam-diam. Sekarang pesan dinormalisasi (unwrap) dulu sebelum tipe media ditentukan. Terverifikasi live: foto sekali lihat terkirim, mendapat ACK, dan tampil sekali-lihat di penerima.
- AIRich `addTable`: sel tabel sekarang berupa string. Sebelumnya sel dikirim sebagai objek `{ text }`, sehingga WhatsApp menampilkan JSON mentah (`{"text":"Paket"}`) dan `AIRichResponseTableRow.items` (repeated string) menjadi kosong.
- AIRich media (`addImage`, `Toolkit.resolveMedia`, dll.): URL eksternal diteruskan apa adanya secara default (perilaku lama). Mengunduh lalu mengunggah ulang ke CDN WhatsApp bersifat opt-in lewat `resolveUrl: true`, karena unduhan server-side atas URL dari input user adalah permukaan SSRF/DoS. Jalur opt-in itu dijaga timeout, batas ukuran, dan pemblokiran host privat/internal (termasuk setelah redirect), dan kegagalannya melempar error. URL `*.whatsapp.net` tetap diteruskan tanpa upload ulang.
- Builder modern (`question`, `comment`, `eventInvite`, dll.) yang digabung field pendamping (`edit`, `viewOnce`, `mentions`, `contextInfo`, builder lain) sekarang melempar error eksplisit; sebelumnya field itu hilang diam-diam sehingga misalnya edit berubah jadi kirim pesan baru.
- `interactive` wajib punya minimal 1 tombol; `id` tombol wajib unik lintas jenis (reply, row list, reminder, copy, address, raw); `messageParams` string divalidasi sebagai JSON objek.
- `backgroundColor: 0` sekarang sampai ke payload, dan nilai warna numerik/hex divalidasi (integer ARGB / hex 1–8 digit).
- `{ raw: true, conversation, mentions }` tidak lagi crash; percakapan dipromosikan ke `extendedTextMessage` agar `contextInfo` bisa ditempel.
- `attachAdvancedSocketApi` idempotent, `waitForEvent` menolak `timeoutMs` negatif/`NaN` (`0`/`Infinity` = tanpa timeout), dan berbagai validasi tepi lain (mediaType, duplikat tombol AIRich satu batch, `mediaOptions`, header lokasi/media siap pakai).

## 0.1.0 — 2026-12-17

### Added
- Lapisan modular `lib/cjs/Utils/advanced/` (validator, native-flow, interactive, context, responses, socket-extensions) dan subpath `zeusync-baileys/advanced` dengan type definitions (`index.d.ts`).
- Content key `interactive` dan `carousel` di `sendMessage` dengan validasi dan upload media header otomatis (media kartu carousel diunggah berurutan).
- `NativeFlow`, `InteractiveBuilder`, `CarouselBuilder` (fluent, `toSpec()` / `toContent()` / `send()`).
- Shorthand tombol: `reply`, `url`, `call`, `copy`, `list`, `location`, `address`, `reminder`, `cancelReminder`, plus raw `{ name, params }`.
- `AIRich#addButton`, `AIRich#resolveButton`, `AIRich#buttons`.
- `makeContextInfo`, `makeExternalAdReply`, `makeNewsletterForwardInfo`.
- `parseInteractiveResponse` / `unwrapMessage`.
- Socket: `react`, `unreact`, `editMessage`, `sendInteractive`, `sendCarousel`, `onEvent`, `waitForEvent`, `waitForOpen`, `connectionState`, `onButtonResponse`.
- `AdvancedMessageError` dengan `code` dan `path`.
- 17 test baru (`lib/cjs/Build/advanced.test.cjs`), round-trip memakai schema WAProto asli.
- `docs/ADVANCED_API.md`.

### Fixed
- Semua builder modern (`question`, `questionReply`, `questionResponse`, `comment`, `eventInvite`, `scheduledCall`, `statusMention`, `pollAddOption`, `newsletterAdminInvite`, dll.) gagal di `sendMessage` dengan `Invalid media type` karena flag `raw: true` dari `prepareModernMessageContent` tidak pernah ditangani. `generateWAMessageContent` sekarang menanganinya.
- `backgroundColor` numerik hilang karena `assertColor` tidak mengembalikan nilai untuk input `number`.
- README: nama tombol salin kode native flow ditulis `copy_code`. Nama yang benar `cta_copy` (sesuai builder `Button#addCopy`).

### Compatibility
- Tidak ada API lama yang dihapus atau diubah perilakunya. Ekstensi socket tidak menimpa member yang sudah ada. Semua 10 test lama tetap lulus.

## 0.0.6
- Rilis sebelumnya (builder NIXCODE, newsletter status, VoIP, dll.).
