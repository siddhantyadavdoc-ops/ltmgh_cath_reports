# ltmgh_cath_reports
## Echo scanner (13.80)
`site/echo.html` (the echo pages, linked from the menu) and `apps-script/Echo.gs` (the echo script,
in a closure of its own; Code.gs hands it every request with `?app=echo`). Sources and tests in `echo/`.
Once deployed: add the script property `ECHO_GEMINI_KEY` (a key from its own Google Cloud project),
then run `setupEchoScanner` once from the Apps Script editor.
