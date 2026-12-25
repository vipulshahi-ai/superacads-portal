// Small stand-ins for the Google Apps Script services that apps-script/*.gs uses.

import { createHmac, randomUUID } from 'node:crypto';
import { parseCsv } from '../../scripts/lib/data.mjs';

export const quiet = { log() {}, error() {}, warn() {} };

/** Midnight in India time, the way Sheets hands back a date cell. */
export const ist = (day) => new Date(`${day}T00:00:00+05:30`);

const isBlank = (v) => v === '' || v === undefined || v === null;

export function fakeSheet(name, rows) {
  const formats = {};
  const sheet = {
    rows,
    formats,
    getName: () => name,
    getLastRow() {
      let n = rows.length;
      while (n > 0 && !(rows[n - 1] || []).some((v) => !isBlank(v))) n -= 1;
      return n;
    },
    getLastColumn: () => Math.max(0, ...rows.map((r) => r.length)),
    getMaxRows: () => Math.max(rows.length, 10),
    insertRowsAfter() {},
    appendRow(values) {
      rows.length = sheet.getLastRow();
      rows.push([...values]);
      return sheet;
    },
    deleteRow(row) {
      rows.splice(row - 1, 1);
      return sheet;
    },
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getValues: () => Array.from({ length: numRows }, (_, i) =>
          Array.from({ length: numCols }, (_, j) => rows[row - 1 + i]?.[col - 1 + j] ?? '')),
        setValues(values) {
          values.forEach((r, i) => r.forEach((v, j) => {
            rows[row - 1 + i] ??= [];
            rows[row - 1 + i][col - 1 + j] = v;
          }));
          return this;
        },
        setNumberFormat(format) {
          for (let i = 0; i < numRows; i += 1) for (let j = 0; j < numCols; j += 1) formats[`${row + i}:${col + j}`] = format;
          return this;
        },
      };
    },
  };
  return sheet;
}

const toBytes = (v) => (typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(Uint8Array.from(v, (b) => b & 255)));
const toSigned = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));

/**
 * Builds the services. `tabs` maps tab names to rows (header row first).
 * `github` answers GitHub searches: it gets the URL and returns { code, items }.
 * `files` maps CSV file names to text for UrlFetchApp. `props` holds Script Properties.
 */
export function fakeGoogle(tabs, { files = {}, props = {}, github = () => ({ code: 200, items: [] }) } = {}) {
  const sheets = Object.fromEntries(Object.entries(tabs).map(([name, rows]) => [name, fakeSheet(name, rows)]));
  const cache = new Map();
  const fetched = [];
  const mails = [];
  const globals = {
    console: quiet,
    Date, // so that `value instanceof Date` inside the scripts sees the test's dates
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheets[n] || null, getSpreadsheetTimeZone: () => 'Asia/Kolkata' }),
      getUi: () => { throw new Error('No UI in tests'); },
    },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
    Utilities: {
      formatDate: (date, timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date),
      parseCsv,
      getUuid: () => randomUUID(),
      sleep() {},
      base64EncodeWebSafe: (v) => toBytes(v).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: (s) => toSigned(Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
      newBlob: (bytes) => ({ getDataAsString: () => toBytes(bytes).toString('utf8') }),
      computeHmacSha256Signature: (value, key) => toSigned(createHmac('sha256', key).update(value).digest()),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: (k) => cache.delete(k) }) },
    MailApp: { getRemainingDailyQuota: () => 1500 - mails.length, sendEmail: (mail) => { mails.push(mail); } },
    ContentService: { MimeType: { JSON: 'application/json' }, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); } }) },
    UrlFetchApp: {
      fetch(url, options) {
        fetched.push({ url, options });
        if (url.startsWith('https://api.github.com/')) {
          const { code, items } = github(new URL(url));
          return { getResponseCode: () => code, getContentText: () => JSON.stringify({ items }) };
        }
        const name = url.split('/').pop();
        return { getResponseCode: () => (name in files ? 200 : 404), getContentText: () => files[name] ?? '' };
      },
    },
  };
  return { sheets, globals, fetched, props, mails, cache };
}
