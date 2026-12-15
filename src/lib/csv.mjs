import { DomainError } from './common.mjs';

export const MAX_CSV_BYTES = 5 * 1024 * 1024;
export const MAX_CSV_ROWS = 10_000;
const blocked = new Set(['__proto__', 'prototype', 'constructor']);

// Scan each field once, preserving line breaks inside quoted fields.
// Record numbers count logical CSV records, including the header.
export function parseCsv(text, required = []) {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_CSV_BYTES) {
    throw new DomainError('Expected CSV text up to 5 MiB.', 'INVALID_CSV');
  }
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const rows = [];
  const headers = [];
  const names = new Set();
  let record = 1;

  function invalid(reason) {
    throw new DomainError(`CSV record ${record} — ${reason}`, 'INVALID_CSV');
  }

  function field() {
    if (text[i] !== '"') {
      const start = i;
      while (i < text.length && !',\r\n'.includes(text[i])) {
        if (text[i] === '"') invalid('Unexpected quote.');
        i++;
      }
      return text.slice(start, i);
    }
    const start = ++i;
    while (i < text.length) {
      if (text[i++] !== '"') continue;
      if (text[i] === '"') {
        i++;
        continue;
      }
      if (i < text.length && !',\r\n'.includes(text[i])) invalid('Unexpected text after closing quote.');
      return text.slice(start, i - 1).replaceAll('""', '"');
    }
    invalid('Unclosed quote.');
  }

  while (i < text.length) {
    if (record > MAX_CSV_ROWS + 1) invalid('Maximum of 10,000 data rows exceeded.');
    const row = Object.create(null);
    let column = 0;
    while (true) {
      const value = field();
      if (record === 1) {
        const key = value.trim().toLowerCase();
        if (!key || blocked.has(key) || names.has(key)) invalid('Empty, unsafe or duplicate header.');
        names.add(key);
        headers.push(key);
      } else {
        if (column >= headers.length) invalid('Too many fields.');
        row[headers[column]] = value;
      }
      column++;
      if (text[i] !== ',') break;
      i++;
    }
    if (record === 1) {
      for (const key of required) if (!names.has(key)) invalid(`Missing ${key}.`);
    } else {
      if (column !== headers.length) invalid('Too few fields.');
      rows.push(row);
    }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    record++;
  }
  if (!headers.length) invalid('Missing header.');
  if (!rows.length) invalid('Expected at least one order.');
  return rows;
}
