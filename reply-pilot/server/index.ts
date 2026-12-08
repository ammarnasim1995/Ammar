/**
 * ReplyPilot AI server (local dev). Keeps the Anthropic credentials and the
 * WhatsApp Business secrets out of the browser bundle.
 *
 *   POST /api/draft                -> Claude-written draft for a ReplyContext
 *   GET  /webhooks/whatsapp        -> Meta subscription handshake (verify token)
 *   POST /webhooks/whatsapp        -> signed event delivery (X-Hub-Signature-256)
 *
 * Run: `npm run server` (uses vite-node). Credentials, all server-side:
 *   ANTHROPIC_API_KEY (or `ant auth login`), REPLYPILOT_MODEL (default claude-opus-5-5)
 *   WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET (business mode only)
 *
 * Production note: this dev server trusts the ReplyContext the browser sends,
 * because in the local build the data lives in the browser. A hosted build must
 * authenticate the caller and rebuild the context from its own workspace-scoped
 * database instead (see docs/INTEGRATIONS.md).
 */
import http from 'node:http';
import Anthropic from '@anthropic-ai/sdk';
import { buildPrompt, parseModelOutput } from '../src/ai/prompt';
import type { GeneratedReply, ReplyContext } from '../src/ai/types';
import { verifySignature, verifySubscription } from './webhook';

const PORT = Number(process.env.REPLYPILOT_PORT ?? 8787);
const MODEL = process.env.REPLYPILOT_MODEL ?? 'claude-opus-5-5';
const MAX_BODY = 64 * 1024;

const client = new Anthropic();

export async function draftWithClaude(ctx: ReplyContext, anthropic: Anthropic = client): Promise<GeneratedReply> {
  const { system, user } = buildPrompt(ctx);
  const response = await anthropic.beta.messages.create({
    model: MODEL,
    max_tokens: 2000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    // Short chat replies: low effort keeps latency and cost down.
    output_config: {
      effort: 'low',
      format: {
        type: 'json_schema',
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['reply', 'needs_user_input', 'used_facts', 'confidence'],
          properties: {
            reply: { type: 'string' },
            needs_user_input: { type: 'array', items: { type: 'string' } },
            used_facts: { type: 'array', items: { type: 'string' } },
            confidence: { type: 'number' },
          },
        },
      },
    },
    system,
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal') {
    throw new Error('The model declined to draft this reply. Write it yourself.');
  }
  const text = response.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  const out = parseModelOutput(text);
  return {
    text: out.reply,
    confidence: out.confidence,
    groundedOn: out.used_facts,
    needsUserInput: out.needs_user_input,
    generator: `claude:${response.model}`,
  };
}

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Body too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json' });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function isReplyContext(x: unknown): x is ReplyContext {
  const c = x as ReplyContext;
  return !!c && c.workspaceType === 'personal' && typeof c.incoming === 'string' && !!c.profile && !!c.contact && !!c.classification;
}

export const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (req.method === 'POST' && url.pathname === '/api/draft') {
      const ctx = JSON.parse(await readBody(req));
      if (!isReplyContext(ctx)) return send(res, 400, { error: 'Invalid ReplyContext' });
      return send(res, 200, await draftWithClaude(ctx));
    }
    if (url.pathname === '/webhooks/whatsapp') {
      if (req.method === 'GET') {
        const v = verifySubscription(Object.fromEntries(url.searchParams), process.env.WHATSAPP_VERIFY_TOKEN ?? '');
        return v.ok ? send(res, 200, v.challenge) : send(res, 403, 'Forbidden');
      }
      if (req.method === 'POST') {
        const raw = await readBody(req);
        if (!verifySignature(raw, req.headers['x-hub-signature-256'] as string | undefined, process.env.WHATSAPP_APP_SECRET ?? '')) {
          return send(res, 401, 'Invalid signature');
        }
        // Business-mode ingestion is not wired to storage in the local build.
        console.log('[webhook] verified WhatsApp event received (business workspace ingestion not yet connected)');
        return send(res, 200, 'OK');
      }
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return send(res, 503, { error: 'Anthropic credentials missing or invalid' });
    if (e instanceof Anthropic.RateLimitError) return send(res, 429, { error: 'Rate limited, try again shortly' });
    if (e instanceof Anthropic.APIError) return send(res, 502, { error: `Anthropic API error ${e.status}` });
    send(res, 500, { error: (e as Error).message });
  }
});

if (process.env.VITEST === undefined) {
  server.listen(PORT, () => console.log(`ReplyPilot AI server on http://localhost:${PORT} (model ${MODEL})`));
}
