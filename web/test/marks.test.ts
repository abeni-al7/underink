import { expect, test } from 'vitest'
import { fresh, fromDrag, regionsOf, wordAt } from '../src/lib/marks.ts'
import type { PageInfo } from '../src/lib/protocol.ts'

const word = (text: string, x: number, line: number) => ({ text, line, box: { x0: x, x1: x + 30, y0: 100 - line * 20, y1: 112 - line * 20 } })
const info: PageInfo = { view: { x0: 0, y0: 0, x1: 300, y1: 200 }, words: [word('one', 10, 0), word('two', 50, 0), word('three', 10, 1), word('four', 50, 1)] }

test('a drag takes whole words, with one box for each line', () => {
  const m = fromDrag(0, info, { x0: 55, x1: 70, y0: 84, y1: 108 }, 'a')
  expect(m.text).toBe('two four')
  expect(m.boxes).toEqual([info.words[1]!.box, info.words[3]!.box])
})
test('a drag that only brushes the line below leaves it alone', () => {
  expect(fromDrag(0, info, { x0: 12, x1: 70, y0: 91, y1: 108 }, 'a').text).toBe('one two')
})
test('where there are no words the rectangle itself is marked', () => {
  const r = { x0: 200, x1: 250, y0: 20, y1: 50 }
  expect(fromDrag(2, info, r, 'a')).toMatchObject({ page: 2, boxes: [r], text: '' })
})
test('a search does not offer what is marked already', () => {
  const marked = fromDrag(0, info, { x0: 11, x1: 20, y0: 101, y1: 108 }, 'a')
  const hits = info.words.slice(0, 2).map((w) => ({ page: 0, boxes: [w.box], text: w.text }))
  expect(fresh([marked], hits).map((h) => h.text)).toEqual(['two'])
  expect(fresh([{ ...marked, page: 1 }], hits)).toHaveLength(2)
})
test('marks are gathered by page', () => {
  const at = (page: number, id: string) => ({ ...fromDrag(page, info, info.words[0]!.box, id) })
  expect(regionsOf([at(1, 'a'), at(0, 'b'), at(1, 'c')]).map(([p, b]) => [p, b.length])).toEqual([[1, 2], [0, 1]])
})
test('the word under the pointer', () => expect(wordAt(info, 60, 105)?.text).toBe('two'))
