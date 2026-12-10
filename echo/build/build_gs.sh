#!/bin/sh
# Joins the script's parts into the one file that is pasted into the Sheet's Apps Script editor.
cd "$(dirname "$0")/.."
VER=${1:-1.0}
cat src/gs/00_header.gs src/gs/10_registry.gs src/gs/20_scanner.gs src/gs/30_pdf.gs src/gs/40_gemini.gs src/gs/50_models.gs > dist/EchoCode$VER.gs
cp dist/EchoCode$VER.gs /tmp/_echocode_check.js && node --check /tmp/_echocode_check.js && echo "script syntax ok: $(wc -l < dist/EchoCode$VER.gs) lines"
