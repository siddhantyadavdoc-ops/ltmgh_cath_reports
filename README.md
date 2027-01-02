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
A saved ECG (14.16; picture or PDF) is named `NAME dd-mm-yyyy hh.mm IPD n OPD n CAG n PTCA n` from the matched case, or from what was typed on the machine when no case is matched; the picture has the same line printed on top (`saveName`, `pictureOf`; test `NODE_PATH=$(npm root -g) node ecg/test/test_save_name.js`).
Patient-identifiable data: Drive folders stay private to the department; hospital approval first.

## Old Word reports (14.37)
Reports typed in Word before the app, matched to the Cath lab's films by a program on a hospital PC (not in this repository: its film list holds patient names). Its zip (`links.csv`, `reports/`) is dropped on `site/old.html` (linked under the list of `films.html`). `site/oldreport.js` reads each Word file in the browser; `apps-script/Old.gs` (`?app=old`, edit key) keeps the file in the private Drive folder "Old cath reports" and one row per report on the tab "Old reports". Nothing else reads that tab, so the case lists, billing and accuracy are not touched and not slowed.
A film without a case of the registry shows a Report button when it has an old report. A report whose film the registry already links to a case of the same kind is left out. Unsure matches wait for a person. Films older than the films list are kept as `OLD_<no>[A]_<year>` and found by number, kind, year and name once they are listed. Test: `NODE_PATH=$(npm root -g) node old/test/test_old.js`.

## Cath lab films (14.17)
**14.28, links that follow corrections.** `Patient.gs` answers for a report as it is typed now, so a corrected number, name or date moves its film and ECG before and after saving, on the page or from a Word file. ECG verdicts are worked out again each time (`ECG.gs`, `live_`). Where nothing is sure, the report, the ECG page and the films page show the closest matches with what speaks for each, a search, and the scanned PDF. A person's choice is kept with the film ("Set by hand") or the ECG ("Candidates") in the case's own words, so it survives moved rows and later corrections; it can be undone. ECGs, films and reports open in a pop-up (`PATIENT.pop` in `site/patient.js`). Tests: `nav/test/test_patient_gs.js`, `nav/test/test_patient_page.js`.

`films/pc/FilmKeeper.ps1` runs on the Cath lab PC (Windows PowerShell 5.1, ffmpeg.exe beside it; `READ ME.txt` there). It copies each finished case from the PACS folder to the hard drive, checks the copy (SHA-256, `checksums.txt`), and lists the case through `apps-script/Films.gs` (`?app=films`).
14.18: small H.264 videos are in Drive only for the 30 newest cases (`KEEP`). Opening an older case asks the PC for it (`FILM_ASKED`, looked at every 20 seconds, also between files while copying); the runs are made and sent one by one, angiograms first, and the first to arrive plays at once. Videos of an older case are deleted 7 days after it was last opened (`KEEP_ASKED`, `trim_`). Only videos this script made are ever deleted. 14.19: the Films page can download ticked shoots or all of them, named by patient and shoot number; on iPhone and iPad through the share sheet. 14.20: the PC sends the first run of an opened case alone, then 3, then 6 runs a call (`filmVideos`), which Drive saves side by side. It only reads the films: nothing on the PC or the drive is deleted or overwritten.
The PC holds no edit key: it has its own token, allowed once on the Films page by its code. Videos go to the private Drive folder "Cath lab films"; their file names carry the cath number, never a name.
Films are matched afresh from the registry whenever it changes: cath number AND name must agree, or the same name and age within a day of the procedure; the rest wait under "To check". The case's "Films" column links to `site/films.html?film=<id>`, which names the film, not the row.
Tests (made-up films): `PWSH=/path/to/pwsh node films/test/test_films.js` (python3 with pydicom and numpy, ffmpeg) and `NODE_PATH=$(npm root -g) VP9=1 node films/test/test_page.js`.

## Which film is whose (14.26)
A film and a case are compared on the cath number, the AP number, the date, the kind (PTCA or CAG), age, sex and name together (`match_` in `apps-script/Films.gs`), because handwritten numbers are often misread and a name can change between the CAG and the PTCA (the ration card's name). Enough points and no other patient near: linked. A number alone, or a name alone, never links: a person decides on the Films page. A PTCA report opens the PTCA's film, never the CAG's; the CAG is in its row "This patient". A PTCA report not saved yet finds its film by the same rule. Test: `node films/test/test_match.js`.

## Cath lab PC: nightly backup and disk watch (14.23)
The film program (version 7; it copies new cases to the hard drive before it talks to the registry) backs up the film viewer's SQL Server database and `master` to the hard drive every night (`WITH COPY_ONLY, CHECKSUM`, then `RESTORE VERIFYONLY`), and the viewer's folder and settings when they changed, at most weekly. Each goes into a new folder of `LTMGH viewer backup`, open only to that Windows user, administrators and the database service; nothing is deleted there. Every hour it reads Windows' own log (disk event 7, Kernel-Power 41) and the disk's count of replaced blocks, without administrator rights.
`warn_` in Films.gs turns the report into sentences for the Films page; those that need someone now are a red number in the app's menu (`filmAlerts`). A film the viewer deleted from the PC is taken from the hard drive when it is opened.
Test: `films/test/test_guard.js` (its first lines say how to give it a SQL Server for the trial restore).

## Back button and one patient's links (14.21)
Back is on every screen, and the phone's or browser's own Back does the same. `BK` in `site/index.html` (and a copy in `site/echo.html`) puts each place into the browser's history when a page is drawn (`bkMark`, `bkWhere`); going back draws that place again. A photo or full-screen sheet closes first; a saved case with unsaved changes asks; an inbox case keeps its draft. A page in its own tab closes, the page it came from is beside it.

"This patient" is one row of links, the same on the report, billing, ECG and film screens (`site/patient.js`): reports, ECG, cath video, billing, utilization sheet, diagram. `apps-script/Patient.gs` (`?app=patient`, edit key needed) finds them: the number and the name must agree, and a film waiting "To check" or an ECG that fits several patients is not offered. It works for a report not saved yet. A random audit shows no report links. `index.html#case=TYPE|number|id` and `#bill=number` open a report or a bill.

14.24: the matching reads the whole registry, films and ECG lists, too slow to do for each opened case. Its result is kept ready in the script cache (`patientReady_`, `patientWarm_`), renewed when films are matched and at the Cath lab PC's sign of life; the app asks ahead for the inbox and the newest registry cases (`ptAhead`), so the row is there when a report opens. A changed ECG or film link drops what was kept.

14.25: one menu on every page: the left bar on a computer (1000 px and wider), the bottom bar on a phone. Order: Stents & billing, Inbox, ECG, ECG upload, Films, then the rest; a phone shows the first six and "More". `index.html` draws it itself (`navItems`); `site/nav.js` draws the same on `ecg.html`, `films.html` and `echo.html`, and holds the same dark mode, so the ECG and echo pages follow the app's setting (the film page is always dark). `nav/test/test_menu_pages.js` checks that the two agree: change both. `index.html#view=tech|batch|capture|registry|ot|costs|accuracy|settings` opens a page of the app.

In the registry sheet the patient's name links to that row's film (`nameLinks_` in Films.gs, written whenever films are matched; the cell's text does not change). The Films column still has the same link.

Tests (made-up patients): `node nav/test/test_patient_gs.js`; with `NODE_PATH=$(npm root -g)`: `node nav/test/test_back.js`, `node nav/test/test_patient_page.js` (`ONLY=phone`, `computer` or `keys` for a part).

## Corrected Word files (14.14)
Registry page, "Corrected Word files": residents add the Word reports they corrected (files or a whole folder). The same button is inside every opened report. Every file read back keeps its whole text in the case's row (`Word report text`); wording no field holds is also listed in `Word wording without a field`. `wc…` functions in `site/index.html`, `apps-script/Word.gs`.
A change goes into a field only when printing the report again with it gives the resident's own sentence; otherwise the file's text is kept in the row's "Word report text". No Gemini.
Before comparing, a sentence broken in two with Enter is joined again (`wcGlue`); of a sentence with several changes, the values that can be read for certain go into their fields and the rest stays as wording (`wcPart`, `wcFits`); a value is taken out only when its words are gone from the whole file; CAG findings typed into a PTCA report go under their artery. Numbers match however they were typed (`wcNoKey`).
Tests (made-up cases): `NODE_PATH=$(npm root -g) node word/test/test_word.js` (needs playwright) and `node word/test/test_word_gs.js`.

Numbers and dates are stored in the registry's own form however they were typed (`wcTidy`); a date far back or after the file was saved, and a file that gives two different numbers, keep the registry's value and are listed for a person. A file whose text the row already holds is never taken a second time, under whatever name it comes back, so later corrections in the app stay. A file prepared outside the app may carry `ok="1"` (checked; saves without a tick) or `hold="reason"` (always needs a tick) in its inside stamp.
`word/watcher/` is the program for the typing PCs (Windows PowerShell 5.1, nothing to install; `READ ME.txt` there). It sends reports saved again in Word to the sheet's "Word files" tab and the private Drive folder "Corrected Word files". Any app open with the edit key reads them (`wcAuto`), saves them by themselves.

**14.34, the Word file is the final report.** Residents print and sign the Word file, so a file surely matched to one case goes in without a tick, files downloaded before 14.14 too. A file waits only for an uncertain match, a file that cannot be read, or (without the inside stamp) a case the app has saved again since the file was last saved in Word. One value can stay behind while the rest goes in (`wcHeld`): a number another case has, a date or number that cannot be right, a value going back on an earlier Word file. It is logged (`h` in `_word.log`), written in the "Word changes" column and tab, and the case is listed under "to check against the sticker or the paper", as are changed stents and a percentage corrected in a sentence whose field could not be found (`wcPctLeft`). An older copy of a case already read takes nothing. Lines with only spacing, commas, order or the "(diagram: ...)" remark changed are logged as "no correction" and are not counted (`wcSame`). A corrected stenosis goes into its field although the diagram sheet says otherwise (`wcNoDia`).

**14.35.** Stents go in all together or not at all: when one stent line of the file cannot be read into its fields, all stents stay and the lines are listed to check (`wcStentLine`). A copy of a report that was opened before a Word correction cannot be saved over it: the script refuses it and says to open the case again (`wordKeep_`). An age the file gives two ways stays and is listed. The three seniors' names bold together are not taken as a signature.

**14.38.** From the signed Word reports (`eval/`): a CAG whose sheets carry no date gets the day they were uploaded, flagged to check (12 of 59 scanned CAGs had none read). The prompts look harder at the Plan's two sentences (Continued Medical Management, Aggressive control of risk factors), the F box of the margin checklist, the IPD/OPD digits and the whole list of ECG leads, the fields the scanner missed most in the signed reports. `eval/` scores the scanner against the signed reports and keeps a training set ready.

**14.36.** A valve ticked on the sheet is trusted over a line added in Word such as "No MR, No AR" (`wcValveProse`): the tick stays and the difference is listed to check. A severity corrected in the echo sentence itself still goes in.

**14.39, nothing printed that nobody read.** A main vessel whose angiogram sheet was never read prints a red blank instead of "Normal." (`markUnreadVessels`, kept as `cag._noSheet`; the review screen has an "is normal" button); a vessel left blank on a sheet that was read still prints "Normal." A diseased branch is no longer followed by "Normal.", and every lesion of a segment prints, not only the first (`segmentLesions`). The PTCA report's Brief History now carries the past history of the front page. Test: `word/test/test_fields.js`.

**Is it working (14.15).** `Check.cmd` on the PC says YES or what is wrong, and starts the watcher again. The Registry page lists each PC's last contact (the watcher calls at least hourly) and the count of files; a warning shows at the top of the scan, inbox and registry pages only when a folder is gone, a file was refused, files stay unread for over an hour, or a PC is silent while reports were saved on two later days (`wcPcState`). A PC that is merely off is not called a fault.

The printed report carries no marks. The resident makes their own name bold at the foot of the report once they have checked it, and the changes are recorded under that name (`wcSigned`); a bold name with nothing changed counts as checked. What waits for a person is in the last tab of the inbox, "To check: Word file changes". A report with no name in bold goes in as "No name in bold".

Changes in the app bear the name set in Settings. A device with the edit key and no real name can only view: the name box stands on every page (`nameLock`), an opened report is locked, and `sheetApi` refuses the writes in `NAME_WRITES`.

Every change keeps the typed value: `_word.log` in the case, a list and a history for each field in the opened report (`wcHistHtml`, `wcPaint`; the scan and the typist come from `_typ`, noted at each save), a *, colour and note on the registry cell (yellow Word, blue changed in the app) (`wordMarks_`, the value itself stays clean), and one line in the "Word changes" tab (`wordLedger_`). A stent that came in by itself says "check against the sticker" until a person confirms it. Tests: `word/test/` (`test_watcher.js` needs PowerShell 7, `PWSH=`).

## Angio review (14.29, temporary)
`site/review.html` with `apps-script/Review.gs` (`?app=review`): several doctors read the films of a set list of cases. Each reading has two steps: what the reader sees (saved once, cannot be changed), and only then the saved report and the AI's answer, next to which the final answer is saved. Cases read by two people who differ on a significant narrowing or the dominance are listed for one agreed answer. Nothing in the registry changes.

Access is by a key of its own. Someone with the edit key sets it on the page ("Set up the review") together with the private list file; the script keeps only a salted hash. The page is not in the menu: "Copy the link for readers" gives the address. The server sends the report and the AI's answer only after the reader's own answer is saved, no patient's name at any time, and only the films of the list. The key and the list never belong in this repository.

While the review is open its films stay loaded in Drive (`reviewPins_`, used by `kept_` in Films.gs). "Close the review" ends the key and lets them go; the answers stay in the sheet's tab "Angio review answers", one row per save, for testing or training again.

14.33: the registry answers the PC's check-in at once (`later`), and the program (version 8) then asks for the matching of films and ECGs (`filmTidy`) without waiting for it. An older program or script goes on as before.

14.31: some studies lie in two case folders on the PC, because one run was filed in the neighbour's folder. The folder with most runs names the film, a run from the other folder remembers that folder (`p` in "Runs (data)"), and the PC is asked for each folder's runs by themselves. Older rows are put right when both folders are listed again. Script only.

14.30: a segment can carry kinds of lesion (plaque, discrete, diffuse, calcific, thrombus, dissection, ostial, bifurcation, ectasia); diagonals and OMs are numbered, each with its own finding and size; LAD type I (short of the apex), II (reaches it), III (wraps around it); size of LCx, RCA, ramus, PDA and PLV. The `diag` and `om` columns hold the worst branch, `Findings` says it all in words and `Details` holds it as JSON. Readings begun before are carried over.

Test (made-up cases): `NODE_PATH=$(npm root -g) node review/test/test_review.js`
