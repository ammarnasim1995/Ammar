# ReplyPilot AI: personal assistant mode

A messaging assistant with two separate workspaces:

- **Personal**: drafts replies to friends, family, colleagues and recruiters in your tone, from a **simulated inbox** (no official API exists for personal WhatsApp accounts, see [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md)).
- **Business**: separate customers, catalogue and FAQs; WhatsApp Business Platform adapter included but not yet connected.

All demo people and messages are fictional.

## Run it

```bash
cd reply-pilot
npm install
npm run dev        # http://localhost:3100  (local template engine, no keys needed)
npm test           # 66 tests: isolation, authorization, approval rules, auto-send limits, webhooks
```

Optional, for Claude-written drafts:

```bash
ant auth login     # or set ANTHROPIC_API_KEY in this terminal
npm run server     # AI server on :8787; the key never reaches the browser
```

Then pick **Settings → Reply engine → Claude**.

## Try the definition of done

1. **Profile** tab: set language, tone, formality, approved facts, restricted topics.
2. **Contacts** tab: add a fictional contact; set tone, reply mode, exclusion, pause, auto-reply categories.
3. Click a **Simulated inbox** button (e.g. "Recruiter offer"): a draft appears with its classification and the reason approval is needed.
4. Edit the draft, **Regenerate as…** another tone, then **Approve** or **Reject**. Approved drafts are **not sent**: use **Copy** and send it yourself.
5. **Activity** tab: every step is in the audit log (no message text stored there).
6. **Pause automation** or **Stop: draft-only** in the header takes effect on the next message.
7. Switch to **Business** and press "Check: can business see personal data?": the profile read is refused and search returns nothing.

To see restricted auto-reply work end to end: Settings → opt in (type the phrase) → mode C → provider **Sandbox**. Then "Friend hello" from Leo (the one contact with auto-reply enabled for greetings) is auto-handled and labelled *simulated*; money, job, medical, emotional, ambiguous and injection messages still wait for approval.

## Architecture

```
src/core/      types, auth (sessions + WorkspaceScope), store (partition per workspace),
               classifier (sensitivity + injection), policy (modes A/B/C, most restrictive wins),
               service (every operation authorizes first; audit log)
src/ai/        ReplyContext + prompt builder, local template generator, remote (Claude) generator,
               summaries and fact proposals
src/providers/ MessagingProvider interface; simulated personal inbox; sandbox; WhatsApp Cloud API (business)
server/        AI server (Claude) and WhatsApp webhook verification
src/ui/        React dashboard, inbox, contacts, profile, activity, settings, business view
tests/         vitest suites
```

Separation of personal and business data is enforced in four places: the store only hands out a workspace's partition for a scope minted by `AuthService`; every service method authorizes the session (and personal-only methods reject business sessions); AI retrieval (`buildReplyContext`) reads only from that scope; and the UI holds separate sessions per workspace.

## Known limits

- Data lives in this browser's localStorage. Clearing site data resets the demo.
- The local template engine is deliberately simple and writes en / es / fr. Use the Claude engine for other languages and more natural drafts.
- Right-click "Draft reply" from any page (Chrome context menu) is designed but not built yet.
