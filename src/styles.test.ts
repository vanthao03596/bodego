import { expect, test } from 'vitest'

const files = import.meta.glob<string>(
  ['./**/*.{ts,tsx}', '!./**/*.test.{ts,tsx}', '!./routeTree.gen.ts'],
  {
    query: '?raw',
    import: 'default',
    eager: true,
  },
)

const outsideTheTheme = [
  // bg-gray-100, border-t-blue-600/40, text-white
  /(?<![\w-])(?:bg|text|border(?:-[xytrbles])?|divide|ring|outline|fill|stroke|shadow|from|via|to|decoration|accent|caret|placeholder)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d+|white|black)\b/g,
  // text-[#fff], bg-[oklch(...)]
  /-\[(?:#|rgb|hsl|oklch)[^\]]*\]/g,
  /(?<![\w-])dark:[\w-]+/g,
]

const find = (text: string) => outsideTheTheme.flatMap((pattern) => text.match(pattern) ?? [])

test('colors come from the theme in src/styles.css', () => {
  expect(
    find('hover:bg-gray-100 text-white border-t-blue-600/40 text-[#fff] dark:flex'),
  ).toHaveLength(5)
  expect(Object.keys(files).length).toBeGreaterThan(100)

  const found = Object.entries(files).flatMap(([file, text]) =>
    find(text).map((name) => `${file}: ${name}`),
  )
  expect(found, 'Use a color of the theme, such as bg-surface or text-danger').toEqual([])
})

test('spacing comes from the theme in src/styles.css', () => {
  // The steps that have a name there: h-control, size-touch, space-y-page, px-card, mt-label.
  const named =
    /(?<![\w-])(?:min-)?(?:h|size)-11\b|(?<![\w-])(?:min-)?h-8 [^"'`]*items-center|(?<![\w-])space-y-6\b|(?<![\w-])-?(?:p|px|mx)-5\b|(?<![\w-])mt-6\.5\b/g
  expect(
    'pointer-coarse:size-11 flex min-h-8 items-center space-y-6 first:px-5 -mx-5 mt-6.5'.match(
      named,
    ),
  ).toHaveLength(6)

  const found = Object.entries(files).flatMap(([file, text]) =>
    (text.match(named) ?? []).map((name) => `${file}: ${name}`),
  )
  expect(found, 'Use the name, such as h-control, space-y-page or px-card').toEqual([])
})

test('dates and numbers use the inputs of ui-sdk', () => {
  // `DateField` and `NumberField`, which read both the same way in every browser.
  const native =
    /type=["']?\{?["'](?:date|datetime-local|month|number|range|time|week)["']|inputMode="(?:numeric|decimal)"/g
  expect('<TextField type="number" />'.match(native)).toHaveLength(1)

  const found = Object.entries(files).flatMap(([file, text]) =>
    (text.match(native) ?? []).map((name) => `${file}: ${name}`),
  )
  expect(found, 'Use DateField or NumberField').toEqual([])
})
