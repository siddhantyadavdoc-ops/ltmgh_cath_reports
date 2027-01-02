# Scanner accuracy against the signed reports

The residents' corrected Word reports are printed and signed, so they are the final reports.
These scripts use them as the answer key and score what the scanner read, field by field, with
the app's own code (the same merging, checks and comparison as the Scan accuracy tab).

**Patient data never goes in this folder or anywhere in the repo** (the repo is public). Keep
the registry export, the Word files, the keys and the training export in a private place.

## Score the scanner

```
# 1. registry: download the registry Sheet as .xlsx, then
python3 eval/export_registry.py registry.xlsx /private/reg.json
# 2. answer keys from the Word files (a folder of .docx, any depth)
node eval/wordkeys.js /private/reg.json /private/word-files /private/keys
# 3. score (needs jsdom: npm i jsdom, or JSDOM_PATH=/path/to/node_modules/jsdom)
node eval/score.js /private/keys --registry /private/reg.json --csv /private/errors.csv
```

How the key is made (`wordkeys.js`): the case as the typists saved it, plus every change the
resident made in Word, except
- ticks (valves, RWMA, diagnosis, risk factors, past history, checklist, lesion kinds,
  dominance, TIMI): the ticked report is kept, because lines like "No MR, No AR" are sometimes
  copy-pasted (Siddhant, 2 Jan 2027);
- a TLC written as 12,000 over another reading (a default left in the template).

`score.js` also splits the errors into misreadings, device names written another way (Seguro NC
or Seguro, Yukon or Yukon Choice) and fields the resident rewrote or filled in Word from
elsewhere (the CAG finding on a PTCA, a second LVEF). TLC and platelets count as the same in
thousands or in full (11.9 = 11900).

To score a new prompt, read the same sheets again into `KEYS/readings-TAG/` with a re-read
script and run `score.js --readings TAG`. That sends every sheet to Gemini again, so it costs
money: ask first.

## Keep ready for training a local model

```
python3 eval/training_export.py "Cath Scan Training Data" /private/train --keys /private/keys
```

`Cath Scan Training Data` is the Drive folder in the CAG Inbox (one folder per saved scanned
case, with labels.json and the page PDFs), downloaded or synced. The export writes one picture
per sheet and `train.jsonl` / `test.jsonl`: for every sheet, the JSON the scanner should have
returned (its own reading with each field put right from the signed report, or from the typists'
save where no Word file came back). The split is by case and stays the same between exports.

What training would need (January 2027):
- About 1,000 signed cases for an open vision model (for example Qwen2.5-VL 7B with LoRA) to
  come near Gemini on these sheets. At ~100 cases a month that is most of a year.
- A desktop PC with an NVIDIA card of 16 GB (RTX 5060 Ti 16 GB or RTX 4060 Ti 16 GB) and
  32 GB of memory. The office PCs are all-in-ones with no slot for a card.
- Several office PCs together do not help: each has about 8 GB of memory, and a model of this
  kind needs more than that on every PC taking part, so joining them adds network delay
  without making any single PC able to hold the model.
