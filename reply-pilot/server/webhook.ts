/**
 * WhatsApp Business Platform webhook verification (server-side only).
 *
 * 1. Subscription handshake (GET): Meta sends hub.mode=subscribe,
 *    hub.verify_token and hub.challenge. Echo the challenge only when the token
 *    matches WHATSAPP_VERIFY_TOKEN.
 * 2. Event delivery (POST): Meta signs the raw body with the app secret and sends
 *    `X-Hub-Signature-256: sha256=<hex>`. Compute HMAC-SHA256 over the exact raw
 *    bytes and compare in constant time before parsing anything.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verifySubscription(
  query: Record<string, string | undefined>,
  expectedToken: string,
): { ok: true; challenge: string } | { ok: false } {
  if (!expectedToken) return { ok: false };
  if (query['hub.mode'] === 'subscribe' && query['hub.verify_token'] === expectedToken && query['hub.challenge']) {
    return { ok: true, challenge: query['hub.challenge'] };
  }
  return { ok: false };
}

export function verifySignature(rawBody: string | Buffer, signatureHeader: string | undefined, appSecret: string): boolean {
  if (!appSecret || !signatureHeader || !signatureHeader.startsWith('sha256=')) return false;
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex');
  const given = signatureHeader.slice('sha256='.length);
  if (given.length !== expected.length || !/^[0-9a-f]+$/i.test(given)) return false;
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(given, 'hex'));
}
