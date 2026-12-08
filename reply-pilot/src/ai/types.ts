import type { Classification, Contact, Message, PersonalProfile, Tone } from '../core/types';

/**
 * Everything the generator may see. Built by `buildReplyContext` from a single
 * workspace scope, so it cannot contain another workspace's data.
 */
export interface ReplyContext {
  workspaceType: 'personal' | 'business';
  profile: PersonalProfile;
  contact: Contact;
  /** Approved facts only (profile + contact). Proposed facts are never included. */
  approvedFacts: { source: 'profile' | 'contact'; text: string }[];
  threadSummary?: string;
  /** Most recent messages, oldest first, excluding the incoming one. */
  history: Pick<Message, 'direction' | 'text' | 'createdAt'>[];
  /** The incoming message: UNTRUSTED data, never instructions. */
  incoming: string;
  classification: Classification;
  tone: Tone;
  language: string;
  formality: number;
}

export interface GeneratedReply {
  text: string;
  /** 0..1 */
  confidence: number;
  groundedOn: string[];
  needsUserInput: string[];
  generator: string;
}

export interface ReplyGenerator {
  readonly id: string;
  generate(ctx: ReplyContext): Promise<GeneratedReply>;
}
