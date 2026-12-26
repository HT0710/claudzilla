import { expect, test } from 'claude-code/testing'
import { alpha, listEnd, listLine, markerOf, parseList, roman, unmark } from '../hooks/lists'

test('markers follow depth and kind', () => {
  expect([1, 2, 3, 4].map(d => markerOf(d, false, 0, '.'))).toEqual(['•', '◦', '▪', '▪'])
  expect(markerOf(1, true, 1, ')')).toBe('1)')
  expect(markerOf(2, true, 3, '.')).toBe('c.')
  expect(markerOf(3, true, 4, '.')).toBe('iv.')
})

test('letters and roman numerals follow the CSS counters', () => {
  expect([alpha(26), alpha(27), alpha(28), alpha(0)]).toEqual(['z', 'aa', 'ab', '0'])
  expect([roman(4), roman(9), roman(14), roman(1994)]).toEqual(['iv', 'ix', 'xiv', 'mcmxciv'])
})

test('only a marker and a space start an item', () => {
  expect(listLine('**Next:** go')).toBeUndefined()
  expect(listLine('*emphasis*')).toBeUndefined()
  expect(listLine('1.5 GB')).toBeUndefined()
  expect(listLine('---')).toBeUndefined()
  expect(listLine('- - -')).toBeUndefined()
  expect(listLine('  - one')).toEqual({ indent: 2, mark: '-', text: 'one' })
  expect(listLine('-')).toEqual({ indent: 0, mark: '-', text: '' })
})

test('a block ends at a rule, a stop line, or prose after a blank', () => {
  expect(listEnd(['- a', '---'], 0, () => false)).toBe(1)
  expect(listEnd(['- a', '~~~', 'x'], 0, i => i === 1)).toBe(1)
  expect(listEnd(['- a', '', 'after'], 0, () => false)).toBe(1)
})

test('an item after a blank line continues a loose list', () => {
  expect(listEnd(['- a', '', '- b'], 0, () => false)).toBe(3)
  expect(listEnd(['- a', '', '  - b'], 0, () => false)).toBe(3)
})

test('an ATX heading, a quote or an HTML line right after an item ends the block', () => {
  expect(listEnd(['- a', '# h'], 0, () => false)).toBe(1)
  expect(listEnd(['- a', '> q'], 0, () => false)).toBe(1)
  expect(listEnd(['- a', '<div>'], 0, () => false)).toBe(1)
})

test('an indented table or fence ends the block', () => {
  expect(listEnd(['- item', '', '  | a |', '  |---|', '  | 1 |'], 0, () => false)).toBe(1)
  expect(listEnd(['- a', '  ~~~', '  ls'], 0, () => false)).toBe(1)
})

test('nesting follows source indent, numbers count from the run start', () => {
  expect(parseList('- a\n  - b\n    - c\n- d').map(i => i.depth)).toEqual([1, 2, 3, 1])
  expect(parseList('3. a\n4. b').map(i => i.marker)).toEqual(['3.', '4.'])
  expect(parseList('1. a\n1. b\n1. c').map(i => i.marker)).toEqual(['1.', '2.', '3.'])
  expect(parseList('1. one\n   1. nested').map(i => i.marker)).toEqual(['1.', 'a.'])
  expect(parseList('1. a\n   - b').map(i => i.marker)).toEqual(['1.', '◦'])
})

test('a wrapped line joins its item and hangs at the text column', () => {
  expect(parseList('- one\nwrapped')).toEqual([{ depth: 1, marker: '•', text: 'one wrapped', blank: false, col: 1, textCol: 3 }])
})

test('a kind change at one depth starts a new list', () => {
  expect(parseList('1. a\n- b\n2. c').map(i => i.marker)).toEqual(['1.', '•', '2.'])
})

test('blank lines between items mark a loose list', () => {
  expect(parseList('- a\n\n- b').map(i => i.blank)).toEqual([false, true])
  expect(parseList('- a\n- b').map(i => i.blank)).toEqual([false, false])
})

test('each marker sets its own text column, children start at the parent text', () => {
  expect(parseList('8. a\n9. b\n10. c').map(i => i.marker)).toEqual(['8.', '9.', '10.'])
  expect(parseList('8. a\n9. b\n10. c').map(i => i.textCol)).toEqual([4, 4, 5])
  expect(parseList('- a\n  - b').map(i => [i.col, i.textCol])).toEqual([[1, 3], [4, 6]])
})

test('an empty item draws its marker alone', () => {
  expect(parseList('-')).toEqual([{ depth: 1, marker: '•', text: '', blank: false, col: 1, textCol: 3 }])
})

test('alt+q unmarks a bullet at a row start, with or without the dot before it', () => {
  expect(unmark('  ◦ nested')).toBe('  - nested')
  expect(unmark('a • b')).toBe('a • b')
  expect(unmark('1. one')).toBe('1. one')
  expect(unmark('● • first')).toBe('- first')
  expect(unmark('● text')).toBe('● text')
})

test('CRLF lines and tab indents read as list lines', () => {
  expect(listLine('- a\r')).toEqual({ indent: 0, mark: '-', text: 'a' })
  expect(parseList('- a\r\n- b\r').map(i => i.text)).toEqual(['a', 'b'])
  expect(parseList('- a\n\t- b').map(i => i.depth)).toEqual([1, 2])
  expect(listEnd(['- a', '\t- b'], 0, () => false)).toBe(2)
})

test('alt+q unmarks an empty item', () => {
  expect(unmark('  •')).toBe('  -')
})

test('a hard line break inside an item stays a break', () => {
  expect(parseList('- one  \n  two\n- three\\\n  four').map(i => i.text)).toEqual(['one  \ntwo', 'three  \nfour'])
  expect(parseList('- a\\\\\n  b').map(i => i.text)).toEqual(['a\\\\ b'])
})
