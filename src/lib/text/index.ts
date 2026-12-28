import type english from './en.json'

/*
 * What the panel says. The code says it in Vietnamese, and `t` finds the words of the language that
 * the person chose: `t('Đã lưu {name}.', { name })`. Every other language is a file, which goes by
 * the Vietnamese words, as in the API (`api/internal/text`). A text without English words doesn't
 * compile.
 *
 * Two texts can be the same in Vietnamese and not in English. A note tells them apart, which nobody
 * reads on the screen: `t('Hủy // a quantity')`.
 */

export const languages = ['vi', 'en'] as const
export type Language = (typeof languages)[number]

export type Text = keyof typeof english
type Values<T extends string> = T extends `${string}{${infer Name}}${infer Rest}`
  ? Name | Values<Rest>
  : never

/** The texts that are the same every time. */
export type PlainText = { [T in Text]: [Values<T>] extends [never] ? T : never }[Text]

type Words = Partial<Record<string, string>>
const englishWords = async (): Promise<Words> => (await import('./en.json')).default

/** What the panel is in. It stays the same until the page is loaded again. */
export let language: Language = 'vi'
let words: Words = {}

/** Has to be done before the rest of the panel is imported: many texts are constants there. */
export async function speak(next: Language) {
  words = next === 'en' ? await englishWords() : {}
  language = next
}

const inVietnamese = (text: string) => text.split(' // ')[0]

/** How a text is written in each language, to read files that people made in another one. */
export async function everyLanguage() {
  const english = await englishWords()
  return (text: Text) => [inVietnamese(text), english[text]!]
}
export type EveryLanguage = Awaited<ReturnType<typeof everyLanguage>>

/**
 * Says something in the language of the panel. English has two forms of most nouns, and the file
 * says which value decides: "{count} {count:order|orders}". The text of a noun that others put into
 * their sentences ends with ` // noun` and has both forms, "order|orders". The sentences choose:
 * `{noun:count}` goes by a value, `{noun:1}` is the first one, and `{noun}` the second.
 */
export function t<T extends Text>(
  ...[text, values]: [Values<T>] extends [never]
    ? [text: T]
    : [text: T, values: Record<Values<T>, string | number>]
): string {
  const said = words[text] ?? inVietnamese(text)
  if (!values) return said
  const value = (name = '') => String((values as Partial<Record<string, string | number>>)[name])
  return said.replaceAll(/\{(\w+)(?::([^}]*))?\}/g, (_, name: string, choice?: string) => {
    const own = choice?.includes('|')
    if (!own && name !== 'noun') return value(name)
    const [one, many = one] = (own ? choice! : value(name)).split('|')
    const single = own ? value(name) === '1' : choice === '1' || value(choice) === '1'
    return single ? one : many
  })
}
