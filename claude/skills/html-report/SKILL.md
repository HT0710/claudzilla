---
name: html-report
description: >-
  Use when the user asks for a report, write-up, brief, study guide, status update, decision memo,
  evaluation readout, incident review, proposal or executive summary "as HTML", "as slides", "as a
  deck", "as a presentation" or "to share", or when a long session ends with a result the user will
  read rather than skim: builds one self-contained HTML doc or 16:9 deck in the Claude palette or a
  given brand, every claim sourced, checked by a QA script. Not for live dashboards or apps.
argument-hint: "[doc|deck|both] [ivory|<brand>] <topic, audience, source paths>"
allowed-tools:
  - Bash(bash ${CLAUDE_SKILL_DIR}/scripts/new-report.sh *)
  - Bash(node ${CLAUDE_SKILL_DIR}/scripts/qa.mjs *)
---

# HTML report

This skill makes one readable HTML file per output. The record of the facts stays
in its source: the files, the Markdown, the measurements. The HTML is a view of them.

| File | Use |
|---|---|
| `scripts/new-report.sh <doc\|deck> <theme> <out.html>` | Creates the scaffold: a theme's tokens, the shared components and the doc or deck shell. It will not overwrite a file. |
| `assets/doc.html` · `assets/deck.html` | The shells. The scaffold holds one sample of every component, with `{{placeholders}}`. |
| `assets/base.css` | The components. They are styled only through theme tokens. |
| `assets/themes.css` | The theme sections: `ivory`. Add a brand here. |
| `scripts/qa.mjs <report.html> [shots-dir]` | Runs `scripts/qa.js`, the browser-side checks, in every layout the file must pass. Needs Playwright: the project's own, else the copy in `~/.cache/claudzilla/taster/`. |
## 1. Fix the brief before writing

| Field | Default when the user gives none |
|---|---|
| Audience, and what they do next | The user, read as a manager with no technical context, unless a technical reader is named. They read it and act on the last section. Main flow as a story: what it is, the problem, what goes in and what comes out, one example, what it never does, what is still open. No codes, IDs, hashes, paths or jargon in it; they go behind a `details` toggle or in an appendix. Check before delivery: could a manager with no context explain it back in 30 seconds? |
| Mode | `doc`. Use `deck` for slides, a presentation or a meeting. Use `both` for "a report and slides". |
| Theme | `ivory`. Use a custom theme when brand colors are given. |
| Sources | The files, URLs and session results the user pointed at. Nothing beyond them unless you fetch and cite it. |
| Output | The path the user names. Otherwise `reports/<YYYY-MM-DD>-<slug>.html` in the working project, plus `-deck.html` for a deck. |
| Language | The user's language. |

Ask one question only when the audience or purpose can't be inferred and would
change the shape of the report. Otherwise state the defaults you used in the
delivery message.

## 2. Pick the shape

| Report | Lead with | Must contain | End with |
|---|---|---|---|
| Status / progress | outcome against plan | stats, what shipped, blocked items and risks with owners | next steps and asks |
| Decision memo / trade-off | the recommendation | options table with gain and cost in units plus reversal cost; criteria named before scoring | the decision needed, from whom, by when |
| Research / evidence brief | the answer and its confidence | findings with sources; conflicting sources side by side with dates; "not found" kept apart from "not checked" | gaps and how to close them |
| Explainer / study guide | what it is and why it matters | key concepts, reference tables, code, gotchas, self-check | takeaways and a quiz |
| Evaluation / experiment | verdict against the bar | hypothesis, dataset, metric, sample size; results with spread across at least 3 runs; segments as well as the aggregate | ship, iterate or stop |
| Incident / postmortem | impact in user terms | UTC timeline; cause traced to the earliest deviation; what helped | actions with owners |
| Design / architecture proposal | the decision | context, rejected alternatives, trade-off, owner, evidence, a figure | open questions |
| Executive brief | three-line bottom line | value in cost, time or risk units | the ask |

Colors and type always come from `themes.css`.

## 3. Map content to components

| Content | Component | Rule |
|---|---|---|
| The answer | `.masthead .lede` (doc), title slide (deck) | It is the first thing read and carries the number that matters. |
| 2–4 headline numbers | `.stats > .stat` | Only when the numbers are the point. |
| Narrative | `<p>` in a `section` | At most 68 characters wide. |
| Options, trade-offs, comparisons | `.tbl` or a `.grid` of `.card` | Mark the recommendation with a `.pill`. |
| Reference table over 8 rows | `.tbl` + `input.filter` (doc) | Split it across slides in a deck. |
| Parallel variants (language, before/after) | `.tabs` (doc) | Never the only copy of a key fact. |
| Warning, gotcha, anti-pattern | `.callout.warn` | |
| Note or context | `.callout` | |
| Decision rule | `.rule` (If / Then) | |
| A real sequence | `ol.steps` | Number items only when the order matters. |
| Code, command, config | `figure.code` with a language caption | The doc adds a Copy button. |
| Detail most readers skip | `details.more` | |
| Status | `.pill.good` / `.warn` / `.bad` plus a word | Never color alone. |
| Flow, architecture, chart | `figure.figure` with inline SVG, `style="fill: var(--series-n)"` | Label every mark. SVG text is at least 16px. Text on a shape uses a text token (`--ink` or `--on-brand`). A stroke-only shape needs `fill="none"`. For real charts, load the `dataviz` skill if installed. |
| Recall drill | `.flashcards > details.flash` | |
| Application check | `fieldset.quiz`, one `data-correct`, a `.why` | CSS only, so it works without script. |
| Sources | `footer.sources` with a tag per entry | Always included. |
| Decision and next steps | a `.panel` as the last section | Always included. |

Add interaction only for the reader's job:

- A study guide gets a quiz and flashcards.
- Reference material gets a filter.
- Alternatives get tabs.
- Long asides get `details`.
- Status, incident and executive reports get none.

Everything the reader must see is visible when the page loads. Printing opens
every `details` and tab.

## 4. Build

1. Create the scaffold:
   ```bash
   bash ${CLAUDE_SKILL_DIR}/scripts/new-report.sh doc ivory reports/2026-09-24-cache-eval.html
   ```
2. Fill it. Replace every `{{…}}` and delete the component samples you don't use.
   Keep the shell CSS; unused rules cost nothing.
3. Write the real `<title>`: a two-to-four-word name, not a caption.
4. Deck rules:
   - One message per slide, under an action title (the takeaway as a sentence, at most two lines).
   - At most 6 bullets, a table of at most 6 rows, and a 12pt body.
   - Put the footer strap in `<body data-strap="Deck · Project" data-site="…">`. Take both values from
     the user or the brand guide, never a guess.
   - Logos are `<img class="logo" src="data:…" alt="…">` inside `.band` or on the
     title slide. Use the white logo on brand grounds and the color logo on light
     ones, tight-cropped. The user supplies the logo; never redraw a real one.
5. For `both`, write the doc first; it is the full account. Put the deck beside it
   as `<slug>-deck.html` and derive it from the doc: the bottom line, the key evidence and the ask. Every number in the deck
   appears in the doc with its source.

## 5. Design rules (every theme)

1. **Fills come only from theme tokens.** Separate surfaces with an outline and a
   shadow, or with a solid `--brand` fill under `--on-brand` text. Never use a
   pale tint or a brand color under 80% opacity.
2. **One accent, used sparingly:** a rule, one bar, the peak of a chart. The
   dominant color carries the weight.
3. **Accent, good and warn are marks** (dots, bars, rules, icons), not grounds for
   text. In `ivory`, ivory text on the clay accent measures 2.96:1, which fails. Text stays `--ink`, `--ink-strong` or `--on-brand`.
4. **Type floor:**
   - Content is at least 16px, which is 12pt on the deck canvas.
   - Chrome (footer strap, sources, captions, labels) is at least 13.3px (10pt).
   - When text overflows, cut it, split it or enlarge the container. Never go under the floor.
5. **Keep to the scale in the shells.** No free sizes per slide.
6. **Never:**
   - an accent line under a title
   - a stripe down one edge of a card or callout
   - centered body text
   - emoji as section markers
   - the same card treatment on every block
   - a cream or beige ground outside the theme
7. **Structure encodes truth.** Numbers mark a real order. A status is a dot plus
   a word.
8. **Self-contained.** Inline all CSS, JS and SVG, and embed images as `data:`
   URIs. No CDN, no web fonts.
9. **Motion** is the doc's 140ms hover lift. The reduced-motion guard is already
   in `base.css`. Add nothing louder.
10. **Doc themes with dark tokens follow the reader's color scheme.** Decks stay
    light (`data-theme="light"`).

## 6. Writing rules

1. **Answer first.** The title names the finding, not the topic. The lede gives the
   outcome with its number.
2. **Every claim is traceable.** Mark it `[n]`, and give each source in the list a
   provenance tag: `[repo]`, `[fetched]`,
   `[measured]`, `[stated]`, `[inferred]` or `[unverified]`. Model knowledge you
   could not check is `[unverified]` or cut.
3. **Keep conflicts visible.** Show both sources with dates. Don't silently pick
   the newest.
4. **Keep fact, inference and opinion apart.**
   - State confidence where it matters, and name what was not verified.
   - An empty result is a result.
   - A failed check is reported, not smoothed over.
5. **Give trade-offs in units.** Write "we gain X, we pay Y", add the reversal
   cost, and name a recommendation, never a bare verdict.
6. **Adapting for an audience** changes vocabulary, depth and order. It never
   drops facts or caveats.
7. **Match the form to the content.** Figures go in tables, narrative in prose,
   specs in lists. Errors, logs and stack traces stay close to verbatim in a code
   block.
8. **Protect sensitive data.**
   - Strip secrets, credentials and personal data.
   - Name clients by category unless the user says otherwise.
   - A report leaving the team (external, regulated or high-stakes) goes to the
     user for review first.
9. **End on a decision or next action with an owner,** not on observations.
10. **Write plainly with real content.** No filler, no lorem ipsum, no invented
    numbers.

## 7. QA gate

Run the checks, then look at the screenshots once:

```bash
node ${CLAUDE_SKILL_DIR}/scripts/qa.mjs reports/2026-09-24-cache-eval.html reports/shots
```

`qa.mjs` picks the layouts from the file itself. A doc is checked at 1280 and 390
wide, plus dark mode when its theme has dark tokens. A deck is checked on its
1280×720 canvas; it stays light and scales as one unit. `qa.mjs` prints one JSON
line per layout, saves a full-page screenshot of each, and exits 0 only when every
layout is `ok`. It exits 2 when it cannot run, and says why:

- `NEEDS_TOOL playwright`: ask the user, then install a pinned Playwright with `npm`
  into `~/.cache/claudzilla/taster/`, the copy `taster` uses, and re-run.
- `NEEDS_TOOL browser`: ask the user, then run `npx playwright install chromium` where
  Playwright was found, and re-run.

`qa.js` returns `ok` only when every check passes:

| Check | Catches |
|---|---|
| `palette` | Fills and SVG fills that are not tokens, and translucent fills |
| `font-size` | Text under its floor |
| `contrast` | Text under 4.5:1, or 3:1 for large text, including SVG text on shapes |
| `overflow` | Content clipped by its box, including a slide body |
| `page-scroll` | Horizontal page scroll |
| `placeholder` | Leftover `{{…}}`, TODO or TBD |
| `external` | Loads from outside the file |
| `alt` | Images without alt text |

`warnings` names what it could not measure faithfully. For example, a theme font is
missing, so fit was measured with a fallback font; install the font to fix that.
Fix every finding and re-run until `ok` is true.

Then confirm by hand:

- The lede states the outcome.
- The last section asks for a decision or action.
- Every figure has a source, and doc and deck agree.
- Nothing sensitive is left.
- Each interactive part works once: switch a tab, answer the quiz, filter a table.

## 8. Deliver

- Give the path and one line on what the report says. State any check that
  failed or was skipped.
- **PDF export:** use Chromium's own printer. It honors the deck's 13.333 × 7.5 in `@page`:
  ```bash
  chrome=$(command -v chromium google-chrome | head -1); chrome=${chrome:-$(ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome | tail -1)}
  "$chrome" --headless --no-pdf-header-footer --print-to-pdf=deck.pdf "file://$PWD/deck.html"
  ```
- **Sharing:** the file stays local by default. For a link, publish with an
  Artifact tool, if your setup has one.
- **Branded pages:** never publish a page carrying a real organization's
  branding (a custom brand) as an Artifact. Hand over the file and let
  the user decide.

## Themes

| Theme | For | Look |
|---|---|---|
| `ivory` | Default | The Claude palette from Anthropic's brand guidelines (`anthropics/skills`, `skills/brand-guidelines`): dark `#141413`, light `#FAF9F5`, orange `#D97757` as the accent, green `#788C5D`, plus warm neutrals for lines and panels. Serif heads, mono labels. Light and dark. |

To add a brand:

1. Copy the `ivory` section in `themes.css`, rename its `@theme` line, and replace
   or delete its two dark blocks.
2. Map the colors:
   - dominant → `--brand` and `--band-bg`
   - second color → `--brand-2`
   - the single accent → `--accent`
   - a hairline and a muted text that measures 4.5:1 or better
3. Take the values from the user or the brand's published guideline, never from
   memory. Write them as hex: `qa.js` reads hex and `rgb()` colors only.
4. Run `qa.mjs`; its contrast check validates the pairs.

Keep the new section only if the user wants the brand reused.
