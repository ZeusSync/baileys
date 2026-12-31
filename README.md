<p align="center">
  <strong>WhatsApp Web API for Node.js</strong><br>
  CommonJS • WAProto • Native Flow • BloksWidget / A2UI schema
</p>

<p align="center">
  <img src="https://pixhost.top/uploads/rapSzuHy9OKZq8eRwx9U3hvfslkQJuoNA7bccA2B.jpg" alt="ZeusInvertos Baileys Thumbnail" width="100%" style="max-width: 800px; aspect-ratio: 16 / 9; object-fit: cover; border-radius: 8px;" />
</p>

<p align="center">
  <img alt="JavaScript" src="https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black">
  <img alt="Version 0.0.6" src="https://img.shields.io/badge/version-0.0.6-blue">
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-green">
</p>


`@zeusinvertos/baileys` adalah modifikasi Baileys berbasis WhiskeySockets/Baileys `7.0.0-rc14`. Paket ini mempertahankan API utama Baileys, menyediakan output CommonJS, serta menyertakan WAProto yang dapat digunakan dari kedua sistem module.

Dokumentasi ini mencakup API pengiriman pesan, seluruh keluarga tombol/interaktif yang tersedia di WAProto paket, socket grup/komunitas/channel, bisnis/katalog, chat, presence, privacy, serta jalur pengembangan source. Fitur tambahan distribusi ini mencakup metadata relay, `InteractiveMessage.BloksWidget` / A2UI, dan kompatibilitas CommonJS untuk WAProto.

> **Penting:** Dukungan schema protobuf tidak menjamin WhatsApp akan menerima atau menampilkan semua jenis pesan. Format payload, kebijakan server, versi WhatsApp, dan kompatibilitas perangkat tetap menentukan hasil akhirnya.

---

## Project Overview

ZeusInvertos Baileys is a community-maintained WhatsApp Web API package built on the WhiskeySockets/Baileys codebase. It provides a CommonJS-oriented distribution, direct WAProto access, and additional message-relay helpers for developers building Node.js applications.

### Highlights

| Area | Description |
| :--- | :--- |
| **Runtime** | Node.js 20+ with CommonJS entry points |
| **Messaging** | Text, media, documents, contacts, polls, reactions, and more |
| **Interactive messages** | Classic buttons, lists, Native Flow, and supported interactive schemas |
| **WAProto** | Direct access through the package's WAProto export |
| **Relay helpers** | Additional status and relay utilities documented in this README |
| **Compatibility** | Designed around the Baileys 7.0.0-rc14 API baseline |

> **Note:** Feature availability depends on the WhatsApp server, account eligibility, client version, and the exact payload schema. A protobuf definition being present does not guarantee that WhatsApp will accept or render that message type.

---

## Daftar Isi

- [Persyaratan](#persyaratan)
- [Instalasi](#instalasi)
- [CommonJS dan ESM](#commonjs-dan-esm)
- [Memulai Koneksi](#memulai-koneksi)
- [Auth State SQLite dan Cek Status Ban](#auth-state-sqlite-dan-cek-status-ban)
- [Mengirim Pesan](#mengirim-pesan)
- [Status WhatsApp: Broadcast, Private, dan Grup](#status-whatsapp-broadcast-private-dan-grup)
- [Referensi Lengkap Wrapper Pesan](#referensi-lengkap-wrapper-pesan)
- [Opsi Umum Pesan](#opsi-umum-pesan)
- [API Socket](#api-socket)
- [Relay WAProto](#relay-waproto)
- [Semua Tipe Tombol dan Pesan Interaktif](#semua-tipe-tombol-dan-pesan-interaktif)
- [Fitur Socket Baileys dan ZeusInvertos](#fitur-socket-baileys-dan-zeusinvertos)
- [Cara Membaca dan Mengembangkan Source Sampai ke Akar](#cara-membaca-dan-mengembangkan-source-sampai-ke-akar)
- [Catatan Kompatibilitas Fitur](#catatan-kompatibilitas-fitur)
- [Metadata Relay Otomatis](#metadata-relay-otomatis)
- [Build dari Source](#build-dari-source)
- [Struktur Direktori](#struktur-direktori)
- [Private Relay](#private-relay)
- [Troubleshooting](#troubleshooting)
- [Kredit dan Lisensi](#kredit-dan-lisensi)
- [Support, Updates, and Community](#support-updates-and-community)
- [Project Notes](#project-notes)
- [Additional APIs](#additional-apis)

---

## Persyaratan

- Node.js 20 atau lebih baru.
- npm.
- Koneksi internet untuk proses pairing dan koneksi WhatsApp.

---

## Instalasi

### Dari npm

```bash
npm install @zeusinvertos/baileys@0.0.6
```

### Menggunakan npm alias (kompatibilitas nama package)

Jika source bot masih menggunakan import `@whiskeysockets/baileys`, pasang paket ini dengan alias agar kode bot tidak perlu mengganti semua path import:

```bash
npm install "@whiskeysockets/baileys@npm:@zeusinvertos/baileys@0.0.6"
```

Setelah itu kode tetap menggunakan nama lama:

```javascript
const baileys = require('@whiskeysockets/baileys')
```

```javascript
import makeWASocket from '@whiskeysockets/baileys'
```

Alias hanya mengubah nama dependency yang dipakai project bot; API yang digunakan tetap API yang diekspor oleh paket ini.

---

## CommonJS dan ESM

Paket menggunakan conditional exports. Node.js akan memilih entry point sesuai cara import yang digunakan.

### CommonJS

```javascript
const baileys = require('@zeusinvertos/baileys')

const makeWASocket = baileys.default
const {
  useMultiFileAuthState,
  DisconnectReason,
  proto,
  generateWAMessageFromContent
} = baileys
```

### Mengimpor WAProto secara langsung

```javascript
// CommonJS
const { proto } = require('@zeusinvertos/baileys/WAProto')
```

Runtime WAProto pada rilis ini memakai `protobufjs` `8.8.x`. Pertahankan dependency major `8`; jangan memaksa `protobufjs` ke versi `7` karena generated schema terbaru memakai API runtime yang lebih baru.

---

## Memulai Koneksi

Contoh minimal CommonJS dengan multi-file authentication:

```javascript
const makeWASocket = require('@zeusinvertos/baileys').default
const {
  useMultiFileAuthState,
  DisconnectReason
} = require('@zeusinvertos/baileys')

async function startBot() {
  const { state, saveCreds } = await useMultiFileAuthState('./session')

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: true
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', ({ connection, lastDisconnect }) => {
    if (connection === 'open') {
      console.log('WhatsApp connected')
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode
      if (statusCode !== DisconnectReason.loggedOut) {
        startBot().catch(console.error)
      } else {
        console.log('Session logged out. Pair again to reconnect.')
      }
    }
  })

  return sock
}

startBot().catch(console.error)
```

> **Keamanan Session:** Simpan session dengan aman. Jangan unggah folder session, file kredensial, atau private key ke repository publik.

---

## Auth State SQLite dan Cek Status Ban

### `useSqliteAuthState`

Alternatif `useMultiFileAuthState` yang menyimpan creds dan Signal keys di satu file SQLite. Hasilnya sama, `{ state, saveCreds }`, ditambah `close()` untuk menutup file database. Driver dicari berurutan tanpa dependensi tambahan: `node:sqlite` bawaan Node.js 22.5+, lalu `better-sqlite3`, lalu `sqlite3` bila terpasang di project kamu. Bila tidak ada satu pun, error dilempar dengan pesan yang jelas.

```javascript
const makeWASocket = require('@zeusinvertos/baileys').default
const { useSqliteAuthState } = require('@zeusinvertos/baileys')

async function startBot() {
  // path file .db, atau folder (file auth.db dibuat di dalamnya)
  const { state, saveCreds, close } = await useSqliteAuthState('./session.db')

  const sock = makeWASocket({
    auth: state,
    printQRInTerminal: true
  })

  sock.ev.on('creds.update', saveCreds)
  return { sock, close }
}
```

Migrasi sesi lama `useMultiFileAuthState` (impor file `*.json` sekali, hanya bila database belum punya creds):

```javascript
const { state, saveCreds } = await useSqliteAuthState('./session.db', {
  migrateFromFolder: './session'
})
```

### `getBanDetails`

Cek status ban sebuah nomor WhatsApp tanpa login/pairing. Nomor boleh format `+628xxxxxxxxx`, `628xxxxxxxxx`, `08xxxxxxxxx`, atau JID `628xxxxxxxxx@s.whatsapp.net`.

```javascript
const { getBanDetails } = require('@zeusinvertos/baileys')

const hasil = await getBanDetails('628xxxxxxxxx')
console.log(hasil.status) // 'aktif' | 'terbanned' | 'diblokir' | 'dibatasi_sementara' | 'error'
console.log(hasil.isBanned)

if (hasil.isBanned) {
  console.log(hasil.banInfo.banType) // 'permanen' | 'sementara' | 'tidak diketahui'
  console.log(hasil.banInfo.violationType)
  console.log(hasil.banInfo.canAppeal)
  console.log(hasil.banInfo.banDate)
  console.log(hasil.banInfo.appealStatus)
}
```

---

## Mengirim Pesan

```javascript
await sock.sendMessage(jid, { text: 'Hello from ZeusInvertos Baileys' })
```

### Mengirim gambar

```javascript
await sock.sendMessage(jid, {
  image: { url: './image.jpg' },
  caption: 'Image caption'
})
```

### Mengirim lokasi

```javascript
await sock.sendMessage(jid, {
  location: {
    degreesLatitude: -6.732,
    degreesLongitude: 108.652
  }
})
```

### Mengirim lokasi dengan tombol

Thumbnail otomatis diunduh, di-resize `300×300`, lalu dikonversi ke JPEG menggunakan `jimp` `1.6.1`:

```javascript
await sock.sendMessage(jid, {
  buttonLocation: {
    caption: 'ZeusInvertos',
    footer: 'ZeusInvertos',
    title: 'ZeusInvertos',
    address: 'ZeusInvertos',
    thumbnail: 'https://files.catbox.moe/ioqml6.jpg',
    buttons: [
      {
        id: 'native_list',
        text: 'Pilih lokasi',
        type: 'single_select',
        params: {
          title: 'Pilih lokasi',
          sections: [
            {
              title: 'Daftar lokasi',
              rows: [
                { title: 'Lokasi 1', description: 'Contoh lokasi', id: 'lokasi_1' }
              ]
            }
          ]
        }
      },
      { id: 'info_lokasi', text: 'Info lokasi' }
    ]
  }
})
```

`buttonLocation` memakai koordinat latitude dan longitude `0`. Pasang dependency opsionalnya dengan:

```bash
npm install jimp@1.6.1
```

---

## Referensi Lengkap Wrapper Pesan

Semua wrapper pesan dikirim melalui satu pintu API:

```javascript
await sock.sendMessage(jid, content, options)
```

`content` menggunakan bentuk object. Untuk tipe pesan standar, wrapper ini meneruskan data ke generator pesan Baileys sehingga upload media, enkripsi, context info, dan pembentukan protobuf dikerjakan oleh library. `buttonLocation` dan `rawMessage` merupakan jalur tambahan khusus ZeusInvertos.

> Gunakan satu jenis payload utama per pemanggilan. Jangan menggabungkan `image`, `video`, `text`, dan jenis utama lain dalam satu object kecuali field tersebut memang merupakan opsi dari tipe yang sama (misalnya `caption` pada `image`/`video`).

### 1. Text

```javascript
await sock.sendMessage(jid, {
  text: 'Halo WhatsApp!'
})
```

Teks mendukung link preview otomatis, mention, context info, edit, dan view-once sesuai opsi yang dijelaskan di bawah.

### 2. Image

```javascript
await sock.sendMessage(jid, {
  image: { url: './gambar.jpg' }, // atau Buffer
  caption: 'Keterangan gambar',
  mimetype: 'image/jpeg'
})
```

### 3. Video

```javascript
await sock.sendMessage(jid, {
  video: { url: './video.mp4' },
  caption: 'Keterangan video',
  mimetype: 'video/mp4',
  gifPlayback: false
})
```

#### Video note / PTV

```javascript
await sock.sendMessage(jid, {
  video: { url: './video.mp4' },
  ptv: true
})
```

#### GIF playback

```javascript
await sock.sendMessage(jid, {
  video: { url: './animasi.mp4' },
  gifPlayback: true
})
```

### 4. Audio dan voice note

#### Audio biasa

```javascript
await sock.sendMessage(jid, {
  audio: { url: './audio.mp3' },
  mimetype: 'audio/mpeg',
  ptt: false
})
```

#### Voice note

```javascript
await sock.sendMessage(jid, {
  audio: { url: './voice.ogg' },
  mimetype: 'audio/ogg; codecs=opus',
  ptt: true
})
```

Opsional `seconds` dapat digunakan untuk menyertakan durasi audio.

### 5. Document

```javascript
await sock.sendMessage(jid, {
  document: { url: './laporan.pdf' },
  fileName: 'laporan.pdf',
  mimetype: 'application/pdf',
  caption: 'Dokumen terlampir'
})
```

### 6. Sticker

```javascript
await sock.sendMessage(jid, {
  sticker: { url: './sticker.webp' },
  isAnimated: false,
  width: 512,
  height: 512
})
```

Payload sticker sebaiknya berupa WebP yang sudah sesuai spesifikasi WhatsApp. Konversi gambar ke WebP bukan otomatis dijamin oleh wrapper ini.

#### Sticker pack (`stickerPacks`)

Kirim satu paket stiker sekaligus. Setiap stiker bisa berupa media mentah
(Buffer, `{ url: './sticker.webp' }`, atau URL) atau objek
`{ image, animated, emojis, accessibilityLabel, quality }`:

```javascript
await sock.sendMessage(jid, {
  stickerPacks: {
    name: 'Paket Revinza',
    publisher: 'Revinza',
    description: 'Paket stiker pertama',
    stickers: [
      { image: { url: './sticker1.webp' }, emojis: ['😀'] },
      { image: { url: './sticker2.png' }, emojis: ['🔥'], accessibilityLabel: 'Api' },
      { url: './sticker3.webp' }
    ]
    // trayIcon: { url: './tray.png' } // opsional, default dari stiker pertama
  }
})
```

Stiker yang sudah WebP langsung dipakai (metadata pack ditulis otomatis,
tanpa package tambahan). Gambar lain (PNG/JPG/GIF) dikonversi ke WebP
512x512 memakai package opsional `sharp` bila terpasang, atau binary
`ffmpeg`; video menjadi stiker animasi lewat `ffmpeg`. Ikon tray dibuat
dari stiker pertama (atau `trayIcon` bila diisi) sebagai PNG 96x96. Bila
konversi dibutuhkan tetapi `sharp` dan `ffmpeg` sama-sama tidak ada,
pengiriman gagal dengan error yang jelas.

### 7. Location

```javascript
await sock.sendMessage(jid, {
  location: {
    degreesLatitude: -6.200000,
    degreesLongitude: 106.816666,
    name: 'Jakarta',
    address: 'Indonesia'
  }
})
```

### 8. Button Location (wrapper khusus ZeusInvertos)

```javascript
await sock.sendMessage(jid, {
  buttonLocation: {
    caption: 'Pilih lokasi',
    footer: 'ZeusInvertos',
    title: 'Lokasi',
    address: 'Alamat lokasi',
    thumbnail: 'https://example.com/thumb.jpg',
    buttons: [
      {
        id: 'pilih_lokasi',
        text: 'Pilih lokasi',
        type: 'single_select',
        params: {
          title: 'Daftar lokasi',
          sections: [{
            title: 'Lokasi tersedia',
            rows: [
              { title: 'Lokasi A', description: 'Contoh', id: 'lokasi_a' }
            ]
          }]
        }
      },
      { id: 'detail_lokasi', text: 'Detail lokasi' }
    ]
  }
})
```

#### Ketentuan `buttonLocation`

- `caption` wajib; dipakai sebagai teks utama.
- `thumbnail` wajib dan dapat berupa URL, `Buffer`, atau `Uint8Array`.
- URL diunduh menggunakan `fetch` bawaan Node.js.
- Thumbnail diproses dengan `jimp@1.6.1`, di-resize ke `300 × 300`, lalu dikodekan menjadi JPEG `Buffer` untuk field protobuf `jpegThumbnail`.
- Latitude dan longitude ditetapkan ke `0` oleh wrapper ini.
- `buttons` wajib berupa array. `type: 'single_select'` membuat Native Flow `single_select`; tanpa `type` tersebut tombol menjadi tombol legacy biasa.
- `params` berisi parameter Native Flow dan diubah menjadi `paramsJson`.
- `footer`, `title`, dan `address` bersifat opsional.

Install dependency opsional:

```bash
npm install jimp@1.6.1
```

Jika muncul `Invalid media type`, periksa bahwa `jimp` terpasang, URL gambar dapat diakses, gambar benar-benar JPEG/PNG/WebP yang valid, dan jangan mengirim string URL langsung ke field `jpegThumbnail`. Wrapper melakukan proses tersebut sebelum membentuk protobuf.

### 9. Contacts

Satu atau beberapa kontak:

```javascript
await sock.sendMessage(jid, {
  contacts: {
    displayName: 'Kontak',
    contacts: [
      {
        displayName: 'Contoh User',
        vcard: 'BEGIN:VCARD\nVERSION:3.0\nFN:Contoh User\nTEL;type=CELL;type=VOICE;waid=6281234567890:+62 812-3456-7890\nEND:VCARD'
      }
    ]
  }
})
```

### 10. Poll

```javascript
await sock.sendMessage(jid, {
  poll: {
    name: 'Pilih jawaban',
    values: ['Pilihan A', 'Pilihan B', 'Pilihan C'],
    selectableCount: 1
  }
})
```

`selectableCount` menentukan berapa pilihan yang dapat dipilih. Poll menggunakan mekanisme secret/enkripsi yang ditangani generator jika tidak disediakan secara manual.

#### Kuis channel (quiz)

Tambahkan `correctAnswer` untuk mengubah poll menjadi kuis, misalnya untuk dikirim ke channel WhatsApp. Isi `correctAnswer` harus persis salah satu dari `values`. Kuis hanya bisa memilih satu jawaban, jadi `selectableCount` tidak perlu diisi (default `1`).

```javascript
await sock.sendMessage(channelJid, {
  poll: {
    name: 'Ibu kota Prancis?',
    values: ['Lyon', 'Paris'],
    correctAnswer: 'Paris'
  }
})
```

#### Image poll (poll dengan gambar)

Gunakan wrapper `imagePoll` untuk mengirim poll bertipe `IMAGE`. Setiap gambar akan diunggah sebagai media poll dan dikaitkan ke pesan poll induk secara otomatis. Minimal dua opsi diperlukan.

```javascript
await sock.sendMessage(jid, {
  imagePoll: {
    name: 'Pilih gambar favorit',
    selectableCount: 1,
    values: [
      {
        name: 'Gambar 1',
        image: { url: 'https://example.com/gambar-1.jpg' }
      },
      {
        name: 'Gambar 2',
        image: { url: 'https://example.com/gambar-2.jpg' }
      }
    ]
  }
})
```

`values[].image` menerima format media gambar Baileys (misalnya `{ url }`, `Buffer`, atau `Uint8Array`). `selectableCount` default ke `1`. `sendMessage` mengembalikan objek pesan poll induk; pesan gambar opsi dikirim sebagai pesan terkait.

#### Chat theme (tema chat)

Atur tema yang dilihat semua orang di grup atau chat pribadi dengan `chatTheme`. Isi minimal salah satu dari `colorScheme` atau `wallpaper`. Di grup yang hanya admin bisa edit info grup, pengirim harus admin.

```javascript
await sock.sendMessage(jid, {
  chatTheme: {
    colorScheme: 'Royal-Blue',
    wallpaper: { type: 'solid', color: '#112233', doodle: true }
  }
})

// hapus tema
await sock.sendMessage(jid, { chatTheme: false })
```

Pilihan `wallpaper`: `{ type: 'default' }`, `{ type: 'solid', color: '#RRGGBB' }`, `{ type: 'stock', id: 'wallpaper_sunset_001' }`, `{ type: 'animated', id: 'aurora' }`, atau `{ type: 'custom', image: { url: 'https://example.com/wallpaper.jpg' } }`.

Perubahan tema dari orang lain diterima lewat event `chat-theme.update`. `theme` bernilai `null` kalau tema dihapus.

```javascript
sock.ev.on('chat-theme.update', ({ id, author, timestamp, theme }) => {
  console.log(id, author, new Date(timestamp), theme)
})
```

### 11. Event

```javascript
await sock.sendMessage(jid, {
  event: {
    name: 'Pertemuan komunitas',
    description: 'Agenda bulanan',
    startDate: new Date('2026-12-01T10:00:00Z'),
    endDate: new Date('2026-12-01T11:00:00Z'),
    location: {
      degreesLatitude: -6.2,
      degreesLongitude: 106.8,
      name: 'Lokasi acara'
    },
    extraGuestsAllowed: true
  }
})
```

Field `startDate` wajib berupa `Date`. `endDate`, `description`, `location`, `call`, `isCancelled`, `isScheduleCall`, dan `extraGuestsAllowed` opsional sesuai schema.

### 12. Album

`album` merupakan metadata pembungkus untuk mengelompokkan media terkait. Kirim media dengan `albumParentKey` yang sesuai untuk mengaitkannya dengan pesan induk:

```javascript
const album = await sock.sendMessage(jid, {
  album: { expectedImageCount: 2, expectedVideoCount: 0 }
})

await sock.sendMessage(jid, {
  image: { url: './foto-1.jpg' },
  albumParentKey: album.key
})

await sock.sendMessage(jid, {
  image: { url: './foto-2.jpg' },
  albumParentKey: album.key
})
```

Perilaku pengelompokan album tetap bergantung pada dukungan protokol dan versi WhatsApp.

### 13. Reaction

```javascript
await sock.sendMessage(jid, {
  react: {
    text: '🔥',
    key: message.key
  }
})
```

Untuk menghapus reaction, gunakan `text: ''` dengan `key` pesan yang sama.

### 14. Forward

```javascript
await sock.sendMessage(jid, {
  forward: message
})
```

Opsi `force: true` memaksa pembuatan pesan forward ketika diperlukan:

```javascript
await sock.sendMessage(jid, {
  forward: message,
  force: true
})
```

### 15. Delete / revoke

```javascript
await sock.sendMessage(jid, {
  delete: message.key
})
```

Penghapusan pesan orang lain di grup membutuhkan hak admin dan tetap mengikuti aturan WhatsApp.

### 16. Edit pesan

Edit teks dengan menyertakan `key` pesan target:

```javascript
await sock.sendMessage(jid, {
  text: 'Teks yang sudah diperbarui',
  edit: message.key
})
```

### 17. Pin pesan

```javascript
await sock.sendMessage(jid, {
  pin: message.key,
  type: 1,
  time: 86400
})
```

`time` yang didukung wrapper: `86400` (24 jam), `604800` (7 hari), atau `2592000` (30 hari). `type` mengikuti enum `proto.PinInChat.Type` dari WAProto.

### 18. Group invite

```javascript
await sock.sendMessage(jid, {
  groupInvite: {
    jid: '120363000000000000@g.us',
    inviteCode: 'KODE_INVITE',
    inviteExpiration: 0,
    subject: 'Nama grup',
    text: 'Gabung ke grup kami'
  }
})
```

### 19. List reply dan button reply

Balasan dari list:

```javascript
await sock.sendMessage(jid, {
  listReply: {
    title: 'Pilihan A',
    rowId: 'pilihan_a'
  }
})
```

Balasan tombol:

```javascript
await sock.sendMessage(jid, {
  buttonReply: {
    displayText: 'Oke',
    id: 'aksi_oke',
    index: 0
  },
  type: 'plain'
})
```

`type` dapat berupa `plain` atau `template`.

### 20. Product

```javascript
await sock.sendMessage(jid, {
  product: {
    productId: 'PRODUCT_ID',
    title: 'Nama produk',
    description: 'Deskripsi produk',
    currencyCode: 'IDR',
    priceAmount1000: 100000,
    retailerId: 'SKU-001',
    url: 'https://example.com/produk',
    productImage: { url: './produk.jpg' }
  },
  businessOwnerJid: '628123456789@s.whatsapp.net',
  body: 'Informasi produk',
  footer: 'Toko'
})
```

Struktur `product` mengikuti schema WAProto yang digunakan versi paket. Nilai contoh harus diganti dengan data katalog bisnis yang valid.

Kartu produk interaktif, order, event, dan hasil polling juga bisa dikirim
langsung dengan bentuk handler-nya. `thumbnail` produk diupload otomatis,
`businessOwnerJid`/`sellerJid` default nomor bot sendiri, dan
`priceAmount`/`totalAmount` adalah nilai manusia (dikalikan 1000 ke proto):

```javascript
await sock.sendMessage(jid, {
  productMessage: {
    title: 'Nama produk',
    description: 'Deskripsi produk',
    productId: 'PRODUCT_ID',
    retailerId: 'SKU-001',
    priceAmount: 25000,
    currencyCode: 'IDR',
    thumbnail: { url: 'https://example.com/produk.jpg' },
    body: 'Informasi produk',
    footer: 'Revinza',
    buttons: [{
      name: 'cta_url',
      buttonParamsJson: JSON.stringify({ display_text: 'Beli', url: 'https://revinzabotz.eu.cc' })
    }]
  }
})

await sock.sendMessage(jid, {
  orderMessage: {
    orderTitle: 'Order Revinza',
    message: '2 item',
    itemCount: 2,
    totalAmount: 50000,
    totalCurrencyCode: 'IDR',
    status: 'ACCEPTED'
  }
})

await sock.sendMessage(jid, {
  eventMessage: {
    name: 'Meet',
    description: 'Diskusi',
    startTime: Date.now() + 3600000,
    location: { degreesLatitude: -6.2, degreesLongitude: 106.8, name: 'Jakarta' }
  }
})

await sock.sendMessage(jid, {
  pollResultMessage: {
    name: 'Pilih',
    pollVotes: [
      { optionName: 'A', optionVoteCount: 3 },
      { optionName: 'B', optionVoteCount: 1 }
    ]
  }
})
```

### 21. Share / request phone number

Bagikan nomor sendiri:

```javascript
await sock.sendMessage(jid, { sharePhoneNumber: true })
```

Minta nomor kontak:

```javascript
await sock.sendMessage(jid, { requestPhoneNumber: true })
```

Ketersediaan dan tampilan bergantung pada versi WhatsApp dan jenis chat.

### 22. Disappearing messages

```javascript
// Aktifkan durasi default
await sock.sendMessage(jid, { disappearingMessagesInChat: true })

// Nonaktifkan
await sock.sendMessage(jid, { disappearingMessagesInChat: false })

// Atur durasi dalam detik
await sock.sendMessage(jid, { disappearingMessagesInChat: 86400 })
```

### 23. Limit sharing

```javascript
await sock.sendMessage(jid, { limitSharing: true })
```

### 24. View once

Tambahkan `viewOnce: true` pada media yang mendukung:

```javascript
await sock.sendMessage(jid, {
  image: { url: './sekali-lihat.jpg' },
  caption: 'Hanya sekali lihat',
  viewOnce: true
})
```

### 25. Raw WAProto message

Untuk tipe protobuf yang belum memiliki shorthand, gunakan `rawMessage`. Ini juga merupakan jalur untuk payload interaktif custom, Native Flow, list/button legacy, dan tipe protobuf lain:

```javascript
const { proto } = require('@zeusinvertos/baileys')

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    extendedTextMessage: { text: 'Raw protobuf message' }
  })
})
```

Atau gunakan `generateWAMessageFromContent()` dan `relayMessage()` jika ingin mengontrol proses generate dan relay secara manual. Pastikan payload sesuai schema WAProto.

---

## Opsi Umum Pesan

Opsi berikut dapat digunakan pada `content` yang mendukungnya:

| Opsi | Kegunaan |
| :--- | :--- |
| `caption` | Caption media image/video/document. |
| `mimetype` | MIME type media. |
| `fileName` | Nama file document. |
| `ptt` | Kirim audio sebagai voice note. |
| `ptv` | Kirim video sebagai video note. |
| `gifPlayback` | Tandai video sebagai GIF playback. |
| `seconds` | Durasi audio. |
| `width`, `height` | Dimensi media. |
| `mentions` | Array JID yang disebut dalam teks. |
| `mentionAll` | Mention semua anggota grup jika didukung. |
| `contextInfo` | Context info WAProto tambahan. |
| `viewOnce` | Bungkus pesan sebagai view-once jika didukung. |
| `edit` | Key pesan yang akan diedit. |
| `albumParentKey` | Mengaitkan media ke pesan album induk. |
| `ai` | Meminta metadata bot/AI ZeusInvertos pada relay. |

Opsi generasi pesan sebagai argumen ketiga:

```javascript
await sock.sendMessage(jid, { text: 'Halo' }, {
  quoted: quotedMessage,
  ephemeralExpiration: 86400,
  messageId: 'CUSTOM_MESSAGE_ID'
})
```

`MiscMessageGenerationOptions` juga menyediakan `timestamp`, `mediaUploadTimeoutMs`, `statusJidList`, `backgroundColor`, `font`, `broadcast`, dan `additionalNodes`.

---

## API Socket

Socket mewarisi API utama Baileys dan menambahkan kelompok method untuk pesan, grup, komunitas, serta newsletter. Method yang paling sering dipakai:

| Kelompok | Method | Keterangan |
| :--- | :--- | :--- |
| **Pesan** | `sendMessage(jid, content, options)` | Generate dan kirim pesan biasa ke chat pribadi atau grup. |
| **RVO / View-Once** | `sock.rvo(jid, message, options)` | Buka / kirim ulang pesan sekali lihat (view-once) atau pesan yang didukung. |
| **Status** | `sendStatus(message, options)` | Relay status broadcast ke daftar penerima. |
| **Status** | `sendPrivateStatus(message, options)` | Relay private status dengan target include/exclude. |
| **Status grup** | `sendGroupStatus(jid, message, options)` | Kirim status ke grup memakai `groupStatusMessageV2`. |
| **Pesan** | `relayMessage(jid, message, options)` | Relay object WAProto yang sudah dibentuk. |
| **Pesan** | `readMessages(keys)` | Tandai pesan dibaca. |
| **Pesan** | `sendReceipt(jid, participant, ids, type)` | Kirim receipt. |
| **Pesan** | `updateMediaMessage(message)` | Perbarui media pesan yang memerlukan retry. |
| **Grup** | `groupCreate`, `groupLeave` | Buat/keluar grup. |
| **Grup** | `groupParticipantsUpdate` | Tambah, hapus, promosi, atau demosi peserta. |
| **Grup** | `groupUpdateSubject`, `groupUpdateDescription` | Ubah nama/deskripsi grup. |
| **Grup** | `groupInviteCode`, `groupRevokeInvite`, `groupAcceptInvite`, `groupGetInviteInfo` | Kelola undangan grup. |
| **Grup** | `groupSettingUpdate`, `groupToggleEphemeral` | Kelola pengaturan grup. |
| **Grup** | `groupRequestParticipantsList`, `groupRequestParticipantsUpdate` | Kelola permintaan bergabung. |
| **Komunitas** | `communityCreate`, `communityCreateGroup` | Buat komunitas/grup komunitas. |
| **Komunitas** | `communityLinkGroup`, `communityUnlinkGroup`, `communityFetchLinkedGroups` | Kelola grup tertaut. |
| **Komunitas** | `communityParticipantsUpdate`, `communityRequestParticipantsList`, `communityRequestParticipantsUpdate` | Kelola peserta/permintaan komunitas. |
| **Newsletter** | `newsletterCreate`, `newsletterDelete`, `newsletterMetadata` | Kelola channel/newsletter. |
| **Newsletter** | `newsletterFollow`, `newsletterUnfollow`, `newsletterMute`, `newsletterUnmute` | Follow dan pengaturan notifikasi. |
| **Newsletter** | `newsletterFetchMessages`, `newsletterReactMessage`, `newsletterSubscribers` | Ambil pesan, reaction, dan subscriber. |
| **Newsletter** | `newsletterUpdateName`, `newsletterUpdateDescription`, `newsletterUpdatePicture`, `newsletterRemovePicture` | Ubah profil newsletter. |

Untuk signature, tipe argumen, dan return type paling akurat, lihat deklarasi TypeScript yang dihasilkan di `lib/cjs/Types/` atau source terkait di `src/Socket/`. Tidak semua method tersedia pada semua versi server WhatsApp.

---

## Relay WAProto

Gunakan `proto.Message.fromObject()` untuk membentuk object sesuai schema protobuf sebelum melakukan relay.

```javascript
const { proto } = require('@zeusinvertos/baileys')

const content = proto.Message.fromObject({
  extendedTextMessage: {
    text: 'Pesan melalui WAProto'
  }
})

await sock.relayMessage(jid, content, {})
```

Jika membutuhkan ID pesan dan metadata hasil generator, gunakan `generateWAMessageFromContent()`:

```javascript
const {
  generateWAMessageFromContent
} = require('@zeusinvertos/baileys')

const generated = generateWAMessageFromContent(
  jid,
  {
    extendedTextMessage: {
      text: 'Pesan hasil generate'
    }
  },
  { userJid: sock.user.id }
)

await sock.relayMessage(jid, generated.message, {
  messageId: generated.key.id
})
```

Pastikan object yang diberikan sesuai dengan tipe pesan dan schema WAProto yang digunakan.

---

## Semua Tipe Tombol dan Pesan Interaktif

> **Penting:** `sendMessage()` tidak menyediakan shorthand khusus untuk seluruh jenis tombol WhatsApp. Untuk payload tombol/interaktif yang belum menjadi shorthand, gunakan `rawMessage` atau buat `proto.Message` lalu kirim dengan `relayMessage()`. Ini sengaja memberi akses ke schema WAProto tanpa mengarang API wrapper yang tidak tersedia.

### Peta tipe tombol

| Keluarga | WAProto | Isi / fungsi | Catatan |
| :--- | :--- | :--- | :--- |
| **Reply button klasik** | `buttonsMessage` | Tombol balasan sederhana | Format legacy; dukungan server dapat berubah. |
| **Response button** | `buttonsResponseMessage` | Balasan ketika tombol klasik dipilih | Umumnya pesan masuk, bukan payload yang dikirim bot. |
| **Template / hydrated buttons** | `templateMessage.hydratedTemplate` | Quick reply, URL, panggilan telepon | Menggunakan `hydratedButtons`. |
| **Four-row template** | `templateMessage.fourRowTemplate` | Tombol template non-hydrated | Schema legacy. |
| **List** | `listMessage` | Daftar section dan row | Format legacy. |
| **List response** | `listResponseMessage` | Jawaban dari pilihan list | Umumnya pesan masuk. |
| **Interactive Native Flow** | `interactiveMessage.nativeFlowMessage` | Tombol native flow modern | `name` + `buttonParamsJson`. |
| **Interactive response** | `interactiveResponseMessage` | Jawaban native flow | Umumnya pesan masuk. |
| **Carousel** | `interactiveMessage.carouselMessage` | Kartu interaktif berderet | Setiap kartu berupa `InteractiveMessage`. |
| **Shop storefront** | `interactiveMessage.shopStorefrontMessage` | Tautan/entry storefront | Perlu data bisnis yang valid. |
| **Collection** | `interactiveMessage.collectionMessage` | Koleksi katalog | Perlu dukungan katalog/bisnis. |
| **BloksWidget / A2UI** | `interactiveMessage.bloksWidget` | Widget berbasis data JSON | Schema tersedia di build ini; render bergantung klien. |

### 1. Tombol klasik (`buttonsMessage`)

```javascript
const { proto } = require('@zeusinvertos/baileys')

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    buttonsMessage: {
      contentText: 'Pilih tindakan',
      footerText: 'ZeusInvertos',
      headerType: proto.Message.ButtonsMessage.HeaderType.TEXT,
      text: 'Menu',
      buttons: [
        {
          buttonId: 'btn_1',
          buttonText: { displayText: 'Pilihan 1' },
          type: proto.Message.ButtonsMessage.Button.Type.RESPONSE
        },
        {
          buttonId: 'btn_2',
          buttonText: { displayText: 'Pilihan 2' },
          type: proto.Message.ButtonsMessage.Button.Type.RESPONSE
        }
      ]
    }
  })
})
```

Header `buttonsMessage` menurut schema paket: `EMPTY`, `TEXT`, `DOCUMENT`, `IMAGE`, `VIDEO`, dan `LOCATION`. Media/header harus diisi sesuai jenisnya. Tombol klasik adalah format lama dan mungkin tidak ditampilkan pada semua versi WhatsApp.

### 2. Template buttons: quick reply, URL, dan call

```javascript
const { proto } = require('@zeusinvertos/baileys')

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    templateMessage: {
      hydratedTemplate: {
        hydratedTitleText: 'ZeusInvertos',
        hydratedContentText: 'Pilih cara menghubungi kami',
        hydratedFooterText: 'Contoh template',
        hydratedButtons: [
          {
            index: 0,
            quickReplyButton: {
              displayText: 'Balas cepat',
              id: 'quick_reply_1'
            }
          },
          {
            index: 1,
            urlButton: {
              displayText: 'Buka website',
              url: 'https://example.com'
            }
          },
          {
            index: 2,
            callButton: {
              displayText: 'Telepon',
              phoneNumber: '+6281234567890'
            }
          }
        ]
      }
    }
  })
})
```

Schema hydrated button yang tersedia: `quickReplyButton`, `urlButton`, dan `callButton`. URL dan nomor telepon harus valid. Template merupakan format lama; penerimaan server tidak dijamin.

### 3. List message (`listMessage`)

```javascript
const { proto } = require('@zeusinvertos/baileys')

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    listMessage: {
      title: 'Menu utama',
      description: 'Pilih salah satu menu',
      buttonText: 'Lihat menu',
      footerText: 'ZeusInvertos',
      listType: proto.Message.ListMessage.ListType.SINGLE_SELECT,
      sections: [
        {
          title: 'Kategori',
          rows: [
            { title: 'Produk', description: 'Lihat produk', rowId: 'produk' },
            { title: 'Bantuan', description: 'Hubungi bantuan', rowId: 'bantuan' }
          ]
        }
      ]
    }
  })
})
```

List legacy menggunakan `sections[].rows[]`. Respons pilihan biasanya diterima sebagai `listResponseMessage` dan dapat dibaca dari `message.listResponseMessage` setelah unwrap pesan.

### 4. Interactive Native Flow

Native Flow menggunakan `interactiveMessage` dengan `header`, `body`, `footer`, dan `nativeFlowMessage`. Setiap tombol memiliki `name` dan `buttonParamsJson` (JSON string).

```javascript
const { proto } = require('@zeusinvertos/baileys')

const nativeButtons = [
  {
    name: 'quick_reply',
    buttonParamsJson: JSON.stringify({ display_text: 'Ya', id: 'yes' })
  },
  {
    name: 'cta_url',
    buttonParamsJson: JSON.stringify({
      display_text: 'Buka website',
      url: 'https://example.com',
      merchant_url: 'https://example.com'
    })
  },
  {
    name: 'cta_call',
    buttonParamsJson: JSON.stringify({ display_text: 'Telepon', phone_number: '+6281234567890' })
  },
  {
    name: 'copy_code',
    buttonParamsJson: JSON.stringify({ display_text: 'Salin kode', copy_code: 'LEPZ-2026' })
  }
]

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    interactiveMessage: {
      header: { title: 'ZeusInvertos', hasMediaAttachment: false },
      body: { text: 'Pilih tindakan di bawah.' },
      footer: { text: 'Native Flow' },
      nativeFlowMessage: {
        messageVersion: 1,
        buttons: nativeButtons
      }
    }
  })
})
```

Nama aksi Native Flow yang sering dijumpai antara lain:

| `name` | Kegunaan | Contoh parameter penting |
| :--- | :--- | :--- |
| `quick_reply` | Balasan cepat | `display_text`, `id` |
| `cta_url` | Membuka URL | `display_text`, `url`, `merchant_url` |
| `cta_call` | Memulai panggilan telepon | `display_text`, `phone_number` |
| `copy_code` | Menyalin kode | `display_text`, `copy_code` |
| `single_select` | Membuka daftar pilihan | `title`, `sections`, `rows` |
| `address_message` | Meminta/mengirim alur alamat | Parameter sesuai skema klien |
| `send_location` | Meminta/mengirim lokasi | Parameter sesuai skema klien |
| `open_webview` | Membuka webview | URL dan konfigurasi webview sesuai klien |

Daftar di atas adalah nama aksi yang dikenal, bukan jaminan semuanya aktif di setiap akun/versi WhatsApp. Nama aksi dan JSON parameter merupakan kontrak sisi klien/server yang dapat berubah. Gunakan payload yang sesuai dengan aplikasi target.

### 5. Native Flow `single_select`

```javascript
const { proto } = require('@zeusinvertos/baileys')

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    interactiveMessage: {
      body: { text: 'Pilih salah satu item:' },
      footer: { text: 'Daftar pilihan' },
      nativeFlowMessage: {
        messageVersion: 1,
        buttons: [{
          name: 'single_select',
          buttonParamsJson: JSON.stringify({
            title: 'Pilih item',
            sections: [{
              title: 'Pilihan tersedia',
              rows: [
                { title: 'Item A', description: 'Keterangan A', id: 'item_a' },
                { title: 'Item B', description: 'Keterangan B', id: 'item_b' }
              ]
            }]
          })
        }]
      }
    }
  })
})
```

### 6. Interactive header dengan gambar / video / dokumen / lokasi

`InteractiveMessage.Header` pada schema paket dapat memuat `title`, `subtitle`, `hasMediaAttachment`, dan salah satu media: `imageMessage`, `videoMessage`, `documentMessage`, `locationMessage`, `productMessage`, atau `jpegThumbnail`. Untuk media terenkripsi, jangan mengisi object media mentah dengan URL saja. Buat payload media menggunakan generator/upload media Baileys terlebih dahulu, atau gunakan `sendMessage()` standar untuk mengirim media biasa.

### 7. Carousel interaktif

`carouselMessage.cards` berisi array `InteractiveMessage`. Contoh struktur (card di bawah hanya menunjukkan susunan schema; media attachment harus sudah disiapkan sebagai payload WAProto yang valid):

```javascript
const { proto } = require('@zeusinvertos/baileys')

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    interactiveMessage: {
      body: { text: 'Produk pilihan' },
      carouselMessage: {
        cards: [
          {
            header: { title: 'Produk A', hasMediaAttachment: false },
            body: { text: 'Deskripsi produk A' },
            footer: { text: 'ZeusInvertos' },
            nativeFlowMessage: {
              messageVersion: 1,
              buttons: [{
                name: 'quick_reply',
                buttonParamsJson: JSON.stringify({ display_text: 'Pilih A', id: 'produk_a' })
              }]
            }
          },
          {
            header: { title: 'Produk B', hasMediaAttachment: false },
            body: { text: 'Deskripsi produk B' },
            footer: { text: 'ZeusInvertos' },
            nativeFlowMessage: {
              messageVersion: 1,
              buttons: [{
                name: 'quick_reply',
                buttonParamsJson: JSON.stringify({ display_text: 'Pilih B', id: 'produk_b' })
              }]
            }
          }
        ]
      }
    }
  })
})
```

### 8. Shop storefront dan collection

Schema `InteractiveMessage` menyediakan `shopStorefrontMessage` (`id`, `surface`, `messageVersion`) dan `collectionMessage`. Keduanya adalah pesan katalog/bisnis; bukan pengganti `listMessage`. Gunakan ID katalog/collection yang benar dari akun bisnis. Bentuk schema tersedia, tetapi validitas ID, kelayakan akun, dan rendering ditentukan WhatsApp.

### 9. BloksWidget / A2UI

```javascript
const { proto } = require('@zeusinvertos/baileys')

const a2ui = {
  version: 'v0.9',
  createSurface: {
    surfaceId: 'surface_demo',
    catalogId: 'https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json',
    components: [
      { id: 'root', component: 'Column', children: ['heading'] },
      { id: 'heading', component: 'Text', text: 'Halo dari A2UI', variant: 'body' }
    ]
  }
}

await sock.sendMessage(jid, {
  rawMessage: proto.Message.fromObject({
    interactiveMessage: {
      body: { text: 'Pesan widget' },
      bloksWidget: {
        uuid: '11b83b07-c8c6-46ca-9168-8e7a4f767057',
        data: JSON.stringify(a2ui),
        type: 'im_a2ui',
        fallback: ''
      }
    }
  })
})
```

### 10. Button location wrapper ZeusInvertos

Wrapper mudah `buttonLocation` sudah menjadi shorthand khusus ZeusInvertos. Thumbnail URL/Buffer diproses menjadi JPEG thumbnail `300×300` dan koordinat diset `0, 0`. Contoh lengkap ada pada bagian [Button Location (wrapper khusus ZeusInvertos)](#8-button-location-wrapper-khusus-zeusinvertos). Ini bukan pengganti semua jenis `InteractiveMessage`.

### 11. Membaca respons tombol

Respons tombol merupakan pesan masuk. Setelah pesan di-unwrap (misalnya dengan `normalizeMessageContent()` atau helper pemroses pesan), periksa field yang relevan:

```javascript
const msg = message.message

const buttonId = msg?.buttonsResponseMessage?.selectedButtonId
const listRowId = msg?.listResponseMessage?.singleSelectReply?.selectedRowId
const nativeReply = msg?.interactiveResponseMessage?.nativeFlowResponseMessage

if (buttonId) console.log('Button:', buttonId)
if (listRowId) console.log('List row:', listRowId)
if (nativeReply) {
  console.log('Native Flow name:', nativeReply.name)
  console.log('Native Flow params:', nativeReply.paramsJson)
}
```

Pesan dapat terbungkus `ephemeralMessage`, `viewOnceMessage`, `documentWithCaptionMessage`, atau wrapper lain. Gunakan `normalizeMessageContent()` sebelum membaca field jika pesan berasal dari event mentah.

### 12. Ringkasan jalur pengiriman

| Kebutuhan | Jalur yang digunakan |
| :--- | :--- |
| Text/media/lokasi/poll/event standar | `sock.sendMessage(jid, content)` |
| Buka / kirim ulang pesan sekali lihat (RVO) | `sock.rvo(jid, message, options)` |
| Button location sederhana | `sock.sendMessage(jid, { buttonLocation: ... })` |
| Buttons/list/template/interaktif custom | `sock.sendMessage(jid, { rawMessage: proto.Message.fromObject(...) })` |
| Payload protobuf yang sudah dibangun | `sock.relayMessage(jid, message, options)` |
| Generate key + message sebelum relay | `generateWAMessageFromContent()` lalu `relayMessage()` |

---

## Fitur Socket Baileys dan ZeusInvertos

Bagian ini merangkum kelompok fitur yang benar-benar ada pada source paket. API tingkat rendah, event, dan beberapa fitur server dapat memerlukan konfigurasi atau hak akun tertentu. Untuk signature TypeScript yang presisi, source `src/Socket/` dan deklarasi `lib/*/Types/` tetap menjadi rujukan.

### 1. Koneksi, autentikasi, dan sesi

- Koneksi WhatsApp Web melalui WebSocket dan Noise protocol.
- QR pairing dan pairing code.
- Multi-device authentication dan penyimpanan kredensial.
- `useMultiFileAuthState()` untuk penyimpanan kredensial multi-file.
- `useSqliteAuthState()` untuk penyimpanan kredensial satu file SQLite.
- `getBanDetails()` untuk cek status ban nomor tanpa login.
- Penyimpanan key Signal, pre-key, signed pre-key, session, dan sender-key.
- Reconnect, keep-alive, connection timeout, query timeout.
- Device/browser identity dan companion registration.
- LID/PN mapping dan addressing mode.
- History sync, app-state sync, patch resync, dirty-bit handling.
- Message retry manager dan placeholder resend cache.

Contoh event dasar:

```javascript
sock.ev.on('connection.update', update => console.log(update))
sock.ev.on('creds.update', saveCreds)
sock.ev.on('messages.upsert', ({ messages, type }) => {
  console.log('Incoming:', type, messages.length)
})
sock.ev.on('messages.update', updates => console.log(updates))
sock.ev.on('groups.update', updates => console.log(updates))
sock.ev.on('group-participants.update', update => console.log(update))
sock.ev.on('presence.update', update => console.log(update))
```

### 2. Pesan dan media

- Generate dan relay pesan, text, quote, mention, link preview.
- Image, video, GIF playback, PTV/video note, audio, PTT/voice note, document, sticker.
- Location dan live location (melalui tipe protobuf yang sesuai).
- Contact/vCard, contacts array.
- Poll creation dan poll vote/result processing.
- Event creation, event response/update.
- Album/extended album metadata.
- Reaction, edit, revoke/delete, forward, pin.
- View once, ephemeral/disappearing messages, limit sharing.
- Group invite message, product, order, catalog, list, template, buttons, interactive/native flow melalui WAProto.
- Media upload/download, media re-upload, decryption, thumbnail, media retry.
- Quoted messages, context info, message secret, status broadcast.

### 3. Grup

| Method | Kegunaan |
| :--- | :--- |
| `groupCreate(subject, participants)` | Membuat grup. |
| `groupLeave(jid)` | Keluar grup. |
| `groupMetadata(jid)` | Mengambil metadata grup. |
| `groupFetchAllParticipating()` | Mengambil grup yang diikuti. |
| `groupUpdateSubject(jid, subject)` | Mengubah nama grup. |
| `groupUpdateDescription(jid, description)` | Mengubah deskripsi. |
| `groupParticipantsUpdate(jid, participants, action)` | Add/remove/promote/demote peserta. |
| `groupInviteCode(jid)` | Mengambil kode undangan. |
| `groupRevokeInvite(jid)` | Membuat kode undangan lama tidak berlaku. |
| `groupAcceptInvite(code)` | Bergabung dengan kode undangan. |
| `groupGetInviteInfo(code)` | Memeriksa informasi undangan. |
| `groupRevokeInviteV4(groupJid, invitedJid)` | Membatalkan undangan V4. |
| `groupAcceptInviteV4(inviteMessage)` | Menerima undangan V4 dari pesan undangan. |
| `groupToggleEphemeral(jid, seconds)` | Mengatur pesan sementara. |
| `groupSettingUpdate(jid, setting)` | Mengatur announcement/locked. |
| `groupMemberAddMode(jid, mode)` | Mengatur siapa yang dapat menambahkan anggota. |
| `groupJoinApprovalMode(jid, mode)` | Mengaktifkan/menonaktifkan persetujuan masuk. |
| `groupRequestParticipantsList(jid)` | Melihat permintaan bergabung. |
| `groupRequestParticipantsUpdate(jid, participants, action)` | Menyetujui/menolak permintaan. |

Contoh:

```javascript
const group = await sock.groupCreate('Grup Baru', ['628123456789@s.whatsapp.net'])
await sock.groupUpdateSubject(group.id, 'Nama Baru')
await sock.groupParticipantsUpdate(group.id, ['628123456789@s.whatsapp.net'], 'promote')
const inviteCode = await sock.groupInviteCode(group.id)
```

`action` peserta umumnya `add`, `remove`, `promote`, atau `demote`. Operasi tertentu memerlukan admin.

### 4. Community

| Method | Kegunaan |
| :--- | :--- |
| `communityCreate(subject, description)` | Membuat komunitas. |
| `communityCreateGroup(subject, participants, parentCommunityJid)` | Membuat grup di komunitas. |
| `communityMetadata(jid)` | Mengambil metadata komunitas. |
| `communityFetchAllParticipating()` | Mengambil komunitas yang diikuti. |
| `communityLeave(jid)` | Keluar komunitas. |
| `communityUpdateSubject(jid, subject)` | Mengubah nama. |
| `communityUpdateDescription(jid, description)` | Mengubah deskripsi. |
| `communityLinkGroup(communityJid, groupJid)` | Menautkan grup. |
| `communityUnlinkGroup(communityJid, groupJid)` | Melepas tautan grup. |
| `communityFetchLinkedGroups(jid)` | Mengambil grup tertaut. |
| `communityParticipantsUpdate(jid, participants, action)` | Mengubah peserta. |
| `communityInviteCode(jid)` / `communityRevokeInvite(jid)` | Mengelola undangan. |
| `communityAcceptInvite(code)` / `communityGetInviteInfo(code)` | Bergabung/periksa undangan. |
| `communityRevokeInviteV4()` / `communityAcceptInviteV4()` | Operasi undangan V4. |
| `communityToggleEphemeral(jid, seconds)` | Mengatur pesan sementara. |
| `communitySettingUpdate(jid, setting)` | Mengubah pengaturan komunitas. |
| `communityMemberAddMode(jid, mode)` | Mengatur mode penambahan anggota. |
| `communityJoinApprovalMode(jid, mode)` | Mengatur persetujuan anggota. |
| `communityRequestParticipantsList(jid)` | Daftar permintaan bergabung. |
| `communityRequestParticipantsUpdate(jid, participants, action)` | Approve/reject permintaan. |

Contoh:

```javascript
const community = await sock.communityCreate('Komunitas', 'Deskripsi komunitas')
const groups = await sock.communityFetchLinkedGroups(community.id)
```

### 5. Channel / Newsletter

Pada implementasi ini, istilah API yang digunakan adalah `newsletter*`. Channel WhatsApp biasanya memiliki JID berakhiran `@newsletter`.

| Method | Kegunaan |
| :--- | :--- |
| `newsletterCreate(name, description?)` | Membuat channel/newsletter. |
| `newsletterUpdate(jid, updates)` | Memperbarui metadata menggunakan object update. |
| `newsletterMetadata('jid' \| 'invite', key)` | Mengambil metadata dari JID atau invite key. |
| `newsletterSubscribers(jid)` | Mengambil jumlah subscriber. |
| `newsletterFollow(jid)` | Follow channel. |
| `newsletterUnfollow(jid)` | Unfollow channel. |
| `newsletterMute(jid)` | Mute notifikasi. |
| `newsletterUnmute(jid)` | Unmute notifikasi. |
| `newsletterUpdateName(jid, name)` | Mengubah nama. |
| `newsletterUpdateDescription(jid, description)` | Mengubah deskripsi. |
| `newsletterUpdatePicture(jid, media)` | Mengubah foto channel. |
| `newsletterRemovePicture(jid)` | Menghapus foto channel. |
| `newsletterFetchMessages(jid, count, since, after)` | Mengambil pesan channel. |
| `newsletterReactMessage(jid, serverId, reaction?)` | Memberi/menghapus reaction pesan channel. |
| `subscribeNewsletterUpdates(jid)` | Subscribe live updates. |
| `newsletterAdminCount(jid)` | Mengambil jumlah admin. |
| `newsletterChangeOwner(jid, newOwnerJid)` | Mengubah pemilik. |
| `newsletterDemote(jid, userJid)` | Menurunkan admin. |
| `newsletterDelete(jid)` | Menghapus channel (izin owner diperlukan). |

Contoh penggunaan:

```javascript
const channel = await sock.newsletterCreate('Channel ZeusInvertos', 'Update project')
const jid = channel.id

await sock.newsletterFollow(jid)
const metadata = await sock.newsletterMetadata('jid', jid)
const subscribers = await sock.newsletterSubscribers(jid)
await sock.newsletterMute(jid)
await sock.newsletterUnmute(jid)

// Ubah profil channel
await sock.newsletterUpdateName(jid, 'ZeusInvertos News')
await sock.newsletterUpdateDescription(jid, 'Berita dan update')
await sock.newsletterUpdatePicture(jid, { url: './channel.jpg' })

// Ambil pesan dan react ke pesan channel
const messages = await sock.newsletterFetchMessages(jid, 20, 0, 0)
await sock.newsletterReactMessage(jid, 'SERVER_MESSAGE_ID', '🔥')
// Hapus reaction dengan tidak mengirim argumen reaction
await sock.newsletterReactMessage(jid, 'SERVER_MESSAGE_ID')

// Live update
const live = await sock.subscribeNewsletterUpdates(jid)
console.log(metadata, subscribers, messages, live)
```

Untuk lookup via invite:

```javascript
const metadata = await sock.newsletterMetadata('invite', 'INVITE_CODE')
```

Perubahan owner/admin dan delete bersifat sensitif serta bergantung role akun dan dukungan server.

### 6. Chat, kontak, label, dan quick reply

| Method | Kegunaan |
| :--- | :--- |
| `chatModify(mod, jid)` | Mengubah status chat, misalnya archive, pin, mute, mark read sesuai patch yang didukung. |
| `cleanDirtyBits(type)` | Membersihkan dirty state setelah sinkronisasi. |
| `addOrEditContact(contact)` | Menambah/memperbarui kontak. |
| `removeContact(jid)` | Menghapus kontak. |
| `addLabel(label)` | Membuat/menambahkan label. |
| `addChatLabel(jid, labelId)` | Menambahkan label ke chat. |
| `removeChatLabel(jid, labelId)` | Menghapus label dari chat. |
| `addMessageLabel(jid, messageId, labelId)` | Menambahkan label ke pesan. |
| `removeMessageLabel(jid, messageId, labelId)` | Menghapus label dari pesan. |
| `star jid/message via star()` | Menandai/batal menandai pesan. |
| `addOrEditQuickReply(quickReply)` | Menambah/mengubah quick reply bisnis. |
| `removeQuickReply(id)` | Menghapus quick reply. |

Struktur parameter `chatModify`, label, dan quick reply mengikuti tipe di `src/Types/Chat.ts` dan `src/Types/Socket.ts`; gunakan tipe tersebut untuk object patch yang tepat.

### 7. Profil, presence, privacy, dan blocklist

| Method | Kegunaan |
| :--- | :--- |
| `sendPresenceUpdate(type, jid?)` | Mengatur presence seperti available/unavailable/composing/recording/paused. |
| `presenceSubscribe(jid)` | Subscribe presence kontak. |
| `profilePictureUrl(jid, type?)` | Mengambil URL foto profil. |
| `fetchBlocklist()` | Mengambil daftar blokir. |
| `updateBlockStatus(jid, action)` | Block/unblock kontak. |
| `fetchStatus(jid)` | Mengambil status/about. |
| `fetchDisappearingDuration(jid)` | Mengambil durasi pesan sementara. |
| `updateProfilePicture(jid, image)` | Mengubah foto profil. |
| `removeProfilePicture()` | Menghapus foto profil. |
| `updateProfileStatus(text)` | Mengubah about/status. |
| `updateProfileName(name)` | Mengubah nama profil. |
| `fetchPrivacySettings(force?)` | Mengambil pengaturan privasi. |
| `updateDisableLinkPreviewsPrivacy(value)` | Privasi link preview. |
| `updateCallPrivacy(value)` | Privasi panggilan. |
| `updateMessagesPrivacy(value)` | Privasi pesan. |
| `updateLastSeenPrivacy(value)` | Privasi last seen. |
| `updateOnlinePrivacy(value)` | Privasi online. |
| `updateProfilePicturePrivacy(value)` | Privasi foto profil. |
| `updateStatusPrivacy(value)` | Privasi status. |
| `updateReadReceiptsPrivacy(value)` | Privasi read receipts. |
| `updateGroupsAddPrivacy(value)` | Siapa yang dapat menambahkan ke grup. |
| `updateDefaultDisappearingMode(value)` | Durasi default pesan sementara. |
| `getPrivacySettings(jid, features?)` | Mengambil pengaturan privasi user via MEX (`xwa2_fetch_wa_users`). |
| `setPrivacySetting(feature, setting)` | Mengatur satu fitur privasi via MEX, mis. `setPrivacySetting('LAST_SEEN', 'CONTACTS')`. |
| `updateTextStatus(text, emoji?)` | Mengubah text status (About) sendiri via MEX, emoji opsional. |
| `getTextStatusList(jids, lastUpdateTime?)` | Mengambil text status (About) daftar JID via MEX. |

Contoh presence:

```javascript
await sock.sendPresenceUpdate('available')
await sock.sendPresenceUpdate('composing', jid)
await sock.sendPresenceUpdate('recording', jid)
await sock.sendPresenceUpdate('paused', jid)
```

Contoh privacy dan text status via MEX:

```javascript
// Ambil pengaturan privasi user (features opsional untuk membatasi fitur)
const privacy = await sock.getPrivacySettings('6281234567890@s.whatsapp.net')
const lastSeen = await sock.getPrivacySettings('6281234567890@s.whatsapp.net', ['LAST_SEEN', 'ONLINE'])

// Atur satu fitur privasi.
// feature: 'LAST_SEEN' | 'ONLINE' | 'PROFILE_PHOTO' | 'STATUS' | 'READ_RECEIPTS'
//          | 'GROUPS' | 'CALLS' | 'SCREENSHOT' | 'LIVE_LOCATION'
// setting: 'ALL' | 'CONTACTS' | 'CONTACT_BLACKLIST' | 'NONE'
await sock.setPrivacySetting('LAST_SEEN', 'CONTACTS')
await sock.setPrivacySetting('PROFILE_PHOTO', 'ALL')

// Text status (About) sendiri, emoji opsional
await sock.updateTextStatus('Halo, ini About saya')
await sock.updateTextStatus('Sibuk', '🔥')

// Text status (About) beberapa user sekaligus
const statuses = await sock.getTextStatusList([
  '6281234567890@s.whatsapp.net',
  '6289876543210@s.whatsapp.net'
])
```

Keempat method di atas memakai MEX (`w:mex`) dan mengembalikan payload mentah
dari server; method IQ lama seperti `fetchPrivacySettings()` dan
`updateLastSeenPrivacy(value)` tetap tersedia dan tidak berubah.

### 8. WhatsApp Business dan katalog

| Method | Kegunaan |
| :--- | :--- |
| `getBusinessProfile(jid)` | Mengambil profil bisnis. |
| `updateBussinesProfile(profile)` | Memperbarui profil bisnis (nama method mengikuti ejaan source). |
| `updateCoverPhoto(media)` | Mengubah cover photo bisnis. |
| `removeCoverPhoto()` | Menghapus cover photo. |
| `getCatalog(jid, options?)` | Mengambil katalog produk. |
| `getCollections(jid, limit?)` | Mengambil koleksi katalog. |
| `productCreate(product)` | Membuat produk. |
| `productUpdate(product)` | Memperbarui produk. |
| `productDelete(productIds)` | Menghapus produk. |
| `getOrderDetails(orderId, token)` | Mengambil detail pesanan. |

Fitur katalog memerlukan akun bisnis dan data produk valid. Field `product` mengikuti schema WAProto dan tipe `WASendableProduct`.

### 9. Calls dan bot discovery

- `createCallLink(type, event?)` membuat link panggilan untuk tipe media yang didukung.
- `getBotListV2()` mengambil daftar bot dari endpoint WhatsApp yang digunakan implementasi.
- Call link dan bot discovery bergantung dukungan server, rollout akun, serta region.

Contoh:

```javascript
const call = await sock.createCallLink('video')
console.log(call)
```

Periksa signature TypeScript untuk parameter event dan nilai return sesuai versi package.

### 10. API transport dan utilitas socket tingkat rendah

Socket juga mengekspos primitive protokol untuk integrasi lanjutan, termasuk `query`, `sendNode`, `sendRawMessage`, `waitForMessage`, `generateMessageTag`, `isWsOpen`, `ws`, `ev`, `authState`, `signalRepository`, `logger`, serta mutex internal. Tidak semua primitive ditujukan sebagai API aplikasi sehari-hari. Mengirim binary node/raw frame yang tidak valid dapat memutus koneksi atau merusak sinkronisasi.

### 11. Event emitter

Event penting yang lazim digunakan:

| Event | Kegunaan |
| :--- | :--- |
| `connection.update` | QR, pairing, connecting/open/close. |
| `creds.update` | Kredensial berubah; simpan dengan `saveCreds`. |
| `messages.upsert` | Pesan baru/hasil history sync. |
| `messages.update` | Update status/isi pesan. |
| `messages.delete` | Pesan dihapus. |
| `message-receipt.update` | Receipt/delivery/read. |
| `groups.upsert` / `groups.update` | Grup dibuat/metadata berubah. |
| `group-participants.update` | Peserta grup berubah. |
| `chats.upsert` / `chats.update` / `chats.delete` | Perubahan chat. |
| `contacts.upsert` / `contacts.update` | Perubahan kontak. |
| `presence.update` | Presence kontak. |
| `blocklist.set` / `blocklist.update` | Blocklist berubah. |
| `labels.edit` / `labels.association` | Perubahan label. |
| `newsletter.*` updates | Update channel/newsletter jika dipancarkan oleh server dan versi source. |

Nama dan payload event dapat berbeda sesuai event yang benar-benar dipancarkan oleh versi Baileys upstream. Periksa `src/Types/Events.ts` untuk definisi lengkap.

---

## Cara Membaca dan Mengembangkan Source Sampai ke Akar

- `src/Socket/socket.ts` — transport WebSocket, Noise, query, connection lifecycle.
- `src/Socket/chats.ts` — chat, presence, profile, privacy, labels, contact, quick reply.
- `src/Socket/messages-send.ts` — `sendMessage`, generate, relay, upload, metadata tambahan.
- `src/Socket/messages-recv.ts` — menerima dan memproses pesan masuk.
- `src/Socket/groups.ts` — operasi grup.
- `src/Socket/communities.ts` — operasi komunitas.
- `src/Socket/newsletter.ts` — channel/newsletter.
- `src/Socket/business.ts` — profil bisnis dan katalog.
- `src/Socket/mex.ts` — query WMex yang digunakan beberapa fitur channel/bisnis.
- `src/Utils/messages.ts` — generate pesan dan helper protobuf.
- `src/Utils/messages-media.ts` — upload/download dan pemrosesan media.
- `src/Utils/process-message.ts` — unwrap/normalize dan pemrosesan pesan.
- `src/Utils/message-retry-manager.ts` — retry dan resend media/pesan.
- `src/Types/Message.ts` — union tipe payload `sendMessage` dan opsi generate/relay.
- `src/Types/Socket.ts` — tipe konfigurasi dan socket.
- `src/Types/Events.ts` — tipe event.
- `WAProto/index.d.ts` dan `WAProto/index.mjs` — schema/runtime protobuf.

---

## Catatan Kompatibilitas Fitur

1. **Ada di schema ≠ didukung server.** Field protobuf yang valid belum tentu diterima server atau dirender aplikasi WhatsApp.
2. **Legacy buttons/list/template** dapat dibatasi atau diabaikan pada versi WhatsApp modern.
3. **Native Flow** memerlukan nama action dan JSON parameter yang tepat; struktur yang tidak cocok dapat gagal atau tidak muncul.
4. **Channel/newsletter, catalog, community, call link** dapat bergantung pada rollout server, role, akun, atau region.
5. **Raw relay** melewati sebagian helper generator. Pastikan context info, media upload/encryption, message ID, dan metadata sudah benar.
6. **Gunakan `sendMessage()` standar** jika tidak perlu kontrol WAProto tingkat rendah.

---

## Metadata Relay Otomatis

Lapisan relay memeriksa beberapa jenis pesan keluar dan menambahkan metadata yang sesuai apabila diperlukan. Dukungan yang tersedia pada implementasi ini meliputi:

- **Interactive/native-flow dan legacy button:** metadata `biz` dan `native_flow`.
- **Native Flow `payment_key_info`:** deteksi metadata payment key.
- **Product/catalog:** `native_flow_name: catalog_message`.
- **Order details:** `native_flow_name: order_details`.
- **List messages:** metadata `product_list`.
- **Poll creation:** meta `polltype=creation`.
- **Event creation:** meta `event_type=creation`.
- **AI-marked replies:** metadata bot/business yang sesuai.

Contoh pesan AI:

```javascript
await sock.sendMessage(jid, {
  text: 'AI response',
  ai: true
})
```

Untuk pesan protobuf yang direlay langsung:

```javascript
await sock.relayMessage(jid, protoMessage, {
  ai: true
})
```

Metadata otomatis menghindari penambahan node `biz`, `poll`, atau `event` yang sudah disediakan pemanggil pada jalur yang dikenali. `additionalNodes` tetap tersedia sebagai opsi tingkat rendah untuk kebutuhan protokol khusus.

---

## Build dari Source

Source TypeScript berada di `src/`. Untuk membangun ulang output CommonJS dan ESM:

```bash
npm install
npm run build
```

Perintah pemeriksaan struktur package:

```bash
npm run lint
```

Build menghasilkan:

- `lib/cjs/` — output CommonJS.
- `lib/esm/` — output ES modules.
- `lib/WAProto/index.cjs` — entry WAProto CommonJS.
- `lib/WAProto/index.mjs` — entry WAProto ESM.
- Deklarasi TypeScript untuk kedua sistem module.

---

## Struktur Direktori

```text
@zeusinvertos/baileys/
├── src/                 # Source TypeScript
├── lib/
│   ├── cjs/             # Build CommonJS
│   ├── esm/             # Build ESM
│   └── WAProto/         # Runtime protobuf dan deklarasi tipe
├── WAProto/             # Sumber protobuf
├── scripts/             # Pemeriksaan package
├── build.cjs            # Build CJS + ESM + WAProto
├── tsconfig*.json       # Konfigurasi TypeScript
├── package.json
├── README.md
├── MIGRATION_ESM_CJS.md
└── LICENSE
```

`src/` adalah source TypeScript untuk pengembangan. `lib/cjs/` dan `lib/esm/` adalah hasil build runtime yang dihasilkan dari source yang sama. Keduanya diperlukan agar bot CommonJS dan ESM tetap didukung.

---

## Private Relay

Baileys socket menyediakan method tambahan `sendPrivateRelay()` untuk memilih perangkat penerima tanpa mengubah perilaku `relayMessage()` bawaan. Method menerima payload `proto.IMessage`. Nomor telepon biasa (termasuk format `+62 ...`) juga dapat dipakai di opsi target.

```javascript
const messageId = await conn.sendPrivateRelay(
  '120363000000000000@g.us',
  { conversation: 'Pesan melalui Private Relay' },
  {
    mode: 'exclude', // 'include' hanya target; 'exclude' semua kecuali target
    target: ['62xxx'],
    deviceMode: 'all', // 'primary' atau 'secondary'
    targetMe: false,
    hideDecryptFail: true
  }
)

console.log('Private Relay ID:', messageId)
```

Opsi `target` menerima JID PN/LID atau nomor internasional. Pada grup/status, Private Relay membuat Sender Key baru untuk setiap pengiriman dan hanya mendistribusikan kuncinya ke perangkat yang lolos filter. Untuk mengirim status, sertakan `statusJidList`.

---

## Troubleshooting

### `ERR_REQUIRE_ESM` atau error saat `require()`

- Pastikan Node.js versi 20 atau lebih baru.
- Pastikan instalasi paket lengkap dan tidak mencampur file dari versi berbeda.
- Gunakan `require('@zeusinvertos/baileys')` untuk CommonJS.
- Gunakan `import ... from '@zeusinvertos/baileys'` untuk ESM.

### `Cannot find module` setelah menyalin folder paket

Jalankan `npm install` dari direktori project bot agar dependency paket dipasang. Jangan hanya menyalin salah satu subfolder `lib/`; gunakan paket lengkap beserta `package.json` dan dependency.

### Pesan interaktif tidak muncul sesuai harapan

Periksa bentuk payload terhadap WAProto yang digunakan, metadata relay, dan dukungan WhatsApp saat ini. Schema protobuf yang valid hanya memastikan data dapat dibentuk/di-encode; server tetap dapat menolak atau mengabaikan tipe pesan tertentu.

### Session terputus

Tangani `connection.update`, simpan `creds.update`, dan bedakan status logout dari gangguan koneksi sementara. Jangan membuat beberapa socket aktif untuk session yang sama.

---

## Kredit dan Lisensi

- **Upstream project:** WhiskeySockets/Baileys, basis `7.0.0-rc14`
- **Modified and maintained by:** ZeusInvertos
- **Package:** `@zeusinvertos/baileys` — versi `0.0.6`

Modifikasi dan distribusi ini mempertahankan hak cipta, lisensi, serta pemberitahuan project upstream. Copyright untuk modifikasi dan pemeliharaan ZeusInvertos dicantumkan bersama pemberitahuan upstream. Paket ini menggunakan lisensi MIT; lihat file `LICENSE` untuk ketentuan lengkap.

WhatsApp adalah merek dagang Meta. Project ini bukan produk resmi atau afiliasi Meta.

---

## Status WhatsApp: Broadcast, Private, dan Grup

ZeusInvertos menyediakan tiga wrapper status di socket. Wrapper ini terpisah dari `sendMessage()` agar alur pesan chat biasa tidak berubah.

### 1. Pesan chat biasa — `sendMessage`

Gunakan `sendMessage()` untuk mengirim pesan ke chat pribadi atau grup. Ini bukan status WhatsApp.

```javascript
// Chat pribadi
await conn.sendMessage('628123456789@s.whatsapp.net', {
  text: 'Halo, ini pesan pribadi.'
})

// Grup
await conn.sendMessage('120363000000000000@g.us', {
  text: 'Halo anggota grup.'
})
```

### 2. Status broadcast — `sendStatus`

Mengirim status melalui `status@broadcast`. `statusJidList` wajib berisi minimal satu JID penerima.

```javascript
await conn.sendStatus({
  extendedTextMessage: {
    text: 'ZeusInvertos status',
    textArgb: 4294901760,
    backgroundArgb: 4278190335,
    font: 5
  }
}, {
  statusJidList: [
    '628123456789@s.whatsapp.net',
    '628987654321@s.whatsapp.net'
  ]
})
```

### 3. Private status — `sendPrivateStatus`

Menggunakan `sendPrivateRelay()` untuk mengirim status dengan pengaturan target. `statusJidList` wajib diisi. Opsi relay seperti `mode`, `target`, `targetMe`, dan `deviceMode` diteruskan ke mekanisme private relay.

```javascript
await conn.sendPrivateStatus({
  extendedTextMessage: {
    text: 'Private status ZeusInvertos'
  }
}, {
  statusJidList: [
    '628123456789@s.whatsapp.net'
  ],
  mode: 'include'
})
```

Gunakan `mode: 'include'` untuk target yang disertakan atau `mode: 'exclude'` untuk target yang dikecualikan, sesuai perilaku `sendPrivateRelay()` pada versi ini.

### 4. Group status — `sendGroupStatus`

Wrapper ini membungkus pesan ke dalam `groupStatusMessageV2` dan menambahkan node relay berikut secara otomatis:

```json
{
  "tag": "meta",
  "attrs": { "is_group_status": "true" }
}
```

Contoh teks group status dengan metadata daftar audiens:

```javascript
await conn.sendGroupStatus('120363000000000000@g.us', {
  extendedTextMessage: {
    text: 'zeusinvertos',
    textArgb: 4294901760,
    backgroundArgb: 4278190335,
    font: 5,
    contextInfo: {
      pairedMediaType: 0,
      statusSourceType: 1,
      statusAudienceMetadata: {
        audienceType: 2,
        listName: 'ZeusInvertos',
        listEmoji: '😡😋🤯'
      }
    }
  }
})
```

Pemanggilan di atas setara dengan relay manual berikut:

```javascript
await conn.relayMessage(
  '120363000000000000@g.us',
  {
    groupStatusMessageV2: {
      message: {
        extendedTextMessage: {
          text: 'zeusinvertos',
          textArgb: 4294901760,
          backgroundArgb: 4278190335,
          font: 5,
          contextInfo: {
            pairedMediaType: 0,
            statusSourceType: 1,
            statusAudienceMetadata: {
              audienceType: 2,
              listName: 'ZeusInvertos',
              listEmoji: '😡😋🤯'
            }
          }
        }
      }
    }
  },
  {
    additionalNodes: [
      {
        tag: 'meta',
        attrs: { is_group_status: 'true' }
      }
    ]
  }
)
```

### Bentuk argumen dan validasi

| Method | Argumen | Validasi wrapper |
| :--- | :--- | :--- |
| `sendMessage(jid, content, options)` | JID chat, object pesan, opsi | Mengikuti validasi bawaan `sendMessage`. |
| `sendStatus(message, options)` | String atau object `proto.IMessage`; `options.statusJidList` | Menolak daftar penerima kosong. |
| `sendPrivateStatus(message, options)` | String atau object `proto.IMessage`; `options.statusJidList` | Menolak daftar penerima kosong. |
| `sendGroupStatus(jid, message, options)` | JID grup berakhiran `@g.us`; string atau object `proto.IMessage` | Menolak JID bukan grup dan payload bukan object/string. |

Ketiga wrapper status menerima string atau object pesan WAProto. Untuk gambar, video, audio, atau media lain, siapkan payload protobuf/media terlebih dahulu sesuai alur Baileys, lalu berikan hasilnya ke wrapper. Opsi `additionalNodes` dapat diteruskan; pada `sendGroupStatus`, node `is_group_status` tetap ditambahkan otomatis.

> **Catatan kompatibilitas:** Keberadaan wrapper dan schema WAProto tidak menjamin server WhatsApp menerima atau menampilkan status pada semua akun/perangkat. Fitur status grup dan metadata audiens bergantung pada dukungan server WhatsApp. Uji pada akun uji terlebih dahulu.

---

## Support, Updates, and Community

For project updates, release announcements, and community information, use the official ZeusInvertos channels below:

- **WhatsApp Channel — ZeusInvertos ID:** https://whatsapp.com/channel/0029Vb6Nh8LL2ATzmGgaKV0a
- **Telegram:** https://t.me/lepicode

Please include the package version, Node.js version, a minimal reproduction, and the complete relevant error message when reporting a technical issue. Remove session files, authentication credentials, phone numbers, private keys, and other sensitive information before sharing logs.

---

## Project Notes

- This package is an independent community project and is not an official WhatsApp or Meta product.
- WhatsApp is a trademark of Meta Platforms, Inc.
- Use the package responsibly and comply with applicable laws and WhatsApp's terms.
- Preserve the upstream copyright and license notices when redistributing the source.

---

## Additional APIs

### View-Once / RVO (`sock.rvo`)

Gunakan `sock.rvo(jid, message, options)` untuk membuka dan mengirim ulang pesan sekali lihat (view-once — seperti foto atau video sekali lihat) maupun tipe pesan lain yang didukung helper RVO:

```javascript
await sock.rvo(m.chat, m, { quoted: m })
```

### Report flow

```javascript
const { ReportType } = require('@zeusinvertos/baileys')
await conn.reportFlow(jid, { type: ReportType.GroupInfoReport, source: conn.user.id })
```

### Newsletter status

`sendNewsletterStatus`, `sendNewsletterStatusReaction`, `revokeNewsletterStatus`, `getNewsletterStatuses`, dan `getNewsletterStatusUpdates` are attached to the socket. Publishing media statuses requires a supported upload path and the channel must have the server-side capability.

### Status stickers and modern messages

Helpers exported from the package include `locationSticker`, `channelSticker`, `linkSticker`, `musicSticker`, `messageSticker`, `normalizeStickers`, `readStickers`, and modern status/question message builders. `sendMessage` now normalizes supported modern-message helper input before sending.

### Scheduled-message primitives

The package exports `encodeScheduledMessage`, `decodeScheduledMessage`, `buildScheduledMsgMetaNode`, `buildUnscheduleProtocolMessage`, `isScheduledTimeValid`, and reveal-key helpers. These are protocol primitives; automatic server scheduling and durable reveal-key storage are not enabled by this update.

### Username USync

`conn.onWhatsAppUsername(...usernames)` resolves usernames and `conn.getUsernames(...jids)` fetches usernames through USync. Username validation helpers are also exported. Account username APIs are exposed as `getUsername`, `setUsername`, `removeUsername`, `checkUsernameAvailability`, `setUsernamePin`, and `removeUsernamePin`. These server-side mutations depend on current WhatsApp GraphQL query IDs and account eligibility.

### Calls

Like upstream WhiskeySockets/Baileys, this package does not place or answer
calls. It reports incoming calls through the `call` event and can decline
them or create call links:

```javascript
conn.ev.on('call', async (calls) => {
  for (const call of calls) {
    // call: { chatId, from, callerPn, isGroup, groupJid, id, date,
    //         isVideo, status, offline, latencyMs }
    // status: 'offer' | 'ringing' | 'preaccept' | 'transport' |
    //         'relaylatency' | 'timeout' | 'reject' | 'accept' | 'terminate'
    if (call.status === 'offer') {
      await conn.rejectCall(call.id, call.from)
    }
  }
})

// Call link anyone can open to join a call ('audio' | 'video'):
const { CALL_AUDIO_PREFIX, CALL_VIDEO_PREFIX } = require('zeusync-baileys')
const token = await conn.createCallLink('video')
const link = `${CALL_VIDEO_PREFIX}${token}`
```

`conn.setCallStanzaHandler(handler)` registers a handler that sees every
`<call>` stanza before it is parsed and may take over its ack by returning
`{ ack: 'handled' }`; returning `{ ack: 'baileys' }` or `undefined` keeps the
generic ack. Pass `undefined` to remove the handler. The `call` event still
fires for every stanza.

## Interactive Message Builders

The package also exports the message builders from the main entry point.

```javascript
const { Button, ButtonV2, Carousel, AIRich, Toolkit } = require('zeusync-baileys')

const buttons = new Button(conn)
  .setTitle('Menu')
  .setBody('Choose an option')
  .addReply('Continue', 'continue')

await buttons.send(jid)

const rich = new AIRich(conn)
  .setTitle('Assistant')
  .addText('Read [the documentation](https://example.com)')

await rich.send(jid)
```

By default `AIRich` sends only submessages for content that has a real submessage equivalent (text, code, table, image, reels), so WhatsApp renders it directly without an unverified-media download prompt. Content that only exists in the unified response (product, post, source, widget, footer action, suggestion, video) still includes it. Pass `{ includesUnifiedResponse: true }` to `send()`/`build()` to force the unified response, or `false` to always omit it. The same default applies to `sendMessage(jid, { richMessage })` via `richMessage.includesUnifiedResponse`.

`Button` and `ButtonV2` build button messages; `Carousel` builds interactive cards; `AIRich` builds rich responses including text, code, tables, media, products, posts, widgets, sources, and follow-up suggestions. `Toolkit` exposes media, MP4, promise, and inline-entity helpers. Video preview extraction requires the `ffmpeg` executable on `PATH`. Image resizing uses the optional `sharp` or `jimp` peer dependency. WhatsApp server and client-version support for interactive payloads can vary.


## Album, HD, Motion Photo, Stiker Audio, dan Payment

Album banyak media dalam satu kiriman:

```javascript
await sock.sendMessage(jid, {
  albumMessage: [
    { image: { url: './foto-1.jpg' }, caption: 'satu' },
    { video: { url: './video-1.mp4' } }
  ],
  caption: 'Albumku'
})
```

Foto/video HD berpasangan, motion photo, dan stiker audio:

```javascript
await sock.sendHD(jid, { image: { url: './foto.jpg' }, caption: 'HD' })
await sock.sendImgVid(jid, { image: { url: './foto.jpg' }, video: { url: './gerak.mp4' } })
await sock.sendAudioSticker(jid, { sticker: { url: './stiker.webp' }, audio: { url: './suara.mp3' } })
```

Minta pembayaran (request payment). Nilai `amount` masuk apa adanya ke field `amount1000` proto:

```javascript
await sock.sendMessage(jid, {
  requestPaymentMessage: { amount: 2500, currency: 'IDR', from: jid, note: 'Invoice' }
})
```

## Newsletter / Channel Lanjutan

Selain API dasar, tersedia API channel lanjutan, misalnya:

```javascript
const id = await sock.cekIDSaluran('https://whatsapp.com/channel/AbC123')
await sock.newsletterMetadataDetailed('jid', id, { fetchPinnedMessages: true })
await sock.newsletterPinMessages(id, [100, 200])
await sock.newsletterPollVoters(id, 555, { limit: 50 })
await sock.newsletterDirectorySearch('bola', { limit: 10 })
await sock.newsletterSearch('bola', 20)
await sock.newsletterFollowingList(null, 20)
await sock.newsletterViewStats(id, 555)
await sock.newsletterUpdateReactions(id, 'BASIC') // ALL | BASIC | NONE | BLOCKLIST
await sock.newsletterSubscribers(id, { count: 50 })
```

API lain: `newsletterSubscribed`, `newsletterUserSetting`, `newsletterUpdateUserSetting`, `newsletterFetchMessageUpdates`, `newsletterFetchMessagesByKey`, `newsletterQuestionResponses`, `newsletterQuestionResponseState`, `newsletterMyAddOns`, `newsletterStatusMyAddOns`, `newsletterAdminCapabilities`, `newsletterAdminInfo`, `newsletterEnforcements`, `newsletterReports`, `newsletterAppealReport`, `newsletterCanPostStatus`, `newsletterReactionSenders`, `newsletterUnpinMessages`, `newsletterLabelAiContent`, `newsletterLabelPaidPartnership`, `newsletterCreateAdminInvite`, `newsletterRevokeAdminInvite`, `newsletterAcceptAdminInvite`, `newsletterPendingAdminInvites`, `newsletterDirectoryList`, `newsletterDirectoryCategories`, `newsletterSendPollVote`, `newsletterInsights`, `newsletterFollowers`, `newsletterRecommended`, `newsletterSimilar`, `newsletterFetchAllSubscribe`, `newsletterMultipleFollow`.

Catatan: sebagian query channel memakai MEX. Di identitas Android, balasan format Argo untuk query yang belum punya wire schema akan error jelas (`argo: no wire schema`); metadata channel dan daftar subscribed sudah punya schema. `newsletterSearch` dan `newsletterFollowingList` belum terverifikasi live dan belum punya Argo wire schema, jadi di identitas Android bisa error `argo: no wire schema`. `newsletterViewStats(id, serverId)` bukan MEX: ia mengirim iq `message_updates` untuk satu `server_id` dan mengembalikan node respons apa adanya.

## Username, LID, dan Status Watcher

```javascript
const lid = await sock.getLIDForUsername('@rev.test')
const username = await sock.getUsernameForLID('12345@lid')
const { phoneNumber } = await sock.findUserId('62812@s.whatsapp.net')

sock.ev.on('username-mapping.update', ({ lid, username }) => {})
sock.ev.on('username.update', (notification) => {})

await sock.markStatusSeen(message.key)
await sock.statusReact(message, '🔥')
const watcher = sock.enableAutoStatus({ view: true, react: true, emojis: ['💚', '🔥'] })
// watcher.stop() untuk berhenti
```

Auto status juga bisa dinyalakan dari config koneksi: `makeWASocket({ autoStatus: { view: true } })`.
