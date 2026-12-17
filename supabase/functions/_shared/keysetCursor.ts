export type KeysetSortKind = 'iso_date' | 'timestamp' | 'text';

export interface ParsedKeysetCursor {
  sortValue: string;
  id: string;
  sort?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(encoded: string): string {
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((encoded.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeKeysetCursor(sortValue: string, id: string, sort?: string): string {
  const payload = sort ? { v: 1, s: sortValue, i: id, m: sort } : { v: 1, s: sortValue, i: id };
  return toBase64Url(JSON.stringify(payload));
}

export function parseKeysetCursor(
  raw: unknown,
  kind: KeysetSortKind,
  expectedSort?: string
): { ok: true; cursor: ParsedKeysetCursor } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'Invalid pagination cursor.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fromBase64Url(raw.trim()));
  } catch {
    return { ok: false, error: 'Malformed pagination cursor.' };
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Malformed pagination cursor.' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1 || typeof obj.s !== 'string' || typeof obj.i !== 'string') {
    return { ok: false, error: 'Malformed pagination cursor.' };
  }
  const sort = typeof obj.m === 'string' ? obj.m.trim() : undefined;
  if (expectedSort !== undefined && sort !== expectedSort) {
    return { ok: false, error: 'Pagination cursor does not match the selected sort order.' };
  }
  const sortValue = obj.s;
  const id = obj.i.trim();
  if (!UUID_REGEX.test(id)) {
    return { ok: false, error: 'Malformed pagination cursor id.' };
  }
  if (kind === 'iso_date') {
    if (!ISO_DATE_REGEX.test(sortValue) || Number.isNaN(Date.parse(`${sortValue}T00:00:00.000Z`))) {
      return { ok: false, error: 'Malformed date pagination cursor.' };
    }
  } else if (kind === 'timestamp') {
    if (!sortValue.trim() || Number.isNaN(Date.parse(sortValue))) {
      return { ok: false, error: 'Malformed timestamp pagination cursor.' };
    }
  } else if (!sortValue || sortValue.length > 300) {
    return { ok: false, error: 'Malformed text pagination cursor.' };
  }
  return { ok: true, cursor: { sortValue, id, ...(sort ? { sort } : {}) } };
}

export function escapePostgrestIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

export function quotePostgrestValue(val: string): string {
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function paginateKeysetRows<T extends { id: string }>(
  rows: readonly T[],
  pageSize: number,
  getSortValue: (row: T) => string,
  sort?: string
): { items: T[]; nextCursor: string | null; hasMore: boolean } {
  const hasMore = rows.length > pageSize;
  const items = rows.slice(0, pageSize);
  const last = items[items.length - 1];
  const nextCursor = hasMore && last ? encodeKeysetCursor(getSortValue(last), String(last.id), sort) : null;
  return { items, nextCursor, hasMore };
}

export function extractSortedDepartments(
  rows: ReadonlyArray<{ department?: unknown }>
): string[] {
  const set = new Set<string>();
  for (const row of rows) {
    if (typeof row.department === 'string') {
      const trimmed = row.department.trim();
      if (trimmed) set.add(trimmed);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}
