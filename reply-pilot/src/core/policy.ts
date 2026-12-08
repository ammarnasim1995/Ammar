/**
 * Reply automation policy (Modes A, B, C): "most restrictive wins".
 *
 * Effective mode = the most restrictive of: workspace mode, global pause,
 * contact rule (mode / pause / exclusion), message classification, and
 * provider capability. Each input can only lower the mode, never raise it.
 *
 * `decide()` is pure so it can be tested exhaustively. It returns 'auto_send'
 * ONLY when every gate passes.
 */
import type { ProviderCapabilities } from '../providers/types';
import {
  AUTO_ELIGIBLE_CATEGORIES,
  SENSITIVE_CATEGORIES,
  type AutomationMode,
  type AutomationSettings,
  type Classification,
  type Contact,
  type PolicyDecision,
} from './types';

const RANK: Record<AutomationMode, number> = { draft_only: 0, approval_required: 1, restricted_auto: 2 };

export function mostRestrictive(...modes: AutomationMode[]): AutomationMode {
  return modes.reduce((a, b) => (RANK[a] <= RANK[b] ? a : b));
}

export interface PolicyInput {
  settings: AutomationSettings;
  contact: Contact;
  classification: Classification;
  generatorConfidence: number;
  /** Items the generator could not fill in (e.g. unknown facts). */
  needsUserInput: string[];
  capabilities: ProviderCapabilities;
}

export function decide(input: PolicyInput): PolicyDecision {
  const { settings, contact, classification: c, capabilities } = input;
  const mode = mostRestrictive(settings.mode, contact.automation.mode);

  if (mode === 'draft_only') {
    const who = settings.mode === 'draft_only' ? 'Workspace' : 'This contact';
    return { action: 'draft_only', reasons: [`${who} is set to draft-only: replies are never sent by ReplyPilot.`] };
  }

  const reasons: string[] = [];
  if (mode === 'approval_required') {
    reasons.push(
      settings.mode === 'approval_required'
        ? 'Approval-required mode is active for the workspace.'
        : 'This contact requires approval for every reply.',
    );
  }
  if (settings.paused) reasons.push('Automation is paused globally.');
  if (!settings.autoSendOptIn.confirmed) reasons.push('You have not opted in to automatic sending.');
  if (contact.automation.excluded) reasons.push('This contact is excluded from automation.');
  if (contact.automation.paused) reasons.push('Automation is paused for this contact.');

  const sensitive = c.categories.filter((cat) => SENSITIVE_CATEGORIES.includes(cat));
  if (sensitive.length) reasons.push(`Sensitive content (${sensitive.join(', ')}) always needs approval.`);

  const notAllowed = c.categories.filter(
    (cat) => !contact.automation.autoCategories.includes(cat) || !AUTO_ELIGIBLE_CATEGORIES.includes(cat),
  );
  if (notAllowed.length && !sensitive.length) {
    reasons.push(`Not enabled for auto-reply with this contact: ${notAllowed.join(', ')}.`);
  }
  if (c.injectionSuspected) reasons.push(`Message contains instructions aimed at the assistant (${c.injectionSignals.join(', ')}).`);
  if (c.restrictedTopicHits.length) reasons.push(`Mentions a restricted topic (${c.restrictedTopicHits.join(', ')}).`);
  if (c.confidence < settings.minAutoConfidence) reasons.push('The classifier is not confident about the message intent.');
  if (input.generatorConfidence < settings.minAutoConfidence) reasons.push('The draft is not confident enough to send unreviewed.');
  if (input.needsUserInput.length) reasons.push('The draft needs details only you can provide.');
  if (!capabilities.canSend) reasons.push(`The provider (${capabilities.label}) cannot send messages.`);

  if (reasons.length) return { action: 'await_approval', reasons };
  return {
    action: 'auto_send',
    reasons: [
      `All gates passed: opted in, contact allows "${c.primary}", nothing sensitive, provider can send${
        capabilities.simulated ? ' (sandbox: nothing is delivered)' : ''
      }.`,
    ],
  };
}
