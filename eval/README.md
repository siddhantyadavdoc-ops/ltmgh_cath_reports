# Scan accuracy test set (13.98)

A fixed set of 30 scanned cases (20 CAG, 10 PTCA, listed in `testset.json`) whose every field a
doctor has checked against the paper. It is the yardstick for any change to the prompts, the
model, the thinking level or the app's own checks: a change is kept only if the score improves.
These cases are never used as examples inside a prompt.

## 1. Make the answer keys (once, about 5–10 minutes a case)

In the app (13.98 or later), open each case in `testset.json` from **Inbox scans**, go to the
review screen, check **every** field against the paper sheets (not only the flagged ones), correct
what is wrong, write your name in the box beside **I checked every field against the paper
sheets**, tick it and save the report as usual. The save rewrites that case's `labels.json` with
`"verified": "<name> (<date>)"`; the Scan accuracy tab shows the name in its **Verified** column.

## 2. Get the cases onto a computer

Download the 30 folders from **Cath Scan Training Data** (lilsiddhu's Drive) into one folder, e.g.
`C:\eval\cases\b_20261120-1935_Abdul-shaikh\labels.json + file1_….pdf`. Download the registry's
**Batch prompts** tab as CSV (File → Download → CSV) to `C:\eval\prompts.csv`.

## 3. Score what the scanner read at the time (free: no Gemini call)

```
npm install jsdom        (once)
node eval/score.js C:\eval\cases
```

The readings stored in each `labels.json` go through the app's own code (`site/index.html`:
normalising, merge, the app's checks), exactly as when the case is opened, and the result is
compared with the doctor's answer key field by field, per section. `--errors` lists every wrong
field; `--out results.csv` saves the table.

## 4. Try a change (costs Gemini tokens)

```
set GEMINI_API_KEY=...            (the key stays on this computer)
pip install pypdf requests        (once)
python eval/reread.py C:\eval\cases --prompts C:\eval\prompts.csv --tag ecg-v2 --override C:\eval\new-prompts --only p1
python eval/reread.py ... --yes    (the same, sending for real)
node eval/score.js C:\eval\cases --readings ecg-v2
```

`reread.py` first prints how many pages it would send and the tokens they used the first time
(add `--price-in` / `--price-out` in US$ per million tokens for a money estimate) and sends nothing
without `--yes`. `--only p1` re-reads just that sheet (the others keep their stored readings), so
trying a change to one prompt costs one page per case. `--override` is a folder of `p1.txt`,
`a1.txt`, `d.txt`, `q1.txt`, `qu.txt` … that replace those prompts; `--model` and `--thinking`
try another model or thinking level.

## Review-screen changes that feed this (13.98)

- A value read as “?” cannot be marked **Looks right**: type what the sheet says, or clear it.
- **I checked every field against the paper sheets** (with the doctor's name) marks a saved case
  as an answer key. Cases saved with only the flags settled are not used as answer keys.
- About 1 case in 10 (picked from the case's id, the same on every phone) shows **Picked for a full
  check**, asking for that full check; the Scan accuracy tab's **Audit pick** column says which.
