const $ = (id) => document.getElementById(id);
const select = $("country");
const flag = $("flag");
const toggle = $("enabled");
const skips = $("skips");
const ghosted = $("ghosted");
const chats = $("chats");
const reset = $("reset");
const delay = $("delay");
const insight = $("insight");
const insightText = $("insight-text");
const themeToggle = $("theme-toggle");
const historyToggle = $("history-toggle");
const viewMain = $("view-main");
const viewHistory = $("view-history");
const historyList = $("history-list");
const historyEmpty = $("history-empty");
const clearHistoryBtn = $("clear-history");

function applyTheme(mode) {
  const dark = mode === "dark";
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
  themeToggle.title = dark ? "Light mode" : "Dark mode";
  try { localStorage.setItem("ts-theme", dark ? "dark" : "light"); } catch {}
}

// Apply cached theme synchronously to avoid any flash on popup open.
try {
  const cached = localStorage.getItem("ts-theme");
  if (cached === "dark" || cached === "light") applyTheme(cached);
} catch {}

for (const [code, name] of Object.entries(COUNTRIES)) select.add(new Option(name, code));

flag.addEventListener("error", () => { flag.hidden = true; });

let currentStats = { skips: 0, ghosted: 0, chats: 0 };
let historyData = {};
let showingHistory = false;

function diagnose(s, g, c) {
  const matches = g + c;
  const total = s + matches;
  if (total === 0) return { tone: "neutral", text: "No data yet for this country" };
  if (matches === 0) {
    if (s >= 50) return { tone: "hard", text: `Very rare · 0 matches in ${s} skips` };
    if (s >= 15) return { tone: "warn", text: `Hard to find · 0 matches in ${s} skips` };
    return { tone: "neutral", text: `Searching… ${s} skipped so far` };
  }
  const oneIn = Math.max(1, Math.round(total / matches));
  const matchPct = (matches / total) * 100;
  const chatPct = Math.round((c / matches) * 100);
  if (c === 0 && g >= 3) return { tone: "hard", text: `Often ghosts · 0/${matches} chatted` };
  if (matches >= 4 && chatPct < 30) return { tone: "warn", text: `High ghost rate · ${chatPct}% chat` };
  if (matchPct < 2) return { tone: "hard", text: `Very rare · 1 in ${oneIn} (${chatPct}% chat)` };
  if (matchPct < 6) return { tone: "warn", text: `Hard to find · 1 in ${oneIn} (${chatPct}% chat)` };
  if (c > 0 && chatPct >= 50) return { tone: "good", text: `Active · 1 in ${oneIn} · ${chatPct}% chat` };
  return { tone: "neutral", text: `Moderate · 1 in ${oneIn} · ${chatPct}% chat` };
}

function renderInsight() {
  const { tone, text } = diagnose(currentStats.skips, currentStats.ghosted, currentStats.chats);
  insight.dataset.tone = tone;
  insightText.textContent = text;
}

function updateHistoryButton() {
  const count = Object.keys(historyData).length;
  historyToggle.setAttribute("aria-expanded", String(showingHistory));
  historyToggle.textContent = showingHistory ? "Back" : count ? `History (${count})` : "History";
}

function renderHistory() {
  updateHistoryButton();
  const entries = Object.entries(historyData)
    .filter(([, v]) => (v.skips || 0) + (v.ghosted || 0) + (v.chats || 0) > 0)
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0));

  historyList.replaceChildren();
  historyEmpty.hidden = entries.length > 0;
  clearHistoryBtn.disabled = entries.length === 0;

  for (const [iso, stat] of entries) {
    const s = stat.skips || 0;
    const g = stat.ghosted || 0;
    const c = stat.chats || 0;
    const { tone, text } = diagnose(s, g, c);
    const li = document.createElement("li");
    li.className = "history__item";

    const top = document.createElement("div");
    top.className = "history__top";
    const img = document.createElement("img");
    img.className = "history__flag";
    img.width = 20;
    img.height = 14;
    img.alt = "";
    img.src = `https://flagcdn.com/w40/${iso.toLowerCase()}.png`;
    img.addEventListener("error", () => { img.hidden = true; });
    const name = document.createElement("span");
    name.className = "history__name";
    name.textContent = COUNTRIES[iso] || iso;
    const codeEl = document.createElement("span");
    codeEl.className = "history__code";
    codeEl.textContent = iso;
    top.append(img, name, codeEl);

    const nums = document.createElement("div");
    nums.className = "history__nums";
    nums.textContent = `${s} skipped · ${g} no chat · ${c} chats`;

    const tag = document.createElement("span");
    tag.className = "history__tag";
    tag.dataset.tone = tone;
    tag.textContent = text;

    li.append(top, nums, tag);
    historyList.appendChild(li);
  }
}

function render() {
  const iso = select.value;
  const name = COUNTRIES[iso];
  $("code").textContent = iso;
  const lc = iso.toLowerCase();
  flag.hidden = false;
  flag.src = `https://flagcdn.com/w40/${lc}.png`;
  flag.srcset = `https://flagcdn.com/w80/${lc}.png 2x`;
  $("state-title").textContent = toggle.checked ? "Auto-skip on" : "Auto-skip off";
  $("state-sub").textContent = toggle.checked ? `Skipping until someone from ${name} shows up` : "Turn on to start skipping";
}

function showCount(el, key, n, animate) {
  currentStats[key] = n;
  el.textContent = String(n).padStart(3, "0");
  renderInsight();
  if (!animate) return;
  el.classList.remove("bump");
  void el.offsetWidth; // restart the animation
  el.classList.add("bump");
}

function showDelay() {
  const seconds = (delay.value / 1000).toFixed(1);
  $("delay-value").textContent = `${seconds} s`;
  delay.setAttribute("aria-valuetext", `${seconds} seconds`);
  delay.style.setProperty("--fill", `${(delay.value / delay.max) * 100}%`);
}

function save({ resetStats = false } = {}) {
  render();
  const payload = { code: select.value, country: COUNTRIES[select.value], enabled: toggle.checked };
  if (resetStats) {
    payload.skips = 0;
    payload.ghosted = 0;
    payload.chats = 0;
  }
  chrome.storage.local.set(payload);
}

let delaySaveTimer = null;
function saveDelay() {
  clearTimeout(delaySaveTimer);
  delaySaveTimer = null;
  chrome.storage.local.set({ delay: Number(delay.value) });
}

function resolveCode(code, country) {
  if (code && code in COUNTRIES) return code;
  return Object.keys(COUNTRIES).find((c) => COUNTRIES[c] === country) || "FR";
}

chrome.storage.local.get(
  { code: "", country: "France", enabled: false, skips: 0, ghosted: 0, chats: 0, history: {}, delay: 300, theme: "light" },
  (s) => {
    applyTheme(s.theme === "dark" ? "dark" : "light");
    const validCode = s.code && s.code in COUNTRIES ? s.code : "";
    const resolved = validCode || resolveCode("", s.country);
    select.value = resolved;
    toggle.checked = !!s.enabled;
    delay.value = s.delay ?? 300;
    historyData = { ...(s.history || {}) };

    // Migrate existing v1.0 stats into history once if not recorded yet.
    const hasCurrent = (s.skips || 0) + (s.ghosted || 0) + (s.chats || 0) > 0;
    if (hasCurrent && !historyData[resolved]) {
      historyData[resolved] = {
        skips: s.skips || 0,
        ghosted: s.ghosted || 0,
        chats: s.chats || 0,
        updatedAt: Date.now(),
      };
      chrome.storage.local.set({ history: historyData });
    }

    showDelay();
    render();
    showCount(skips, "skips", s.skips ?? 0, false);
    showCount(ghosted, "ghosted", s.ghosted ?? 0, false);
    showCount(chats, "chats", s.chats ?? 0, false);
    renderHistory();
    requestAnimationFrame(() => document.body.classList.add("ready"));
    if (!validCode) save(); // settings saved before codes existed or invalid stored code
  },
);

// Switching country automatically resets session counters while keeping per-country history.
select.addEventListener("change", () => save({ resetStats: true }));
toggle.addEventListener("change", () => save());
delay.addEventListener("input", () => {
  showDelay();
  clearTimeout(delaySaveTimer);
  delaySaveTimer = setTimeout(saveDelay, 120);
});
delay.addEventListener("change", saveDelay);
window.addEventListener("pagehide", () => {
  if (delaySaveTimer) saveDelay();
});
reset.addEventListener("click", () => chrome.storage.local.set({ skips: 0, ghosted: 0, chats: 0 }));

themeToggle.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  chrome.storage.local.set({ theme: next });
});

historyToggle.addEventListener("click", () => {
  showingHistory = !showingHistory;
  viewMain.hidden = showingHistory;
  viewHistory.hidden = !showingHistory;
  renderHistory();
});

clearHistoryBtn.addEventListener("click", () => {
  historyData = {};
  chrome.storage.local.set({ history: {} });
  renderHistory();
});

const STAT_ELS = { skips, ghosted, chats };
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  for (const [k, el] of Object.entries(STAT_ELS)) {
    if (changes[k]) showCount(el, k, changes[k].newValue ?? 0, true);
  }
  if (changes.history) {
    historyData = { ...(changes.history.newValue || {}) };
    renderHistory();
  }
  let rerender = false;
  if (changes.code && changes.code.newValue in COUNTRIES && select.value !== changes.code.newValue) {
    select.value = changes.code.newValue;
    rerender = true;
  }
  if (changes.enabled && toggle.checked !== !!changes.enabled.newValue) {
    toggle.checked = !!changes.enabled.newValue;
    rerender = true;
  }
  if (rerender) render();
  if (changes.delay && Number(delay.value) !== (changes.delay.newValue ?? 300)) {
    delay.value = changes.delay.newValue ?? 300;
    showDelay();
  }
  if (changes.theme) applyTheme(changes.theme.newValue === "dark" ? "dark" : "light");
});
