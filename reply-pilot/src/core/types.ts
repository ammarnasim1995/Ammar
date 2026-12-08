/**
 * ReplyPilot core domain types.
 *
 * Design rule: every record that holds user data carries a `workspaceId`.
 * Records are only ever read or written through a WorkspaceScope (see auth.ts),
 * so personal and business data cannot be mixed by accident.
 */

export type WorkspaceType = 'personal' | 'business';

export interface User {
  id: string;
  displayName: string;
}

export interface Workspace {
  id: string;
  type: WorkspaceType;
  name: string;
  ownerId: string;
  /** User ids allowed into this workspace (owner is always a member). */
  memberIds: string[];
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Personal profile and communication preferences
// ---------------------------------------------------------------------------

export type Tone = 'professional' | 'casual' | 'friendly' | 'concise' | 'formal';
export const TONES: Tone[] = ['professional', 'casual', 'friendly', 'concise', 'formal'];

export type LengthTarget = 'short' | 'medium' | 'long';
export type EmojiUse = 'none' | 'light' | 'frequent';

/** Tone profile, one per personal workspace (design doc section 3). */
export interface PersonalProfile {
  workspaceId: string;
  displayName: string;
  /** BCP-47 style code, e.g. "en", "es", "fr", "ar", "ur". */
  primaryLanguage: string;
  otherLanguages: string[];
  /** Subset of the five spec tones. The first one is the default. */
  styleDescriptors: Tone[];
  /** 1 = very casual, 5 = very formal. */
  formality: 1 | 2 | 3 | 4 | 5;
  lengthTarget: LengthTarget;
  maxWords: number;
  emojiUse: EmojiUse;
  greeting: string;
  signOff: string;
  favouritePhrases: string[];
  avoidPhrases: string[];
  /** Professional background, supplied by the user. Only these facts may be used. */
  background: string;
  /** Approved personal facts the assistant may use, e.g. "I'm based in Lahore". */
  approvedFacts: string[];
  /** Topics that must never be answered without explicit approval. */
  restrictedTopics: string[];
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Contacts and contact-level automation
// ---------------------------------------------------------------------------

export type RelationshipCategory =
  | 'family'
  | 'friend'
  | 'colleague'
  | 'manager'
  | 'recruiter'
  | 'client'
  | 'professional_contact'
  | 'service_provider'
  | 'other';

export interface ContactAutomation {
  /**
   * Contact-level mode. The effective mode is the most restrictive of this and
   * the workspace mode. 'approval_required' = every reply needs approval;
   * 'restricted_auto' = contact-level opt-in to Mode C.
   */
  mode: AutomationMode;
  /** Message categories that may be auto-replied (only used with restricted_auto). */
  autoCategories: MessageCategory[];
  /** Excluded contacts get no automatic processing at all; drafts only on explicit request. */
  excluded: boolean;
  /** Contact-level pause (independent of the global pause). */
  paused: boolean;
  /** Off = no facts or summaries are kept for this contact. */
  memoryEnabled: boolean;
}

export interface ContactFact {
  id: string;
  text: string;
  status: 'proposed' | 'approved';
  source: 'user' | 'assistant';
  createdAt: string;
}

export interface Contact {
  id: string;
  workspaceId: string;
  name: string;
  /** Fictional handle in the simulated inbox, or provider id when connected. Never the key. */
  handle: string;
  relationship: RelationshipCategory;
  toneOverride?: Tone;
  formalityOverride?: 1 | 2 | 3 | 4 | 5;
  languageOverride?: string;
  /** Context supplied by the user. */
  contextNotes: string;
  facts: ContactFact[];
  automation: ContactAutomation;
  createdAt: string;
}

/** Relationship presets from the design doc; the user can change them. */
export const RELATIONSHIP_PRESETS: Record<
  RelationshipCategory,
  { tone: Tone; formality: 1 | 2 | 3 | 4 | 5; mode: AutomationMode }
> = {
  family: { tone: 'casual', formality: 1, mode: 'draft_only' },
  friend: { tone: 'friendly', formality: 2, mode: 'draft_only' },
  colleague: { tone: 'friendly', formality: 3, mode: 'draft_only' },
  manager: { tone: 'professional', formality: 4, mode: 'approval_required' },
  client: { tone: 'professional', formality: 4, mode: 'approval_required' },
  recruiter: { tone: 'professional', formality: 4, mode: 'approval_required' },
  professional_contact: { tone: 'professional', formality: 4, mode: 'approval_required' },
  service_provider: { tone: 'concise', formality: 3, mode: 'draft_only' },
  other: { tone: 'friendly', formality: 3, mode: 'draft_only' },
};

// ---------------------------------------------------------------------------
// Conversations and messages
// ---------------------------------------------------------------------------

export type MessageDirection = 'inbound' | 'outbound';

/**
 * Outbound lifecycle. Only a provider delivery confirmation can produce a
 * *_by_provider status. Copy-to-clipboard never counts as sent.
 */
export type OutboundStatus =
  | 'drafted'
  | 'pending_approval'
  /** User approved. Not sent: with the simulated/manual provider the user sends it themselves. */
  | 'approved'
  /** User copied the approved text to the clipboard. Still not sent by ReplyPilot. */
  | 'copied'
  | 'rejected'
  /** Provider confirmed the message was accepted for delivery. */
  | 'sent_by_provider'
  | 'auto_sent_by_provider'
  /** Mode C exercised against the sandbox provider. Nothing was delivered anywhere. */
  | 'auto_sent_simulated';

export const STATUS_LABEL: Record<OutboundStatus, string> = {
  drafted: 'Draft, not sent',
  pending_approval: 'Awaiting your approval, not sent',
  approved: 'Approved, not sent (copy and send it yourself)',
  copied: 'Copied, not sent',
  rejected: 'Rejected',
  sent_by_provider: 'Sent by provider',
  auto_sent_by_provider: 'Auto-sent by provider',
  auto_sent_simulated: 'Simulated auto-send (sandbox, nothing delivered)',
};

export interface Message {
  id: string;
  workspaceId: string;
  conversationId: string;
  direction: MessageDirection;
  text: string;
  createdAt: string;
  /** Simulated messages are labelled throughout the UI and audit log. */
  simulated: boolean;
  /** Only set for outbound messages. */
  status?: OutboundStatus;
}

export interface Conversation {
  id: string;
  workspaceId: string;
  contactId: string;
  lastMessageAt: string;
  /** True when the latest inbound message has no approved/sent reply. */
  unanswered: boolean;
  urgent: boolean;
  summary?: string;
}

// ---------------------------------------------------------------------------
// Classification, policy and drafts
// ---------------------------------------------------------------------------

export type MessageCategory =
  // Low-risk categories that may be eligible for auto-reply
  | 'greeting'
  | 'acknowledgement'
  | 'availability'
  | 'general_chat'
  | 'information_request'
  // Always-approve categories
  | 'financial'
  | 'legal'
  | 'medical'
  | 'employment'
  | 'emotional'
  | 'confidential'
  | 'commitment'
  | 'purchase_booking'
  | 'ambiguous';

export const SENSITIVE_CATEGORIES: MessageCategory[] = [
  'financial',
  'legal',
  'medical',
  'employment',
  'emotional',
  'confidential',
  'commitment',
  'purchase_booking',
  'ambiguous',
];

export const AUTO_ELIGIBLE_CATEGORIES: MessageCategory[] = [
  'greeting',
  'acknowledgement',
  'availability',
  'general_chat',
];

export interface Classification {
  categories: MessageCategory[];
  /** Primary category used for display. */
  primary: MessageCategory;
  urgent: boolean;
  /** 0..1, how sure the classifier is. Low confidence → 'ambiguous'. */
  confidence: number;
  injectionSuspected: boolean;
  injectionSignals: string[];
  restrictedTopicHits: string[];
}

export type AutomationMode = 'draft_only' | 'approval_required' | 'restricted_auto';

export interface AutomationSettings {
  workspaceId: string;
  mode: AutomationMode;
  /** Global pause. When true nothing is sent automatically, ever. */
  paused: boolean;
  /** Explicit opt-in to automatic sending. Required for Mode C. */
  autoSendOptIn: { confirmed: boolean; confirmedAt?: string };
  /** Which provider adapter the personal inbox uses. */
  providerId: 'simulated' | 'sandbox';
  /** Minimum generator confidence before an automatic send is allowed. */
  minAutoConfidence: number;
  /** Days to keep messages before the retention job deletes them. 0 = keep. */
  retentionDays: number;
  updatedAt: string;
}

export type PolicyAction = 'draft_only' | 'await_approval' | 'auto_send';

export interface PolicyDecision {
  action: PolicyAction;
  /** Human-readable reasons; always populated so the dashboard can explain itself. */
  reasons: string[];
}

export interface Draft {
  id: string;
  workspaceId: string;
  conversationId: string;
  contactId: string;
  inboundMessageId: string;
  text: string;
  originalText: string;
  tone: Tone;
  language: string;
  status: OutboundStatus;
  classification: Classification;
  decision: PolicyDecision;
  /** Facts the generator actually used, for transparency. */
  groundedOn: string[];
  /** Things the generator could not know and the user must fill in. */
  needsUserInput: string[];
  generator: string;
  confidence: number;
  createdAt: string;
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------

export type AuditAction =
  | 'profile_updated'
  | 'contact_created'
  | 'contact_updated'
  | 'contact_deleted'
  | 'message_received'
  | 'draft_generated'
  | 'draft_edited'
  | 'draft_regenerated'
  | 'draft_approved'
  | 'draft_rejected'
  | 'draft_copied'
  | 'message_sent'
  | 'message_auto_sent'
  | 'message_auto_sent_simulated'
  | 'fact_proposed'
  | 'fact_approved'
  | 'fact_rejected'
  | 'template_used'
  | 'auto_send_blocked'
  | 'automation_paused'
  | 'automation_resumed'
  | 'automation_mode_changed'
  | 'auto_send_opt_in'
  | 'auto_send_opt_out'
  | 'contact_paused'
  | 'contact_resumed'
  | 'data_deleted'
  | 'access_denied';

export interface AuditEntry {
  id: string;
  workspaceId: string;
  actorId: string;
  /** 'user' for a person, 'assistant' for automated actions. */
  actorKind: 'user' | 'assistant' | 'system';
  action: AuditAction;
  targetId?: string;
  detail: string;
  simulated: boolean;
  at: string;
}

export interface Template {
  id: string;
  workspaceId: string;
  name: string;
  body: string;
  shortcut: string;
  tone: Tone;
  /** literal = insert as is; adapt = rewrite in the contact's tone. */
  mode: 'literal' | 'adapt';
}
