# Browser Assistant

A Chrome Manifest V3 extension that inspects the current page and proposes or performs approval-gated browser actions.

## Safety model

- No action executes without a confirmation prompt.
- No form submission action is included.
- Filling fields, clicking elements, and opening tabs require explicit confirmation.
- No page data is sent to any AI service automatically.
- AI integration is intentionally not built into the initial version: use the copied page context with a service you trust.

## Install

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**.
3. Choose **Load unpacked**.
4. Select the `browser-assistant` directory.
5. Pin **Browser Assistant** in the toolbar.

## Use

- **Analyze this page** captures the title, URL, visible text, and form field metadata.
- **Copy page context** copies page details to your clipboard.
- **Open URL** opens only HTTP(S) URLs after confirmation.
- **Fill fields** accepts JSON such as:

```json
[
  { "selector": "#name", "value": "Ammar" },
  { "selector": "#email", "value": "you@example.com" }
]
```

- **Preview & click** requires a CSS selector and confirmation, but never submits a form.

## Security notes

Do not use the selector controls on sensitive pages until you understand the target element. Review every value before filling. The extension does not store credentials or résumé data.

## Next milestones

- Side panel interface
- User-approved local or hosted AI provider
- Task history
- Job application profile
- Field confidence preview
- Explicit multi-step action plan approval
