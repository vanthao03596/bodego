import { parseSync } from 'vite'
import { expect, it } from 'vitest'

import vietnamese from '../../messages/vi.json'
import { counted } from './format'
import { m } from './text'

/** Data in Vietnamese, the names of the languages, and what goes into a parcel. */
const data = [
  /\/account-menu\.tsx$/,
  /\/customers\/vietnam\.ts$/,
  /\/payments\/banks\.ts$/,
  /\/categories\/template\.ts$/,
  /\/orders\/packing-slips\.tsx$/,
]

const sources = Object.entries(
  import.meta.glob<string>(
    ['../**/*.{ts,tsx}', '!../**/*.test.*', '!../test/**', '!../paraglide/**'],
    { query: '?raw', import: 'default', eager: true },
  ),
)

interface Node {
  type: string
  [part: string]: unknown
}
const isNode = (part: unknown): part is Node =>
  typeof part === 'object' && part !== null && 'type' in part

function* nodesIn(node: Node): Generator<Node> {
  yield node
  for (const part of Object.values(node).flat()) if (isNode(part)) yield* nodesIn(part)
}
const nodes = sources.flatMap(([file, code]) =>
  [...nodesIn(parseSync(file, code).program as unknown as Node)].map((node) => ({ file, node })),
)
/** The name of what a node calls or reads from `m`. */
const messageOf = (node: Node) => {
  const { type, object, property } = node as Node & Partial<Record<'object' | 'property', Node>>
  return type === 'MemberExpression' && object?.name === 'm' ? String(property?.name) : undefined
}

// `inlang check` finds what a language lacks. These it can't see.
it('has no text outside of the messages', () => {
  const found = nodes.flatMap(({ file, node }) => {
    const text =
      node.type === 'Literal' || node.type === 'JSXText'
        ? node.value
        : node.type === 'TemplateElement' && (node.value as { cooked: string }).cooked
    if (typeof text !== 'string' || !/[À-ÖØ-öø-ỹ]/.test(text)) return []
    return data.some((one) => one.test(file)) ? [] : [`${file}: ${text.trim()}`]
  })
  expect(found).toEqual([])
})

it('shows every message somewhere', () => {
  const shown = new Set(nodes.map(({ node }) => messageOf(node)))
  const names = Object.keys(vietnamese).filter((name) => name !== '$schema')
  expect(names.filter((name) => !shown.has(name))).toEqual([])
})

it('gives messages numbers to count with, not their text', () => {
  const found = nodes.flatMap(({ file, node }) => {
    const name = node.type === 'CallExpression' && messageOf(node.callee as Node)
    if (!name) return []
    const values = (node.arguments as Array<Node>).flatMap((one) => [...nodesIn(one)])
    return values.some(({ callee }) => isNode(callee) && callee.name === 'formatCount')
      ? [`${file}: ${name}`]
      : []
  })
  expect(found, 'use counted()').toEqual([])
})

it('picks the form of a noun by the number, not by how it is written', () => {
  const rows = (count: number) => m.exported_rows({ count: counted(count) }, { locale: 'en' })
  expect([1, 2, 1000].map(rows)).toEqual([
    'Exported 1 row.',
    'Exported 2 rows.',
    'Exported 1.000 rows.',
  ])
})
