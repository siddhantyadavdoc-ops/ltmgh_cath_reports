# App auditor

An independent check of the scanner app that scores it out of 10 on speed, efficiency, ease of use,
clarity, accuracy, interface simplicity, aesthetics and cost per scan, lists every bug and issue it
finds, and scores improvement options and every combination of them.

```
cd audit && npm install          # axe-core, acorn (Playwright + Chrome must be on the machine)
node run.js --label NAME         # audit site/ + apps-script/ -> out/NAME.md and out/NAME.json
node rounds.js out/A.json out/B.json   # score the options in options.js -> out/options-data.json
node tools/build-artifact.js     # -> out/options.html, the pick-and-combine page
```

What it checks

- **Code** (`lib/static.js`): syntax of every page and sheet script; functions defined twice (the later copy
  silently wins); buttons whose handler does not exist; names used but never defined; every
  `sheetApi("action")` the app sends must be answered by the sheet script; page weight; very long functions.
- **In Chrome** (`lib/browser.js`): opens `site/index.html` on a phone and a PC screen against a fake sheet
  (`fixtures/sheet.json`, made on your own machine by `tools/make-fixtures.js` from the Batch scans and Costs
  tabs with every name and number replaced; it is not committed because this repository is public. Without
  it the pages open empty and the page-level numbers mean less), visits every page, times
  the redraw, runs the axe accessibility checks (contrast, names), counts small tap targets, tiny text,
  text sizes and colours, presses every visible button and records any script error, and times a cold
  open over slow 4G with a 4x slower CPU. Nothing reaches Google or the real sheet.
- **Real use** (`lib/registry.js` -> `data/registry-snapshot.json`, aggregates only): Gemini cost per scanned
  case and where it goes, upload-to-scanned time, the unchecked backlog, warnings, and field accuracy from
  the Scan accuracy tab. Refresh it by exporting the Costs, Scan accuracy and Batch scans tabs as JSON.

The scoring rules are in `lib/score.js`, one table: each factor is a weighted mean of measured numbers,
each mapped from a "bad" value (0) to a "good" value (10).
