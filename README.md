# ltmgh_cath_reports
## Echo scanner (13.80)
`site/echo.html` (the echo pages, linked from the menu) and `apps-script/Echo.gs` (the echo script,
in a closure of its own; Code.gs hands it every request with `?app=echo`). Sources and tests in `echo/`.
Once deployed: add the script property `ECHO_GEMINI_KEY` (a key from its own Google Cloud project),
then run `setupEchoScanner` once from the Apps Script editor.

## ECG import (13.82, on branch `ecg-upload-13.82`, not deployed)
`site/ecg.html` (open it by its address, next to index.html) and `apps-script/ECG.gs` (`?app=ecg`; Code.gs's doGet/doPost hand those requests to it).
The ICU PC's receiver (ecg_win) decodes the EDAN ECG PDFs into `C:\ECG\outbox`; on that PC open ecg.html in Edge, choose the outbox folder and press Upload.
Each new ECG goes to Drive ("ECG scans/<day>/pdf", "ECG data/<day>") and one row of the "ECG" tab, with its ST levels, and is matched to a registry case
(name words + time window; waiting ECGs are retried and expire after 21 days). Tests: `ecg/test/` (`test_ecg_gs.js`, `test_page.js SRC`, `test_st.js DIR REF.csv`).
Patient-identifiable data: Drive folders stay private to the department; hospital approval first.

## Corrected Word files (14.14)
Registry page, "Corrected Word files": residents add the Word reports they corrected (files or a whole folder). The same button is inside every opened report. Every file read back keeps its whole text in the case's row (`Word report text`); wording no field holds is also listed in `Word wording without a field`. `wc…` functions in `site/index.html`, `apps-script/Word.gs`.
A change goes into a field only when printing the report again with it gives the resident's own sentence; otherwise the file's text is kept in the row's "Word report text". No Gemini.
Tests (made-up cases): `NODE_PATH=$(npm root -g) node word/test/test_word.js` (needs playwright) and `node word/test/test_word_gs.js`.

`word/watcher/` is the program for the typing PCs (Windows PowerShell 5.1, nothing to install; `READ ME.txt` there). It sends reports saved again in Word to the sheet's "Word files" tab and the private Drive folder "Corrected Word files". Any app open with the edit key reads them (`wcAuto`), saves them and holds for a person only a number another case has, a value going back, an older file, files from before 14.14 and an uncertain match.

Every change keeps the typed value: `_word.log` in the case, a * and a list in the opened and downloaded report (`wcDocXml`, `wcHistHtml`), a *, colour and note on the registry cell (`wordMarks_`, the value itself stays clean), and one line in the "Word changes" tab (`wordLedger_`). A stent that came in by itself says "check against the sticker" until a person confirms it. Tests: `word/test/` (`test_watcher.js` needs PowerShell 7, `PWSH=`).
