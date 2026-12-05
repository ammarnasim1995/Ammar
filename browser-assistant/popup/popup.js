const answer = document.querySelector("#answer");
const task = document.querySelector("#task");
const notice = document.querySelector("#notice");
const status = document.querySelector("#status");

async function getPageContext() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab found.");

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => {
      const body = document.body?.innerText || "";
      const fields = [...document.querySelectorAll("input, textarea, select")].slice(0, 40).map((el) => ({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute("type") || "",
        name: el.getAttribute("name") || "",
        id: el.id || "",
        placeholder: el.getAttribute("placeholder") || "",
        label: el.labels?.[0]?.innerText?.trim() || ""
      }));
      return {
        title: document.title,
        url: location.href,
        text: body.slice(0, 12000),
        fields
      };
    }
  });
  return result;
}

function setNotice(message, busy = false) {
  notice.textContent = message;
  status.textContent = busy ? "Working" : "Ready";
}

async function confirmAction(message) {
  return window.confirm(`${message}\n\nProceed?`);
}

document.querySelector("#analyze").addEventListener("click", async () => {
  try {
    setNotice("Reading this page…", true);
    const context = await getPageContext();
    const request = task.value.trim() || "Summarize this page and identify the main actions a user could take.";
    answer.value = `PAGE CONTEXT\n${context.title}\n${context.url}\n\nREQUEST\n${request}\n\nPAGE TEXT\n${context.text}\n\nFORM FIELDS\n${JSON.stringify(context.fields, null, 2)}`;
    setNotice("Page context captured. Review it before using an AI service.");
  } catch (error) {
    setNotice(error.message);
  }
});

document.querySelector("#copyContext").addEventListener("click", async () => {
  try {
    setNotice("Copying page context…", true);
    const context = await getPageContext();
    await navigator.clipboard.writeText(JSON.stringify(context, null, 2));
    setNotice("Page context copied.");
  } catch (error) {
    setNotice(error.message);
  }
});

document.querySelector("#openUrl").addEventListener("click", async () => {
  const url = document.querySelector("#url").value.trim();
  if (!url) return setNotice("Enter a URL first.");
  if (!await confirmAction(`Open ${url}`)) return;
  chrome.runtime.sendMessage({ type: "EXECUTE_ACTION", action: "openTab", payload: { url } }, (response) => {
    setNotice(response?.ok ? "Tab opened." : response?.error || "Could not open tab.");
  });
});

document.querySelector("#clickElement").addEventListener("click", async () => {
  const selector = document.querySelector("#selector").value.trim();
  if (!selector) return setNotice("Enter a CSS selector first.");
  if (!await confirmAction(`Click the first element matching “${selector}” on this page`)) return;
  chrome.runtime.sendMessage({ type: "EXECUTE_ACTION", action: "clickElement", payload: { selector } }, (response) => {
    setNotice(response?.ok ? `Clicked: ${response.text || selector}` : response?.error || "Could not click element.");
  });
});

document.querySelector("#fillFields").addEventListener("click", async () => {
  let fields;
  try {
    fields = JSON.parse(document.querySelector("#fieldJson").value);
    if (!Array.isArray(fields)) throw new Error("Expected a JSON array.");
  } catch {
    return setNotice("Field JSON must be a valid array.");
  }
  if (!await confirmAction(`Fill ${fields.length} field(s) on this page`)) return;
  chrome.runtime.sendMessage({ type: "EXECUTE_ACTION", action: "fillFields", payload: { fields } }, (response) => {
    setNotice(response?.ok ? `Filled ${response.filled} field(s). Nothing was submitted.` : response?.error || "Could not fill fields.");
  });
});
