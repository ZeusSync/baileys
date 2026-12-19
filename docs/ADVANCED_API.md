# Advanced Message API

Versi: `zeusync-baileys@0.1.0`. Semua export tersedia dari entry utama (`require('zeusync-baileys')`) dan dari subpath bertipe `require('zeusync-baileys/advanced')` (`lib/cjs/Utils/advanced/index.d.ts`).

## Arsitektur

```
lib/cjs/Utils/advanced/
├── validators.js         AdvancedMessageError + helper validasi (string, URL, telepon, media, key)
├── native-flow.js        spec tombol -> NativeFlowButton { name, buttonParamsJson } + builder NativeFlow
├── interactive.js        serializeInteractive / serializeCarousel + InteractiveBuilder / CarouselBuilder
├── context.js            makeContextInfo / makeExternalAdReply / makeNewsletterForwardInfo
├── responses.js          parseInteractiveResponse (buttons, template, list, native flow)
├── socket-extensions.js  react, editMessage, waitForEvent, onButtonResponse, connectionState, ...
├── index.js              entry publik
└── index.d.ts            type definitions
```

Alur kirim:

```
Builder ──toContent()──> { interactive | carousel } ──sock.sendMessage──> generateWAMessageContent
   └── serializeInteractive / serializeCarousel (validasi + upload media via prepareWAMessageMedia)
       └── proto.Message.interactiveMessage ──relayMessage (+ node biz/native_flow otomatis)
```

Serializer tidak pernah mengakses jaringan sendiri. Upload media didelegasikan ke `options.prepareMedia`, yang diisi oleh `generateWAMessageContent` dengan `prepareWAMessageMedia`. Media kartu carousel diunggah satu per satu agar puncak pemakaian RAM hanya satu buffer.

## Content key baru di `sendMessage`

### `interactive`

| Field | Tipe | Keterangan |
| :--- | :--- | :--- |
| `title`, `subtitle` | string | header |
| `body` / `text` | string | wajib (kecuali `allowEmptyBody: true`) |
| `footer` | string | opsional |
| `image` / `video` / `document` | Buffer, Uint8Array, URL string, `{ url }`, `{ stream }` | maksimal satu media header |
| `location` | `{ degreesLatitude, degreesLongitude, name?, address? }` | header lokasi |
| `imageMessage` / `videoMessage` / `documentMessage` | objek proto yang sudah di-upload | dilewatkan apa adanya |
| `fileName`, `mimetype`, `mediaOptions` | | opsi tambahan media |
| `buttons` | `ButtonSpec[]` atau `NativeFlow` | wajib minimal 1 tombol; lihat tabel tombol |
| `messageParams` | objek / string JSON | `nativeFlowMessage.messageParamsJson` |
| `contextInfo` | objek | digabung dengan `contextInfo` / `mentions` level atas |

### `carousel`

`{ body?, footer?, contextInfo?, cards: CardSpec[] }`. Berisi 1–10 kartu, dan setiap kartu **wajib** punya header `image` atau `video`. `CardSpec` memakai field yang sama dengan `interactive`.

### Tabel tombol

| Spec | Nama native flow | Parameter yang dikirim |
| :--- | :--- | :--- |
| `{ id, text }` atau `{ type: 'reply', id, text }` | `quick_reply` | `display_text`, `id` |
| `{ type: 'url', text, url, merchantUrl?, webviewInteraction? }` | `cta_url` | `display_text`, `url`, `merchant_url` |
| `{ type: 'call', text, phone }` | `cta_call` | `display_text`, `phone_number` |
| `{ type: 'copy', text, code, id? }` | `cta_copy` | `display_text`, `copy_code`, `id` |
| `{ type: 'list', title, sections }` | `single_select` | `title`, `sections[].rows[]` |
| `{ type: 'location', text? }` | `send_location` | `display_text?` |
| `{ type: 'address', text, id? }` | `address_message` | `display_text`, `id` |
| `{ type: 'reminder' \| 'cancelReminder', text, id }` | `cta_reminder` / `cta_cancel_reminder` | `display_text`, `id` |
| `{ name, params }` | bebas | diteruskan apa adanya (objek atau string JSON) |

Validasi yang diterapkan: URL hanya `http`/`https`, telepon 5–16 digit dengan `+` opsional, `interactive` wajib punya minimal 1 tombol, `id` unik di seluruh jenis tombol (quick reply, row list, reminder, copy, address, raw), dan parameter raw maupun `messageParams` harus JSON objek yang valid. Nama tombol dan parameter mengikuti builder `Button` yang sudah ada. Tampilan di klien tetap bergantung pada versi WhatsApp dan jenis akun.

## Builder

```javascript
const { InteractiveBuilder, CarouselBuilder, NativeFlow } = require('zeusync-baileys')

const flow = new NativeFlow().reply('Ya', 'yes').url('Docs', 'https://example.com')

const msg = new InteractiveBuilder(sock)
  .setTitle('Judul').setBody('Isi').setFooter('Kaki')
  .setDocument({ url: './file.pdf' }, { fileName: 'file.pdf', mimetype: 'application/pdf' })
  .addReply('Ya', 'yes')
  .addList('Menu', [{ title: 'Utama', rows: [{ id: 'a', title: 'A' }] }])

msg.toSpec()               // spec biasa (aman diserialisasi / disimpan)
msg.toContent({ mentions }) // { mentions, interactive: spec } untuk sendMessage
await msg.send(jid, { quoted: m })
```

`CarouselBuilder.addCard()` menerima `InteractiveBuilder` atau spec biasa, lalu langsung memvalidasi media dan tombol.

## AIRich: `addButton` / `resolveButton`

```javascript
ai.addButton({ id: 'menu', text: 'Buka Menu' })
ai.addButton([{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }])
ai.buttons              // [{ id, text }, ...]
ai.resolveButton(msg)   // id atau undefined; menerima string, proto.Message, atau WAMessage
```

Rich response (`botForwardedMessage.richResponseMessage`) tidak punya primitive tombol yang membawa `id`. Karena itu `addButton` memakai primitive `GenAIFollowUpSuggestionPillPrimitive` yang sudah ada di `addSuggest`. Saat diketuk, klien mengirim teks tombol, lalu builder memetakan teks itu kembali ke `id`. Teks yang sama tidak boleh dipakai untuk dua `id` berbeda, termasuk di dalam satu batch array (`DuplicateIdError`). Peta teks → `id` hanya hidup di memori instance builder: setelah proses restart (atau dengan builder baru) balasan lama tidak bisa lagi dipetakan lewat `resolveButton()`, jadi simpan pasangan teks/`id`-nya sendiri bila perlu.

Media AIRich dari URL eksternal diteruskan apa adanya secara default. Re-host ke CDN WhatsApp bersifat opt-in: `ai.addImage(url, { resolveUrl: true })` atau `Toolkit.resolveMedia(client, url, 'image', { resolveUrl: true })`. Unduhan opt-in itu dijaga timeout (default 30 detik), batas ukuran (default 100 MB), dan pemblokiran host privat/internal termasuk setelah redirect; kegagalannya melempar error berkode `FETCH_*`, bukan hilang diam-diam. Opsi `fetchTimeoutMs`, `fetchMaxBytes`, dan `allowPrivateHosts` tersedia untuk kasus khusus.

## Context

```javascript
makeContextInfo({
  mentions: ['628…@s.whatsapp.net'],     // -> mentionedJid (duplikat dihapus)
  forwarded: true | 5,                    // -> isForwarded + forwardingScore
  externalAdReply: { title, body, sourceUrl, thumbnailUrl, mediaType: 'image', renderLargerThumbnail },
  newsletter: { jid: '…@newsletter', name, serverMessageId }, // -> forwardedNewsletterMessageInfo
  expiration: 86400,
  extra: { /* field ContextInfo lain */ }
})
```

## Respons

`parseInteractiveResponse(waMessage)` mengembalikan `null` atau `{ type, id, text, name?, params?, index?, cardIndex?, contextInfo? }`. Fungsi ini membuka wrapper `ephemeralMessage`, `viewOnceMessage*`, dan `documentWithCaptionMessage`. Jika `paramsJson` rusak, hasilnya `params: {}`, bukan exception.

## Ekstensi socket

Ekstensi ini ditambahkan oleh `makeWASocket` dan tidak pernah menimpa member socket yang sudah ada.

| Member | Keterangan |
| :--- | :--- |
| `react(key, emoji)` / `unreact(key)` | `sendMessage(key.remoteJid, { react })` dengan validasi key |
| `editMessage(key, content)` | `content` string atau objek, lalu dikirim dengan `{ ...content, edit: key }`. Menolak `fromMe: false` |
| `sendInteractive(jid, spec)` / `sendCarousel(jid, spec)` | alias untuk content key baru |
| `onEvent(name, handler)` | mengembalikan fungsi unsubscribe yang idempotent |
| `waitForEvent(name, predicate?, { timeoutMs = 60000, signal })` | resolve dengan payload. Reject saat timeout (`TIMEOUT`), abort (`ABORTED`), atau koneksi ditutup (`CONNECTION_CLOSED`). Listener selalu dilepas. `timeoutMs: 0` atau `Infinity` berarti tanpa timeout; nilai negatif/`NaN` ditolak |
| `waitForOpen(timeoutMs)` | langsung resolve jika sudah `open` |
| `connectionState` | `'connecting' \| 'open' \| 'close'`, diperbarui dari `connection.update` |
| `onButtonResponse(handler)` | `messages.upsert` → `parseInteractiveResponse`. Error dari handler dicatat lewat logger, tidak memutus loop |

## Error

`AdvancedMessageError extends TypeError` dengan properti `code` dan `path`. Daftar kode: `INVALID_ARGUMENT`, `TOO_LONG`, `TOO_FEW`, `TOO_MANY`, `INVALID_URL`, `INVALID_PHONE`, `INVALID_MEDIA`, `INVALID_JSON`, `INVALID_JID`, `DUPLICATE_ID`, `UNKNOWN_BUTTON_TYPE`, `MULTIPLE_MEDIA`, `MISSING_MEDIA`, `NO_UPLOADER`, `UPLOAD_FAILED`, `NO_SOCKET`, `NOT_FROM_ME`.

## Pengujian

`npm test` menjalankan `lib/cjs/Build/*.test.cjs` dan `npm run typecheck` memeriksa `index.d.ts` dengan `tsc --strict` (konfigurasi `tsconfig.json`). Test advanced meng-encode dan men-decode setiap payload memakai schema WAProto asli, menjalankan upload media lewat `prepareWAMessageMedia` asli dengan uploader palsu, dan memeriksa bahwa listener event dibersihkan. Pengiriman sungguhan ke server WhatsApp tidak termasuk dalam test otomatis.
