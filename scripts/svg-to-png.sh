#!/bin/sh
# Convert the SVG figures in docs/evidence/figures to PNG at twice their size, for pasting into Word.
# Uses sips, which is part of macOS. On other systems use any SVG converter (for example Inkscape or rsvg-convert).
set -e
cd "$(dirname "$0")/../docs/evidence/figures"
tmp=$(mktemp -d)
for svg in *.svg; do
  w=$(sed -n 's/.* width="\([0-9]*\)" height="\([0-9]*\)".*/\1/p' "$svg" | head -1)
  h=$(sed -n 's/.* width="\([0-9]*\)" height="\([0-9]*\)".*/\2/p' "$svg" | head -1)
  sed "1,/<svg/ s/ width=\"$w\" height=\"$h\"/ width=\"$((w * 2))\" height=\"$((h * 2))\"/" "$svg" > "$tmp/$svg"
  sips -s format png "$tmp/$svg" --out "${svg%.svg}.png" >/dev/null
  echo "${svg%.svg}.png  $((w * 2)) x $((h * 2))"
done
rm -rf "$tmp"
