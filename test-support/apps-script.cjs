const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sourcePath = path.resolve(__dirname, '../google-apps-script/Code.gs');
const hasAppsScript = fs.existsSync(sourcePath);
const headers = ['Дата заявки', 'Статус', 'ФИО', 'Контакт', 'Заезд', 'Выезд',
  'Ночей', 'Людей', 'Питомцы', 'Баня, ч', 'Итого, р', 'Комментарий'];

function appsScript({ now = '2026-12-03T10:00:00Z', timeZone = 'Europe/Minsk', initial = [],
  telegram = () => ({ getResponseCode: () => 200, getContentText: () => '{"ok":true}' }) } = {}) {
  const rows = [headers.slice(), ...initial.map((row) => row.slice())];
  const telegramCalls = [];
  const logs = [];
  const properties = new Map([['SPREADSHEET_ID', 'fake-spreadsheet'], ['BOT_TOKEN', 'mock-token'], ['CHAT_ID', 'mock-chat']]);
  let locked = false;
  let capacity = 12;
  let rowCapacity = rows.length;
  let flushed = false;
  let blockLock = false;
  let written = false;
  let failAfterFlush = false;
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
  }
  function requireLock() { assert.equal(locked, true); }
  const sheet = {
    getLastRow: () => rows.length,
    getMaxRows: () => rowCapacity,
    insertRowsAfter(after, count) {
      requireLock();
      assert.equal(after, rowCapacity);
      rowCapacity += count;
    },
    getMaxColumns: () => capacity,
    getLastColumn: () => Math.max(...rows.map((row) => row.length)),
    insertColumnsAfter(after, count) {
      requireLock();
      assert.equal(after, capacity);
      capacity += count;
    },
    getRange(row, column, height = 1, width = 1) {
      function set(values) {
        requireLock();
        assert.ok(column + width - 1 <= capacity);
        assert.ok(row + height - 1 <= rowCapacity);
        for (let r = 0; r < height; r++) {
          rows[row - 1 + r] ??= [];
          for (let c = 0; c < width; c++) rows[row - 1 + r][column - 1 + c] = values[r][c];
        }
        written = true;
      }
      return {
        getValues: () => Array.from({ length: height }, (_, r) =>
          Array.from({ length: width }, (_, c) => rows[row - 1 + r]?.[column - 1 + c] ?? '')),
        setValues: set,
        setValue: (value) => set([[value]]),
        setNumberFormat: requireLock,
        createTextFinder(value) {
          return {
            matchEntireCell(entire) { assert.ok(entire); return this; },
            findNext() {
              const found = rows.findIndex((entry, i) => i >= row - 1 && i < row - 1 + height &&
                entry[column - 1] === value);
              return found < 0 ? null : { getRow: () => found + 1 };
            },
          };
        },
      };
    },
  };
  const services = {
    Date: Clock,
    console: { warn: (...args) => logs.push(args.join(' ')) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (contents) => ({ setMimeType: () => JSON.parse(contents) }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (key) => properties.get(key) }) },
    SpreadsheetApp: {
      openById(id) {
        assert.equal(id, 'fake-spreadsheet');
        return { getSheetByName: (name) => name === 'Заявки' ? sheet : null, getSpreadsheetTimeZone: () => timeZone };
      },
      flush() {
        requireLock();
        flushed = true;
        if (failAfterFlush && written) {
          failAfterFlush = false;
          throw new Error('simulated uncertainty after persistence');
        }
      },
    },
    LockService: {
      getScriptLock: () => ({
        tryLock() {
          if (blockLock || locked) return false;
          locked = true;
          flushed = written = false;
          return true;
        },
        releaseLock() {
          requireLock();
          if (written) assert.equal(flushed, true);
          locked = false;
        },
      }),
    },
    Utilities: {
      formatDate(date, zone, pattern) {
        assert.equal(pattern, 'yyyy-MM-dd');
        return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: zone }).format(date);
      },
      getUuid: randomUUID,
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      computeDigest: (algorithm, value, encoding) => createHash(algorithm).update(value, encoding).digest(),
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString('base64url'),
    },
    UrlFetchApp: {
      fetch(_url, options) {
        assert.equal(locked, false);
        const payload = JSON.parse(options.payload);
        telegramCalls.push(payload);
        return telegram(payload);
      },
    },
  };
  const server = vm.createContext(services);
  vm.runInContext(fs.readFileSync(sourcePath, 'utf8'), server, { filename: 'Code.gs' });
  return {
    rows, telegramCalls, logs, properties,
    setup: () => server.setup(),
    busy: () => server.doGet({ parameter: { action: 'busy' } }),
    raw: (contents, length = Buffer.byteLength(contents)) => server.doPost({ postData: { contents, length } }),
    post(data) { return this.raw(JSON.stringify(data)); },
    blockLock() { blockLock = true; },
    interruptAfterWrite() { failAfterFlush = true; },
  };
}

module.exports = { appsScript, headers, hasAppsScript };
