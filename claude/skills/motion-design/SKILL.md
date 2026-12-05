---
name: motion-design
description: >-
  Use when adding or reviewing web animation (CSS transitions or keyframes, the Web Animations API,
  View Transitions, scroll-driven animation, an animation library, or `prefers-reduced-motion`
  support): design and build it with a reduced-motion path.
---

# Motion design

Motion is a tool with four jobs. A movement that does none of them is decoration, and it costs
attention, battery and, for some readers, nausea. Cut it.

| Job | What it does | Example |
|---|---|---|
| Feedback | confirms an action took | a button presses in; a saved row flashes once |
| Orientation | shows where something came from or went | a panel slides from the edge it lives on |
| Continuity | keeps one object one object across a change | a card grows into its detail page |
| Attention | points at what changed, once | a new item fades in at its place in a list |

## 1. Specify it like any other design decision

- Name the job of each movement in the design (the design doc or the brief), with its
  trigger, what moves, from where to where, duration and easing.
- Durations and easings are tokens, beside the color and type tokens: for example `--motion-quick`
  (about 100–150 ms, feedback), `--motion-base` (about 200–300 ms, a panel or a card), `--motion-slow`
  (400 ms or more, a page-level change, rare). Easing: an ease-out curve for things entering, ease-in
  for things leaving. Values are the design's call; the token names are the contract.
- Nothing moves on page load that the reader did not ask for, except one attention cue the design names;
  a report or deck has none.

## 2. Build with the platform first

In this order, and stop at the first that does the job:

1. **CSS transitions** for a change of state (hover, open, selected).
2. **CSS animations** (`@keyframes`) for a self-contained loop or entrance.
3. **The Web Animations API** (`element.animate()`) when script must start, reverse, pause or chain it.
4. **View Transitions** (`document.startViewTransition()`, or the CSS opt-in for page navigations) for
   continuity across a change of view. Check support for the browsers the project targets, and keep the
   change working with no transition where it is missing.
5. **Scroll-driven animations** (`animation-timeline: scroll()` / `view()`) for movement tied to scroll,
   in place of a scroll listener. The same support check applies.
6. **A library** only when the above cannot express it (physics springs over many elements, gesture
   tracking, timeline tooling): name the gap in the design, check the licence and size, and vendor it
   locally in reports, which load nothing from outside. A third-party skill or plugin is
   installed only after a code review and the user's yes.

Animate `transform` and `opacity`. They run on the compositor; `width`, `height`, `top`, `left`,
`margin` and `box-shadow` make the browser lay out or paint every frame. Use `will-change` on the
element just before it moves, and remove it after.

## 3. Reduced motion is a path, not a switch-off

- `@media (prefers-reduced-motion: reduce)` and `matchMedia('(prefers-reduced-motion: reduce)')` in script
  give a still version: the state change happens, instantly or by a short fade, with no travel, zoom,
  parallax or spin. Nothing the motion conveyed is lost.
- WCAG 2.2: anything that moves, blinks or scrolls on its own for more than five seconds has a way to
  pause, stop or hide it (2.2.2, level A); nothing flashes more than three times a second (2.3.1, A);
  motion triggered by interaction can be turned off (2.3.3, AAA, the project's conformance level decides).
- Focus never waits on an animation: the keyboard path and focus order are the same with motion on or off.

## 4. Gates, measured in the page

Measure, do not eyeball. With browser DevTools or a performance trace:

| Gate | Pass |
|---|---|
| Frames | the animation holds about 60 fps in a performance trace on the target device class; no long task over 50 ms during it |
| Layout | Cumulative Layout Shift does not rise from the motion; only `transform` and `opacity` change during it |
| Reduced motion | with `prefers-reduced-motion: reduce` emulated, every state is reachable and nothing travels |
| Keyboard | the focus order and every keyboard action work unchanged, motion on and off |
| Load | no animation library or animation file loads unless the design names it; a report loads nothing from outside |
| Interaction to Next Paint | stays within the project's budget with the motion in |

Report each gate with its measured value, never "looks smooth".
