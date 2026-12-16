(() => {
// Tear down any prior instance if re-injected into the same isolated world.
window.__tsSkipperTeardown?.();

// Auto-skip strangers until one from the chosen country connects.
// States: "searching" = a skip is pending or will be scheduled on the next mismatch;
// "matched" = no skip pending after a matching connection. Every new connection or
// departure message is evaluated in both states, so a manual skip resumes the search.

// Supported formats:
// - Current twostrangers.social app (v59+): persistent #peerBanner (.peer) rebuilt on every render
//   with .peer__line + .peer__flag + optional .peer__dist, .msg--end departures (localized),
//   #hintBtn reconnect button, and #actionBtn (.btn-next) with btn-next--guard / aria-disabled
//   skip cooldown (1500 ms) and btn-next--stop while waiting/busy.
// - Legacy /chat page: "🇯🇵 Stranger from Japan.", "The stranger left.", #nextBtn, #banner.
const CONNECT_RE = /^(?:Connected to a stranger in (.+)! Say hi!|Stranger from (.+)\.)$/i;
const LEAVE_RE = /^(?:Stranger left the chat|The stranger left)\.$/i;
const ERROR_RE = /^(?:Connection lost|The server is full right now)\.$/i;
const MESSAGE_RES = [CONNECT_RE, LEAVE_RE, ERROR_RE];
const EMOJI_RE = /[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D]/gu;
const FLAG_RE = /\p{Regional_Indicator}{2}/u;
const NEXT_SELECTOR = ".btn-next, #nextBtn";
const MANUAL_SELECTOR = ".btn-next, #nextBtn, #bannerBtn";
// Chat messages typed by either participant (excludes system/end/typing/card notes).
const CHAT_BUBBLE_SELECTOR =
  ".msg:not(.msg--end):not(.msg--sys):not(.msg--system):not(.msg--info):not(.msg--status):not(.msg--notice):not(.msg--meta):not(.msg--start):not(.msg--event):not(.msg--typing):not(.msg--card)";
// Messages typed by either participant or inside an editor: never read them as system notes.
const CHAT_MSG_SELECTOR = `${CHAT_BUBBLE_SELECTOR}, [contenteditable]`;
// Average wait before each skip, set in the popup; the actual wait is randomised ±50% (anti rate-limit).
const DEFAULT_DELAY_MS = 300;
// Wait before pressing "Try again" on an error, doubled after each retry that did not lead to a
// new chat (capped), so reconnects never hammer a full or rate-limiting server.
const RETRY_DELAY_MS = [1000, 2000];
const RETRY_MAX_MS = 16000;
const BUTTON_RETRY_MS = 120;
const WATCHDOG_MS = 1500;
const OBSERVER_OPTS = {
  childList: true,
  subtree: true,
  characterData: true,
  attributes: true,
  attributeFilter: ["hidden", "class", "style", "disabled", "aria-disabled"],
};
const STAT_KEYS = ["skips", "ghosted", "chats"];
// Common server country names that differ from Chrome's Intl.DisplayNames when no flag emoji is present.
const COUNTRY_ALIASES = {
  turkey: "turkiye",
  "czech republic": "czechia",
  "ivory coast": "cote d'ivoire",
  usa: "united states",
  "united states of america": "united states",
  uk: "united kingdom",
  "hong kong": "hong kong sar china",
  macao: "macao sar china",
  macau: "macao sar china",
  myanmar: "myanmar (burma)",
  burma: "myanmar (burma)",
  "korea, republic of": "south korea",
};

// Track whether chrome.runtime.id existed at load (true in Chrome, false in the test harness stub).
const hasRuntimeId = Boolean(typeof chrome !== "undefined" && chrome.runtime?.id);
let dead = false;
let enabled = false;
let country = "";
let code = "";
let room = 0; // bumped on every connection: a skip only applies to the room it was decided for
let roomMatched = false; // true while connected to a stranger from the target country
let roomLeaveHandled = false; // prevents double-counting when a departure emits both a note and a banner
let roomChatCounted = false; // true once a conversation has been recorded for the current matched room
let roomSkipCounted = false; // true once a mismatch skip has been counted for the current room
let countedChatNodes = new WeakSet(); // first chat bubble already counted (survives mid-chat ON/OFF re-scans)
let seen = new WeakMap(); // message element -> text already handled
let skipTimer = null;
let skipTrigger = null;
let skipRoom = 0;
let delay = DEFAULT_DELAY_MS;
let retryTimer = null;
let retries = 0; // retries since the last successful connection
let pendingStats = { skips: 0, ghosted: 0, chats: 0 };
let flushingStats = false;
let resetGen = 0; // incremented when a stat is reset to 0 so in-flight writes never restore stale counts
let observer = null;
let observing = false;
let watchdogTimer = null;

const normalize = (text) => text.replace(EMOJI_RE, "").replace(/\s+/g, " ").trim();
const cleanCountry = (name) => {
  const key = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .trim()
    .toLowerCase();
  return COUNTRY_ALIASES[key] || key;
};
const visible = (el) => Boolean(el && el.isConnected && el.checkVisibility());
const stillValid = () => !dead && enabled && skipRoom === room && visible(skipTrigger);
const isAlive = () => !dead && (!hasRuntimeId || Boolean(chrome.runtime?.id));
const isStopButton = (btn) => Boolean(btn && btn.classList.contains("btn-next--stop"));
const isButtonBlocked = (btn) =>
  Boolean(
    !btn ||
      btn.disabled ||
      btn.getAttribute("aria-disabled") === "true" ||
      btn.classList.contains("btn-next--guard"),
  );
const isCountryMatch = (raw, name, iso = flagCode(raw)) =>
  Boolean((code && iso && iso === code) || (country && name && cleanCountry(name) === cleanCountry(country)));

function syncObserver() {
  if (!observer || !document.body) return;
  const shouldObserve = !dead && enabled && Boolean(country || code);
  if (shouldObserve && !observing) {
    observer.observe(document.body, OBSERVER_OPTS);
    observing = true;
    watchdogTimer = setInterval(reconcile, WATCHDOG_MS);
  } else if (!shouldObserve && observing) {
    observer.disconnect();
    observing = false;
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
}

function teardown() {
  if (dead) return;
  dead = true;
  clearSkip();
  clearRetry();
  clearInterval(watchdogTimer);
  watchdogTimer = null;
  observer?.disconnect();
  observer = null;
  observing = false;
  document.removeEventListener("click", onManualClick, true);
  document.removeEventListener("keydown", onManualKeydown, true);
  if (window.__tsSkipperTeardown === teardown) delete window.__tsSkipperTeardown;
  try {
    chrome.storage?.onChanged?.removeListener?.(onStorageChanged);
  } catch {
    // Context already invalidated.
  }
}
window.__tsSkipperTeardown = teardown;

function safeChrome(fn) {
  if (!isAlive()) {
    teardown();
    return;
  }
  try {
    const res = fn();
    res?.catch?.(() => {
      if (!isAlive()) teardown();
    });
  } catch {
    teardown();
  }
}

// "🇰🇷" -> "KR": the server-provided name may differ from the popup list, the flag doesn't.
function flagCode(text) {
  const flag = (text || "").match(FLAG_RE)?.[0];
  return flag ? [...flag].map((c) => String.fromCharCode(c.codePointAt(0) - 0x1f1e6 + 65)).join("") : "";
}

function clearSkip() {
  clearTimeout(skipTimer);
  skipTimer = null;
  skipTrigger = null;
}

function clearRetry() {
  clearTimeout(retryTimer);
  retryTimer = null;
}

function incrementStat(key) {
  pendingStats[key] = (pendingStats[key] || 0) + 1;
  if (flushingStats) return;
  flushingStats = true;
  const flush = () => {
    const batch = {};
    const defaults = {};
    for (const k of Object.keys(pendingStats)) {
      if (pendingStats[k] > 0) {
        batch[k] = pendingStats[k];
        defaults[k] = 0;
        pendingStats[k] = 0;
      }
    }
    const keys = Object.keys(batch);
    if (!keys.length || !isAlive()) {
      flushingStats = false;
      if (!isAlive()) teardown();
      return;
    }
    const gen = resetGen;
    const statCode = code;
    safeChrome(() =>
      chrome.storage.local.get(statCode ? { ...defaults, history: {} } : defaults, (cur) => {
        if (!isAlive()) {
          flushingStats = false;
          teardown();
          return;
        }
        // If a Reset or country switch happened while get() was in flight, do not restore pre-reset counts.
        if (gen === resetGen) {
          const next = {};
          for (const k of keys) next[k] = (cur[k] || 0) + batch[k];
          if (statCode) {
            const history = { ...(cur.history || {}) };
            const prev = history[statCode] || { skips: 0, ghosted: 0, chats: 0 };
            const entry = {
              skips: prev.skips || 0,
              ghosted: prev.ghosted || 0,
              chats: prev.chats || 0,
              updatedAt: Date.now(),
            };
            for (const k of keys) entry[k] += batch[k];
            history[statCode] = entry;
            next.history = history;
          }
          safeChrome(() => chrome.storage.local.set(next));
        }
        if (Object.values(pendingStats).some((v) => v > 0)) flush();
        else flushingStats = false;
      }),
    );
  };
  flush();
}

function firstChatBubble() {
  for (const el of document.querySelectorAll(CHAT_BUBBLE_SELECTOR)) {
    if (visible(el) && el.textContent.trim()) return el;
  }
  return null;
}

function trackChatIfStarted() {
  if (!roomMatched) return false;
  if (roomChatCounted) return true;
  const bubble = firstChatBubble();
  if (!bubble) return false;
  roomChatCounted = true;
  if (!countedChatNodes.has(bubble)) {
    countedChatNodes.add(bubble);
    incrementStat("chats");
  }
  return true;
}

function scheduleSkip(trigger, countSkip = true) {
  if (!isAlive()) return teardown();
  // Already pending for this room (e.g. legacy note + banner for one departure).
  if (skipTimer && skipRoom === room && visible(skipTrigger)) return;
  clearSkip();
  skipTrigger = trigger;
  skipRoom = room;
  const attempt = () => {
    if (!isAlive()) return teardown();
    // The room changed in the meantime (manual skip, departure): don't skip blindly.
    if (!stillValid()) return clearSkip();
    const btn = document.querySelector(NEXT_SELECTOR);
    // In v59+, #actionBtn becomes "Stop" (btn-next--stop) while searching/busy: never click it or it exits /chat.
    if (isStopButton(btn)) return clearSkip();
    // Button temporarily absent, disabled, or held by the 1.5s skip cooldown guard (btn-next--guard / aria-disabled): wait & retry.
    if (isButtonBlocked(btn)) {
      skipTimer = setTimeout(attempt, BUTTON_RETRY_MS);
      return;
    }
    const triggerEl = skipTrigger;
    btn.click();
    const recordIfSkipped = () => {
      if (countSkip && !roomSkipCounted && !visible(triggerEl)) {
        roomSkipCounted = true;
        incrementStat("skips");
      }
    };
    // Skipping a live chat asks for a confirmation ("Skip?"). Once the site has re-rendered,
    // confirm right away if we are still in the same room and the button is not Stop/guarded.
    if (!countSkip) return clearSkip();
    queueMicrotask(() => {
      if (!visible(triggerEl)) {
        recordIfSkipped();
        clearSkip();
        return;
      }
      const confirmBtn = document.querySelector(NEXT_SELECTOR);
      if (stillValid() && confirmBtn && !isStopButton(confirmBtn) && !isButtonBlocked(confirmBtn)) {
        confirmBtn.click();
      }
      recordIfSkipped();
      clearSkip();
    });
  };
  skipTimer = setTimeout(attempt, delay * (0.5 + Math.random()));
}

function findRetryButton(errorMessage) {
  // Modern v59+: explicit #hintBtn (never click .hint__btn--leave "Find someone new").
  const container = errorMessage.closest?.("#hint, .hint") || errorMessage.parentElement;
  if (container) {
    const hintBtn = container.querySelector("#hintBtn");
    if (hintBtn) return hintBtn;
  }
  let el = errorMessage.parentElement;
  for (let depth = 0; el && el !== document.body && depth < 3; depth++, el = el.parentElement) {
    const buttons = [...el.querySelectorAll("button")].filter((b) => !b.classList.contains("hint__btn--leave"));
    if (!buttons.length) continue;
    return buttons.find((b) => /try again/i.test(b.textContent)) || buttons[0];
  }
  return null;
}

function canRetryError(errorMessage, btn) {
  if (!enabled || !btn || btn.disabled || !visible(btn) || !visible(errorMessage)) return false;
  // On modern v59+, #hintBtn is only unhidden when manual reconnect is actually required (never during busy/too_fast countdowns).
  if (btn.id === "hintBtn") return true;
  return ERROR_RE.test(normalize(errorMessage.textContent));
}

// Press the chat's own "Try again" button, again and again while the error stays on screen.
// The verification page that may follow is left to the site and the user: the extension never touches it.
function scheduleRetry(errorMessage) {
  if (!isAlive()) return teardown();
  clearRetry();
  const wait = RETRY_DELAY_MS[0] + Math.random() * (RETRY_DELAY_MS[1] - RETRY_DELAY_MS[0]);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (!isAlive()) return teardown();
    const btn = findRetryButton(errorMessage);
    if (!canRetryError(errorMessage, btn)) return;
    retries++;
    btn.click();
    if (canRetryError(errorMessage, findRetryButton(errorMessage))) {
      scheduleRetry(errorMessage);
    }
  }, Math.min(RETRY_MAX_MS, wait * 2 ** retries));
}

function beep() {
  try {
    const ctx = new AudioContext();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.15;
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.setValueAtTime(880, ctx.currentTime + 0.15);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
    osc.onended = () => ctx.close().catch(() => {});
    setTimeout(() => {
      if (ctx.state === "suspended") ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Audio blocked until the page gets a user gesture; the notification still fires.
  }
}

function handleConnect(el, raw, name, iso) {
  room++;
  roomLeaveHandled = false;
  roomChatCounted = false;
  roomSkipCounted = false;
  retries = 0;
  clearRetry();
  const matched = isCountryMatch(raw, name, iso);
  roomMatched = matched;
  if (matched) {
    clearSkip();
    trackChatIfStarted();
    beep();
    safeChrome(() => chrome.runtime.sendMessage({ type: "match", country: name || country || iso }));
  } else {
    scheduleSkip(el, true);
  }
}

function handleLeave(el) {
  if (roomMatched && !roomLeaveHandled) {
    roomLeaveHandled = true;
    if (!trackChatIfStarted()) incrementStat("ghosted");
  }
  scheduleSkip(el, false);
}

function handle(el, raw, text) {
  const m = text.match(CONNECT_RE);
  if (m) {
    handleConnect(el, raw, (m[1] || m[2]).trim(), flagCode(raw));
  } else if (LEAVE_RE.test(text)) {
    handleLeave(el);
  } else if (ERROR_RE.test(text)) {
    scheduleRetry(el);
  }
}

// Read the persistent #peerBanner (.peer) element in v59+ (rebuilt on every renderChat(), localized,
// with .peer__line + .peer__flag + optional .peer__dist) as well as older .peer banners.
function readPeerBanner(peerEl) {
  const lineEl = peerEl.querySelector(".peer__line") || peerEl;
  const raw = lineEl.textContent || "";
  const text = normalize(raw);
  if (!text) return null;
  const flagEl = lineEl.querySelector(".peer__flag");
  const iso = flagCode(flagEl ? flagEl.textContent : raw);
  const m = text.match(CONNECT_RE);
  const name = m ? (m[1] || m[2]).trim() : "";
  if (!m && !flagEl && !peerEl.querySelector(".peer__line")) return null;
  return { raw, text, iso, name };
}

function checkPeerBanner(peerEl) {
  if (!peerEl) return;
  if (!visible(peerEl)) {
    seen.delete(peerEl);
    return;
  }
  const info = readPeerBanner(peerEl);
  if (!info) {
    seen.delete(peerEl);
    return;
  }
  // Key `seen` on the persistent .peer container using .peer__line text so renderChat()
  // rebuilding .peer__line on typing/online updates never re-triggers a new room.
  const key = `${info.iso}|${info.text}`;
  if (seen.get(peerEl) !== key) {
    seen.set(peerEl, key);
    handleConnect(peerEl, info.raw, info.name, info.iso);
  }
}

function checkHintBtn(hintBtn) {
  if (!hintBtn) return;
  const hint = hintBtn.closest("#hint, .hint") || hintBtn.parentElement;
  const hintTextEl = hint?.querySelector("#hintText, .hint__text") || hint;
  if (!visible(hintBtn) || !visible(hintTextEl)) {
    seen.delete(hintBtn);
    return;
  }
  const key = normalize(hintTextEl.textContent || "retry");
  if (seen.get(hintBtn) !== key) {
    seen.set(hintBtn, key);
    scheduleRetry(hintTextEl);
  }
}

// Self-healing sweep: recovers if a skip confirmation failed, a button was guarded/disabled,
// a single Escape cancelled a skip, or two same-country rooms coalesced without hiding .peer.
function reconcile() {
  if (!isAlive()) return teardown();
  if (!enabled || (!country && !code) || !document.body || skipTimer || retryTimer) return;

  // 1. Check structured .peer banner (v59+ and SPA)
  const peerEl = document.querySelector("#peerBanner, .peer");
  if (peerEl) {
    if (!visible(peerEl)) {
      seen.delete(peerEl);
    } else {
      const info = readPeerBanner(peerEl);
      if (info) {
        const key = `${info.iso}|${info.text}`;
        if (seen.get(peerEl) !== key) {
          seen.set(peerEl, key);
          handleConnect(peerEl, info.raw, info.name, info.iso);
          return;
        }
        if (!isCountryMatch(info.raw, info.name, info.iso)) {
          roomMatched = false;
          scheduleSkip(peerEl, true);
          return;
        }
        roomMatched = true;
        trackChatIfStarted();
      }
    }
  }

  // 2. Check structured .msg--end departure (any language)
  for (const endEl of document.querySelectorAll(".msg--end")) {
    if (!visible(endEl)) continue;
    const text = normalize(endEl.textContent || "");
    if (seen.get(endEl) !== text) {
      seen.set(endEl, text);
      handleLeave(endEl);
    } else {
      scheduleSkip(endEl, false);
    }
    return;
  }

  // 3. Check structured #hintBtn reconnect error (any language)
  const hintBtn = document.getElementById("hintBtn");
  if (hintBtn && visible(hintBtn)) {
    const hintTextEl = hintBtn.closest("#hint, .hint")?.querySelector("#hintText, .hint__text") || hintBtn.parentElement;
    if (hintTextEl && visible(hintTextEl)) {
      scheduleRetry(hintTextEl);
      return;
    }
  }

  // 4. Fallback text walk for legacy /chat page & harness
  const checked = new Set();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    let el = walker.currentNode.parentElement;
    if (!el || el.closest(CHAT_MSG_SELECTOR) || el.closest("#peerBanner, .peer")) continue;
    for (let depth = 0; el && el !== document.body && depth < 4; depth++, el = el.parentElement) {
      if (checked.has(el)) break;
      const raw = el.textContent;
      const text = normalize(raw);
      if (!MESSAGE_RES.some((re) => re.test(text))) continue;
      checked.add(el);
      if (!el.checkVisibility()) {
        seen.delete(el);
        break;
      }
      if (seen.get(el) !== text) {
        seen.set(el, text);
        handle(el, raw, text);
        return;
      }
      const m = text.match(CONNECT_RE);
      if (m) {
        if (!isCountryMatch(raw, (m[1] || m[2]).trim())) {
          roomMatched = false;
          scheduleSkip(el, true);
          return;
        }
        roomMatched = true;
        trackChatIfStarted();
      } else if (LEAVE_RE.test(text)) {
        scheduleSkip(el, false);
        return;
      } else if (ERROR_RE.test(text)) {
        scheduleRetry(el);
        return;
      }
      break;
    }
  }
}

// Walk up from a text node: the message may be split across child elements.
// Anchored regexes guarantee a container with several messages never matches.
function checkTextNode(node) {
  let el = node.parentElement;
  if (!el) return;
  const peerEl = el.closest("#peerBanner, .peer");
  if (peerEl) {
    checkPeerBanner(peerEl);
    return;
  }
  const endEl = el.closest(".msg--end");
  if (endEl) {
    if (!visible(endEl)) seen.delete(endEl);
    else {
      const text = normalize(endEl.textContent || "");
      if (text && seen.get(endEl) !== text) {
        seen.set(endEl, text);
        handleLeave(endEl);
      }
    }
    return;
  }
  if (el.closest(CHAT_MSG_SELECTOR)) {
    if (roomMatched && el.closest(CHAT_BUBBLE_SELECTOR)) trackChatIfStarted();
    return;
  }
  for (let depth = 0; el && el !== document.body && depth < 4; depth++, el = el.parentElement) {
    const raw = el.textContent;
    const text = normalize(raw);
    if (!MESSAGE_RES.some((re) => re.test(text))) {
      seen.delete(el); // e.g. the hint went back to "Looking for someone…": the same error may return
      continue;
    }
    // The banner is hidden between rooms and may come back with the same text.
    if (!el.checkVisibility()) seen.delete(el);
    else if (seen.get(el) !== text) {
      seen.set(el, text);
      handle(el, raw, text);
    }
    return;
  }
}

function scan(root) {
  if (!root || !isAlive()) return;
  if (root.nodeType === Node.TEXT_NODE) return checkTextNode(root);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  if (root.matches?.("#peerBanner, .peer")) {
    checkPeerBanner(root);
    return;
  }
  const ancestorPeer = root.closest?.("#peerBanner, .peer");
  if (ancestorPeer) {
    checkPeerBanner(ancestorPeer);
    return;
  }
  if (root.id === "hintBtn") {
    checkHintBtn(root);
    return;
  }
  const peerEl = root.querySelector?.("#peerBanner, .peer");
  if (peerEl) checkPeerBanner(peerEl);
  const hintBtn = root.querySelector?.("#hintBtn");
  if (hintBtn) checkHintBtn(hintBtn);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) checkTextNode(walker.currentNode);
}

function onManualClick(e) {
  if (e.isTrusted && e.target.closest?.(MANUAL_SELECTOR)) clearSkip();
}

function onManualKeydown(e) {
  if (!e.isTrusted || e.repeat) return;
  if ((e.key === "Escape" && !e.ctrlKey && !e.metaKey) || (e.altKey && e.key.toLowerCase() === "n")) clearSkip();
}

if (document.body) {
  observer = new MutationObserver((records) => {
    if (!isAlive()) return teardown();
    if (!enabled || (!country && !code)) return;
    for (const r of records) {
      if (r.type === "childList") {
        // When clear(els.peer) empties #peerBanner, scan(r.target) clears `seen` on #peerBanner.
        if (r.target?.matches?.("#peerBanner, .peer")) checkPeerBanner(r.target);
        r.addedNodes.forEach(scan);
      } else {
        scan(r.target);
      }
    }
  });

  // A trusted (real user) skip cancels any pending auto-skip; the site performs the skip itself.
  document.addEventListener("click", onManualClick, true);
  document.addEventListener("keydown", onManualKeydown, true);
}

function applySettings(s) {
  if (!isAlive()) return teardown();
  enabled = !!s.enabled;
  country = s.country || "";
  code = s.code || "";
  roomMatched = false;
  roomLeaveHandled = false;
  roomChatCounted = false;
  roomSkipCounted = false;
  clearSkip();
  clearRetry();
  retries = 0;
  seen = new WeakMap();
  syncObserver();
  // Evaluate what is already on screen, e.g. when turned ON in the middle of a chat.
  if (enabled && (country || code) && document.body) scan(document.body);
}

const KEYS = ["enabled", "country", "code"];
function onStorageChanged(changes, area) {
  if (!isAlive()) return teardown();
  if (area !== "local") return;
  if (STAT_KEYS.some((k) => changes[k]?.newValue === 0 && (changes[k].oldValue || 0) > 0)) {
    resetGen++;
    for (const k of STAT_KEYS) pendingStats[k] = 0;
  }
  // A new delay applies to the next skip without re-evaluating the current chat.
  if (changes.delay) delay = changes.delay.newValue ?? DEFAULT_DELAY_MS;
  if (KEYS.some((k) => k in changes)) safeChrome(() => chrome.storage.local.get(KEYS, applySettings));
}

safeChrome(() =>
  chrome.storage.local.get({ enabled: false, country: "", code: "", delay: DEFAULT_DELAY_MS }, (s) => {
    delay = s.delay ?? DEFAULT_DELAY_MS;
    applySettings(s);
  }),
);
safeChrome(() => chrome.storage.onChanged.addListener(onStorageChanged));
})();
