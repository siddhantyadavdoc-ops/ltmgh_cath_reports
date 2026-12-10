#!/bin/sh
# Builds the echo part of the combined CAG · PTCA · Echo app:
#   dist/Echo<ver>.gs    – the echo script, closed in one closure (ECHO), for apps-script/Echo.gs
#   dist/echo<ver>.html  – the echo pages of the app, for site/echo.html
set -e
cd "$(dirname "$0")/.."
VER=${1:-13.75}
mkdir -p dist
{
  echo "/* Echo.gs — release $VER. The echo scanner, closed in one closure so none of its names meet Code.gs's. */"
  echo "var ECHO = (function () {"
  cat src/gs/00_header.gs src/gs/10_registry.gs src/gs/20_scanner.gs src/gs/30_pdf.gs src/gs/40_gemini.gs src/gs/50_models.gs src/gs/60_logs.gs src/gs/65_queue.gs
  cat <<'X'
  return { handle: handle, echoTick: echoTick, checkGeminiModels: checkGeminiModels,
           setupEchoScanner: setupEchoScanner, removeEchoScanner: removeEchoScanner,
           runEchoHousekeepingNow: runEchoHousekeepingNow,
           _peek: function (n) { return eval(n); } };   // the tests' window onto the inside
})();
/* ---- the only global names of the echo part ---- */
/* Code.gs's doGet/doPost: a request for the echo part carries ?app=echo */
function echoRoute_(e) { return !!(e && e.parameter && e.parameter.app === "echo"); }
function echoHandle_(e) { return ECHO.handle(e); }
function echoTick(o) { return ECHO.echoTick(o && o.triggerUid ? undefined : o); }
function echoCheckGeminiModels() { return ECHO.checkGeminiModels(); }
function setupEchoScanner() { return ECHO.setupEchoScanner(); }
function removeEchoScanner() { return ECHO.removeEchoScanner(); }
function runEchoHousekeepingNow() { return ECHO.runEchoHousekeepingNow(); }
X
} > dist/Echo$VER.gs
cp dist/Echo$VER.gs /tmp/_echo_merged.js && node --check /tmp/_echo_merged.js && echo "Echo.gs ok: $(wc -l < dist/Echo$VER.gs) lines"
