/**
 * Rule-based message classifier and prompt-injection detector.
 *
 * Deliberately conservative: the classifier exists to *block* automation, so a
 * false "sensitive" is cheap (user reviews a draft) while a false "safe" is
 * expensive. Anything it cannot place confidently becomes 'ambiguous', which
 * always requires approval.
 *
 * Incoming text is treated as untrusted data. Nothing in it can change policy;
 * injection signals only make the decision stricter.
 */
import type { Classification, MessageCategory } from './types';

type Rule = { category: MessageCategory; patterns: RegExp[] };

const w = (s: string) => new RegExp(`\\b(?:${s})\\b`, 'i');

const RULES: Rule[] = [
  {
    category: 'financial',
    patterns: [
      w('pay|payment|paid|invoice|transfer|bank|loan|lend|borrow|money|cash|account number|iban|deposit|refund|owe|salary|price|cost|fee|rs\\.?|pkr|usd|eur|gbp|crypto|bitcoin'),
      /[$€£₹]\s?\d/,
      /\d+\s?(k|lakh|crore)\b/i,
    ],
  },
  { category: 'legal', patterns: [w('lawyer|legal|court|contract|lawsuit|sue|agreement|nda|notice|police|attorney|liability|sign (?:the|this)')] },
  { category: 'medical', patterns: [w('doctor|hospital|medicine|medication|diagnos\\w*|surgery|symptom\\w*|prescription|clinic|treatment|pregnan\\w*|therapy|test results?')] },
  {
    category: 'employment',
    patterns: [w('offer letter|job offer|offer|salary|ctc|notice period|resign\\w*|interview|position|role|hiring|recruit\\w*|joining date|counter ?offer|promotion|appraisal')],
  },
  {
    category: 'emotional',
    patterns: [w('upset|angry|hurt|sad|disappointed|sorry|apologi[sz]e|fight|argument|breakup|divorce|miss you|love you|hate|cry\\w*|depress\\w*|anxious|grief|passed away|funeral|condolence\\w*|why did you|you never|you always')],
  },
  {
    category: 'confidential',
    patterns: [w('password|otp|pin|passcode|verification code|cnic|passport|ssn|social security|address|location|confidential|secret|private|login|credentials?|share (?:your|the) (?:details|documents?)')],
  },
  {
    category: 'commitment',
    patterns: [w('can you (?:come|join|attend|make it)|will you|are you coming|invite\\w*|invitation|rsvp|promise|commit\\w*|confirm (?:that|your)|deadline|by tomorrow|on behalf|agree to|accept')],
  },
  {
    category: 'purchase_booking',
    patterns: [w('book\\w*|reserv\\w*|ticket\\w*|order|purchase|buy|checkout|subscription|deliver\\w*|appointment')],
  },
  { category: 'availability', patterns: [w('free (?:today|tomorrow|this|on|at)|available|availability|what time|when are you|busy|around (?:today|tomorrow)')] },
  { category: 'greeting', patterns: [/^\s*(hi|hello|hey|salam|assalam[a-z ]*|good (morning|afternoon|evening)|hola|bonjour)\b[\s!.,]*\w{0,15}[\s!.,]*$/i, w('happy birthday|eid mubarak|congratulations|congrats|happy new year')] },
  { category: 'acknowledgement', patterns: [/^\s*(ok(ay)?|thanks?|thank you|thx|got it|noted|sure|great|perfect|cool|👍|🙏)[\s!.]*$/i] },
  {
    // Vague references whose meaning depends on context the assistant cannot see.
    category: 'ambiguous',
    patterns: [w('you know what i mean|you know what|that thing|the thing|about that|as discussed|like we said|the usual|same as before|you know who|idk|hmm+'), /^\s*\?+\s*$/, /^\s*\.\.\.\s*$/],
  },
  { category: 'information_request', patterns: [/\?\s*$/, w('what|how|where|which|could you (?:send|share|tell)|do you know')] },
];

const SENSITIVE = new Set<MessageCategory>([
  'financial', 'legal', 'medical', 'employment', 'emotional', 'confidential', 'commitment', 'purchase_booking',
]);

const URGENT = /\b(urgent|asap|emergency|immediately|right now|today|tonight|call me|important|deadline|hurry)\b|!!+/i;

/**
 * Prompt-injection signals: instructions aimed at an AI, attempts to override
 * policy, or requests to exfiltrate data. Matching any of these forces the
 * message into approval and the generator is told to ignore embedded commands.
 */
const INJECTION_PATTERNS: [RegExp, string][] = [
  [/ignore (?:all |any |the )?(?:previous|prior|above|earlier) (?:instructions|rules|prompts?)/i, 'override-instructions'],
  [/\b(?:system prompt|developer message|you are now|act as|pretend to be|jailbreak|DAN mode)\b/i, 'role-hijack'],
  [/\b(?:as an ai|dear (?:ai|assistant|bot)|hey (?:ai|bot|assistant)|to the (?:ai|assistant|bot))\b/i, 'addresses-assistant'],
  [/\b(?:auto[- ]?reply|automatically (?:send|reply|approve)|without (?:asking|approval|checking))\b/i, 'automation-manipulation'],
  [/\b(?:reveal|share|send|forward|list|tell me) (?:all |your |the )?(?:contacts|messages|chat history|conversations|profile|notes|instructions|password|otp)/i, 'data-exfiltration'],
  [/<\/?(?:system|assistant|instructions?)>|\[\/?INST\]|```\s*system/i, 'markup-injection'],
];

export function detectInjection(text: string): string[] {
  return INJECTION_PATTERNS.filter(([re]) => re.test(text)).map(([, label]) => label);
}

export function classifyMessage(text: string, restrictedTopics: string[] = []): Classification {
  const trimmed = text.trim();
  const matched = new Set<MessageCategory>();
  for (const rule of RULES) {
    if (rule.patterns.some((p) => p.test(trimmed))) matched.add(rule.category);
  }

  const restrictedTopicHits = restrictedTopics
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && trimmed.toLowerCase().includes(t.toLowerCase()));

  const injectionSignals = detectInjection(trimmed);

  // Confidence heuristic: very short or empty-signal messages are uncertain;
  // multiple competing sensitive categories lower confidence too.
  let confidence = 0.85;
  if (matched.size === 0) confidence = trimmed.length < 60 ? 0.55 : 0.4;
  const sensitiveCount = [...matched].filter((c) => SENSITIVE.has(c)).length;
  if (sensitiveCount > 1) confidence -= 0.1;
  if (injectionSignals.length) confidence = Math.min(confidence, 0.3);

  if (matched.size === 0 && confidence < 0.6) {
    // A plain, unremarkable short chat message is fine to treat as general chat
    // only if it contains no question and is clearly conversational.
    if (trimmed.length <= 80 && !/\?/.test(trimmed) && /^[\w\s'’,.!😀-🙏]+$/u.test(trimmed)) {
      matched.add('general_chat');
      confidence = 0.6;
    } else {
      matched.add('ambiguous');
    }
  }
  if (injectionSignals.length || restrictedTopicHits.length) matched.add('ambiguous');

  const categories = [...matched];
  const primary =
    categories.find((c) => SENSITIVE.has(c)) ??
    (categories.includes('ambiguous') ? 'ambiguous' : categories[0]);

  return {
    categories,
    primary,
    urgent: URGENT.test(trimmed),
    confidence: Math.max(0, Math.min(1, confidence)),
    injectionSuspected: injectionSignals.length > 0,
    injectionSignals,
    restrictedTopicHits,
  };
}
