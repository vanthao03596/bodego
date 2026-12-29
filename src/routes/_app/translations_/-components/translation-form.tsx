import type { ReactNode } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '../../../../components/button'
import { TextField } from '../../../../components/form-fields'
import { FormFooter, FormSection } from '../../../../components/record'
import { RichTextField } from '../../../../components/rich-text-field'
import { languageInText } from '../../../../features/regional/api'
import type { ProductTranslation, Word } from '../../../../features/translations/api'
import { FillSuggested, WordFields } from '../../../../features/translations/word-fields'
import { useCan } from '../../../../lib/auth/auth'
import { withSeen } from '../../../../lib/crud/seen'
import { m } from '../../../../lib/text'
import type { Language } from '../../../../lib/text'
import { useZodForm } from '../../../../lib/use-zod-form'

const schema = z.object({
  translatedTitle: z.string().trim().max(200, m.enter_up_to_200_characters()),
  translatedDescription: z.string(),
  /** By the ID of the word. */
  words: z.record(z.string(), z.string().trim()),
})

const toForm = ({ translatedTitle, translatedDescription, words }: ProductTranslation) => ({
  translatedTitle,
  translatedDescription,
  words: Object.fromEntries(words.map(({ id, text }) => [id, text])),
})

interface Changes {
  translatedTitle?: string
  translatedDescription?: string
  words?: Array<Pick<Word, 'kind' | 'name' | 'text'>>
}

/** The original beside the translation, and below them the names that the product shares with others. */
export function TranslationForm({
  product,
  language,
  saving,
  error,
  onSubmit,
}: {
  product: ProductTranslation
  language: Language
  saving: boolean
  error: Error | null
  onSubmit: (changes: Changes, saved?: (now: ProductTranslation) => void) => void
}) {
  const canEdit = useCan('products.edit')
  const {
    control,
    register,
    setValue,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({
    schema,
    values: toForm(product),
    record: product,
    serverError: error,
    onSubmit: (values, { words, ...changes }, reset, opened) =>
      onSubmit(
        {
          ...withSeen(changes, opened),
          ...(words && {
            words: product.words
              .filter(({ id, text }) => values.words[id] !== text)
              .map(({ id, kind, name }) => ({ kind, name, text: values.words[id] })),
          }),
        },
        (now) => reset(toForm(now)),
      ),
  })
  const [description, words] = useWatch({ control, name: ['translatedDescription', 'words'] })
  const disabled = saving || !canEdit
  const fields = {
    // Sizes only make the list longer. The page with all options has them.
    words: product.words.filter(({ same, text }) => !same || text),
    valueOf: ({ id }: Word) => words[id] ?? '',
    onValueChange: ({ id }: Word, text: string) =>
      setValue(`words.${id}`, text, { shouldDirty: true }),
    disabled,
  }
  const into = languageInText(language)

  return (
    <form onSubmit={submit} noValidate className="space-y-page">
      <FormSection title={m.translations_name_and_description()}>
        <Pair>
          <Original label={m.translations_original_name()}>
            <p className="break-words">{product.title}</p>
          </Original>
          <div className="grid gap-2">
            <TextField
              label={m.translations_language_name({ language: into })}
              error={errors.translatedTitle?.message}
              disabled={disabled}
              {...register('translatedTitle')}
            />
            {product.titleOutdated && (
              <Outdated
                text={m.translations_original_name_has_changed_since()}
                disabled={disabled}
                onKeep={() => onSubmit({ translatedTitle: product.translatedTitle })}
              />
            )}
          </div>
        </Pair>
        {(product.description || product.translatedDescription) && (
          <Pair>
            <Original label={m.translations_original_description()}>
              {/* The API has taken out everything but simple formatting. */}
              <div
                className="rich-text"
                dangerouslySetInnerHTML={{ __html: product.description }}
              />
            </Original>
            <div className="grid content-start gap-2">
              <Controller
                control={control}
                name="translatedDescription"
                render={({ field }) => (
                  <RichTextField
                    label={m.translations_language_description({ language: into })}
                    value={field.value}
                    onValueChange={field.onChange}
                    onBlur={field.onBlur}
                    disabled={disabled}
                    error={errors.translatedDescription?.message}
                  />
                )}
              />
              {!description && !disabled && (
                <Button
                  className="justify-self-start"
                  onClick={() =>
                    setValue('translatedDescription', product.description, { shouldDirty: true })
                  }
                >
                  {m.translations_copy_original_to_translate_it()}
                </Button>
              )}
              {product.descriptionOutdated && (
                <Outdated
                  text={m.translations_original_description_has_changed_since()}
                  disabled={disabled}
                  onKeep={() => onSubmit({ translatedDescription: product.translatedDescription })}
                />
              )}
            </div>
          </Pair>
        )}
      </FormSection>
      {fields.words.length > 0 && (
        <FormSection
          title={m.translations_other_names_on_product_page()}
          description={m.translations_products_share_categories_options()}
          actions={<FillSuggested {...fields} />}
        >
          <WordFields {...fields} />
        </FormSection>
      )}
      <FormFooter
        needs="products.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={m.translations_save_translation()}
        onDiscard={discard}
      />
    </form>
  )
}

const Pair = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-4 lg:grid-cols-2">{children}</div>
)

function Original({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1.5 text-sm">
      <p className="text-[0.8125rem] font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  )
}

/** Says that the original is another one now, for someone to look at the translation again. */
function Outdated({
  text,
  disabled,
  onKeep,
}: {
  text: string
  disabled: boolean
  onKeep: () => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-warning">
      <p>{text}</p>
      {!disabled && <Button onClick={onKeep}>{m.translations_is_still_right()}</Button>}
    </div>
  )
}
