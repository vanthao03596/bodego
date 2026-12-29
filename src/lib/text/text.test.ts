import { parseSync } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import english from './en.json'
import { speak, t } from '.'
import type { Text } from '.'

/** Data in Vietnamese, the names of the languages, and headings of files that `t` gets later. */
const data = [
  /\/account-menu\.tsx$/,
  /\/customers\/vietnam\.ts$/,
  /\/payments\/banks\.ts$/,
  /\/categories\/template\.ts$/,
  /\/orders\/packing-slips\.tsx$/,
  /\/(products|specs)\/sheet\.ts$/,
]

const sources = Object.entries(
  import.meta.glob<string>(['../../**/*.{ts,tsx}', '!../../**/*.test.*', '!../../test/**'], {
    query: '?raw',
    import: 'default',
    eager: true,
  }),
)

interface Node {
  type: string
  [part: string]: unknown
}
const isNode = (part: unknown): part is Node =>
  typeof part === 'object' && part !== null && 'type' in part

/** Every text in a file, and whether `t` says it. */
function* textsIn(node: Node, said = false): Generator<{ text: string; said: boolean }> {
  const { type } = node
  const own =
    type === 'Literal' || type === 'JSXText'
      ? node.value
      : type === 'TemplateElement' && (node.value as { cooked: string }).cooked
  if (typeof own === 'string') yield { text: own, said }
  const says = type === 'CallExpression' && (node.callee as Node).name === 't'
  for (const [name, part] of Object.entries(node)) {
    const parts: Array<unknown> = Array.isArray(part) ? part : [part]
    for (const [index, one] of parts.entries()) {
      if (isNode(one)) yield* textsIn(one, says ? name === 'arguments' && index === 0 : said)
    }
  }
}

const texts = sources.flatMap(([file, code]) =>
  [...textsIn(parseSync(file, code).program as unknown as Node)].map((found) => ({
    file,
    ...found,
  })),
)

describe('the words of every language', () => {
  it('has every Vietnamese text go through t', () => {
    const missed = texts.filter(
      ({ file, text, said }) =>
        /[À-ÖØ-öø-ỹ]/.test(text) && !said && !data.some((one) => one.test(file)),
    )
    expect(missed.map(({ file, text }) => `${file}: ${text.trim()}`)).toEqual([])
  })

  it('has no text that nothing says anymore', () => {
    const known = new Set(texts.map(({ text }) => text))
    expect(Object.keys(english).filter((text) => !known.has(text))).toEqual([])
  })

  it('fills in the same values in English', () => {
    const values = (text: string) =>
      [...new Set([...text.matchAll(/\{(\w+)/g)].map(([, name]) => name))].sort()
    const wrong = Object.entries(english).filter(
      ([vietnamese, own]) =>
        String(values(own)) !== String(values(vietnamese)) ||
        // Both forms of a noun, and of nothing else.
        own.replaceAll(/\{[^}]*\}/g, '').includes('|') !== vietnamese.endsWith(' // noun'),
    )
    expect(wrong).toEqual([])
  })
})

describe('t', () => {
  const said = (text: string, values?: Record<string, string | number>) =>
    (t as (text: Text, values?: Record<string, string | number>) => string)(text as Text, values)

  it('says it in Vietnamese without the note', () => {
    expect(t('Hủy // a quantity')).toBe('Hủy')
    expect(t('sản phẩm // noun')).toBe('sản phẩm')
  })

  describe('in English', () => {
    beforeAll(() => speak('en'))
    afterAll(() => speak('vi')) // The next file has the same module.

    it('picks the form of a noun', () => {
      expect(said('{n} {n:order|orders} of {who}', { n: 1, who: 'A | B' })).toBe('1 order of A | B')
      expect(said('{n} {n:order|orders}', { n: '1,200' })).toBe('1,200 orders')
      const noun = t('sản phẩm // noun')
      expect(said('{noun:1}, {n} {noun:n}, {noun}', { n: 1, noun })).toBe(
        'product, 1 product, products',
      )
    })
  })
})
