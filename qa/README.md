# Check the manuscript and the PDF

Use Node 22.23.4, Chromium installed by Playwright, Poppler (`pdfinfo` and `pdftoppm`), Japanese fonts, and color emoji. The Linux workflow installs Noto CJK and Noto Color Emoji.

```sh
npm ci --ignore-scripts
npx --no-install playwright install chromium
npm run build
npm run qa:pdf
```

The normal build prepares the favicon using verified inputs. The test loads that build in a fresh context and intercepts requests. It uses a synthetic manuscript, restores it after reload and checks selected Latin and numeric orientations. It deliberately fails one canvas encode, requires the error and an empty download list, and checks that the retry label fits at 1440 and 320 pixels, and uses the visible retry button to obtain the PDF. An unexpected failure, timeout, empty or corrupt file, or missing page fails the test.

| Paper | Writing direction | Sheet orientation |
| --- | --- | --- |
| A4 | Vertical | Landscape |
| A4 | Horizontal | Portrait |
| JIS B5 | Vertical | Portrait |
| JIS B5 | Horizontal | Landscape |

The preview, application download and print stylesheet are separate outputs. The download uses the **PDF** action. Chromium also prints with CSS page sizes. Poppler checks both pages of each file against 210 × 297 mm or 182 × 257 mm with the selected orientation. Allow 0.01 mm for the application and 0.5 mm for print rounding.

The 20 × 20 preview must have the expected source offsets in reading order. The last cell of the first sheet contains 終 and the first cell of the second contains 始. The standard margin is 10% per side. Both PDF paths are rasterized independently and checked against the preview for populated and empty cells, margins, color emoji, the lower-left mark and grid lines. Sampling permits up to 1% missed line probes and four pixels of line rounding at a PDF width of 1220 pixels. The download is sampled at 1220 px. Print is sampled at 2440 px to preserve hairlines, with twice the probe radius and four times the minimum dark pixel count. Every populated cell, including each repeated character, must keep its ink center within 20% of the preview position on each axis. The center uses ink density to include antialiased strokes that a black-and-white mask drops. A separate dark-pixel mask checks for missing and clipped glyphs. The long vowel marks and ellipsis in コーヒー… must follow the writing direction. A separate full-cell check measures both emoji against the cell perimeter. The round marker must have nearly equal width and height (within one pixel) and tapered first and last rows.

For A and 7, the check compares the ink spans in the outer quarters of the glyph. In vertical writing the wide foot of A and the top bar of 7 both face left. In horizontal writing they face down and up respectively. The check runs on the preview, downloaded PDF and browser print.

Inspect the images in `output/pdf/` side by side. Check punctuation, quote direction, the right-facing A, the left-facing 7, clipping and the page boundary. Horizontal writing suspends orientation. The numerical checks cannot prove glyph identity or physical printer alignment. The workflow retains the synthetic PDFs, images and measurement JSON for six days.
