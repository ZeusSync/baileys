# Changelog

## Unreleased

### Fixed
- AIRich `addTable`: sel tabel sekarang berupa string. Sebelumnya sel dikirim sebagai objek `{ text }`, sehingga WhatsApp menampilkan JSON mentah (`{"text":"Paket"}`) dan `AIRichResponseTableRow.items` (repeated string) menjadi kosong.
- AIRich media (`addImage`, `addVideo`, `addReels`, `addProduct`, `addPost`, `addSource`, dll.): URL di luar CDN WhatsApp sekarang diunduh lalu diunggah ke server WhatsApp secara default. Sebelumnya URL luar diteruskan apa adanya dan WhatsApp menampilkan "tidak bisa memverifikasi keamanan media ini", atau video kosong. Gunakan `resolveUrl: false` untuk perilaku lama. URL `*.whatsapp.net` tetap diteruskan tanpa upload ulang.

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
