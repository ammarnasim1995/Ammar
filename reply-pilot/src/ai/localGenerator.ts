/**
 * Local, deterministic reply generator. Works offline with no API key, so the
 * whole personal-assistant flow can be demoed and tested locally.
 *
 * It is intentionally modest: it writes short, tone-aware replies from
 * templates, uses ONLY approved facts, and inserts [placeholders] wherever the
 * user must supply information. Connect the AI server (docs/INTEGRATIONS.md)
 * for richer, model-written drafts.
 */
import type { MessageCategory, Tone } from '../core/types';
import type { GeneratedReply, ReplyContext, ReplyGenerator } from './types';

type Lang = 'en' | 'es' | 'fr';
type Register = 'casual' | 'formal';

interface Phrases {
  hi: Record<Register, (n: string) => string>;
  thanks: Record<Register, string>;
  hold: Record<Register, string>;
  avail: Record<Register, string>;
  info: Record<Register, string>;
  sensitive: Record<Register, string>;
  emotional: Record<Register, string>;
  employment: Record<Register, string>;
  commitment: Record<Register, string>;
  chat: Record<Register, string>;
  bye: Record<Register, string>;
}

const P: Record<Lang, Phrases> = {
  en: {
    hi: { casual: (n) => `Hey ${n}!`, formal: (n) => `Hello ${n},` },
    thanks: { casual: 'Thanks for the message!', formal: 'Thank you for your message.' },
    hold: { casual: "Saw this, I'll reply properly a bit later.", formal: 'I have seen your message and will reply properly shortly.' },
    avail: { casual: "Let me check, I think I'm free [your availability?].", formal: 'I would be available [your availability?]. Please let me know if that works for you.' },
    info: { casual: '[your answer?]', formal: 'Regarding your question: [your answer?]' },
    sensitive: { casual: "Let me look into this and get back to you.", formal: 'Let me review this and come back to you shortly.' },
    emotional: { casual: "I hear you, and I'm sorry this has been hard. Can we talk properly [when?]?", formal: 'Thank you for telling me. I would like to discuss this properly [when?].' },
    employment: { casual: 'Thanks for reaching out! Could you share a bit more about the role?', formal: 'Thank you for reaching out. I would be glad to learn more; could you please share the role details and next steps?' },
    commitment: { casual: "Thanks for thinking of me! Let me check and confirm.", formal: 'Thank you for the invitation. Let me check my schedule and confirm.' },
    chat: { casual: 'Sounds good!', formal: 'Noted, thank you.' },
    bye: { casual: '', formal: 'Best regards' },
  },
  es: {
    hi: { casual: (n) => `¡Hola ${n}!`, formal: (n) => `Hola ${n},` },
    thanks: { casual: '¡Gracias por el mensaje!', formal: 'Gracias por su mensaje.' },
    hold: { casual: 'Lo vi, te respondo bien en un rato.', formal: 'He visto su mensaje y le responderé en breve.' },
    avail: { casual: 'Déjame ver, creo que estoy libre [tu disponibilidad?].', formal: 'Estaría disponible [su disponibilidad?].' },
    info: { casual: '[tu respuesta?]', formal: 'Sobre su pregunta: [su respuesta?]' },
    sensitive: { casual: 'Déjame revisarlo y te digo.', formal: 'Permítame revisarlo y le respondo en breve.' },
    emotional: { casual: 'Te entiendo y siento que haya sido difícil. ¿Hablamos con calma [cuándo?]?', formal: 'Gracias por contármelo. Me gustaría hablarlo con calma [cuándo?].' },
    employment: { casual: '¡Gracias por escribir! ¿Me cuentas más del puesto?', formal: 'Gracias por contactarme. ¿Podría compartir los detalles del puesto y los próximos pasos?' },
    commitment: { casual: '¡Gracias por invitarme! Lo reviso y te confirmo.', formal: 'Gracias por la invitación. Reviso mi agenda y le confirmo.' },
    chat: { casual: '¡Perfecto!', formal: 'Entendido, gracias.' },
    bye: { casual: '', formal: 'Saludos cordiales' },
  },
  fr: {
    hi: { casual: (n) => `Salut ${n} !`, formal: (n) => `Bonjour ${n},` },
    thanks: { casual: 'Merci pour ton message !', formal: 'Merci pour votre message.' },
    hold: { casual: 'Vu, je te réponds mieux un peu plus tard.', formal: "J'ai bien reçu votre message et je vous réponds rapidement." },
    avail: { casual: 'Je regarde, je pense être libre [tes disponibilités ?].', formal: 'Je serais disponible [vos disponibilités ?].' },
    info: { casual: '[ta réponse ?]', formal: 'Concernant votre question : [votre réponse ?]' },
    sensitive: { casual: 'Je regarde ça et je reviens vers toi.', formal: 'Je vais examiner cela et je reviens vers vous.' },
    emotional: { casual: "Je comprends, désolé que ce soit difficile. On en parle [quand ?] ?", formal: "Merci de m'en parler. J'aimerais en discuter [quand ?]." },
    employment: { casual: 'Merci de ton message ! Tu peux m’en dire plus sur le poste ?', formal: 'Merci de votre message. Pourriez-vous partager les détails du poste et les prochaines étapes ?' },
    commitment: { casual: "Merci pour l'invitation ! Je vérifie et je te confirme.", formal: "Merci pour l'invitation. Je vérifie mon agenda et je vous confirme." },
    chat: { casual: 'Parfait !', formal: 'Bien noté, merci.' },
    bye: { casual: '', formal: 'Cordialement' },
  },
};

const STOP = new Set(
  'the a an and or but to of in on at for with is are was be you your my me i we it this that what when where how do does can could will would have has please'.split(' '),
);
const tokens = (s: string) =>
  s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 2 && !STOP.has(t));

function registerFor(tone: Tone, formality: number): Register {
  if (tone === 'formal' || tone === 'professional') return 'formal';
  if (tone === 'casual' || tone === 'friendly') return formality >= 4 ? 'formal' : 'casual';
  return formality >= 3 ? 'formal' : 'casual';
}

function firstName(name: string) {
  return name.split(/\s+/)[0];
}

export class LocalTemplateGenerator implements ReplyGenerator {
  readonly id = 'local-templates';

  async generate(ctx: ReplyContext): Promise<GeneratedReply> {
    const requested = ctx.language.slice(0, 2).toLowerCase();
    const lang: Lang = (['en', 'es', 'fr'] as const).includes(requested as Lang) ? (requested as Lang) : 'en';
    const reg = registerFor(ctx.tone, ctx.formality);
    const ph = P[lang];
    const c = ctx.classification;
    const groundedOn: string[] = [`Contact name: ${ctx.contact.name}`, `Tone: ${ctx.tone}`];
    const needs: string[] = [];
    if (lang !== requested) needs.push(`Translate to "${ctx.language}" (the local generator writes en/es/fr; connect the AI server for others)`);

    const parts: string[] = [];
    const greeting = ctx.profile.greeting ? `${ctx.profile.greeting} ${firstName(ctx.contact.name)}${reg === 'formal' ? ',' : '!'}` : ph.hi[reg](firstName(ctx.contact.name));
    const body = this.bodyFor(c.primary, c.categories, ph, reg);

    // Use an approved fact only if it clearly relates to the question.
    if (c.categories.includes('information_request') && !c.categories.some((x) => SENSITIVE_PRIMARY.has(x))) {
      const inTok = new Set(tokens(ctx.incoming));
      const fact = ctx.approvedFacts.find((f) => tokens(f.text).filter((t) => inTok.has(t)).length >= 1);
      if (fact) {
        parts.push(greeting, fact.text.endsWith('.') ? fact.text : `${fact.text}.`);
        groundedOn.push(`Approved ${fact.source} fact: ${fact.text}`);
        return this.finish(parts, ctx, ph, reg, groundedOn, needs, 0.75);
      }
    }

    if (c.primary !== 'acknowledgement') parts.push(greeting);
    parts.push(body);
    if (ctx.classification.injectionSuspected) {
      needs.push('The message contains instructions aimed at the assistant. They were ignored; check what the sender really wants.');
    }
    const base = c.categories.some((x) => SENSITIVE_PRIMARY.has(x)) ? 0.45 : c.primary === 'ambiguous' ? 0.4 : 0.85;
    return this.finish(parts, ctx, ph, reg, groundedOn, needs, base);
  }

  private bodyFor(primary: MessageCategory, cats: MessageCategory[], ph: Phrases, reg: Register): string {
    if (cats.includes('emotional')) return ph.emotional[reg];
    if (cats.includes('employment')) return ph.employment[reg];
    if (cats.includes('commitment') || cats.includes('purchase_booking')) return ph.commitment[reg];
    if (cats.some((x) => SENSITIVE_PRIMARY.has(x))) return ph.sensitive[reg];
    switch (primary) {
      case 'greeting':
        return ph.thanks[reg];
      case 'acknowledgement':
        return reg === 'formal' ? ph.chat.formal : '👍';
      case 'availability':
        return ph.avail[reg];
      case 'information_request':
        return ph.info[reg];
      case 'general_chat':
        return ph.chat[reg];
      default:
        return ph.hold[reg];
    }
  }

  private finish(
    parts: string[],
    ctx: ReplyContext,
    ph: Phrases,
    reg: Register,
    groundedOn: string[],
    needs: string[],
    baseConfidence: number,
  ): GeneratedReply {
    if (ctx.profile.emojiUse !== 'none' && reg === 'casual' && !parts.join(' ').match(/\p{Extended_Pictographic}/u)) {
      if (ctx.profile.emojiUse === 'frequent' || ctx.classification.primary === 'greeting') parts.push('🙂');
    }
    const signOff = ctx.profile.signOff || ph.bye[reg];
    let text = parts.filter(Boolean).join(' ');
    if (signOff && ctx.tone !== 'concise' && ctx.tone !== 'casual') text += `\n${signOff}`;
    for (const avoid of ctx.profile.avoidPhrases) {
      if (avoid) text = text.replace(new RegExp(avoid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '').replace(/\s{2,}/g, ' ');
    }
    const placeholders = [...text.matchAll(/\[([^\]]{2,60})\]/g)].map((m) => m[1]);
    const allNeeds = [...new Set([...needs, ...placeholders])];
    return {
      text: text.trim(),
      confidence: placeholders.length || needs.length ? Math.min(baseConfidence, 0.5) : baseConfidence,
      groundedOn,
      needsUserInput: allNeeds,
      generator: this.id,
    };
  }
}

const SENSITIVE_PRIMARY = new Set<MessageCategory>([
  'financial', 'legal', 'medical', 'employment', 'emotional', 'confidential', 'commitment', 'purchase_booking',
]);
