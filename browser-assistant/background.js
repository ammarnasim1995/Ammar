const ALLOWED_ACTIONS = new Set(["openTab", "fillFields", "clickElement"]);

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "EXECUTE_ACTION") {
    executeAction(message.action, message.payload)
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }

  if (message?.type === "GET_TAB_INFO") {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      sendResponse({ ok: true, tab });
    }).catch((error) => sendResponse({ ok: false, error: error.message }));
    return true;
  }
});

async function executeAction(action, payload) {
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error("This action is not allowed.");
  }

  if (action === "openTab") {
    if (!payload?.url) throw new Error("A URL is required.");
    const parsed = new URL(payload.url);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error("Only HTTP and HTTPS URLs are allowed.");
    }
    await chrome.tabs.create({ url: parsed.href, active: true });
    return { ok: true };
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab found.");

  if (action === "fillFields") {
    if (!Array.isArray(payload?.fields)) throw new Error("Fields are required.");
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [payload.fields],
      func: (fields) => {
        let filled = 0;
        for (const item of fields) {
          if (!item?.selector || typeof item.value !== "string") continue;
          const element = document.querySelector(item.selector);
          if (!element) continue;
          if (element.matches("input, textarea, select") === false) continue;
          element.focus();
          element.value = item.value;
          element.dispatchEvent(new Event("input", { bubbles: true }));
          element.dispatchEvent(new Event("change", { bubbles: true }));
          filled += 1;
        }
        return { filled };
      }
    });
    return { ok: true, ...result[0].result };
  }

  if (action === "clickElement") {
    if (!payload?.selector) throw new Error("A selector is required.");
    const result = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      args: [payload.selector],
      func: (selector) => {
        const element = document.querySelector(selector);
        if (!(element instanceof HTMLElement)) return { ok: false, error: "Element not found." };
        const text = (element.textContent || element.getAttribute("aria-label") || "").trim();
        element.click();
        return { ok: true, text };
      }
    });
    return { ok: true, ...result[0].result };
  }
}
