# Echo scanner — sources (release 13.81)

The echo pages and script are built from these parts; the built files live in
`site/echo.html` and `apps-script/Echo.gs` (deployed with the rest of the app).

    sh echo/build/build_merged.sh 13.81   # -> dist/Echo13.81.gs   (copy to apps-script/Echo.gs)
    sh echo/build/build_app.sh 13.81      # -> dist/echo13.81.html (copy to site/echo.html)

Tests (node; jsdom and Playwright for the app tests):

    node echo/test/test_script.js 13.81   # the echo script in a simulated Apps Script
    node echo/test/test_merged.js .       # Code.gs + Echo.gs together, ?app=echo routing, own key/thinking/costs/accuracy/training
    node echo/test/test_docx.js           # the Word report
    node echo/test/test_app.js 13.81      # the echo pages in jsdom against the simulated script
    node echo/test/render_merged.js .     # screenshots of index.html + echo.html against Code.gs + Echo.gs

The echo part keeps its own: Gemini key (ECHO_GEMINI_KEY), thinking level (ECHO_THINKING),
cost log ("Echo costs"), accuracy log ("Echo accuracy"), training data ("Echo training" +
Drive "Echo Inbox/Echo training data"), model check, triggers and lock.
