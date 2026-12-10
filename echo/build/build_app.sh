#!/bin/sh
# Builds dist/echoscanner<version>.html from the parts in src/app.
set -e
V="${1:-1.0}"
cd "$(dirname "$0")/.."
OUT="dist/echo$V.html"
mkdir -p dist
cat src/app/00_head.html src/app/10_engine.js src/app/20_schema.js src/app/30_docx.js src/app/40_state.js src/app/45_books.js src/app/50_views.js > "$OUT"
# the script block on its own, for a syntax check
python3 - "$OUT" <<'PY'
import re, sys
html = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r"<script>\n(.*)</script>\s*</body>", html, re.S)
assert m, "no script block"
open("/tmp/_echoapp_check.js", "w", encoding="utf-8").write(m.group(1))
assert html.count("<script>") == 1, "more than one <script>"
PY
node --check /tmp/_echoapp_check.js
echo "built $OUT ($(wc -c < "$OUT") bytes, $(wc -l < "$OUT") lines)"
