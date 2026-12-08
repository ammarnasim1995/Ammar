/**
 * Local conversation insights: summaries and contact-fact proposals.
 * Proposed facts are NEVER used for generation until the user approves them.
 */
import type { Message } from '../core/types';
import { classifyMessage } from '../core/classifier';

export function summarizeConversation(contactName: string, messages: Message[]): string {
  if (!messages.length) return 'No messages yet.';
  const inbound = messages.filter((m) => m.direction === 'inbound');
  const outbound = messages.filter((m) => m.direction === 'outbound');
  const questions = inbound
    .flatMap((m) => m.text.split(/(?<=[?.!])\s+/))
    .filter((s) => s.trim().endsWith('?'))
    .slice(-3);
  const cats = new Set(inbound.flatMap((m) => classifyMessage(m.text).categories));
  const flagged = [...cats].filter((c) =>
    ['financial', 'legal', 'medical', 'employment', 'emotional', 'confidential', 'commitment', 'purchase_booking'].includes(c),
  );
  const last = inbound[inbound.length - 1];
  const lines = [
    `${messages.length} messages (${inbound.length} from ${contactName}, ${outbound.length} from you).`,
    last ? `Latest from ${contactName}: “${last.text.length > 120 ? last.text.slice(0, 117) + '…' : last.text}”` : '',
    questions.length ? `Open questions: ${questions.map((q) => `“${q.trim()}”`).join(' ')}` : 'No open questions.',
    flagged.length ? `Topics needing care: ${flagged.join(', ')}.` : '',
  ];
  return lines.filter(Boolean).join(' ');
}

const FACT_PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/\bI (?:prefer|like) ([^.!?]{3,60})/i, (m) => `Prefers ${m[1].trim()}`],
  [/\bmy birthday is ([^.!?]{3,30})/i, (m) => `Birthday: ${m[1].trim()}`],
  [/\bI(?:'m| am) moving to ([^.!?]{2,40})/i, (m) => `Moving to ${m[1].trim()}`],
  [/\bI (?:work|am working) (?:at|for) ([^.!?]{2,40})/i, (m) => `Works at ${m[1].trim()}`],
  [/\bmy (?:son|daughter|kid)(?:'s name)? is (?:called )?([A-Z][a-z]{1,20})/, (m) => `Child: ${m[1]}`],
  [/\bcall me ([A-Z][a-z]{1,20})\b/, (m) => `Goes by ${m[1]}`],
];

/** Suggest facts about the contact from what THEY wrote. Never from injection-flagged text. */
export function proposeFacts(text: string): string[] {
  if (classifyMessage(text).injectionSuspected) return [];
  return FACT_PATTERNS.map(([re, fmt]) => {
    const m = text.match(re);
    return m ? fmt(m) : null;
  }).filter((x): x is string => !!x);
}
