/**
 * LLM-backed generator that calls the ReplyPilot AI server (server/index.ts).
 *
 * The API key lives only on the server (env var). The browser sends the
 * already-scoped ReplyContext; the server builds the prompt with
 * `buildPrompt` and returns validated JSON. If the server is unreachable we
 * fall back to the local generator and say so in `generator`.
 */
import type { GeneratedReply, ReplyContext, ReplyGenerator } from './types';
import { LocalTemplateGenerator } from './localGenerator';

export class RemoteGenerator implements ReplyGenerator {
  readonly id = 'ai-server';
  private fallback = new LocalTemplateGenerator();

  constructor(private endpoint = '/api/draft', private fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  async generate(ctx: ReplyContext): Promise<GeneratedReply> {
    try {
      const res = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ctx),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const out = (await res.json()) as GeneratedReply;
      if (!out?.text) throw new Error('empty');
      return out;
    } catch (e) {
      const local = await this.fallback.generate(ctx);
      return { ...local, generator: `${local.generator} (AI server unavailable: ${(e as Error).message})` };
    }
  }
}
