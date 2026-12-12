# TwoStrangers Country Skipper

Browser extension (Manifest V3) for [TwoStrangers](https://twostrangers.pages.dev/chat) that automatically skips strangers until someone from your chosen country connects.

**Web installation guide**: https://inerthel-agi.github.io/twostrangers-switch-country/

> [!WARNING]
> **Chromium browsers only**: this extension works exclusively on **Chromium-based browsers** (**Google Chrome**, **Brave**, **Microsoft Edge**, **Opera**, **Vivaldi**, **Arc**, etc.). It is **not compatible** with Firefox or Safari.

> [!NOTE]
> **Keep in mind**: matching with someone from your selected country does not guarantee they will stay to chat — the other person may **skip at any moment**, including right after connecting. If they leave before any message is sent, the extension logs it under **Match · no chat** and automatically resumes searching.

## Features

- **Country filter**: pick any ISO country with its code and flag in the popup (matched by flag emoji and country name).
- **Configurable auto-skip**: ON/OFF switch and adjustable average delay between skips (`0.0 s` to `3.0 s`, randomized ±50% to avoid rate limits).
- **Match alerts**: audio chime + clickable desktop notification to jump straight back to the tab.
- **Live stats & difficulty insight**:
  - **Strangers skipped**: total strangers skipped for not matching your country.
  - **Match · no chat**: people from your chosen country who left before any message was sent.
  - **Chats started**: people from your chosen country where at least one message was exchanged.
  - **Live difficulty readout**: highlights whether a country is easy to find, rare, or has a high ghost rate.
  - **Per-country history & auto-reset**: switching countries automatically resets the current counters while keeping cumulative stats per country in the **History** tab.
- **Auto-recovery**: clicks *Next* when a chat ends, retries *Try again* with exponential backoff on server errors, and recovers automatically if a skip stalls.

## Installation (Developer Mode)

1. **Download the project**:
   - Download the [ZIP archive](https://github.com/inerthel-agi/twostrangers-switch-country/archive/refs/heads/main.zip) and extract it (or run `git clone https://github.com/inerthel-agi/twostrangers-switch-country.git`).
2. **Open your browser's Extensions page**:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
5. Pin **Country Skipper** to your toolbar, pick a **Destination**, turn **Auto-skip** ON, and open [twostrangers.pages.dev/chat](https://twostrangers.pages.dev/chat).

## Project structure

```text
├── manifest.json
├── README.md
├── docs/
│   └── index.html          # GitHub Pages installation guide
├── icons/
│   └── icon{16,32,48,128}.png
├── src/
│   ├── background.js       # Service worker (notifications & tab re-injection)
│   ├── content.js          # DOM observer, auto-skip & watchdog
│   └── popup/
│       ├── popup.html
│       ├── popup.css
│       ├── popup.js
│       └── countries.js
└── test/
    ├── harness.html
    ├── popup-preview.html
    └── run.js
```

## Tests

```bash
node test/run.js
```
