"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const v8 = require("node:v8");
const { proto } = require("../../WAProto/index.cjs");
const { downloadContentFromMessage } = require("./messages-media.js");
const {
  extractMessageContent,
  normalizeMessageContent,
  downloadMediaMessage
} = require("./messages.js");

const STORE_LIMIT = 3000;
const RECENT_LIMIT = 400;
const RVO_DISK_DIR = path.join(process.cwd(), "system", "database", "rvo-store");
const RVO_AUTO_CLEAR_INTERVAL = 259200000; // 3 hari

const VIEW_ONCE_KEYS = new Set([
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension"
]);

const CONTAINER_KEYS = new Set([
  "ephemeralMessage",
  "documentWithCaptionMessage",
  "deviceSentMessage",
  "editedMessage",
  "associatedChildMessage"
]);

const MEDIA_TYPE_MAP = {
  imageMessage: "image",
  videoMessage: "video",
  ptvMessage: "video",
  audioMessage: "audio",
  stickerMessage: "sticker",
  documentMessage: "document"
};

const silentLogger = {
  level: "silent",
  info() {},
  error() {},
  warn() {},
  debug() {},
  trace() {},
  child() {
    return silentLogger;
  }
};

if (!globalThis.__rvoMessageStore) {
  globalThis.__rvoMessageStore = new Map();
}
if (!globalThis.__rvoHashStore) {
  globalThis.__rvoHashStore = new Map();
}
if (!globalThis.__rvoThumbStore) {
  globalThis.__rvoThumbStore = new Map();
}
if (!globalThis.__rvoRecentList) {
  globalThis.__rvoRecentList = [];
}
if (!globalThis.__rvoBoundSocketsV5) {
  globalThis.__rvoBoundSocketsV5 = new WeakSet();
}

const rvoStore = globalThis.__rvoMessageStore;
const rvoHashStore = globalThis.__rvoHashStore;
const rvoThumbStore = globalThis.__rvoThumbStore;
const rvoRecentList = globalThis.__rvoRecentList;
const boundSocketsV5 = globalThis.__rvoBoundSocketsV5;

function initRvoDiskStore() {
  try {
    fs.mkdirSync(RVO_DISK_DIR, { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(RVO_DISK_DIR, 0o700);
    } catch {}
    return true;
  } catch (err) {
    console.error("[RVO STORE] Gagal membuat direktori:", err.message);
    return false;
  }
}

function getRvoFile(id) {
  if (!id) {
    return null;
  }
  const encoded = Buffer.from(String(id)).toString("base64url");
  return path.join(RVO_DISK_DIR, `${encoded}.rvo`);
}

function persistRvoRecord(record) {
  if (!record?.id || !initRvoDiskStore()) {
    return false;
  }
  const targetFile = getRvoFile(record.id);
  if (!targetFile) {
    return false;
  }
  const tempFile = `${targetFile}.${process.pid}.${crypto.randomBytes(5).toString("hex")}.tmp`;
  try {
    const serialized = v8.serialize(record);
    fs.writeFileSync(tempFile, serialized, { mode: 0o600 });
    try {
      fs.chmodSync(tempFile, 0o600);
    } catch {}
    fs.renameSync(tempFile, targetFile);
    try {
      fs.chmodSync(targetFile, 0o600);
    } catch {}
    return true;
  } catch (err) {
    try {
      fs.rmSync(tempFile, { force: true });
    } catch {}
    console.error("[RVO STORE] Gagal menyimpan record:", err.message);
    return false;
  }
}

function deleteRvoRecord(id) {
  const targetFile = getRvoFile(id);
  if (!targetFile) {
    return false;
  }
  try {
    fs.rmSync(targetFile, { force: true });
    return true;
  } catch (err) {
    console.error("[RVO STORE] Gagal menghapus record:", err.message);
    return false;
  }
}

function indexRvoRecord(record) {
  if (!record?.message) {
    return;
  }
  const parsed = unwrapViewOncePayload(record.message);
  if (!parsed.hasKeys) {
    return;
  }
  const sha256Buf = toBuffer(parsed.body?.fileSha256);
  if (sha256Buf?.length) {
    rvoHashStore.set(sha256Buf.toString("hex"), record);
    while (rvoHashStore.size > STORE_LIMIT) {
      rvoHashStore.delete(rvoHashStore.keys().next().value);
    }
  }
  const thumbHash = hashBuffer(parsed.body?.jpegThumbnail);
  if (thumbHash) {
    rvoThumbStore.set(thumbHash, record);
    while (rvoThumbStore.size > STORE_LIMIT) {
      rvoThumbStore.delete(rvoThumbStore.keys().next().value);
    }
  }
  const exists = rvoRecentList.some((item) => item.id && item.id === record.id);
  if (!exists) {
    rvoRecentList.push(record);
  }
  while (rvoRecentList.length > RECENT_LIMIT) {
    rvoRecentList.shift();
  }
}

function restoreRvoStore() {
  if (!initRvoDiskStore()) {
    return 0;
  }
  let files = [];
  try {
    files = fs
      .readdirSync(RVO_DISK_DIR)
      .filter((name) => name.endsWith(".rvo"))
      .map((name) => {
        const fullPath = path.join(RVO_DISK_DIR, name);
        try {
          return {
            file: fullPath,
            mtime: fs.statSync(fullPath).mtimeMs
          };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => a.mtime - b.mtime);
  } catch (err) {
    console.error("[RVO STORE] Gagal membaca database:", err.message);
    return 0;
  }

  if (files.length > STORE_LIMIT) {
    const excess = files.splice(0, files.length - STORE_LIMIT);
    for (const item of excess) {
      try {
        fs.rmSync(item.file, { force: true });
      } catch {}
    }
  }

  let restored = 0;
  for (const item of files) {
    try {
      const raw = fs.readFileSync(item.file);
      const record = v8.deserialize(raw);
      if (
        !record ||
        typeof record !== "object" ||
        !record.id ||
        !record.message ||
        typeof record.message !== "object"
      ) {
        throw new Error("Format record tidak valid.");
      }
      rvoStore.set(record.id, record);
      indexRvoRecord(record);
      restored++;
    } catch (err) {
      console.error("[RVO STORE] Record rusak:", path.basename(item.file), err.message);
      try {
        fs.rmSync(item.file, { force: true });
      } catch {}
    }
  }
  console.log(`[RVO STORE] Restore selesai: ${restored} record`);
  return restored;
}

function toBuffer(input) {
  if (!input) {
    return undefined;
  }
  if (Buffer.isBuffer(input)) {
    return input;
  }
  if (input instanceof Uint8Array) {
    return Buffer.from(input);
  }
  if (typeof input === "string") {
    try {
      return Buffer.from(input, "base64");
    } catch {
      return undefined;
    }
  }
  if (input?.type === "Buffer" && Array.isArray(input.data)) {
    return Buffer.from(input.data);
  }
  if (typeof input === "object") {
    const keys = Object.keys(input);
    if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
      return Buffer.from(
        keys
          .sort((a, b) => Number(a) - Number(b))
          .map((k) => Number(input[k]))
      );
    }
  }
  return undefined;
}

function hashBuffer(input) {
  const buf = toBuffer(input);
  if (!buf || !buf.length) {
    return "";
  }
  return crypto.createHash("sha1").update(buf).digest("hex");
}

function cloneProtoValue(val, depth = 0) {
  if (!val || typeof val !== "object" || depth > 12) {
    return val;
  }
  if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
    return Buffer.from(val);
  }
  if (Array.isArray(val)) {
    return val.map((item) => cloneProtoValue(item, depth + 1));
  }
  const out = {};
  for (const key of Object.keys(val)) {
    if (key.startsWith("$") || key === "__rvoRaw") {
      continue;
    }
    out[key] = cloneProtoValue(val[key], depth + 1);
  }
  return out;
}

function normalizeNode(msg) {
  if (!msg || typeof msg !== "object") {
    return msg;
  }
  if (typeof normalizeMessageContent === "function") {
    return normalizeMessageContent(msg) || msg;
  }
  return msg;
}

function unwrapViewOncePayload(rawMsg) {
  const source = rawMsg?.__rvoRaw || rawMsg;
  let current = normalizeNode(source);
  let isViewOnce = false;
  const wrappers = [];

  for (let i = 0; current && typeof current === "object" && i < 10; i++) {
    const voKey = Object.keys(current).find((k) => VIEW_ONCE_KEYS.has(k));
    if (voKey && current[voKey]?.message) {
      isViewOnce = true;
      wrappers.push(voKey);
      current = normalizeNode(current[voKey].message);
      continue;
    }
    const containerKey = Object.keys(current).find((k) => CONTAINER_KEYS.has(k));
    if (containerKey && current[containerKey]?.message) {
      current = normalizeNode(current[containerKey].message);
      continue;
    }
    break;
  }

  const content =
    typeof extractMessageContent === "function"
      ? extractMessageContent(current) || current
      : current;

  if (!content || typeof content !== "object") {
    return {
      content: null,
      type: null,
      body: null,
      isViewOnce,
      wrappers,
      hasKeys: false
    };
  }

  if (typeof content.conversation === "string") {
    return {
      content,
      type: "conversation",
      body: content.conversation,
      isViewOnce,
      wrappers,
      hasKeys: true
    };
  }

  const msgType =
    Object.keys(content).find(
      (k) =>
        k.endsWith("Message") &&
        k !== "senderKeyDistributionMessage" &&
        k !== "messageContextInfo"
    ) || null;

  const body = msgType ? content[msgType] : null;
  if (body && typeof body === "object" && body.viewOnce === true) {
    isViewOnce = true;
  }

  const hasKeys = Boolean(
    body && typeof body === "object" && body.mediaKey && (body.directPath || body.url)
  );

  return {
    content,
    type: msgType,
    body,
    isViewOnce,
    wrappers,
    hasKeys
  };
}

function saveRawMessage(id, keyObj, messageObj, timestamp = 0) {
  if (!messageObj || typeof messageObj !== "object") {
    return;
  }
  const source = messageObj.__rvoRaw || messageObj;
  const check = unwrapViewOncePayload(source);
  if (!check.isViewOnce && !check.hasKeys) {
    return;
  }

  const cloned = cloneProtoValue(source);
  const parsed = unwrapViewOncePayload(cloned);
  const existing = id ? rvoStore.get(id) : null;
  if (existing) {
    const existingParsed = unwrapViewOncePayload(existing.message);
    if (existingParsed.hasKeys && !parsed.hasKeys) {
      return;
    }
  }

  const record = {
    id: id || keyObj?.id || null,
    key: keyObj ? cloneProtoValue(keyObj) : id ? { id } : null,
    message: cloned,
    parsedType: parsed.type,
    isViewOnce: parsed.isViewOnce,
    hasKeys: parsed.hasKeys,
    messageTimestamp: Number(timestamp || Math.floor(Date.now() / 1000))
  };

  if (id) {
    rvoStore.set(id, record);
    persistRvoRecord(record);
    while (rvoStore.size > STORE_LIMIT) {
      const oldestKey = rvoStore.keys().next().value;
      rvoStore.delete(oldestKey);
      deleteRvoRecord(oldestKey);
    }
  }
  indexRvoRecord(record);
}

restoreRvoStore();

function clearRvoStore() {
  try {
    if (fs.existsSync(RVO_DISK_DIR)) {
      for (const entry of fs.readdirSync(RVO_DISK_DIR)) {
        fs.rmSync(path.join(RVO_DISK_DIR, entry), { recursive: true, force: true });
      }
    }
    rvoStore.clear();
    rvoHashStore.clear();
    rvoThumbStore.clear();
    rvoRecentList.length = 0;
    console.log("[RVO STORE] Auto clear berhasil. Semua data dibersihkan.");
    return true;
  } catch (err) {
    console.error("[RVO STORE] Auto clear gagal:", err.message);
    return false;
  }
}

if (globalThis.__rvoAutoClearTimerV1) {
  clearInterval(globalThis.__rvoAutoClearTimerV1);
}
globalThis.__rvoAutoClearTimerV1 = setInterval(() => {
  clearRvoStore();
}, RVO_AUTO_CLEAR_INTERVAL);
globalThis.__rvoAutoClearTimerV1.unref?.();

globalThis.__rvoHooksV5 = {
  onProtoDecode(decoded) {
    if (!decoded || typeof decoded !== "object") {
      return;
    }
    const parsed = unwrapViewOncePayload(decoded);
    if (parsed.type && (parsed.isViewOnce || parsed.hasKeys)) {
      const cloned = cloneProtoValue(decoded);
      try {
        Object.defineProperty(decoded, "__rvoRaw", {
          value: cloned,
          enumerable: false,
          configurable: true
        });
      } catch {}
      if (parsed.hasKeys) {
        saveRawMessage(null, null, cloned);
      }
    }
  },
  onUpsert(upsertEvent) {
    const messages = upsertEvent?.messages;
    if (!Array.isArray(messages)) {
      return;
    }
    for (const msg of messages) {
      if (msg?.message) {
        saveRawMessage(msg.key?.id, msg.key, msg.message, msg.messageTimestamp);
      }
    }
  },
  onUpdate(updateList) {
    if (!Array.isArray(updateList)) {
      return;
    }
    for (const item of updateList) {
      const id = item?.key?.id;
      const msg = item?.update?.message;
      if (id && msg && typeof msg === "object") {
        saveRawMessage(id, item.key, msg);
      }
    }
  }
};

function installGlobalPatches() {
  try {
    const protoMessage = proto?.Message;
    if (
      protoMessage &&
      !protoMessage.__rvoV5DecodePatched &&
      typeof protoMessage.decode === "function"
    ) {
      const origDecode = protoMessage.decode;
      protoMessage.decode = function (...args) {
        const decoded = origDecode.apply(this, args);
        try {
          globalThis.__rvoHooksV5?.onProtoDecode?.(decoded);
        } catch {}
        return decoded;
      };
      protoMessage.__rvoV5DecodePatched = true;
    }
  } catch {}
}

function attachRvoSocket(sock) {
  installGlobalPatches();
  if (!sock || typeof sock !== "object" || !sock.ev) {
    return;
  }
  if (!boundSocketsV5.has(sock)) {
    boundSocketsV5.add(sock);
    const onUpsert = (evData) => globalThis.__rvoHooksV5?.onUpsert?.(evData);
    const onUpdate = (evData) => globalThis.__rvoHooksV5?.onUpdate?.(evData);
    if (typeof sock.ev.prependListener === "function") {
      sock.ev.prependListener("messages.upsert", onUpsert);
      sock.ev.prependListener("messages.update", onUpdate);
    } else {
      sock.ev.on("messages.upsert", onUpsert);
      sock.ev.on("messages.update", onUpdate);
    }
  }
}

function findDeepContextInfo(obj, seen = new Set(), depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 8 || seen.has(obj)) {
    return null;
  }
  seen.add(obj);
  if (
    obj.contextInfo &&
    typeof obj.contextInfo === "object" &&
    (obj.contextInfo.stanzaId || obj.contextInfo.quotedMessage)
  ) {
    return obj.contextInfo;
  }
  for (const key of Object.keys(obj)) {
    if (key.startsWith("$") || key === "quoted" || key === "conn" || key === "sock") {
      continue;
    }
    const child = obj[key];
    if (child && typeof child === "object") {
      const found = findDeepContextInfo(child, seen, depth + 1);
      if (found) {
        return found;
      }
    }
  }
  return null;
}

function extractContextInfo(msg) {
  return (
    msg?.msg?.contextInfo ||
    msg?.contextInfo ||
    findDeepContextInfo(msg?.message) ||
    findDeepContextInfo(msg?.quoted?.fakeObj?.message) ||
    null
  );
}

function getStanzaId(msg, contextInfo) {
  return (
    msg?.quoted?.id ||
    msg?.quoted?.key?.id ||
    msg?.quoted?.fakeObj?.key?.id ||
    contextInfo?.stanzaId ||
    ""
  );
}

function jidVariants(jid) {
  if (!jid || typeof jid !== "string") {
    return [];
  }
  const [userPart, serverPart] = jid.split("@");
  if (!serverPart) {
    return [jid];
  }
  if (serverPart === "g.us" || serverPart === "broadcast" || serverPart === "newsletter") {
    return [jid];
  }
  const cleanUser = userPart.split(":")[0];
  return [...new Set([jid, `${cleanUser}@s.whatsapp.net`, `${cleanUser}@lid`])];
}

function searchExternalStores(stanzaId, jids) {
  const results = [];
  const pushIfValid = (item) => {
    if (item) {
      results.push(item);
    }
  };
  for (const jid of jids) {
    try {
      pushIfValid(global.store?.loadMessage?.(jid, stanzaId));
    } catch {}
    try {
      pushIfValid(global.crmstore?.loadMessage?.(jid, stanzaId));
    } catch {}
  }
  try {
    pushIfValid(global.store?.loadMessage?.(stanzaId));
  } catch {}
  try {
    pushIfValid(global.crmstore?.loadMessageById?.(stanzaId));
  } catch {}
  return results;
}

function prepareMediaForDecrypt(body) {
  const prepared = { ...body };
  const mediaKey = toBuffer(body.mediaKey);
  const fileEncSha256 = toBuffer(body.fileEncSha256);
  const fileSha256 = toBuffer(body.fileSha256);
  if (mediaKey) {
    prepared.mediaKey = mediaKey;
  }
  if (fileEncSha256) {
    prepared.fileEncSha256 = fileEncSha256;
  }
  if (fileSha256) {
    prepared.fileSha256 = fileSha256;
  }
  return prepared;
}

async function attemptDownloadOnce(mediaBody, mediaType, protoFieldName, keyObj, sock) {
  try {
    const stream = await downloadContentFromMessage(mediaBody, mediaType);
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    if (buf.length > 0) {
      return buf;
    }
  } catch {}

  const fullMsg = {
    key: keyObj || {
      remoteJid: "status@broadcast",
      id: "rvo",
      fromMe: false
    },
    message: {
      [protoFieldName]: mediaBody
    }
  };

  const downloaded = await downloadMediaMessage(fullMsg, "buffer", {}, {
    logger: silentLogger,
    reuploadRequest: sock?.updateMediaMessage
  });

  if (Buffer.isBuffer(downloaded) && downloaded.length > 0) {
    return downloaded;
  }
  throw new Error("Buffer hasil dekripsi kosong.");
}

async function decryptMediaBuffer(mediaBody, rawMsgType, keyObj, sock) {
  const mediaType = MEDIA_TYPE_MAP[rawMsgType];
  if (!mediaType) {
    throw new Error(`Tipe media tidak didukung: ${rawMsgType}`);
  }
  const protoFieldName = rawMsgType === "ptvMessage" ? "videoMessage" : rawMsgType;
  const prepared = prepareMediaForDecrypt(mediaBody);

  try {
    return await attemptDownloadOnce(prepared, mediaType, protoFieldName, keyObj, sock);
  } catch (err) {
    if (typeof sock?.updateMediaMessage === "function" && keyObj?.id) {
      try {
        const reuploadPayload = {
          key: keyObj,
          message: {
            [protoFieldName]: prepared
          }
        };
        const updated = await sock.updateMediaMessage(reuploadPayload);
        const refreshedBody = updated?.message?.[protoFieldName];
        if (refreshedBody) {
          return await attemptDownloadOnce(
            prepareMediaForDecrypt(refreshedBody),
            mediaType,
            protoFieldName,
            keyObj,
            sock
          );
        }
      } catch {}
    }
    throw err;
  }
}

function collectCandidateSources(msg, contextInfo, stanzaId) {
  const candidates = [];
  const seenRefs = new Set();

  const addCandidate = (label, rawSource, keyObj = null) => {
    if (!rawSource || typeof rawSource !== "object") {
      return;
    }
    const msgObj = rawSource.message ? rawSource.message : rawSource;
    const resolvedKey = keyObj || rawSource.key || null;

    if (msgObj?.__rvoRaw && !seenRefs.has(msgObj.__rvoRaw)) {
      seenRefs.add(msgObj.__rvoRaw);
      candidates.push({
        label: `${label}:ProtoRaw`,
        message: msgObj.__rvoRaw,
        key: resolvedKey
      });
    }
    if (msgObj && typeof msgObj === "object" && !seenRefs.has(msgObj)) {
      seenRefs.add(msgObj);
      candidates.push({
        label,
        message: msgObj,
        key: resolvedKey
      });
    }
  };

  if (stanzaId) {
    const stored = rvoStore.get(stanzaId);
    if (stored) {
      addCandidate("RawUpsertStore", stored.message, stored.key);
    }
    const candidateJids = [
      msg?.chat,
      msg?.quoted?.chat,
      msg?.quoted?.key?.remoteJid,
      contextInfo?.remoteJid,
      msg?.sender,
      msg?.quoted?.sender
    ].flatMap(jidVariants);

    for (const extMsg of searchExternalStores(stanzaId, candidateJids)) {
      addCandidate("ExternalStore", extMsg, extMsg.key);
    }
  }

  const quotedSources = [
    msg?.quoted?.fakeObj?.message,
    contextInfo?.quotedMessage,
    msg?.quoted?.message
  ].filter(Boolean);

  let targetType = null;
  for (const qMsg of quotedSources) {
    const unwrapped = unwrapViewOncePayload(qMsg);
    if (unwrapped.type && !targetType) {
      targetType = unwrapped.type;
    }
    const sha256Buf = toBuffer(unwrapped.body?.fileSha256);
    if (sha256Buf?.length) {
      const byHash = rvoHashStore.get(sha256Buf.toString("hex"));
      if (byHash) {
        addCandidate("ProtoHashStore", byHash.message, byHash.key);
      }
    }
    const thumbHash = hashBuffer(unwrapped.body?.jpegThumbnail);
    if (thumbHash) {
      const byThumb = rvoThumbStore.get(thumbHash);
      if (byThumb) {
        addCandidate("ThumbHashStore", byThumb.message, byThumb.key);
      }
    }
  }

  if (targetType) {
    for (let i = rvoRecentList.length - 1; i >= 0; i--) {
      const recent = rvoRecentList[i];
      if (recent.parsedType === targetType && recent.hasKeys) {
        if (
          !recent.key?.remoteJid ||
          recent.key.remoteJid === msg?.chat ||
          recent.id === stanzaId
        ) {
          addCandidate("RecentProtoBuffer", recent.message, recent.key);
          break;
        }
      }
    }
  }

  if (msg?.quoted?.fakeObj?.message) {
    addCandidate(
      "QuotedFakeObj",
      msg.quoted.fakeObj.message,
      msg.quoted.fakeObj.key || msg.quoted.key
    );
  }
  if (contextInfo?.quotedMessage) {
    addCandidate(
      "ContextQuoted",
      contextInfo.quotedMessage,
      msg?.quoted?.fakeObj?.key || msg?.quoted?.key
    );
  }
  if (msg?.quoted?.message) {
    addCandidate("QuotedMessage", msg.quoted.message, msg.quoted.key);
  }

  return candidates;
}

const rvo = async function (jidOrMsg, msgOrOpts, maybeOpts = {}) {
  const sock = this;
  let targetJid = jidOrMsg;
  let sourceMsg = msgOrOpts;
  let options = maybeOpts || {};

  if (typeof jidOrMsg === "object" && jidOrMsg !== null) {
    options = typeof msgOrOpts === "object" && msgOrOpts !== null ? msgOrOpts : {};
    sourceMsg = jidOrMsg;
    targetJid = sourceMsg.chat || sourceMsg.key?.remoteJid;
  }

  const sendOpts = options.quoted ? { quoted: options.quoted } : {};
  attachRvoSocket(sock);

  const sendText = (text) => sock.sendMessage(targetJid, { text }, sendOpts);

  if (!sourceMsg || typeof sourceMsg !== "object") {
    return sendText("Cara penggunaan:\n*Reply* pesan viewOnce nya, lalu ketik perintah!");
  }

  const contextInfo = extractContextInfo(sourceMsg);
  const stanzaId = getStanzaId(sourceMsg, contextInfo);

  if (!sourceMsg.quoted && !contextInfo?.quotedMessage) {
    return sendText("Cara penggunaan:\n*Reply* pesan viewOnce nya, lalu ketik perintah!");
  }

  const candidates = collectCandidateSources(sourceMsg, contextInfo, stanzaId);
  const parsedCandidates = candidates.map((item) => ({
    ...item,
    parsed: unwrapViewOncePayload(item.message)
  }));

  const hasAnyViewOnce = parsedCandidates.some((item) => item.parsed.isViewOnce);
  const validTyped = parsedCandidates.filter((item) => item.parsed.type);

  if (!validTyped.length) {
    return sendText("Payload View-Once kosong, kirim ulang pesan sekali lihat yang baru.");
  }
  if (!hasAnyViewOnce) {
    return sendText("Pesan itu bukan *View-Once!*");
  }

  const mediaWithKeys = validTyped.filter(
    (item) => item.parsed.type in MEDIA_TYPE_MAP && item.parsed.hasKeys
  );
  const mediaWithoutKeys = validTyped.filter(
    (item) => item.parsed.type in MEDIA_TYPE_MAP && !item.parsed.hasKeys
  );
  const nonMediaItems = validTyped.filter(
    (item) => !(item.parsed.type in MEDIA_TYPE_MAP)
  );

  let lastError = null;

  for (const item of mediaWithKeys) {
    const { type, body } = item.parsed;
    try {
      const buffer = await decryptMediaBuffer(body, type, item.key, sock);
      const caption = body.caption || "";

      const contentPayload =
        type === "imageMessage"
          ? { image: buffer, caption }
          : type === "ptvMessage"
          ? {
              video: buffer,
              ptv: true,
              mimetype: body.mimetype || "video/mp4"
            }
          : type === "videoMessage"
          ? {
              video: buffer,
              caption,
              mimetype: body.mimetype || "video/mp4"
            }
          : type === "audioMessage"
          ? {
              audio: buffer,
              mimetype: body.mimetype || "audio/ogg; codecs=opus",
              ptt: Boolean(body.ptt)
            }
          : type === "stickerMessage"
          ? { sticker: buffer }
          : {
              document: buffer,
              mimetype: body.mimetype || "application/octet-stream",
              fileName: body.fileName || `viewonce-${Date.now()}`,
              caption
            };

      return await sock.sendMessage(targetJid, contentPayload, sendOpts);
    } catch (err) {
      lastError = err;
    }
  }

  if (!mediaWithKeys.length && !mediaWithoutKeys.length) {
    for (const item of nonMediaItems) {
      const { type, body, content, wrappers } = item.parsed;
      if (type === "conversation" || type === "extendedTextMessage") {
        const textVal =
          type === "conversation" ? body : body?.text || body?.caption || "";
        if (!textVal) {
          continue;
        }
        return await sock.sendMessage(
          targetJid,
          {
            text: `*View-Once (${wrappers[0] || "Text"})*\n\n${textVal}`
          },
          sendOpts
        );
      }

      if (content && typeof content === "object") {
        try {
          const clonedContent = JSON.parse(JSON.stringify(content));
          if (clonedContent[type] && typeof clonedContent[type] === "object") {
            delete clonedContent[type].viewOnce;
          }
          return await sock.relayMessage(targetJid, clonedContent, {});
        } catch (err) {
          lastError = err;
        }
      }
    }
  }

  if (!mediaWithKeys.length && mediaWithoutKeys.length) {
    const sourcesSummary = validTyped
      .map((item) => `${item.label}(keys:${item.parsed.hasKeys ? "yes" : "no"})`)
      .join(", ");
    const inStore = stanzaId ? rvoStore.has(stanzaId) : false;
    lastError = new Error(
      `Pesan asli belum terekam di store saat dikirim (stanzaId: ${
        stanzaId || "none"
      }, inStore: ${inStore}, sumber: ${sourcesSummary}). Kirim pesan View-Once BARU sekarang lalu reply.`
    );
  }

  const thumbRaw = validTyped.find((item) => item.parsed.body?.jpegThumbnail)?.parsed.body
    ?.jpegThumbnail;
  if (thumbRaw) {
    const thumbBuf = toBuffer(thumbRaw);
    if (thumbBuf?.length) {
      return await sock.sendMessage(
        targetJid,
        {
          image: thumbBuf,
          caption: `*Thumbnail Fallback*\n> _${
            lastError?.message || "Media penuh tidak tersedia."
          }_`
        },
        sendOpts
      );
    }
  }

  return sendText(
    `Gagal membongkar View-Once: ${
      lastError?.message || "Media sudah kedaluwarsa atau belum terekam."
    }`
  );
};

installGlobalPatches();

module.exports = {
  rvo,
  attachRvoSocket,
  restoreRvoStore
};