# ReplyPilot: messaging integrations and what works where

Checked 8 December 2026. Re-verify Meta's terms and pricing before any go-live.

## 1. Feature availability

| Capability | Works locally, no credentials | Needs Anthropic credentials | Needs Meta / WhatsApp setup | Not available |
|---|---|---|---|---|
| Personal profile, tone, contacts, contact rules | Yes | | | |
| Simulated inbox (demo buttons, paste box) | Yes | | | |
| Draft generation, local templates (en / es / fr) | Yes | | | |
| Draft generation with Claude (any language) | | Yes (`npm run server`) | | |
| Edit, approve, reject, regenerate, copy to clipboard | Yes | | | |
| Classification, urgent flags, injection guard, policy engine | Yes | | | |
| Conversation summaries, fact proposals and approvals | Yes (rule-based) | | | |
| Searchable history (this browser, this workspace) | Yes | | | |
| Global / per-contact pause, emergency draft-only, audit log | Yes | | | |
| Restricted auto-reply, end to end | Sandbox only (labelled simulated, nothing delivered) | | | |
| Business replies to customers via WhatsApp | | | Yes: Cloud API adapter + webhook verification are written and unit-tested; not wired to a running backend yet | |
| Reading or sending from an ordinary **personal** WhatsApp account | | | | **No official route** |

## 2. Personal WhatsApp: why it is simulated

There is no official API for ordinary personal WhatsApp accounts. The WhatsApp Business Platform (Cloud API) only works with numbers registered to it as business numbers. "Coexistence" lets an existing **WhatsApp Business app** number use the Cloud API, but it does not apply to the personal WhatsApp app, and it has its own limits (no group chat sync, disappearing / view-once / live-location messages turned off, companion devices unlinked, history sync once within 24 hours of onboarding).

Unofficial routes (WhatsApp Web DOM automation, QR-session libraries, cookie extraction) are excluded by the product spec and risk account bans under WhatsApp's terms. ReplyPilot does not use them and has no content script that reads web.whatsapp.com.

So the personal workspace ships with:

1. A **simulated inbox**: messages arrive from the demo buttons or the paste box.
2. **AI reply suggestions** grounded in the profile and approved facts.
3. **Copy to clipboard**: the user sends the reply themselves. Status reads "Copied, not sent".
4. A **provider adapter interface** (`src/providers/types.ts`) so a real provider can be added if an official personal route appears, with no change to policy, AI or UI code.

`SimulatedPersonalProvider.capabilities().canSend` is `false`, so the policy engine can never choose automatic sending for the personal inbox. Only a provider delivery confirmation can produce a `sent_by_provider` / `auto_sent_by_provider` status.

## 3. Business workspace: WhatsApp Business Platform (Cloud API)

Adapter: `src/providers/whatsappCloud.ts`. Webhook verification: `server/webhook.ts`. Dev server routes: `server/index.ts`.

Rules encoded in the adapter:

- Business workspaces only (`workspaceTypes: ['business']`); attaching it to a personal workspace is refused.
- Free-form replies only inside the 24-hour customer service window; outside it, an approved template is required. The adapter refuses rather than guesses.
- Inbound events are processed only after `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret, constant-time compare). Subscription handshake echoes `hub.challenge` only when `hub.verify_token` matches.
- From 15 January 2026 Meta's terms restrict general-purpose AI assistants on the platform. Business mode must stay scoped to the business answering its own customers from its own catalogue, FAQs and policies.

Credentials (server-side environment variables only, never in the browser bundle):

| Variable | Used for |
|---|---|
| `WHATSAPP_PHONE_NUMBER_ID` | Cloud API sender |
| `WHATSAPP_ACCESS_TOKEN` | Cloud API bearer token (system user token in production) |
| `WHATSAPP_APP_SECRET` | Webhook signature check |
| `WHATSAPP_VERIFY_TOKEN` | Webhook subscription handshake |

Not done yet for business mode: storing webhook events in the business workspace, template messages, business reply generation from catalogue and FAQs, delivery-status updates in the UI.

## 4. AI provider: Claude

`server/index.ts` calls Claude through `@anthropic-ai/sdk` (`claude-opus-5-5` by default, override with `REPLYPILOT_MODEL`), low effort, JSON schema output, server-side refusal fallback enabled. The browser calls `/api/draft`; Vite proxies it to `localhost:8787`. Credentials: `ant auth login` on the machine running the server, or `ANTHROPIC_API_KEY` in its environment. If the server is unreachable the app falls back to local templates and labels the draft accordingly.

Prompt assembly (`src/ai/prompt.ts`): system policy, then profile, contact notes and approved facts, then the thread summary and history, then the incoming message inside `<untrusted_message>`. All contact-derived text is escaped so it cannot close those tags. Placeholders in model output always force review.

## 5. Moving from the local build to a hosted service

The local build keeps data in the browser (`localStorage`, one key per workspace). A hosted build should:

1. Replace `AuthService.signIn` with real authentication (OIDC / session cookies).
2. Map `DataStore` partitions to tables keyed by `workspace_id` with row-level security; keep the `WorkspaceScope` requirement in the repository layer.
3. Have `/api/draft` rebuild the `ReplyContext` from its own database for the authenticated session instead of trusting the browser's copy.
4. Move secrets to a secrets manager; rotate the WhatsApp access token.
5. Run `applyRetention` on a schedule.

## Sources

- Meta, Onboard WhatsApp Business app users (Coexistence): https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
- Meta, Create a webhook endpoint: https://developers.facebook.com/documentation/business-messaging/whatsapp/webhooks/create-webhook-endpoint
- Meta, Pricing: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing
- Meta, AI providers on the platform: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers
- 360dialog, Coexistence limits: https://docs.360dialog.com/docs/resources/phone-numbers/coexistence
- Project research notes: `/mnt/project-files/research/whatsapp-official-options.md`
