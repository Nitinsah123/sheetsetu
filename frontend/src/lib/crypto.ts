import { ReliefRequestPayload } from '../types/relief';

/**
 * Generates a deterministic SHA-256 hex idempotency key on the client
 * using the Web Crypto API (`crypto.subtle.digest('SHA-256', ...)`).
 */
export async function generateDeterministicIdempotencyKey(
  payload: ReliefRequestPayload
): Promise<string> {
  const canonical = JSON.stringify({
    state: payload.state.trim(),
    district: payload.district.trim(),
    village: (payload.village ?? '').trim(),
    category: payload.category,
    urgency: payload.urgency,
    strandedCount: payload.strandedCount,
    tempC: payload.tempC,
    coordinates: (payload.coordinates ?? '').trim(),
    notes: (payload.notes ?? '').trim(),
    clientCreatedAt: payload.clientCreatedAt ?? '',
  });

  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(canonical);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  }

  throw new Error('Web Crypto API (crypto.subtle.digest) is unavailable in this environment.');
}
