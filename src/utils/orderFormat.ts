export interface OrderIdSource {
  id?: string | null;
  orderNumber?: string | null;
  orderedAt?: string | Date | null;
  createdAt?: string | Date | null;
}

export interface PatientIdSource {
  patientNumber?: string | null;
  patientId?: string | null;
  id?: string | null;
  createdAt?: string | Date | null;
  orderedAt?: string | Date | null;
  patient?: {
    id?: string | null;
    patientNumber?: string | null;
    createdAt?: string | Date | null;
  } | null;
}

function formatPrefixedCode(
  prefix: 'ORD' | 'PAT' | 'RX',
  rawId?: string | null,
  dateInput?: string | Date | null,
  emptyFallback = ''
): string {
  if (!rawId) return emptyFallback;

  const trimmed = String(rawId).trim();
  if (!trimmed || trimmed === '—') return emptyFallback;

  const upperRaw = trimmed.toUpperCase();
  const dashPrefix = `${prefix}-`;
  if (upperRaw.startsWith(dashPrefix) && upperRaw.length <= 20) {
    return upperRaw;
  }

  const suffix = upperRaw.replace(/[^A-Z0-9]/g, '').slice(-6);
  if (!suffix) return emptyFallback;

  if (dateInput) {
    const dt = new Date(dateInput);
    if (!Number.isNaN(dt.getTime())) {
      return `${prefix}-${dt.getFullYear()}-${suffix}`;
    }
  }

  return `${prefix}-${suffix}`;
}

/**
 * Formats a clear, human-readable Order ID strictly from real DB fields
 * (either backend `orderNumber` or deterministic `ORD-YYYY-XXXXXX` derived from `orderedAt` + `id`).
 */
export function formatOrderDisplayId(
  orderOrId?: OrderIdSource | string | null,
  orderedAtOverride?: string | Date | null
): string {
  if (!orderOrId) return 'Order Pending';

  if (typeof orderOrId !== 'string' && orderOrId.orderNumber) {
    return orderOrId.orderNumber;
  }

  const rawId = typeof orderOrId === 'string' ? orderOrId : orderOrId.id || '';
  const dateSource =
    orderedAtOverride ??
    (typeof orderOrId !== 'string' ? orderOrId.orderedAt || orderOrId.createdAt : undefined);

  return formatPrefixedCode('ORD', rawId, dateSource, 'Order Pending');
}

/**
 * Formats a clear, human-readable Patient ID (`PAT-YYYY-XXXXXX` or `PAT-XXXXXX`)
 * strictly from real DB `Patient.id` + `createdAt` fields without exposing raw CUIDs.
 */
export function formatPatientDisplayId(
  patientOrOrderOrId?: PatientIdSource | string | null,
  createdAtOverride?: string | Date | null
): string {
  if (!patientOrOrderOrId) return 'Patient Unlinked';

  if (typeof patientOrOrderOrId === 'string') {
    return formatPrefixedCode('PAT', patientOrOrderOrId, createdAtOverride, 'Patient Unlinked');
  }

  const directNumber =
    patientOrOrderOrId.patientNumber || patientOrOrderOrId.patient?.patientNumber;
  if (directNumber) return directNumber;

  const rawId =
    patientOrOrderOrId.patient?.id ||
    patientOrOrderOrId.patientId ||
    patientOrOrderOrId.id ||
    '';

  const isOrderWrapper = Boolean(patientOrOrderOrId.patientId || patientOrOrderOrId.patient);
  const dateSource =
    createdAtOverride ??
    patientOrOrderOrId.patient?.createdAt ??
    (!isOrderWrapper ? patientOrOrderOrId.createdAt : undefined);

  return formatPrefixedCode('PAT', rawId, dateSource, 'Patient Unlinked');
}

/**
 * Formats a Prescription reference cleanly without dumping a raw 25-char CUID.
 */
export function formatRxDisplayId(rxId?: string | null): string {
  return formatPrefixedCode('RX', rxId, undefined, 'Direct Order');
}

/**
 * Computes real relative or localized timestamp from an order's DB timestamp.
 */
export function formatOrderTimestamp(dateInput?: string | Date | null): string {
  if (!dateInput) return 'Timestamp unavailable';
  const dt = new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return 'Timestamp unavailable';

  const diffMs = Date.now() - dt.getTime();
  if (diffMs >= 0 && diffMs < 60 * 1000) return 'Just now';

  const diffMins = Math.floor(diffMs / (60 * 1000));
  if (diffMins >= 1 && diffMins < 60) return `${diffMins}m ago`;

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours >= 1 && diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return `${diffDays}d ago`;

  return dt.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
