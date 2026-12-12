const $ = (id) => document.getElementById(id);
const select = $("country");
const flag = $("flag");
const toggle = $("enabled");
const skips = $("skips");
const ghosted = $("ghosted");
const chats = $("chats");
const reset = $("reset");
const delay = $("delay");

for (const [code, name] of Object.entries(COUNTRIES)) select.add(new Option(name, code));

flag.addEventListener("error", () => { flag.hidden = true; });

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

function showCount(el, n, animate) {
  el.textContent = String(n).padStart(3, "0");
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

function save() {
  render();
  chrome.storage.local.set({ code: select.value, country: COUNTRIES[select.value], enabled: toggle.checked });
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

chrome.storage.local.get({ code: "", country: "France", enabled: false, skips: 0, ghosted: 0, chats: 0, delay: 300 }, (s) => {
  const validCode = s.code && s.code in COUNTRIES ? s.code : "";
  select.value = validCode || resolveCode("", s.country);
  toggle.checked = !!s.enabled;
  delay.value = s.delay ?? 300;
  showDelay();
  render();
  showCount(skips, s.skips ?? 0, false);
  showCount(ghosted, s.ghosted ?? 0, false);
  showCount(chats, s.chats ?? 0, false);
  requestAnimationFrame(() => document.body.classList.add("ready"));
  if (!validCode) save(); // settings saved before codes existed or invalid stored code
});

select.addEventListener("change", save);
toggle.addEventListener("change", save);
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

const STAT_ELS = { skips, ghosted, chats };
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  for (const [k, el] of Object.entries(STAT_ELS)) {
    if (changes[k]) showCount(el, changes[k].newValue ?? 0, true);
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
});
