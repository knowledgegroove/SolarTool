# Sunproof, local copy

## Run it

1. Unzip this folder and open a terminal in it (the folder that holds `index.html`).
2. Start a local server with one of these:
   - Mac or Linux: `python3 -m http.server 8000`
   - Windows: `py -m http.server 8000`
   - With Node.js instead: `npx serve -l 8000`
3. Open http://localhost:8000 in your browser. The revenue plan is at http://localhost:8000/plan/

Press Ctrl+C in the terminal to stop. If port 8000 is busy, use another number in both places.

## Files

| File | What it holds |
|---|---|
| `index.html` | The page: layout, form, charts |
| `engine.js` | The model: PG&E rates, export prices, solar, battery, bills, money, quote check |
| `weather.js` | Typical-year hourly weather for San Francisco and Fresno |
| `test.js` | Checks on the model. Run with `node test.js` |
| `plan/index.html` | The revenue plan and its calculator |

Prices and rates are near the top of `engine.js` and in `DEFAULTS`. Save, then refresh the browser.

## Different from the Claude version

Two buttons need Claude and stay hidden here: filling in a pasted quote, and searching for newer prices. You can still type a quote's numbers in by hand. Adding those buttons to a site of your own takes an API key kept on a server, never in the page.

Fonts load from Google. Offline, the page falls back to a system font and everything else still works.
