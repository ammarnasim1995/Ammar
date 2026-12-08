/**
 * ReplyPilotService: the application layer.
 *
 * Every public method takes a Session and calls `auth.authorize()` first, then
 * works only inside the partition for that session's workspace. Retrieval for
 * the AI (`buildReplyContext`) reads from the same scoped partition, so a
 * business session can never pull personal data into a prompt, and vice versa.
 *
 * Audit entries never contain message text (data minimisation); they hold ids,
 * categories and the rule that applied.
 */
import { AuthService, AuthorizationError, type Session, type WorkspaceScope } from './auth';
import { classifyMessage } from './classifier';
import { decide } from './policy';
import { DataStore, type Partition } from './store';
import { newId, nowIso } from './ids';
import {
  RELATIONSHIP_PRESETS,
  type AuditAction,
  type AutomationMode,
  type AutomationSettings,
  type Contact,
  type ContactAutomation,
  type Conversation,
  type Draft,
  type Message,
  type PersonalProfile,
  type RelationshipCategory,
  type Template,
  type Tone,
} from './types';
import type { ReplyContext, ReplyGenerator } from '../ai/types';
import { LocalTemplateGenerator } from '../ai/localGenerator';
import { proposeFacts, summarizeConversation } from '../ai/insights';
import type { MessagingProvider } from '../providers/types';
import { SandboxProvider, SimulatedPersonalProvider } from '../providers/simulated';

export interface ServiceOptions {
  generator?: ReplyGenerator;
  providers?: Record<string, MessagingProvider>;
  now?: () => Date;
}

export const defaultSettings = (workspaceId: string): AutomationSettings => ({
  workspaceId,
  mode: 'draft_only',
  paused: false,
  autoSendOptIn: { confirmed: false },
  providerId: 'simulated',
  minAutoConfidence: 0.7,
  retentionDays: 30,
  updatedAt: nowIso(),
});

export const defaultProfile = (workspaceId: string, displayName: string): PersonalProfile => ({
  workspaceId,
  displayName,
  primaryLanguage: 'en',
  otherLanguages: [],
  styleDescriptors: ['friendly', 'concise'],
  formality: 3,
  lengthTarget: 'short',
  maxWords: 40,
  emojiUse: 'light',
  greeting: '',
  signOff: '',
  favouritePhrases: [],
  avoidPhrases: [],
  background: '',
  approvedFacts: [],
  restrictedTopics: [],
  updatedAt: nowIso(),
});

export interface NewContactInput {
  name: string;
  handle: string;
  relationship: RelationshipCategory;
  contextNotes?: string;
  toneOverride?: Tone;
  languageOverride?: string;
  automation?: Partial<ContactAutomation>;
}

export interface DashboardView {
  workspaceType: 'personal' | 'business';
  settings: AutomationSettings;
  providerLabel: string;
  providerCanSend: boolean;
  providerSimulated: boolean;
  conversations: (Conversation & { contactName: string; lastText: string })[];
  unanswered: number;
  urgent: number;
  pendingApprovals: Draft[];
  suggested: Draft[];
  autoHandled: Draft[];
  excludedContacts: Contact[];
  pausedContacts: Contact[];
  pendingFacts: { contactId: string; contactName: string; factId: string; text: string }[];
  recentAudit: Partition['audit'];
}

export class ReplyPilotService {
  generator: ReplyGenerator;
  readonly providers: Record<string, MessagingProvider>;
  private now: () => Date;

  constructor(
    readonly store: DataStore,
    readonly auth: AuthService,
    opts: ServiceOptions = {},
  ) {
    this.generator = opts.generator ?? new LocalTemplateGenerator();
    this.providers = opts.providers ?? { simulated: new SimulatedPersonalProvider(), sandbox: new SandboxProvider() };
    this.now = opts.now ?? (() => new Date());
  }

  // ---------------------------------------------------------------- helpers
  private scope(session: Session, type?: 'personal' | 'business'): { scope: WorkspaceScope; p: Partition } {
    try {
      const scope = this.auth.authorize(session, type);
      return { scope, p: this.store.partition(scope) };
    } catch (e) {
      // Record denials in the session's own workspace when the session is valid
      // for it (e.g. a business session calling a personal-only operation).
      if (e instanceof AuthorizationError) {
        try {
          const own = this.auth.authorize(session);
          this.audit(own, this.store.partition(own), 'access_denied', 'system', e.message);
          this.store.commit(own);
        } catch {
          /* invalid session: nothing to log against */
        }
      }
      throw e;
    }
  }

  private audit(
    scope: WorkspaceScope,
    p: Partition,
    action: AuditAction,
    actorKind: 'user' | 'assistant' | 'system',
    detail: string,
    targetId?: string,
    simulated = false,
  ) {
    p.audit.unshift({
      id: newId('aud'),
      workspaceId: scope.workspaceId,
      actorId: actorKind === 'user' ? scope.userId : actorKind,
      actorKind,
      action,
      targetId,
      detail,
      simulated,
      at: this.now().toISOString(),
    });
    if (p.audit.length > 1000) p.audit.length = 1000;
  }

  private settingsOf(scope: WorkspaceScope, p: Partition) {
    if (!p.settings) p.settings = defaultSettings(scope.workspaceId);
    return p.settings;
  }

  private provider(p: Partition, scope: WorkspaceScope): MessagingProvider {
    const id = this.settingsOf(scope, p).providerId;
    const prov = this.providers[id];
    if (!prov) throw new Error(`Provider ${id} not configured`);
    if (!prov.capabilities().workspaceTypes.includes(scope.workspaceType)) {
      throw new AuthorizationError(`Provider ${id} cannot serve a ${scope.workspaceType} workspace`);
    }
    return prov;
  }

  private getContact(p: Partition, id: string) {
    const c = p.contacts[id];
    if (!c) throw new AuthorizationError('Contact not found in this workspace');
    return c;
  }

  private getDraft(p: Partition, id: string) {
    const d = p.drafts[id];
    if (!d) throw new AuthorizationError('Draft not found in this workspace');
    return d;
  }

  // ---------------------------------------------------------------- profile
  getProfile(session: Session): PersonalProfile {
    const { scope, p } = this.scope(session, 'personal');
    if (!p.profile) {
      p.profile = defaultProfile(scope.workspaceId, this.store.getUser(scope.userId)?.displayName ?? 'Me');
      this.store.commit(scope);
    }
    return structuredClone(p.profile);
  }

  updateProfile(session: Session, patch: Partial<Omit<PersonalProfile, 'workspaceId'>>): PersonalProfile {
    const { scope, p } = this.scope(session, 'personal');
    const current = p.profile ?? defaultProfile(scope.workspaceId, 'Me');
    p.profile = { ...current, ...patch, workspaceId: scope.workspaceId, updatedAt: this.now().toISOString() };
    this.audit(scope, p, 'profile_updated', 'user', `Updated: ${Object.keys(patch).join(', ')}`);
    this.store.commit(scope);
    return structuredClone(p.profile);
  }

  // ---------------------------------------------------------------- contacts
  listContacts(session: Session): Contact[] {
    const { p } = this.scope(session);
    return Object.values(p.contacts).map((c) => structuredClone(c));
  }

  createContact(session: Session, input: NewContactInput): Contact {
    const { scope, p } = this.scope(session);
    if (!input.name.trim()) throw new Error('Contact name is required');
    const preset = RELATIONSHIP_PRESETS[input.relationship];
    const contact: Contact = {
      id: newId('ct'),
      workspaceId: scope.workspaceId,
      name: input.name.trim(),
      handle: input.handle.trim() || newId('handle'),
      relationship: input.relationship,
      toneOverride: input.toneOverride ?? preset.tone,
      formalityOverride: preset.formality,
      languageOverride: input.languageOverride,
      contextNotes: input.contextNotes ?? '',
      facts: [],
      automation: {
        mode: preset.mode,
        autoCategories: [],
        excluded: false,
        paused: false,
        memoryEnabled: true,
        ...input.automation,
      },
      createdAt: this.now().toISOString(),
    };
    p.contacts[contact.id] = contact;
    this.audit(scope, p, 'contact_created', 'user', `${contact.relationship} contact added`, contact.id);
    this.store.commit(scope);
    return structuredClone(contact);
  }

  updateContact(
    session: Session,
    contactId: string,
    patch: Partial<Omit<Contact, 'id' | 'workspaceId' | 'automation' | 'facts'>> & { automation?: Partial<ContactAutomation> },
  ): Contact {
    const { scope, p } = this.scope(session);
    const c = this.getContact(p, contactId);
    const { automation, ...rest } = patch;
    Object.assign(c, rest);
    if (automation) {
      const before = c.automation;
      c.automation = { ...before, ...automation };
      if (automation.paused !== undefined && automation.paused !== before.paused) {
        this.audit(scope, p, automation.paused ? 'contact_paused' : 'contact_resumed', 'user', 'Contact automation toggled', c.id);
      }
    }
    if (!c.automation.memoryEnabled) c.facts = [];
    this.audit(scope, p, 'contact_updated', 'user', `Updated: ${Object.keys(patch).join(', ')}`, c.id);
    this.store.commit(scope);
    return structuredClone(c);
  }

  deleteContact(session: Session, contactId: string) {
    const { scope, p } = this.scope(session);
    this.getContact(p, contactId);
    delete p.contacts[contactId];
    for (const conv of Object.values(p.conversations).filter((c) => c.contactId === contactId)) {
      for (const m of Object.values(p.messages)) if (m.conversationId === conv.id) delete p.messages[m.id];
      for (const d of Object.values(p.drafts)) if (d.conversationId === conv.id) delete p.drafts[d.id];
      delete p.conversations[conv.id];
    }
    this.audit(scope, p, 'contact_deleted', 'user', 'Contact and its history deleted', contactId);
    this.store.commit(scope);
  }

  approveFact(session: Session, contactId: string, factId: string, approve: boolean) {
    const { scope, p } = this.scope(session);
    const c = this.getContact(p, contactId);
    const f = c.facts.find((x) => x.id === factId);
    if (!f) throw new Error('Fact not found');
    if (approve) f.status = 'approved';
    else c.facts = c.facts.filter((x) => x.id !== factId);
    this.audit(scope, p, approve ? 'fact_approved' : 'fact_rejected', 'user', 'Contact fact reviewed', contactId);
    this.store.commit(scope);
  }

  addFact(session: Session, contactId: string, text: string) {
    const { scope, p } = this.scope(session);
    const c = this.getContact(p, contactId);
    if (!c.automation.memoryEnabled) throw new Error('Memory is off for this contact');
    c.facts.push({ id: newId('fact'), text: text.trim(), status: 'approved', source: 'user', createdAt: this.now().toISOString() });
    this.audit(scope, p, 'fact_approved', 'user', 'Fact added by user', contactId);
    this.store.commit(scope);
  }

  // ---------------------------------------------------------------- settings
  getSettings(session: Session): AutomationSettings {
    const { scope, p } = this.scope(session);
    return structuredClone(this.settingsOf(scope, p));
  }

  setMode(session: Session, mode: AutomationMode) {
    const { scope, p } = this.scope(session);
    const s = this.settingsOf(scope, p);
    if (mode === 'restricted_auto' && !s.autoSendOptIn.confirmed) {
      throw new Error('Opt in to automatic sending before enabling restricted auto-reply.');
    }
    s.mode = mode;
    s.updatedAt = this.now().toISOString();
    this.audit(scope, p, 'automation_mode_changed', 'user', `Mode set to ${mode}`);
    this.store.commit(scope);
  }

  /** Explicit opt-in. `confirmation` must be the exact phrase shown in the UI. */
  optInToAutoSend(session: Session, confirmation: string) {
    const { scope, p } = this.scope(session);
    if (confirmation !== 'I understand ReplyPilot may send replies for me') {
      throw new Error('Opt-in requires the exact confirmation phrase.');
    }
    const s = this.settingsOf(scope, p);
    s.autoSendOptIn = { confirmed: true, confirmedAt: this.now().toISOString() };
    this.audit(scope, p, 'auto_send_opt_in', 'user', 'Opted in to automatic sending');
    this.store.commit(scope);
  }

  optOutOfAutoSend(session: Session) {
    const { scope, p } = this.scope(session);
    const s = this.settingsOf(scope, p);
    s.autoSendOptIn = { confirmed: false };
    if (s.mode === 'restricted_auto') s.mode = 'approval_required';
    this.audit(scope, p, 'auto_send_opt_out', 'user', 'Opted out of automatic sending; mode lowered to approval');
    this.store.commit(scope);
  }

  setPaused(session: Session, paused: boolean) {
    const { scope, p } = this.scope(session);
    const s = this.settingsOf(scope, p);
    s.paused = paused;
    // Pausing also withdraws any queued auto-send decision: pending drafts stay pending.
    this.audit(scope, p, paused ? 'automation_paused' : 'automation_resumed', 'user', paused ? 'Global pause ON' : 'Global pause OFF');
    this.store.commit(scope);
  }

  /** "Switch back to draft-only immediately": pause + draft-only in one step. */
  panicDraftOnly(session: Session) {
    const { scope, p } = this.scope(session);
    const s = this.settingsOf(scope, p);
    s.paused = true;
    s.mode = 'draft_only';
    this.audit(scope, p, 'automation_paused', 'user', 'Emergency stop: paused and switched to draft-only');
    this.store.commit(scope);
  }

  setProvider(session: Session, providerId: 'simulated' | 'sandbox') {
    const { scope, p } = this.scope(session);
    if (!this.providers[providerId]) throw new Error('Unknown provider');
    this.settingsOf(scope, p).providerId = providerId;
    this.provider(p, scope); // validates type compatibility
    this.audit(scope, p, 'automation_mode_changed', 'user', `Provider set to ${providerId}`);
    this.store.commit(scope);
  }

  setRetention(session: Session, days: number) {
    const { scope, p } = this.scope(session);
    this.settingsOf(scope, p).retentionDays = Math.max(0, Math.floor(days));
    this.store.commit(scope);
  }

  // ---------------------------------------------------------------- inbox
  /**
   * Ingest an incoming message (simulated, pasted, or from a provider webhook).
   * Unknown senders become a new 'other' contact in draft-only mode.
   */
  async receiveMessage(
    session: Session,
    input: { handle: string; text: string; name?: string; simulated?: boolean },
  ): Promise<{ message: Message; draft?: Draft }> {
    const { scope, p } = this.scope(session);
    const text = input.text.trim();
    if (!text) throw new Error('Empty message');
    let contact = Object.values(p.contacts).find((c) => c.handle === input.handle);
    if (!contact) {
      contact = this.createContact(session, {
        name: input.name ?? input.handle,
        handle: input.handle,
        relationship: 'other',
      });
      contact = p.contacts[contact.id];
    }
    let conv = Object.values(p.conversations).find((c) => c.contactId === contact!.id);
    const at = this.now().toISOString();
    if (!conv) {
      conv = { id: newId('cv'), workspaceId: scope.workspaceId, contactId: contact.id, lastMessageAt: at, unanswered: true, urgent: false };
      p.conversations[conv.id] = conv;
    }
    const message: Message = {
      id: newId('msg'),
      workspaceId: scope.workspaceId,
      conversationId: conv.id,
      direction: 'inbound',
      text,
      createdAt: at,
      simulated: input.simulated ?? true,
    };
    p.messages[message.id] = message;
    const classification = classifyMessage(text, p.profile?.restrictedTopics ?? []);
    conv.lastMessageAt = at;
    conv.unanswered = true;
    conv.urgent = classification.urgent;
    this.audit(
      scope,
      p,
      'message_received',
      'system',
      `Incoming ${message.simulated ? '(simulated) ' : ''}message; categories: ${classification.categories.join(', ')}${
        classification.injectionSuspected ? '; assistant-directed instructions detected' : ''
      }`,
      conv.id,
      message.simulated,
    );

    if (contact.automation.memoryEnabled) {
      for (const fact of proposeFacts(text)) {
        if (!contact.facts.some((f) => f.text.toLowerCase() === fact.toLowerCase())) {
          contact.facts.push({ id: newId('fact'), text: fact, status: 'proposed', source: 'assistant', createdAt: at });
          this.audit(scope, p, 'fact_proposed', 'assistant', 'Fact proposed for approval', contact.id);
        }
      }
      conv.summary = summarizeConversation(contact.name, this.messagesOf(p, conv.id));
    }
    this.store.commit(scope);

    // Excluded contacts: no automatic processing at all.
    if (contact.automation.excluded || scope.workspaceType !== 'personal') {
      return { message: structuredClone(message) };
    }
    const draft = await this.generateDraft(session, conv.id);
    return { message: structuredClone(message), draft };
  }

  private messagesOf(p: Partition, conversationId: string) {
    return Object.values(p.messages)
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)); // stable: insertion order breaks ties
  }

  listConversations(session: Session) {
    const { p } = this.scope(session);
    return Object.values(p.conversations)
      .map((c) => ({ ...structuredClone(c), contactName: p.contacts[c.contactId]?.name ?? 'Unknown' }))
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  }

  getMessages(session: Session, conversationId: string): Message[] {
    const { p } = this.scope(session);
    if (!p.conversations[conversationId]) throw new AuthorizationError('Conversation not found in this workspace');
    return this.messagesOf(p, conversationId).map((m) => structuredClone(m));
  }

  listDrafts(session: Session, conversationId?: string): Draft[] {
    const { p } = this.scope(session);
    return Object.values(p.drafts)
      .filter((d) => !conversationId || d.conversationId === conversationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((d) => structuredClone(d));
  }

  /** Searchable history, scoped to the session's workspace only. */
  search(session: Session, query: string) {
    const { p } = this.scope(session);
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return Object.values(p.messages)
      .filter((m) => m.text.toLowerCase().includes(q))
      .map((m) => {
        const conv = p.conversations[m.conversationId];
        return { ...structuredClone(m), contactName: p.contacts[conv?.contactId ?? '']?.name ?? 'Unknown' };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  // ---------------------------------------------------------------- AI retrieval
  /** Build generator context strictly from the session's own partition. */
  buildReplyContext(session: Session, conversationId: string, toneOverride?: Tone): ReplyContext {
    const { scope, p } = this.scope(session, 'personal');
    const conv = p.conversations[conversationId];
    if (!conv) throw new AuthorizationError('Conversation not found in this workspace');
    const contact = this.getContact(p, conv.contactId);
    const profile = p.profile ?? defaultProfile(scope.workspaceId, 'Me');
    const msgs = this.messagesOf(p, conv.id);
    const lastInbound = [...msgs].reverse().find((m) => m.direction === 'inbound');
    if (!lastInbound) throw new Error('No incoming message to reply to');
    const history = msgs.filter((m) => m.id !== lastInbound.id && (m.direction === 'inbound' || m.status === 'approved' || m.status === 'copied' || m.status?.includes('sent')));
    return {
      workspaceType: 'personal',
      profile: structuredClone(profile),
      contact: structuredClone(contact),
      approvedFacts: [
        ...profile.approvedFacts.map((text) => ({ source: 'profile' as const, text })),
        ...(contact.automation.memoryEnabled
          ? contact.facts.filter((f) => f.status === 'approved').map((f) => ({ source: 'contact' as const, text: f.text }))
          : []),
      ],
      threadSummary: contact.automation.memoryEnabled ? conv.summary : undefined,
      history: history.slice(-15).map(({ direction, text, createdAt }) => ({ direction, text, createdAt })),
      incoming: lastInbound.text,
      classification: classifyMessage(lastInbound.text, profile.restrictedTopics),
      tone: toneOverride ?? contact.toneOverride ?? profile.styleDescriptors[0] ?? 'friendly',
      language: contact.languageOverride ?? profile.primaryLanguage,
      formality: contact.formalityOverride ?? profile.formality,
    };
  }

  // ---------------------------------------------------------------- drafts
  async generateDraft(session: Session, conversationId: string, opts: { tone?: Tone; regenerateOf?: string } = {}): Promise<Draft> {
    const ctx = this.buildReplyContext(session, conversationId, opts.tone);
    const { scope, p } = this.scope(session, 'personal');
    const conv = p.conversations[conversationId];
    const contact = this.getContact(p, conv.contactId);
    const lastInbound = [...this.messagesOf(p, conv.id)].reverse().find((m) => m.direction === 'inbound')!;
    const gen = await this.generator.generate(ctx);
    const settings = this.settingsOf(scope, p);
    const prov = this.provider(p, scope);
    const caps = prov.capabilities();
    const decision = decide({
      settings,
      contact,
      classification: ctx.classification,
      generatorConfidence: gen.confidence,
      needsUserInput: gen.needsUserInput,
      capabilities: caps,
    });

    // Supersede any open drafts for the same inbound message.
    for (const d of Object.values(p.drafts)) {
      if (d.conversationId === conv.id && (d.status === 'drafted' || d.status === 'pending_approval')) d.status = 'rejected';
    }

    const at = this.now().toISOString();
    const draft: Draft = {
      id: newId('dr'),
      workspaceId: scope.workspaceId,
      conversationId: conv.id,
      contactId: contact.id,
      inboundMessageId: lastInbound.id,
      text: gen.text,
      originalText: gen.text,
      tone: ctx.tone,
      language: ctx.language,
      status: decision.action === 'draft_only' ? 'drafted' : 'pending_approval',
      classification: ctx.classification,
      decision,
      groundedOn: gen.groundedOn,
      needsUserInput: gen.needsUserInput,
      generator: gen.generator,
      confidence: gen.confidence,
      createdAt: at,
      updatedAt: at,
    };
    p.drafts[draft.id] = draft;
    this.audit(
      scope,
      p,
      opts.regenerateOf ? 'draft_regenerated' : 'draft_generated',
      'assistant',
      `Draft (${ctx.tone}) via ${gen.generator}; decision: ${decision.action}. ${decision.reasons[0] ?? ''}`,
      draft.id,
      caps.simulated,
    );

    if (decision.action === 'auto_send') {
      // Re-check the live pause flag immediately before sending.
      if (settings.paused || contact.automation.paused) {
        draft.status = 'pending_approval';
        draft.decision = { action: 'await_approval', reasons: ['Automation was paused before sending.'] };
        this.audit(scope, p, 'auto_send_blocked', 'system', 'Paused before send', draft.id);
      } else {
        const res = await prov.send({ toHandle: contact.handle, text: draft.text, lastInboundAt: lastInbound.createdAt });
        if (res.ok && caps.simulated) {
          draft.status = 'auto_sent_simulated';
          this.recordOutbound(p, scope, draft, true);
          this.audit(scope, p, 'message_auto_sent_simulated', 'assistant', `Auto-reply (${ctx.classification.primary}) to sandbox; nothing delivered`, draft.id, true);
        } else if (res.ok && res.delivered) {
          draft.status = 'auto_sent_by_provider';
          this.recordOutbound(p, scope, draft, false);
          this.audit(scope, p, 'message_auto_sent', 'assistant', `Auto-reply (${ctx.classification.primary}) accepted by ${caps.label}`, draft.id);
        } else {
          draft.status = 'pending_approval';
          draft.decision = { action: 'await_approval', reasons: [`Provider did not send: ${res.error ?? res.state}`] };
          this.audit(scope, p, 'auto_send_blocked', 'system', `Provider refused: ${res.error ?? res.state}`, draft.id);
        }
      }
    }
    this.store.commit(scope);
    return structuredClone(draft);
  }

  async regenerateDraft(session: Session, draftId: string, tone?: Tone): Promise<Draft> {
    const { p } = this.scope(session, 'personal');
    const d = this.getDraft(p, draftId);
    return this.generateDraft(session, d.conversationId, { tone: tone ?? d.tone, regenerateOf: d.id });
  }

  editDraft(session: Session, draftId: string, text: string): Draft {
    const { scope, p } = this.scope(session, 'personal');
    const d = this.getDraft(p, draftId);
    if (!['drafted', 'pending_approval'].includes(d.status)) throw new Error('Only open drafts can be edited');
    d.text = text;
    d.updatedAt = this.now().toISOString();
    d.needsUserInput = [...text.matchAll(/\[([^\]]{2,60})\]/g)].map((m) => m[1]);
    this.audit(scope, p, 'draft_edited', 'user', 'Draft edited', d.id);
    this.store.commit(scope);
    return structuredClone(d);
  }

  /**
   * Approve a draft. If the provider can really send, it is sent and only then
   * marked sent_by_provider. Otherwise it is marked 'approved' (not sent) and
   * the user copies it.
   */
  async approveDraft(session: Session, draftId: string): Promise<Draft> {
    const { scope, p } = this.scope(session, 'personal');
    const d = this.getDraft(p, draftId);
    if (!['drafted', 'pending_approval'].includes(d.status)) throw new Error('Draft is not open');
    if (/\[[^\]]{2,60}\]/.test(d.text)) throw new Error('Fill in the [placeholders] before approving.');
    const prov = this.provider(p, scope);
    const caps = prov.capabilities();
    d.updatedAt = this.now().toISOString();
    const contact = this.getContact(p, d.contactId);
    if (caps.canSend && !caps.simulated) {
      const lastInbound = p.messages[d.inboundMessageId];
      const res = await prov.send({ toHandle: contact.handle, text: d.text, lastInboundAt: lastInbound?.createdAt });
      if (res.ok && res.delivered) {
        d.status = 'sent_by_provider';
        this.recordOutbound(p, scope, d, false);
        this.audit(scope, p, 'draft_approved', 'user', 'Approved', d.id);
        this.audit(scope, p, 'message_sent', 'user', `Sent via ${caps.label}`, d.id);
      } else {
        d.status = 'approved';
        this.audit(scope, p, 'draft_approved', 'user', `Approved; provider did not send (${res.error ?? res.state})`, d.id);
      }
    } else {
      d.status = 'approved';
      this.audit(scope, p, 'draft_approved', 'user', `Approved, not sent (${caps.label} cannot send). Copy to send yourself.`, d.id, caps.simulated);
    }
    p.conversations[d.conversationId].unanswered = false;
    this.store.commit(scope);
    return structuredClone(d);
  }

  rejectDraft(session: Session, draftId: string): Draft {
    const { scope, p } = this.scope(session, 'personal');
    const d = this.getDraft(p, draftId);
    if (!['drafted', 'pending_approval'].includes(d.status)) throw new Error('Draft is not open');
    d.status = 'rejected';
    d.updatedAt = this.now().toISOString();
    this.audit(scope, p, 'draft_rejected', 'user', 'Rejected', d.id);
    this.store.commit(scope);
    return structuredClone(d);
  }

  /** User copied the text to the clipboard. Records it; never marks as sent. */
  markCopied(session: Session, draftId: string): Draft {
    const { scope, p } = this.scope(session, 'personal');
    const d = this.getDraft(p, draftId);
    if (d.status !== 'approved' && d.status !== 'drafted') throw new Error('Approve the draft before copying it');
    d.status = 'copied';
    d.updatedAt = this.now().toISOString();
    this.recordOutbound(p, scope, d, true);
    p.conversations[d.conversationId].unanswered = false;
    this.audit(scope, p, 'draft_copied', 'user', 'Copied to clipboard, not sent by ReplyPilot', d.id, true);
    this.store.commit(scope);
    return structuredClone(d);
  }

  private recordOutbound(p: Partition, scope: WorkspaceScope, d: Draft, simulated: boolean) {
    const m: Message = {
      id: newId('msg'),
      workspaceId: scope.workspaceId,
      conversationId: d.conversationId,
      direction: 'outbound',
      text: d.text,
      createdAt: this.now().toISOString(),
      simulated,
      status: d.status,
    };
    p.messages[m.id] = m;
    const conv = p.conversations[d.conversationId];
    conv.unanswered = false;
    conv.lastMessageAt = m.createdAt;
  }

  // ---------------------------------------------------------------- templates
  listTemplates(session: Session): Template[] {
    const { scope, p } = this.scope(session);
    if (!p.templates) {
      p.templates = starterTemplates(scope.workspaceId);
      this.store.commit(scope);
    }
    return structuredClone(p.templates);
  }

  /** Turn a template into a draft. It still goes through classification and policy. */
  async draftFromTemplate(session: Session, conversationId: string, templateId: string): Promise<Draft> {
    const templates = this.listTemplates(session);
    const t = templates.find((x) => x.id === templateId);
    if (!t) throw new Error('Template not found');
    const { scope, p } = this.scope(session, 'personal');
    const conv = p.conversations[conversationId];
    if (!conv) throw new AuthorizationError('Conversation not found in this workspace');
    const contact = this.getContact(p, conv.contactId);
    const text = t.body.replace(/\{\{\s*first_name\s*\}\}/g, contact.name.split(/\s+/)[0]);
    const draft = await this.generateDraft(session, conversationId);
    const d = p.drafts[draft.id];
    d.text = text;
    d.originalText = text;
    d.generator = `template:${t.shortcut}`;
    // A template that commits the user is still a commitment.
    const tmplClass = classifyMessage(text, p.profile?.restrictedTopics ?? []);
    if (tmplClass.categories.includes('commitment') && d.status !== 'drafted') {
      d.status = 'pending_approval';
      d.decision = { action: 'await_approval', reasons: ['Template commits you to something.', ...d.decision.reasons] };
    }
    d.needsUserInput = [...text.matchAll(/\{\{\s*(\w+)\s*\}\}|\[([^\]]{2,60})\]/g)].map((m) => m[1] ?? m[2]);
    this.audit(scope, p, 'template_used', 'user', `Template ${t.shortcut}`, d.id);
    this.store.commit(scope);
    return structuredClone(d);
  }

  // ---------------------------------------------------------------- dashboard
  dashboard(session: Session): DashboardView {
    const { scope, p } = this.scope(session);
    const settings = this.settingsOf(scope, p);
    const caps = this.providers[settings.providerId]?.capabilities();
    const drafts = Object.values(p.drafts).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const convs = Object.values(p.conversations)
      .map((c) => {
        const msgs = this.messagesOf(p, c.id);
        return { ...c, contactName: p.contacts[c.contactId]?.name ?? 'Unknown', lastText: msgs[msgs.length - 1]?.text ?? '' };
      })
      .sort((a, b) => Number(b.urgent && b.unanswered) - Number(a.urgent && a.unanswered) || b.lastMessageAt.localeCompare(a.lastMessageAt));
    const contacts = Object.values(p.contacts);
    return structuredClone({
      workspaceType: scope.workspaceType,
      settings,
      providerLabel: caps?.label ?? 'none',
      providerCanSend: !!caps?.canSend,
      providerSimulated: !!caps?.simulated,
      conversations: convs,
      unanswered: convs.filter((c) => c.unanswered).length,
      urgent: convs.filter((c) => c.urgent && c.unanswered).length,
      pendingApprovals: drafts.filter((d) => d.status === 'pending_approval'),
      suggested: drafts.filter((d) => d.status === 'drafted'),
      autoHandled: drafts.filter((d) => d.status === 'auto_sent_by_provider' || d.status === 'auto_sent_simulated'),
      excludedContacts: contacts.filter((c) => c.automation.excluded),
      pausedContacts: contacts.filter((c) => c.automation.paused),
      pendingFacts: contacts.flatMap((c) =>
        c.facts.filter((f) => f.status === 'proposed').map((f) => ({ contactId: c.id, contactName: c.name, factId: f.id, text: f.text })),
      ),
      recentAudit: p.audit.slice(0, 100),
    });
  }

  auditLog(session: Session) {
    const { p } = this.scope(session);
    return structuredClone(p.audit);
  }

  // ---------------------------------------------------------------- business
  getBusinessKnowledge(session: Session) {
    const { p } = this.scope(session, 'business');
    return structuredClone(p.businessKnowledge ?? { faqs: [], catalogue: [] });
  }

  setBusinessKnowledge(session: Session, k: NonNullable<Partition['businessKnowledge']>) {
    const { scope, p } = this.scope(session, 'business');
    p.businessKnowledge = structuredClone(k);
    this.store.commit(scope);
  }

  // ---------------------------------------------------------------- retention
  /** Delete messages and closed drafts older than the retention period. */
  applyRetention(session: Session): number {
    const { scope, p } = this.scope(session);
    const days = this.settingsOf(scope, p).retentionDays;
    if (!days) return 0;
    const cutoff = this.now().getTime() - days * 86400_000;
    let removed = 0;
    for (const m of Object.values(p.messages)) {
      if (new Date(m.createdAt).getTime() < cutoff) {
        delete p.messages[m.id];
        removed++;
      }
    }
    for (const d of Object.values(p.drafts)) {
      if (new Date(d.updatedAt).getTime() < cutoff && !['drafted', 'pending_approval'].includes(d.status)) delete p.drafts[d.id];
    }
    if (removed) this.audit(scope, p, 'data_deleted', 'system', `Retention: removed ${removed} messages older than ${days} days`);
    this.store.commit(scope);
    return removed;
  }

  /** "Delete all my data" for this workspace. Leaves one audit entry recording the wipe. */
  deleteAllData(session: Session) {
    const { scope } = this.scope(session);
    this.store.wipe(scope);
    const p = this.store.partition(scope);
    this.audit(scope, p, 'data_deleted', 'user', 'All workspace data deleted by user');
    this.store.commit(scope);
  }
}

export function starterTemplates(workspaceId: string): Template[] {
  const t = (name: string, shortcut: string, body: string, tone: Tone): Template => ({
    id: newId('tpl'),
    workspaceId,
    name,
    shortcut,
    body,
    tone,
    mode: 'literal',
  });
  return [
    t('Thanks', '/thanks', 'Thanks {{first_name}}, appreciate it!', 'friendly'),
    t('Running late', '/late', 'Hi {{first_name}}, running about [minutes?] min late, sorry!', 'casual'),
    t('Call you back', '/callback', "Hi {{first_name}}, can't talk right now. I'll call you back [when?].", 'friendly'),
    t('Reschedule', '/reschedule', 'Hi {{first_name}}, could we reschedule? Would [new time?] work for you?', 'professional'),
    t('Recruiter: interested', '/rec-yes', 'Hi {{first_name}}, thanks for reaching out. I would be interested to learn more; could you share the job description and next steps?', 'professional'),
    t('Recruiter: not looking', '/rec-no', "Hi {{first_name}}, thank you for thinking of me. I'm not looking for a change right now, but I'd be happy to stay in touch.", 'professional'),
  ];
}
