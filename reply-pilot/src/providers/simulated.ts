/**
 * Simulated personal inbox provider.
 *
 * There is no official API for ordinary personal WhatsApp accounts (see
 * docs/INTEGRATIONS.md), so the personal workspace uses this provider:
 * - "Incoming" messages are injected by the user (demo buttons / paste box).
 * - `canSend` is false. `send()` never pretends to deliver; it returns
 *   delivered=false so the UI shows "Copied, not sent".
 *
 * `SandboxProvider` is a test double for exercising Mode C end to end. It
 * reports canSend=true but `simulated=true`, and every result is labelled
 * as a simulated auto-send. Nothing leaves the browser.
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

class BaseLocalProvider {
  protected handlers = new Set<(e: InboundEvent) => void>();
  protected statusHandlers = new Set<(id: string, s: DeliveryState) => void>();
  private seq = 0;

  onMessage(handler: (event: InboundEvent) => void) {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  onDeliveryStatus(handler: (id: string, s: DeliveryState) => void) {
    this.statusHandlers.add(handler);
    return () => this.statusHandlers.delete(handler);
  }

  /** Inject a simulated incoming message (demo controls, paste box, tests). */
  simulateIncoming(fromHandle: string, text: string, fromName?: string): InboundEvent {
    const event: InboundEvent = {
      externalMessageId: `sim-in-${Date.now().toString(36)}-${++this.seq}`,
      fromHandle,
      fromName,
      text,
      receivedAt: new Date().toISOString(),
    };
    this.handlers.forEach((h) => h(event));
    return event;
  }

  async getConversationMetadata(handle: string): Promise<ConversationMetadata> {
    return { handle };
  }

  protected nextId(prefix: string) {
    return `${prefix}-${Date.now().toString(36)}-${++this.seq}`;
  }
}

export class SimulatedPersonalProvider extends BaseLocalProvider implements MessagingProvider {
  capabilities(): ProviderCapabilities {
    return {
      providerId: 'simulated',
      label: 'Simulated inbox (manual copy)',
      workspaceTypes: ['personal'],
      canReceive: true,
      canSend: false,
      simulated: true,
      requiresServiceWindow: false,
      requiresTemplateOutsideWindow: false,
      supportsDeliveryStatus: false,
      supportsHistorySync: false,
      supportsGroups: false,
      notes: [
        'No official API exists for personal WhatsApp accounts.',
        'Incoming messages are simulated or pasted by you.',
        'ReplyPilot never sends: approve, copy, and send it yourself in WhatsApp.',
      ],
    };
  }

  async send(_req: SendRequest): Promise<SendResult> {
    return {
      ok: false,
      delivered: false,
      simulated: true,
      state: 'not_sent',
      error: 'The simulated personal provider cannot send. Copy the reply and send it yourself.',
    };
  }
}

export class SandboxProvider extends BaseLocalProvider implements MessagingProvider {
  public outbox: { id: string; to: string; text: string; at: string }[] = [];

  capabilities(): ProviderCapabilities {
    return {
      providerId: 'sandbox',
      label: 'Sandbox (simulated delivery)',
      workspaceTypes: ['personal', 'business'],
      canReceive: true,
      canSend: true,
      simulated: true,
      requiresServiceWindow: false,
      requiresTemplateOutsideWindow: false,
      supportsDeliveryStatus: true,
      supportsHistorySync: false,
      supportsGroups: false,
      notes: [
        'For testing restricted auto-reply only.',
        'Messages go to a local sandbox outbox. Nothing is delivered to anyone.',
      ],
    };
  }

  async send(req: SendRequest): Promise<SendResult> {
    const id = this.nextId('sandbox-out');
    this.outbox.push({ id, to: req.toHandle, text: req.text, at: new Date().toISOString() });
    this.statusHandlers.forEach((h) => h(id, 'accepted'));
    return { ok: true, delivered: false, simulated: true, externalMessageId: id, state: 'accepted' };
  }
}
