import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { cleanSelection, forgetLines, quoteFill, setLines } from '../hooks/quote'

// Selections copied from a live chat with folio on (Claude Code 2.1.348).
const P1 = "Ultracave and Ponytail ultra are both on, and this is a format test: one paragraph, one table, one bash block, no tools run. Nothing in the repo was read or changed. This directory is not a git repository, so no git state is claimed. "
const P2 = "ytail ultra are both on, and this is a format test: one paragraph, one table, one bash block, no tools run. Nothing in the repo was read or changed. This directory is not a gi"
const P3 = "│   Mode          Level          Scope\n│  ───────────────────────────────────────────────────\n│   Caveman       ultracave      Response style\n│  ───────────────────────────────────────────────────\n│   Ponytail      ultra          Implementation scope"
const P4 = "│ │ echo \"caveman: ultracave\"                                                   │\n│ │ echo \"ponytail: ultra\"                                                      │\n│ │ echo \"tools: none run\"                                                      │"
const P5 = "ode\".\n│\n│   Mode          Level          Scope\n│  ───────────────────────────────────────────────────\n│   Caveman       ultraca"
const P6 = "Selcard spike logged the earlier reply, not a real change.\nNothing in the repo was touched.\nNext: say \"go\" and I'll look into the selcard hook if you want it checked."

test('prose from column 0 keeps its text, loses trailing spaces', () => {
  expect(quoteFill('', P1)).toBe(`> ${P1.trimEnd()}\n\n`)
})

test('prose from mid-row is quoted as it is', () => {
  expect(quoteFill('', P2)).toBe(`> ${P2}\n\n`)
})

test('table rows lose the rail and the shared indent, rules keep no indent', () => {
  const [head, rule, , , last] = cleanSelection(P3).split('\n')
  expect(head).toBe(` ${P3.split('\n')[0]!.slice(4)}`)
  expect(rule).toMatch(/^─+$/)
  expect(last).toBe(` ${P3.split('\n').at(-1)!.slice(4)}`)
})

test('a fold arrow in the rail goes like the rail', () => {
  expect(cleanSelection('│ a\n▾ B\n│ b')).toBe('a\nB\nb')
  expect(cleanSelection('│ a\n▸ B\n│ b')).toBe('a\nB\nb')
})

test('a folded heading quotes without its fill and count', () => {
  expect(cleanSelection('│ a\n▸ Fix ╌╌╌╌ 2 lines\n│ b')).toBe('a\nFix\nb')
  expect(cleanSelection('│ a\n▸ Fix ╌╌╌╌ 1 line\n│ b')).toBe('a\nFix\nb')
})

test('a body row with ╌ mid-line is left as it is', () => {
  expect(cleanSelection('│ a ╌╌╌╌ 2 lines here\n│ b')).toBe('a ╌╌╌╌ 2 lines here\nb')
})

test('code card rows lose both edges and the rail', () => {
  expect(cleanSelection(P4)).toBe('echo "caveman: ultracave"\necho "ponytail: ultra"\necho "tools: none run"')
})

test('a blank row inside a code card becomes a blank line, with or without the rail', () => {
  expect(cleanSelection('│ │ a      │\n│ │        │\n│ │ b      │')).toBe('a\n\nb')
  expect(cleanSelection('│ a      │\n│        │\n│ b      │')).toBe('a\n\nb')
})

test("a card's top, output and bottom edges go, whole or cut by the drag", () => {
  expect(cleanSelection('│ ╭─ bash ────╮\n│ │ a         │\n│ ├─ output ──┤\n│ │ b         │\n│ ╰── ▶ Run ─╯')).toBe('a\nb')
  expect(cleanSelection('h ────╮\n│ │ a   │\n│ ╰───')).toBe('a')
  expect(cleanSelection('│ ╭─ Before ─╮\n│ │ old      │\n│ ╰──────────╯\n│      ↓\n│ ╭─ After ──╮\n│ │ new      │\n│ ╰──────────╯')).toBe('old\n     ↓\nnew')
})

test('side by side diff cards keep their columns and the arrow, not their sides', () => {
  expect(cleanSelection('│ ╭─ Before ─╮   ╭─ After ──╮\n│ │ old      │ → │ new      │\n│ │ old 2    │   │ new 2    │\n│ ╰──────────╯   ╰──────────╯'))
    .toBe('old        →   new\nold 2          new 2')
  expect(cleanSelection('old 1    │   │ new 1    │\n│ │ old 2    │ → │ new 2    │\n│ │ old 3    │   │ new 3'))
    .toBe('old 1          new 1\nold 2      →   new 2\nold 3          new 3')
  expect(cleanSelection('old │ → │ new')).toBe('old   →   new')
})

test('a code card dragged from its first character to its last keeps no side', () => {
  expect(cleanSelection('echo one     │\n│ │ echo two     │\n│ │ echo three')).toBe('echo one\necho two\necho three')
})

test("a bottom edge with two buttons goes", () => {
  expect(cleanSelection('│ │ a                  │\n│ ╰─── ▶ Run │ ↩ Wrap ─╯')).toBe('a')
})

test('a prompt card at the right edge loses its borders, not a tree typed in it', () => {
  expect(cleanSelection('     ╭─────────╮\n     │ fix it  │\n     │ now     │\n╭╌╌╌╌┴─────────╯')).toBe('fix it\nnow')
  expect(cleanSelection('fix it  │\n     │ now')).toBe('fix it\nnow')
  expect(cleanSelection('     │ ├── a     │\n     │ │   └── b │')).toBe('├── a\n│   └── b')
})

test('a directory tree in a code card keeps its guides', () => {
  expect(cleanSelection('│ │ ├── src            │\n│ │ │   │   └── a.ts │\n│ │ └── lib            │\n│ │     │   │   └── b  │'))
    .toBe('├── src\n│   │   └── a.ts\n└── lib\n    │   │   └── b')
})

test('a box drawn inside a card, a grid table and an agent row on the rail keep their glyphs', () => {
  expect(cleanSelection('│ │ ╭──╮    │\n│ │ ╰──╯    │')).toBe('╭──╮\n╰──╯')
  expect(cleanSelection('│ │ x       │\n│ │ ╭──╮')).toBe('x\n╭──╮')
  expect(cleanSelection('│ Mode │ Level │\n├──────┼───────┤\n│ a    │ b     │')).toBe('Mode │ Level\n├──────┼───────┤\na    │ b')
  expect(cleanSelection('╰─ ◆ done     sleepy-lynx')).toBe('╰─ ◆ done     sleepy-lynx')
})

test('a rail-only row becomes a blank line inside the text', () => {
  const lines = cleanSelection(P5).split('\n')
  expect(lines[0]).toBe('ode".')
  expect(lines[1]).toBe('')
  expect(lines[2]).toBe(P5.split('\n')[2]!.slice(2))
  expect(lines.at(-1)).toBe(P5.split('\n').at(-1)!.slice(2))
})

test('plain reply quotes every line', () => {
  expect(quoteFill('', P6)).toBe(`${P6.split('\n').map(l => `> ${l}`).join('\n')}\n\n`)
})

test('a draft without a final newline gets one first', () => {
  expect(quoteFill('fix this', P4)).toBe(`\n${quoteFill('', P4)}`)
  expect(quoteFill('fix this ', P4)).toBe(`\n${quoteFill('', P4)}`)
})

test('a draft ending in a newline gets none, an empty draft gets none', () => {
  expect(quoteFill('fix this\n', P4)).toBe(quoteFill('', P4))
  expect(quoteFill('', P4)).toBe('> echo "caveman: ultracave"\n> echo "ponytail: ultra"\n> echo "tools: none run"\n\n')
})

test('an empty line quotes as a bare >', () => {
  expect(quoteFill('', 'a\n\nb')).toBe('> a\n>\n> b\n\n')
})

test('nothing selected, or only rail rows, appends nothing', () => {
  expect(quoteFill('fix this', '')).toBe('')
  expect(quoteFill('', '│\n│  \n   ')).toBe('')
})

test('card row with spaces past its right edge loses the edge', () => {
  expect(cleanSelection('│ │ echo "x"                    │  ')).toBe('echo "x"')
})

test('bordered row keeps both cells', () => {
  expect(cleanSelection('│ a │ b │')).toBe('a │ b')
})

test('a whole reply keeps every line', () => {
  const big = Array.from({ length: 1000 }, (_, i) => `line ${i}`).join('\n')
  expect(quoteFill('', big).split('\n').filter(l => l.startsWith('> '))).toHaveLength(1000)
})

/** The person's selection and draft; keeps what the command appends and says. */
function host(on: Parameters<TestBody>[1], picked: string | undefined, draft = '', isFilled = true) {
  const seen = { fills: [] as unknown[], toasts: [] as string[], registered: [] as unknown[] }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e: any) => { seen.registered.push([e.name, e.immediate]); return { value: { command: e.name } } })
  on('ui.selection', () => ({ value: picked === undefined ? undefined : { text: picked } }) as any)
  on('prompt.read', () => ({ value: { text: draft } }) as any)
  on('prompt.fill', (_, e: any) => { seen.fills.push([e.text, e.mode]); return { isFilled } as any })
  on('ui.toast', (_, e: any) => { seen.toasts.push(e.text); return { value: undefined } as any })
  return seen
}
const run = ($: Parameters<TestBody>[0]) => $.command.run({ command: 'folio-quote' } as any)

test('the session registers /folio-quote, usable while Claude replies', async ($, on) => {
  const seen = host(on, undefined)
  await $.session.start({ cwd: '/proj', surface: 'terminal', isInteractive: true })
  expect(seen.registered).toEqual([['folio-quote', true], ['folio-copy', true]])
})

test('/folio-quote appends the selection under the draft', async ($, on) => {
  const seen = host(on, P4, 'fix this')
  await run($)
  expect(seen.fills).toEqual([[quoteFill('fix this', P4), 'append']])
  expect(seen.toasts).toEqual([])
})

test('/folio-quote with nothing selected says so and leaves the prompt', async ($, on) => {
  const seen = host(on, undefined, 'fix this')
  await run($)
  expect(seen.fills).toEqual([])
  expect(seen.toasts).toEqual(['folio: select chat text first'])
})

test('/folio-quote says when the prompt refuses the fill', async ($, on) => {
  const seen = host(on, 'a', '', false)
  await run($)
  expect(seen.toasts).toEqual(['folio: could not fill the prompt'])
})

test('alt+q turns list bullets back into dashes and keeps the indent', () => {
  expect(cleanSelection('│ • first\n│   ◦ nested\n│ 1. one')).toBe('- first\n  - nested\n1. one')
})

test('a bullet inside a row, or a letter marker, is left as it is', () => {
  expect(cleanSelection('│ a • b')).toBe('a • b')
  expect(cleanSelection('│ a. letter')).toBe('a. letter')
})

test('a list-led first row loses its dot with the bullet', () => {
  expect(cleanSelection('● • first\n• second')).toBe('- first\n- second')
  expect(cleanSelection('●  • first\n│  • second')).toBe('- first\n- second')
  expect(cleanSelection('● text')).toBe('● text')
})

test('an empty bullet row cleans to a dash', () => {
  expect(cleanSelection('│ •')).toBe('-')
})

test('the quote bar is not copied', () => {
  forgetLines()
  expect(cleanSelection('▎ alpha\n▎ beta')).toBe('alpha\nbeta')
})
test('a nested quote bar is not copied', () => {
  forgetLines()
  expect(cleanSelection('▎ ▎ alpha\n▎ ▎ beta')).toBe('alpha\nbeta')
})
test("a section row's quote bar is not copied", () => {
  forgetLines()
  expect(cleanSelection('│ ▎ alpha\n│ ▎ beta')).toBe('alpha\nbeta')
})
test('a bare quote row copies as a blank line', () => {
  forgetLines()
  expect(cleanSelection('▎ alpha\n▎\n▎ beta')).toBe('alpha\n\nbeta')
})
test('wrapped quote rows rejoin without the bar', () => {
  forgetLines()
  setLines('q1', [{ text: 'alpha beta', end: 'wrap' }, { text: 'gamma' }])
  expect(cleanSelection('▎ alpha beta\n▎ gamma')).toBe('alpha beta gamma')
})
test('quoteFill of a quoted selection carries no bar', () => {
  forgetLines()
  expect(quoteFill('', '▎ alpha')).toBe('> alpha\n\n')
})

test('a bar after leading spaces is not copied', () => {
  forgetLines()
  expect(cleanSelection('  ▎ alpha\n  ▎ beta')).toBe('alpha\nbeta')
})
test('a bar after the rail and extra spaces is not copied', () => {
  forgetLines()
  expect(cleanSelection('│  ▎ nested')).toBe('nested')
})
test('a bar after the reply bullet is not copied', () => {
  forgetLines()
  expect(cleanSelection('● ▎ alpha')).toBe('● alpha')
})
test('an indented bare quote row copies as a blank line', () => {
  forgetLines()
  expect(cleanSelection('  ▎ alpha\n  ▎\n  ▎ beta')).toBe('alpha\n\nbeta')
})
test('a bare bar after the rail and spaces copies as a blank line', () => {
  forgetLines()
  expect(cleanSelection('│  ▎ alpha\n│  ▎\n│  ▎ beta')).toBe('alpha\n\nbeta')
})
