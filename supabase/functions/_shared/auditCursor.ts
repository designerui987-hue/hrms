export interface ParsedAuditCursor {
  occurredAt: string;
  eventId: string;
}

const SAFE_EVENT_ID = /^[a-zA-Z0-9_-]{1,128}$/;

export function encodeAuditCursor(occurredAt: string, eventId: string): string {
  return `${occurredAt}::${eventId}`;
}

export function parseAuditCursor(
  raw: unknown
): { ok: true; cursor: ParsedAuditCursor } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Invalid audit log pagination cursor.' };
  }
  const trimmed = raw.trim();
  const sepIdx = trimmed.indexOf('::');
  if (sepIdx <= 0) {
    return { ok: false, error: 'Invalid audit log pagination cursor format.' };
  }
  const occurredAt = trimmed.slice(0, sepIdx).trim();
  const eventId = trimmed.slice(sepIdx + 2).trim();
  if (!occurredAt || Number.isNaN(Date.parse(occurredAt)) || !SAFE_EVENT_ID.test(eventId)) {
    return { ok: false, error: 'Malformed audit log pagination cursor.' };
  }
  return { ok: true, cursor: { occurredAt, eventId } };
}

export function paginateAuditRows<T extends { occurred_at: string; event_id: string }>(
  rows: readonly T[],
  pageSize: number
): { items: T[]; nextCursor: string | null; hasMore: boolean } {
  const hasMore = rows.length > pageSize;
  const items = rows.slice(0, pageSize);
  const last = items[items.length - 1];
  const nextCursor =
    hasMore && last ? encodeAuditCursor(String(last.occurred_at), String(last.event_id)) : null;
  return { items, nextCursor, hasMore };
}
