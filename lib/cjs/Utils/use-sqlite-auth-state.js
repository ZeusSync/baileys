"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useSqliteAuthState = void 0;
const promises_1 = require("fs/promises");
const path_1 = require("path");
/**
 * Auth state yang disimpan di satu file SQLite, API sama seperti
 * useMultiFileAuthState: hasil `{ state, saveCreds }` (ditambah `close()`
 * untuk menutup file database).
 *
 * Driver dicari berurutan, tanpa dependensi tambahan di package ini:
 * 1. `node:sqlite` bawaan Node.js 22.5+
 * 2. `better-sqlite3` bila terpasang di project pemakai
 * 3. `sqlite3` bila terpasang di project pemakai
 * Bila tidak ada satu pun, error dilempar dengan pesan yang jelas.
 * `options.driver` (`'node:sqlite'` | `'better-sqlite3'` | `'sqlite3'`)
 * memaksa satu driver tertentu.
 *
 * `pathOrFolder` boleh path file `.db`/`.sqlite`/`.sqlite3`, atau folder
 * (file di dalamnya `options.fileName`, default `auth.db`).
 * `options.migrateFromFolder` mengimpor sesi lama useMultiFileAuthState
 * (file `*.json`) sekali, hanya bila database belum punya creds.
 */
const useSqliteAuthState = async (pathOrFolder, options = {}) => {
    const { fileName = 'auth.db', migrateFromFolder, logger, driver } = options;
    if (!pathOrFolder || typeof pathOrFolder !== 'string') {
        throw new Error('useSqliteAuthState membutuhkan path file .db/.sqlite atau folder session.');
    }
    const dbPath = /\.(db|sqlite|sqlite3)$/i.test(pathOrFolder) ? pathOrFolder : (0, path_1.join)(pathOrFolder, fileName);
    const bufReplacer = (_, value) => {
        if (Buffer.isBuffer(value) || value instanceof Uint8Array || value?.type === 'Buffer') {
            return {
                type: 'Buffer',
                data: Buffer.from(value?.data || value).toString('base64')
            };
        }
        return value;
    };
    const bufReviver = (_, value) => {
        if (value && typeof value === 'object' && value.type === 'Buffer' && typeof value.data === 'string') {
            return Buffer.from(value.data, 'base64');
        }
        return value;
    };
    const encode = (value) => {
        if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
            return Buffer.concat([Buffer.from([1]), Buffer.from(value)]);
        }
        return Buffer.concat([Buffer.from([0]), Buffer.from(JSON.stringify(value, bufReplacer), 'utf8')]);
    };
    const decode = (blob) => {
        if (!blob || blob.length === 0) {
            return null;
        }
        const buf = Buffer.from(blob);
        if (buf[0] === 1) {
            return Buffer.from(buf.subarray(1));
        }
        return JSON.parse(buf.subarray(1).toString('utf8'), bufReviver);
    };
    const fixName = (s) => s?.replace(/\//g, '__')?.replace(/:/g, '-');
    const keyOf = (category, id) => fixName(`${category}-${id}`);
    const openDatabase = () => {
        const candidates = driver ? [driver] : ['node:sqlite', 'better-sqlite3', 'sqlite3'];
        const failures = [];
        for (const name of candidates) {
            try {
                if (name === 'node:sqlite') {
                    const { DatabaseSync } = require('node:sqlite');
                    return { name, db: new DatabaseSync(dbPath) };
                }
                if (name === 'better-sqlite3') {
                    const Database = require('better-sqlite3');
                    return { name, db: new Database(dbPath) };
                }
                if (name === 'sqlite3') {
                    const sqlite3 = require('sqlite3');
                    return { name, db: new sqlite3.Database(dbPath) };
                }
                throw new Error(`driver tidak dikenal: ${name}`);
            }
            catch (err) {
                failures.push(`${name}: ${err?.message || err}`);
            }
        }
        throw new Error('useSqliteAuthState membutuhkan driver SQLite: pakai Node.js 22.5+ (node:sqlite bawaan), ' +
            'atau pasang better-sqlite3 / sqlite3 di project kamu, atau gunakan useMultiFileAuthState. ' +
            `Driver yang dicoba gagal: ${failures.join('; ')}`);
    };
    await (0, promises_1.mkdir)((0, path_1.dirname)(dbPath), { recursive: true }).catch(() => { });
    const { name: driverName, db } = openDatabase();
    // Adapter seragam di atas tiga driver: node:sqlite & better-sqlite3 sinkron,
    // sqlite3 berbasis callback. Semua operasi di bawah ini async.
    let exec;
    let getRow;
    let runOps;
    let closeDb;
    if (driverName === 'sqlite3') {
        const run = (sql, params = []) => new Promise((resolve, reject) => {
            db.run(sql, params, (err) => (err ? reject(err) : resolve()));
        });
        exec = (sql) => run(sql);
        getRow = (k) => new Promise((resolve, reject) => {
            db.get('SELECT v FROM auth_state WHERE k = ?', [k], (err, row) => (err ? reject(err) : resolve(row ? row.v : null)));
        });
        runOps = async (ops) => {
            await run('BEGIN');
            try {
                for (const [k, value] of ops) {
                    if (value === null || value === undefined) {
                        await run('DELETE FROM auth_state WHERE k = ?', [k]);
                    }
                    else {
                        await run('INSERT INTO auth_state(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', [k, value]);
                    }
                }
                await run('COMMIT');
            }
            catch (err) {
                await run('ROLLBACK').catch(() => { });
                throw err;
            }
        };
        closeDb = () => new Promise((resolve) => db.close(() => resolve()));
    }
    else {
        const qGet = () => db.prepare('SELECT v FROM auth_state WHERE k = ?');
        const qUpsert = () => db.prepare('INSERT INTO auth_state(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
        const qDelete = () => db.prepare('DELETE FROM auth_state WHERE k = ?');
        exec = async (sql) => { db.exec(sql); };
        getRow = async (k) => {
            const row = qGet().get(k);
            return row ? row.v : null;
        };
        runOps = async (ops) => {
            db.exec('BEGIN');
            try {
                for (const [k, value] of ops) {
                    if (value === null || value === undefined) {
                        qDelete().run(k);
                    }
                    else {
                        qUpsert().run(k, value);
                    }
                }
                db.exec('COMMIT');
            }
            catch (err) {
                db.exec('ROLLBACK');
                throw err;
            }
        };
        closeDb = async () => { db.close(); };
    }
    await exec('PRAGMA journal_mode = TRUNCATE');
    await exec('PRAGMA synchronous = NORMAL');
    await exec('PRAGMA busy_timeout = 5000');
    await exec('CREATE TABLE IF NOT EXISTS auth_state (k TEXT PRIMARY KEY, v BLOB NOT NULL) WITHOUT ROWID');
    const readRaw = async (k) => {
        const blob = await getRow(k);
        if (!blob) {
            return null;
        }
        try {
            return decode(blob);
        }
        catch (err) {
            logger?.warn?.({ k, err: err?.message }, 'sqlite-auth: failed to decode row, treating as missing');
            return null;
        }
    };
    const writeRaw = (k, value) => runOps([[k, encode(value)]]);
    const runMigration = async (folder) => {
        let files;
        try {
            files = await (0, promises_1.readdir)(folder);
        }
        catch {
            return 0;
        }
        const ops = [];
        for (const file of files) {
            if (!file.endsWith('.json')) {
                continue;
            }
            let value;
            try {
                value = JSON.parse(await (0, promises_1.readFile)((0, path_1.join)(folder, file), 'utf8'), bufReviver);
            }
            catch {
                continue;
            }
            if (value === null || value === undefined) {
                continue;
            }
            ops.push([file.slice(0, -'.json'.length), encode(value)]);
        }
        if (ops.length > 0) {
            await runOps(ops);
        }
        return ops.length;
    };
    if (migrateFromFolder && !(await getRow('creds'))) {
        const n = await runMigration(migrateFromFolder);
        if (n > 0) {
            logger?.info?.({ count: n, from: migrateFromFolder }, 'sqlite-auth: migrated legacy auth state');
        }
    }
    let creds = await readRaw('creds');
    if (!creds) {
        // lazy require: auth-utils menarik dependensi socket/crypto
        creds = require('./auth-utils').initAuthCreds();
        await writeRaw('creds', creds);
    }
    const keys = {
        get: async (type, ids) => {
            const data = {};
            for (const id of ids) {
                let value = await readRaw(keyOf(type, id));
                if (type === 'app-state-sync-key' && value) {
                    // lazy require: WAProto hanya dibutuhkan untuk tipe ini
                    const { proto } = require('../../WAProto/index.cjs');
                    value = proto.Message.AppStateSyncKeyData.fromObject(value);
                }
                data[id] = value;
            }
            return data;
        },
        set: async (data) => {
            const ops = [];
            for (const category in data) {
                for (const id in data[category]) {
                    const value = data[category][id];
                    ops.push([keyOf(category, id), value === null || value === undefined ? null : encode(value)]);
                }
            }
            if (ops.length > 0) {
                await runOps(ops);
            }
        },
        clear: async () => {
            await exec("DELETE FROM auth_state WHERE k <> 'creds'");
        }
    };
    return {
        state: {
            creds,
            keys
        },
        saveCreds: async () => {
            await writeRaw('creds', creds);
        },
        close: () => closeDb()
    };
};
exports.useSqliteAuthState = useSqliteAuthState;
