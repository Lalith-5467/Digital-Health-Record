/**
 * Deterministic, DB-backed reference formatters for clinical & audit identifiers.
 * Always derives formatted display codes strictly from real Prisma primary keys
 * and timestamps while keeping raw CUID keys intact for database relations.
 */

export function formatEntityDisplayCode(
  prefix: 'ORD' | 'PAT' | 'RX',
  rawId?: string | null,
  dateInput?: string | Date | null,
  suffixLength = 6
): string {
  if (!rawId) return '';

  const upperRaw = String(rawId).trim().toUpperCase();
  const dashPrefix = `${prefix}-`;
  if (upperRaw.startsWith(dashPrefix) && upperRaw.length <= 20) {
    return upperRaw;
  }

  const suffix = upperRaw.replace(/[^A-Z0-9]/g, '').slice(-suffixLength);
  if (!suffix) return '';

  if (dateInput) {
    const dt = new Date(dateInput);
    if (!Number.isNaN(dt.getTime())) {
      return `${prefix}-${dt.getFullYear()}-${suffix}`;
    }
  }

  return `${prefix}-${suffix}`;
}

export function formatOrderCode(orderId?: string | null, orderedAt?: string | Date | null): string {
  return formatEntityDisplayCode('ORD', orderId, orderedAt, 6);
}

export function formatPatientCode(patientId?: string | null, createdAt?: string | Date | null): string {
  return formatEntityDisplayCode('PAT', patientId, createdAt, 6);
}

export function formatRxCode(rxId?: string | null): string {
  return formatEntityDisplayCode('RX', rxId, undefined, 6);
}
