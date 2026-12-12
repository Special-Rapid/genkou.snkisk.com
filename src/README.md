# UI state and AI writing prompts

On the home page, `RootPrintPrompt` displays a compact copy button and copies `rootPromptCopy` from `lib/copy.ts` directly to the clipboard. The home page and copied text do not include a topic example or instructions for composing the text. On success, a tooltip below the button shows the copied text for 6.5 seconds; Escape also closes it. On failure, the same text appears in a selectable field with an error. The guide retains its example with a specified topic. The specification is recorded in [Issue #11](https://github.com/Special-Rapid/kantan.snkisk.com/issues/11).

The UI supports Japanese and English. Except on explicit language URLs, when no preference has been saved, it resolves the OS language by exact match, then base-language match, then Japanese fallback. While “System” (「システム」) is selected, it follows OS language changes. Selecting a language in the UI saves it as `kantan:language-preference` and records a manual choice in `kantan:language-manual`. A `system` value automatically saved by an older version is not treated as a manual choice; the language URL's initial language takes priority. Migration also reads the legacy `kantan:language` value. Only left-to-right languages are supported; RTL is out of scope.

The search entry pages are `/ja/` and `/en/`, each with matching initial HTML body, title, description, canonical URL, and OG metadata. `/` remains the compatibility entry point for text-filled print links and returns Japanese HTML with a `/ja/` canonical URL regardless of Accept-Language. It is also the x-default entry. The WebSite URL stays at the site root. Opening a language URL directly prioritizes that URL's language without overwriting a saved manual choice. At the root, a saved manual choice is restored; without one, the JavaScript UI uses the OS language and synchronizes to the corresponding language URL. Server HTML remains consistently Japanese; JavaScript renders English on the `/en/` URL. Language changes synchronize the body, metadata, and URL with history.replaceState without reloading. They preserve the query, print fragment, input, and selection. Initial selection from a URL is not saved. Links to the guide and back home use the displayed language's URL. See [Issue #1](https://github.com/Special-Rapid/genkou.snkisk.com/issues/1) for the background.

Themes support System / Light / Dark and are saved in `kantan:theme`. System follows OS appearance changes. The resolved choice updates `data-theme`, CSS `color-scheme`, and the browser's `theme-color`. No public API is used to obtain the browser's dynamic accent color, so colors are managed through semantic CSS variables. Language and theme changes preserve input and the current view without reloading.

## Orientation of selected Latin letters and numbers (Issue #16)

Select Latin letters or decimal digits in the text and choose Standard / Upright / Sideways (「標準／正立／横倒し」) to set the orientation of one character per manuscript cell. Japanese characters, whitespace, punctuation, and newlines are excluded. The controls are unavailable with no selection, no eligible characters, or an active IME composition. Horizontal writing retains the data but suspends its visual effect.

`text-orientation.ts` manages non-overlapping runs using UTF-16 half-open ranges. Before passing text to the textarea, CRLF/CR are normalized to LF and runs are rebased. Indexed layout preserves original text offsets through paragraph formatting and pagination. New characters use Standard, and insertion inside a run splits the existing run. Issue #15 changed automatic paragraph indentation to apply only to paragraphs without leading spaces, preserving manually typed or pasted half-width spaces, full-width spaces, tabs at the start or within lines, and blank lines. With indentation OFF, layout follows the input without adding empty indentation cells. Neither mode changes the source text or UTF-16 offsets.

Text and runs share one history and are restored with Ctrl/Cmd+Z, Ctrl+Y / Cmd+Shift+Z, and beforeinput historyUndo/Redo. History is limited to 100 operations. One IME commit is one operation; each normal input, deletion, or formatting change is also one operation. Versioned `genkou:document` storage migrates from the old `kantan:source-text` value and continues saving a text-only compatibility copy.

Print links continue to read v1. Links containing orientation overrides use v2 plus JSON runs. See public/llms.txt for the specification. The “Copy text and settings link” (「本文と設定のリンクをコピー」) action includes the text, so recipients can read it. The URL stores the text only in the fragment. No success notification is shown if length or format validation fails, or if clipboard copying fails.

Character orientation is rendered with horizontal writing-mode on a span inside each glyph and a 90-degree transform, keeping preview, print, and html2canvas PDF output aligned. It does not rely solely on CSS text-orientation.

Word and line deletions identify the actual deleted range from the beforeinput type and the cursor position after input. Even when identical characters repeat, orientation overrides stay with the surviving characters. If saving text and formatting together fails, for example because storage is full, the old combined save is invalidated and the latest text alone is saved when possible. The UI then warns that orientation changes were not saved. If even the text cannot be saved, it keeps advising the user to make a copy before closing. When the combined save succeeds, it can restore the document even if saving the text-only compatibility copy fails.

## Service mark on manuscript pages (Issue #22)

Preview, print, and PDF use the same `ManuscriptPage`. The lower-left mark is consistently `genkou.snkisk.com` from `paperServiceMark`. It appears when margins are at least 10%; with smaller margins it remains hidden to avoid overlapping the grid. The visibility toggle, text, PDF filename, and service name in the header and SEO metadata remain unchanged.

## Type checking brand asset contract tests (Issue #35)

`lib/brand-assets.test.ts` is included in the existing `tsconfig.app.json` `src` scope and is checked in strict mode by `npm run typecheck`. Using keys from the JSON asset registry and the Worker's `Env`, `npx vitest run src/lib/brand-assets.test.ts` checks CDN references, favicon responses, and contracts for both the product and guide hosts. If the favicon has not been generated, run `npm run prepare:favicon` first.

The generators, fetch preparation, and favicon test in `scripts/` are also covered by Node strict type checking. See [`scripts/README.md`](../scripts/README.md) for runtime requirements and verification steps.

## Print options and vertical punctuation

The editor and print links share a set of allowed choices. The document loader checks the version, text and ordered orientation ranges before restoring a saved draft. An unsupported theme uses the system theme.

The preview and print stylesheet use native vertical text. The paper prefers installed Japanese fonts, including Noto and IPA fallbacks, before generic font substitution. It does not fetch or bundle fonts. If no Japanese Mincho face is available, IPAGothic is a last resort for legible vertical text.

During PDF export, html2canvas draws text horizontally. [The clone callback](lib/pdf-glyphs.ts) centers each unformatted character in its own horizontal span in the vertical page copy. It positions Japanese commas and full stops, and rotates brackets, long vowel marks and ellipses. The offsets are relative to the glyph size and compensate for the canvas baseline. Existing orientation spans, the live DOM and horizontal pages are unchanged. Vertical cells containing a default emoji presentation character use an upright horizontal span on all three surfaces so the font baseline does not push the emoji under the bottom rule. This does not add orientation ranges to saved text. See the [PDF test](../qa/README.md) for the measurement limits and visual checks.
