// chrome.notifications is not available in content scripts, so the match alert is relayed here.
// The tab id lives in the notification id: the service worker may be restarted before the click.
const PREFIX = "match:";
const SITE_MATCHES = ["https://twostrangers.social/*", "https://twostrangers.pages.dev/*"];

// Re-inject the content script into already-open TwoStrangers tabs on install/reload
// so open chats never stall after reloading the extension.
chrome.runtime.onInstalled.addListener(async () => {
  try {
    const tabs = await chrome.tabs.query({ url: SITE_MATCHES });
    for (const tab of tabs) {
      if (tab.id) {
        chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["src/content.js"] }).catch(() => {});
      }
    }
  } catch {
    // Ignore tabs we cannot inject into.
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "match" || !sender.tab) return;
  const id = PREFIX + sender.tab.id;
  const country = msg.country || "your chosen country";
  const opts = {
    type: "basic",
    iconUrl: chrome.runtime.getURL("icons/icon128.png"),
    title: "TwoStrangers",
    message: `Stranger from ${country} connected! Click to open the tab.`,
    priority: 2,
  };
  // Clear any existing notification for this tab so the OS always displays a fresh alert.
  chrome.notifications
    .clear(id)
    .then(() => chrome.notifications.create(id, opts))
    .catch(() => {});
});

chrome.notifications.onClicked.addListener(async (id) => {
  if (!id.startsWith(PREFIX)) return;
  chrome.notifications.clear(id).catch(() => {});
  try {
    const tab = await chrome.tabs.update(Number(id.slice(PREFIX.length)), { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  } catch {
    // Tab was closed since the match.
  }
});
