/**
 * Messaging provider abstraction.
 *
 * ReplyPilot talks to messaging networks only through this interface, so the
 * personal inbox can move from the simulated provider to a real one (if an
 * official personal route ever exists) without touching policy, AI or UI code.
 *
 * Capabilities are reported by the provider, never assumed by the caller. The
 * policy engine refuses to auto-send when `canSend` is false.
 */
import type { WorkspaceType } from '../core/types';

export interface ProviderCapabilities {
  providerId: string;
  label: string;
  /** Workspace types this provider may serve. */
  workspaceTypes: WorkspaceType[];
  canReceive: boolean;
  canSend: boolean;
  /** True if nothing leaves the app (simulated inbox or sandbox). */
  simulated: boolean;
  /** Business Platform: free-form replies only inside the customer service window. */
  requiresServiceWindow: boolean;
  serviceWindowHours?: number;
  requiresTemplateOutsideWindow: boolean;
  supportsDeliveryStatus: boolean;
  supportsHistorySync: boolean;
  supportsGroups: boolean;
  notes: string[];
}

export interface InboundEvent {
  externalMessageId: string;
  fromHandle: string;
  fromName?: string;
  text: string;
  receivedAt: string;
}

export interface SendRequest {
  toHandle: string;
  text: string;
  /** Last inbound time, so window-limited providers can check eligibility. */
  lastInboundAt?: string;
}

export type DeliveryState = 'not_sent' | 'accepted' | 'delivered' | 'read' | 'failed';

export interface SendResult {
  ok: boolean;
  /** Only true when the provider actually accepted the message for delivery. */
  delivered: boolean;
  simulated: boolean;
  externalMessageId?: string;
  state: DeliveryState;
  error?: string;
}

export interface ConversationMetadata {
  handle: string;
  displayName?: string;
  lastInboundAt?: string;
  windowOpen?: boolean;
}

export interface MessagingProvider {
  capabilities(): ProviderCapabilities;
  /** Register a handler for inbound messages (webhook-fed or simulated). */
  onMessage(handler: (event: InboundEvent) => void): () => void;
  send(req: SendRequest): Promise<SendResult>;
  getConversationMetadata(handle: string): Promise<ConversationMetadata>;
  /** Handle a raw provider webhook (already signature-verified upstream). */
  handleWebhookEvent?(payload: unknown): InboundEvent[];
  onDeliveryStatus?(handler: (externalMessageId: string, state: DeliveryState) => void): () => void;
}
