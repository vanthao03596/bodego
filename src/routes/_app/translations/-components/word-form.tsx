import { useMutation } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useState } from 'react'

import { ListFooter } from '../../../../components/list-footer'
import { FormFooter } from '../../../../components/record'
import { toast } from '../../../../components/toaster'
import { Card, EmptyState } from '../../../../components/ui'
import { saveWords, translationKindLabels } from '../../../../features/translations/api'
import type { TranslationKind, Word } from '../../../../features/translations/api'
import { FillSuggested, WordFields } from '../../../../features/translations/word-fields'
import type { Page } from '../../../../lib/api/types'
import { useCan } from '../../../../lib/auth/auth'
import { cn } from '../../../../lib/utils'
import { useIsRefreshing } from '../../../../lib/use-is-refreshing'
import { m } from '../../../../lib/text'
import type { Language } from '../../../../lib/text'

/** One page of names, to translate one after the other. */
export function WordForm({
  kind,
  language,
  data,
}: {
  kind: TranslationKind
  language: Language
  data: Page<Word>
}) {
  const navigate = useNavigate()
  const refreshing = useIsRefreshing()
  const editsProducts = useCan('products.edit')
  const editsSettings = useCan('settings.edit')
  const canEdit = editsProducts && (editsSettings || (kind !== 'delivery' && kind !== 'banner'))
  const save = useMutation(saveWords(language))
  const [edits, setEdits] = useState<Partial<Record<string, string>>>({})
  const words = data.items
  const valueOf = (word: Word) => edits[word.id] ?? word.text
  const changed = words.filter((word) => valueOf(word).trim() !== word.text)
  const fields = {
    words,
    valueOf,
    onValueChange: (word: Word, text: string) =>
      setEdits((before) => ({ ...before, [word.id]: text })),
    disabled: save.isPending || !canEdit,
  }

  if (words.length === 0) {
    return (
      <EmptyState
        title={m.translations_nothing_to_translate_here()}
        description={m.translations_every_name_that_matches_search()}
      />
    )
  }
  return (
    <form
      noValidate
      className={cn('max-w-short transition-opacity', refreshing && 'opacity-60')}
      onSubmit={(event) => {
        event.preventDefault()
        save.mutate(
          changed.map((word) => ({ kind: word.kind, name: word.name, text: valueOf(word).trim() })),
          {
            onSuccess: () => {
              setEdits({})
              toast.success(m.translations_saved_translations({ count: changed.length }))
            },
          },
        )
      }}
    >
      <Card aria-label={translationKindLabels[kind]} className="space-y-4 p-card">
        <FillSuggested {...fields} />
        <WordFields {...fields} />
      </Card>
      <div className="mt-4">
        <ListFooter
          result={data}
          noun={m.noun_name}
          onPageSizeChange={(pageSize) =>
            void navigate({ to: '.', search: (prev) => ({ ...prev, pageSize, page: 1 }) })
          }
        />
      </div>
      {canEdit && (
        <FormFooter
          needs="products.edit"
          dirty={changed.length > 0}
          saving={save.isPending}
          error={save.error}
          submitLabel={m.save_changes()}
        />
      )}
    </form>
  )
}
