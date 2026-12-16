// Headless Chrome test runner: executes test/harness.html + popup-preview smoke check.
// Usage: node test/run.js
const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const root = path.resolve(__dirname, "..");
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".json": "application/json",
};

function findChrome() {
  const candidates =
    process.platform === "win32"
      ? [
          path.join(process.env.ProgramFiles || "", "Google/Chrome/Application/chrome.exe"),
          path.join(process.env["ProgramFiles(x86)"] || "", "Google/Chrome/Application/chrome.exe"),
          path.join(process.env.LocalAppData || "", "Google/Chrome/Application/chrome.exe"),
          path.join(process.env.ProgramFiles || "", "BraveSoftware/Brave-Browser/Application/brave.exe"),
          path.join(process.env.ProgramFiles || "", "Microsoft/Edge/Application/msedge.exe"),
        ]
      : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error("No Chromium-based browser found.");
  return found;
}

function connectCdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const exceptions = [];
    ws.addEventListener("error", reject);
    ws.addEventListener("open", () => {
      const send = (method, params = {}) =>
        new Promise((res, rej) => {
          const cid = ++id;
          const onMsg = (ev) => {
            const msg = JSON.parse(ev.data);
            if (msg.id === cid) {
              ws.removeEventListener("message", onMsg);
              msg.error ? rej(msg.error) : res(msg.result);
            }
          };
          ws.addEventListener("message", onMsg);
          ws.send(JSON.stringify({ id: cid, method, params }));
        });
      ws.addEventListener("message", (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.method === "Runtime.exceptionThrown") exceptions.push(msg.params.exceptionDetails);
      });
      resolve({ ws, send, exceptions });
    });
  });
}

const srv = http.createServer((req, res) => {
  const rel = decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "");
  const file = path.resolve(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    return res.end();
  }
  res.writeHead(200, { "Content-Type": mime[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

srv.listen(0, "127.0.0.1", async () => {
  const port = srv.address().port;
  const userDataDir = path.join(os.tmpdir(), "twostrangers-test-" + Date.now());
  const chrome = spawn(
    findChrome(),
    [
      "--headless=new",
      "--disable-gpu",
      "--remote-debugging-port=0",
      "--user-data-dir=" + userDataDir,
      `http://127.0.0.1:${port}/test/harness.html`,
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const ready = new Promise((resolve, reject) => {
    chrome.stderr.on("data", (d) => {
      const m = d.toString().match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    setTimeout(() => reject(new Error("Chrome CDP timeout")), 15000);
  });

  try {
    const wsUrl = await ready;
    const listPort = new URL(wsUrl).port;
    let target;
    for (let i = 0; i < 40; i++) {
      const targets = await fetch(`http://127.0.0.1:${listPort}/json/list`).then((r) => r.json());
      target = targets.find((t) => t.url.includes("harness.html"));
      if (target) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    const cdp = await connectCdp(target.webSocketDebuggerUrl);
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Page.reload");
    await new Promise((r) => setTimeout(r, 400));
    await cdp.send("Runtime.evaluate", {
      expression: 'new Promise((r) => document.readyState === "complete" ? r() : window.addEventListener("load", r))',
      awaitPromise: true,
    });

    const main = await cdp.send("Runtime.evaluate", {
      expression: "runTests()",
      awaitPromise: true,
      returnByValue: true,
    });
    if (main.exceptionDetails) throw new Error(JSON.stringify(main.exceptionDetails));
    const mainResults = main.result.value || [];

    const extra = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const out = [];
        const nb = document.querySelector(".btn-next");
        let clicks = 0;
        const onClick = () => clicks++;
        nb.addEventListener("click", onClick);
        const msgs = document.querySelector(".messages");
        const peer = document.querySelector(".peer");

        chrome.storage.local.set({ country: "South Korea", code: "KR", enabled: true });
        await new Promise((r) => setTimeout(r, 50));
        msgs.replaceChildren();
        peer.firstChild.nodeValue = "Connected to a stranger in 🇰🇷 South Korea! Say hi!";
        peer.hidden = false;
        await new Promise((r) => setTimeout(r, 100));
        const chatsBeforeMe = store.chats || 0;
        const me = document.createElement("div");
        me.className = "msg msg--me";
        me.textContent = "Stranger left the chat.";
        msgs.appendChild(me);
        await new Promise((r) => setTimeout(r, 600));
        out.push((clicks === 0 && store.chats === chatsBeforeMe + 1 ? "PASS " : "FAIL ") + "own message (.msg--me) ignored & counts as chat " + JSON.stringify({ clicks, chats: store.chats }));

        const end = document.createElement("div");
        end.className = "msg msg--end";
        end.textContent = "Stranger left the chat.";
        msgs.appendChild(end);
        await new Promise((r) => setTimeout(r, 600));
        out.push((clicks === 1 ? "PASS " : "FAIL ") + "stranger leaves after my message: auto-skips once " + JSON.stringify({ clicks }));
        nb.removeEventListener("click", onClick);

        chrome.storage.local.set({ country: "Türkiye", code: "TR", enabled: true });
        await new Promise((r) => setTimeout(r, 50));
        const beforeSent = sent.length;
        msgs.replaceChildren();
        peer.firstChild.nodeValue = "Connected to a stranger in 🏳️ Turkey! Say hi!";
        peer.hidden = false;
        await new Promise((r) => setTimeout(r, 600));
        out.push((sent.length === beforeSent + 1 ? "PASS " : "FAIL ") + "alias match (Turkey -> Türkiye) " + JSON.stringify({ last: sent.at(-1) }));

        // Transiently disabled Skip button: retries until enabled instead of stalling forever
        chrome.storage.local.set({ country: "South Korea", code: "KR", enabled: true, delay: 100 });
        await new Promise((r) => setTimeout(r, 50));
        let disabledClicks = 0;
        const onDisabledClick = () => {
          disabledClicks++;
          if (disabledClicks >= 2) peer.hidden = true;
        };
        nb.addEventListener("click", onDisabledClick);
        nb.disabled = true;
        peer.hidden = true;
        await new Promise((r) => setTimeout(r, 50));
        peer.firstChild.nodeValue = "Connected to a stranger in 🇫🇷 France! Say hi!";
        peer.hidden = false;
        await new Promise((r) => setTimeout(r, 300));
        const clicksWhileDisabled = disabledClicks;
        nb.disabled = false;
        await new Promise((r) => setTimeout(r, 400));
        out.push((clicksWhileDisabled === 0 && disabledClicks >= 1 && peer.hidden ? "PASS " : "FAIL ") + "transiently disabled Skip button retries & skips " + JSON.stringify({ clicksWhileDisabled, disabledClicks, hidden: peer.hidden }));
        nb.removeEventListener("click", onDisabledClick);

        // Stuck mismatch (e.g. failed confirmation / coalesced same-country): watchdog recovers
        let watchdogClicks = 0;
        const onWatchdogClick = () => {
          watchdogClicks++;
          if (watchdogClicks >= 3) peer.hidden = true; // first 2 clicks fail to clear .peer, watchdog retries
        };
        nb.addEventListener("click", onWatchdogClick);
        peer.firstChild.nodeValue = "Connected to a stranger in 🇫🇷 France! Say hi!";
        peer.hidden = false;
        await new Promise((r) => setTimeout(r, 2300));
        out.push((watchdogClicks >= 3 && peer.hidden ? "PASS " : "FAIL ") + "watchdog recovers stalled mismatch " + JSON.stringify({ watchdogClicks, hidden: peer.hidden }));
        nb.removeEventListener("click", onWatchdogClick);

        // Per-country history accumulated in storage by content.js
        const krHist = store.history && store.history.KR;
        out.push((krHist && krHist.skips > 0 && krHist.chats > 0 ? "PASS " : "FAIL ") + "content.js records per-country history " + JSON.stringify({ krHist }));

        // --- v59 twostrangers.social tests ---
        // Simulate v59 DOM: #peerBanner rebuilt on every render with .peer__line + .peer__flag + .peer__dist,
        // #actionBtn with btn-next--guard / aria-disabled cooldown & btn-next--stop while waiting.
        peer.remove();
        nb.remove();
        const v59Peer = document.createElement("div");
        v59Peer.className = "peer bidi";
        v59Peer.id = "peerBanner";
        v59Peer.hidden = true;
        const v59Btn = document.createElement("button");
        v59Btn.type = "button";
        v59Btn.className = "btn-next";
        v59Btn.id = "actionBtn";
        v59Btn.innerHTML = '<span id="actionText">Skip</span><span class="btn-next__key">(Esc)</span>';
        document.body.append(v59Peer, v59Btn);

        let v59Guarded = false, v59Stop = false, v59Confirm = false, v59Moves = 0, v59StopClicks = 0;
        const renderV59Peer = (flagEmoji, lineText, distText) => {
          v59Peer.replaceChildren();
          const line = document.createElement("span");
          line.className = "peer__line";
          const bdi = document.createElement("bdi");
          bdi.className = "peer__flag";
          bdi.textContent = flagEmoji;
          line.append(lineText[0], bdi, lineText[1]);
          v59Peer.appendChild(line);
          if (distText) {
            const dist = document.createElement("span");
            dist.className = "peer__dist";
            dist.textContent = distText;
            v59Peer.appendChild(dist);
          }
          v59Peer.hidden = false;
        };
        const setGuard = (on) => {
          v59Guarded = on;
          v59Btn.classList.toggle("btn-next--guard", on);
          if (on) v59Btn.setAttribute("aria-disabled", "true");
          else v59Btn.removeAttribute("aria-disabled");
        };
        const setStop = (on) => {
          v59Stop = on;
          v59Btn.classList.toggle("btn-next--stop", on);
        };
        v59Btn.addEventListener("click", () => {
          if (v59Stop) { v59StopClicks++; return; }
          if (v59Guarded) return;
          if (!v59Peer.hidden && !v59Confirm) {
            v59Confirm = true;
            v59Btn.classList.add("btn-next--confirm");
            // Simulate renderChat() clearing and rebuilding #peerBanner on click 1!
            renderV59Peer("🇫🇷", ["Connected to a stranger in ", " France! Say hi!"], "About 8,900 km away");
            return;
          }
          v59Confirm = false;
          v59Btn.classList.remove("btn-next--confirm");
          v59Moves++;
          v59Peer.hidden = true;
          v59Peer.replaceChildren();
          msgs.replaceChildren();
          setStop(true);
        });

        // 1. Guarded skip waits for cooldown, then confirms despite #peerBanner rebuild on click 1, counting skips +1 only
        chrome.storage.local.set({ country: "South Korea", code: "KR", enabled: true, delay: 0 });
        await new Promise((r) => setTimeout(r, 50));
        const skipsBeforeV59 = store.skips || 0;
        setStop(false);
        setGuard(true);
        renderV59Peer("🇫🇷", ["Connected to a stranger in ", " France! Say hi!"], "About 8,900 km away");
        await new Promise((r) => setTimeout(r, 250));
        const movedDuringGuard = v59Moves;
        const skipsDuringGuard = (store.skips || 0) - skipsBeforeV59;
        setGuard(false);
        await new Promise((r) => setTimeout(r, 350));
        const skipsAfterV59 = (store.skips || 0) - skipsBeforeV59;
        out.push((movedDuringGuard === 0 && skipsDuringGuard === 0 && v59Moves === 1 && skipsAfterV59 === 1 && v59Peer.hidden && v59StopClicks === 0 ? "PASS " : "FAIL ") + "v59 skip waits out btn-next--guard (delay 0), survives peer rebuild, skips +1 only " + JSON.stringify({ movedDuringGuard, skipsDuringGuard, v59Moves, skipsAfterV59, hidden: v59Peer.hidden, v59StopClicks }));

        // 2. Non-English i18n match (French) via .peer__flag + rebuild does NOT re-notify + localized .msg--end auto-skips
        const sentBeforeFr = sent.length;
        setStop(false);
        setGuard(false);
        renderV59Peer("🇰🇷", ["Connecté à un inconnu en ", " Corée du Sud ! Dis bonjour !"], "À environ 9 000 km");
        await new Promise((r) => setTimeout(r, 150));
        // Simulate renderChat() rebuilding #peerBanner during the same matched chat (typing/online tick)
        renderV59Peer("🇰🇷", ["Connecté à un inconnu en ", " Corée du Sud ! Dis bonjour !"], "À environ 9 000 km");
        await new Promise((r) => setTimeout(r, 150));
        const sentDelta = sent.length - sentBeforeFr;
        out.push((sentDelta === 1 && v59Moves === 1 ? "PASS " : "FAIL ") + "v59 localized French match via .peer__flag (no duplicate alert on rebuild) " + JSON.stringify({ sentDelta, v59Moves }));

        v59Peer.hidden = true;
        v59Peer.replaceChildren();
        const frEnd = document.createElement("div");
        frEnd.className = "msg msg--end bidi";
        frEnd.textContent = "L'inconnu a quitté le chat.";
        msgs.appendChild(frEnd);
        await new Promise((r) => setTimeout(r, 250));
        out.push((v59Moves === 2 && v59StopClicks === 0 ? "PASS " : "FAIL ") + "v59 localized .msg--end auto-skips once " + JSON.stringify({ v59Moves, v59StopClicks }));

        // Restore a peer element for the context-invalidation test below
        let uncaught = 0;
        window.addEventListener("error", () => uncaught++);
        chrome.storage.local.get = () => { throw new Error("Extension context invalidated."); };
        setStop(false);
        setGuard(false);
        renderV59Peer("🇫🇷", ["Connected to a stranger in ", " France! Say hi!"], "");
        await new Promise((r) => setTimeout(r, 300));
        out.push((uncaught === 0 ? "PASS " : "FAIL ") + "Extension context invalidated caught & torn down " + JSON.stringify({ uncaught }));
        return out;
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    const extraResults = extra.result.value || [];

    // Smoke-test popup-preview.html
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${port}/test/popup-preview.html` });
    await new Promise((r) => setTimeout(r, 600));
    const popupCheck = await cdp.send("Runtime.evaluate", {
      expression: `(async () => {
        const out = [];
        const code = document.getElementById("code")?.textContent;
        const flag = document.getElementById("flag");
        const skips = document.getElementById("skips")?.textContent;
        const ghosted = document.getElementById("ghosted")?.textContent;
        const chats = document.getElementById("chats")?.textContent;
        const insightText = document.getElementById("insight-text")?.textContent;
        out.push((code === "KR" && skips === "018" && ghosted === "004" && chats === "002" ? "PASS " : "FAIL ") + "popup renders code + all 3 counters " + JSON.stringify({ code, skips, ghosted, chats }));
        out.push((flag && flag.src.includes("/kr.png") ? "PASS " : "FAIL ") + "popup renders flag image " + JSON.stringify({ src: flag?.src }));
        out.push((insightText && insightText.includes("1 in 4") ? "PASS " : "FAIL ") + "popup renders live difficulty insight " + JSON.stringify({ insightText }));

        // History view renders all stored countries with difficulty tags
        document.getElementById("history-toggle").click();
        const items = document.querySelectorAll("#history-list .history__item").length;
        const historyVisible = !document.getElementById("view-history").hidden;
        out.push((historyVisible && items === 3 ? "PASS " : "FAIL ") + "history tab lists all countries " + JSON.stringify({ historyVisible, items }));
        document.getElementById("history-toggle").click();

        // Theme switch toggles dark/light mode and persists in storage
        document.getElementById("theme-toggle").click();
        await new Promise((r) => setTimeout(r, 30));
        const darkActive = document.documentElement.dataset.theme === "dark" && store.theme === "dark";
        document.getElementById("theme-toggle").click();
        await new Promise((r) => setTimeout(r, 30));
        const lightActive = document.documentElement.dataset.theme === "light" && store.theme === "light";
        out.push((darkActive && lightActive ? "PASS " : "FAIL ") + "theme switch toggles dark/light and persists " + JSON.stringify({ darkActive, lightActive }));

        // Switching country resets current counters to 000 while keeping history
        const select = document.getElementById("country");
        select.value = "JP";
        select.dispatchEvent(new Event("change"));
        await new Promise((r) => setTimeout(r, 50));
        const afterSkips = document.getElementById("skips")?.textContent;
        const afterGhosted = document.getElementById("ghosted")?.textContent;
        const afterChats = document.getElementById("chats")?.textContent;
        const historyKept = Object.keys(store.history || {}).length === 3;
        out.push((afterSkips === "000" && afterGhosted === "000" && afterChats === "000" && historyKept ? "PASS " : "FAIL ") + "switching country auto-resets counters & preserves history " + JSON.stringify({ afterSkips, afterGhosted, afterChats, historyKept }));
        return out;
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    const popupResults = popupCheck.result.value || [];

    const all = [...mainResults, ...extraResults, ...popupResults];
    console.log(all.join("\n"));
    if (cdp.exceptions.length) console.error("Uncaught page exceptions:", cdp.exceptions);

    const failed = all.filter((x) => x.startsWith("FAIL"));
    cdp.ws.close();
    chrome.kill();
    srv.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    process.exit(failed.length || cdp.exceptions.length ? 1 : 0);
  } catch (e) {
    console.error(e);
    chrome.kill();
    srv.close();
    process.exit(1);
  }
});
