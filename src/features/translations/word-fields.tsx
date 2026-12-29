import { Button } from '../../components/button'
import { TextField, TextareaField } from '../../components/form-fields'
import { m } from '../../lib/text'
import type { Word } from './api'

/** More than this doesn't fit on one line. */
const LONG = 60

interface WordFieldsProps {
  words: ReadonlyArray<Word>
  valueOf: (word: Word) => string
  onValueChange: (word: Word, text: string) => void
  disabled: boolean
}

/** Names on the left, and on the right a box for what each one is in the other language. */
export function WordFields({ words, valueOf, onValueChange, disabled }: WordFieldsProps) {
  return (
    <div className="grid gap-3">
      {words.map((word) => {
        const props = {
          label: word.of ? `${word.name} (${word.of})` : word.name,
          className:
            'grid gap-1 sm:grid-cols-2 sm:items-center sm:gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]',
          value: valueOf(word),
          disabled,
          maxLength: 5000,
          placeholder: word.same ? m.translations_same_in_every_language() : undefined,
        }
        return word.name.length > LONG ? (
          <TextareaField
            key={word.id}
            {...props}
            rows={2}
            onChange={(event) => onValueChange(word, event.target.value)}
          />
        ) : (
          <TextField
            key={word.id}
            {...props}
            onChange={(event) => onValueChange(word, event.target.value)}
          />
        )
      })}
    </div>
  )
}

/** Fills in the common names that have no translation yet, such as colors. They're checked before saving. */
export function FillSuggested({ words, valueOf, onValueChange, disabled }: WordFieldsProps) {
  const known = words.filter((word) => word.suggested && !valueOf(word))
  if (known.length === 0 || disabled) return null
  return (
    <Button
      onClick={() => {
        for (const word of known) onValueChange(word, word.suggested)
      }}
    >
      {m.translations_fill_in_common_names({ count: known.length })}
    </Button>
  )
}
