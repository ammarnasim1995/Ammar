/**
 * WhatsApp Business Platform (Cloud API) adapter, for BUSINESS workspaces only.
 *
 * Status: adapter skeleton. It is not used by the personal workspace and is
 * never constructed in the browser demo. Running it for real requires a Meta
 * app, a business phone number, and the credentials listed in
 * docs/INTEGRATIONS.md, held server-side in environment variables.
 *
 * Key platform rules encoded here:
 * - Free-form replies only inside the 24h customer service window; outside it
 *   an approved template is required (we refuse rather than guess).
 * - Inbound webhooks must be signature-verified (see server/webhook.ts)
 *   before `handleWebhookEvent` is called.
 * - Personal WhatsApp accounts cannot be connected through this API.
 */
import type {
  ConversationMetadata,
  DeliveryState,
  InboundEvent,
  MessagingProvider,
  ProviderCapabilities,
  SendRequest,
  SendResult,
} from './types';

export interface WhatsAppCloudConfig {
  phoneNumberId: string;
  accessToken: string;
  graphApiVersion: string;
  /** Injected for testability; defaults to global fetch. */
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

const WINDOW_HOURS = 24;

export class WhatsAppCloudProvider implements MessagingProvider {
  private handlers = new Set<(e: InboundEvent) => void>();
  private statusHandlers = new Set<(id: string, s: DeliveryState) => void>();

  constructor(private cfg: WhatsAppCloudConfig) {
    if (!cfg.phoneNumberId || !cfg.accessToken) {
      throw new Error('WhatsAppCloudProvider needs WHATSAPP_PHONE_NUMBER_ID and WHATSAPP_ACCESS_TOKEN (server-side only).');
    }
  }

  capabilities(): ProviderCapabilities {
    return {
      providerId: 'whatsapp_cloud',
      label: 'WhatsApp Business Platform (Cloud API)',
      workspaceTypes: ['business'],
      canReceive: true,
      canSend: true,
      simulated: false,
      requiresServiceWindow: true,
      serviceWindowHours: WINDOW_HOURS,
      requiresTemplateOutsideWindow: true,
      supportsDeliveryStatus: true,
      supportsHistorySync: false,
      supportsGroups: false,
      notes: [
        'Business numbers only; cannot connect a personal WhatsApp account.',
        'Free-form replies only within 24h of the customer’s last message.',
        'Must be scoped to the business’s own customer service (Meta policy from 15 Jan 2026).',
      ],
    };
  }

  onMessage(handler: (e: InboundEvent) => void) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onDeliveryStatus(handler: (id: string, s: DeliveryState) => void) {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  windowOpen(lastInboundAt?: string): boolean {
    if (!lastInboundAt) return false;
    const now = (this.cfg.now ?? (() => new Date()))().getTime();
    return now - new Date(lastInboundAt).getTime() < WINDOW_HOURS * 3600_000;
  }

  async getConversationMetadata(handle: string): Promise<ConversationMetadata> {
    return { handle };
  }

  async send(req: SendRequest): Promise<SendResult> {
    if (!this.windowOpen(req.lastInboundAt)) {
      return {
        ok: false,
        delivered: false,
        simulated: false,
        state: 'not_sent',
        error: 'Outside the 24h customer service window: an approved template is required.',
      };
    }
    const f = this.cfg.fetchImpl ?? fetch;
    const res = await f(`https://graph.facebook.com/${this.cfg.graphApiVersion}/${this.cfg.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.cfg.accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to: req.toHandle, type: 'text', text: { body: req.text } }),
    });
    if (!res.ok) {
      return { ok: false, delivered: false, simulated: false, state: 'failed', error: `Cloud API HTTP ${res.status}` };
    }
    const body = (await res.json()) as { messages?: { id: string }[] };
    return {
      ok: true,
      delivered: true,
      simulated: false,
      externalMessageId: body.messages?.[0]?.id,
      state: 'accepted',
    };
  }

  /** Parse a verified webhook payload into inbound events and status updates. */
  handleWebhookEvent(payload: unknown): InboundEvent[] {
    const events: InboundEvent[] = [];
    const p = payload as {
      entry?: { changes?: { value?: {
        contacts?: { wa_id: string; profile?: { name?: string } }[];
        messages?: { id: string; from: string; timestamp: string; type: string; text?: { body: string } }[];
        statuses?: { id: string; status: string }[];
      } }[] }[];
    };
    for (const entry of p?.entry ?? []) {
      for (const change of entry.changes ?? []) {
        const v = change.value ?? {};
        for (const m of v.messages ?? []) {
          if (m.type !== 'text' || !m.text) continue;
          const name = v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name;
          const ev: InboundEvent = {
            externalMessageId: m.id,
            fromHandle: m.from,
            fromName: name,
            text: m.text.body,
            receivedAt: new Date(Number(m.timestamp) * 1000).toISOString(),
          };
          events.push(ev);
          this.handlers.forEach((h) => h(ev));
        }
        for (const s of v.statuses ?? []) {
          const state = (['delivered', 'read', 'failed'].includes(s.status) ? s.status : 'accepted') as DeliveryState;
          this.statusHandlers.forEach((h) => h(s.id, state));
        }
      }
    }
    return events;
  }
}
