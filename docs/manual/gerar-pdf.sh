#!/usr/bin/env bash
# Generates the manual PDF from manual.md.
#
# Chosen path: pandoc → HTML (with estilo.css) → headless Chrome → PDF.
# LaTeX would be more direct, but it chokes on the 1680px-wide captures and
# does not give the same page-break control over tables and figures.
#
# Usage: ./gerar-pdf.sh          (from docs/manual/)
set -euo pipefail

cd "$(dirname "$0")"

MD=manual.md
HTML=.manual.html
PDF=manual-aviao.pdf
DATA=$(LC_TIME=en_US.UTF-8 date "+%m/%d/%Y")

command -v pandoc >/dev/null || { echo "pandoc not found"; exit 1; }
CHROME=$(command -v google-chrome || command -v chromium || true)
[ -n "$CHROME" ] || { echo "google-chrome/chromium not found"; exit 1; }

# 1. Markdown → HTML. The Markdown `\newpage` does not exist in HTML: we turn it
#    into a <div class="quebra">, which the CSS turns into a page break.
pandoc "$MD" \
  --from=markdown+raw_tex \
  --to=html5 \
  --standalone \
  --toc --toc-depth=2 \
  --metadata title="Avião — User Manual" \
  --css=estilo.css \
  --output="$HTML"

python3 - "$HTML" "$DATA" <<'PY'
import re, sys
from pathlib import Path

arquivo, data = Path(sys.argv[1]), sys.argv[2]
html = arquivo.read_text()

# \newpage survives as loose text or inside <p>; either way it becomes a break.
html = re.sub(r"<p>\s*\\newpage\s*</p>", '<div class="quebra"></div>', html)
html = html.replace("\\newpage", '<div class="quebra"></div>')

# Cover: replaces pandoc's default header.
marca = Path("../../apps/web/app/assets/logos/aviao-mark.svg")
svg = marca.read_text() if marca.exists() else ""
capa = f"""<div class="capa">
  <div class="marca">{svg}</div>
  <h1>Avião</h1>
  <p class="subtitulo">User Manual</p>
  <p class="rodape-capa">Ticketing, support and technical visits system<br/>
  Quality Sistemas &middot; {data}</p>
</div>"""
html = re.sub(r'<header id="title-block-header">.*?</header>', capa, html, flags=re.S)
if "class=\"capa\"" not in html:  # pandoc did not generate a header: inject after <body>
    html = html.replace("<body>", "<body>\n" + capa, 1)

arquivo.write_text(html)
print("HTML prepared:", arquivo)
PY

# 2. HTML → PDF.
"$CHROME" --headless --disable-gpu --no-sandbox \
  --no-pdf-header-footer \
  --print-to-pdf="$PDF" \
  "file://$PWD/$HTML" 2>/dev/null

rm -f "$HTML"
echo "PDF generated: $(pwd)/$PDF ($(du -h "$PDF" | cut -f1))"
