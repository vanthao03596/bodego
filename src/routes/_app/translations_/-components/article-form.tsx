import { Controller, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '../../../../components/button'
import { FormFooter, FormSection } from '../../../../components/record'
import { RichTextField } from '../../../../features/media/rich-text-field'
import { languageInText } from '../../../../features/regional/api'
import type { ArticleTranslation } from '../../../../features/translations/api'
import { useCan } from '../../../../lib/auth/auth'
import { withSeen } from '../../../../lib/crud/seen'
import { m } from '../../../../lib/text'
import type { Language } from '../../../../lib/text'
import { useZodForm } from '../../../../lib/use-zod-form'
import { Original, Outdated, Pair } from './beside'

const schema = z.object({ translatedHtml: z.string().max(50_000, m.products_text_is_too_long()) })
const toForm = ({ translatedHtml }: ArticleTranslation) => ({ translatedHtml })

/** The original article beside its translation. */
export function ArticleForm({
  article,
  language,
  saving,
  error,
  onSubmit,
}: {
  article: ArticleTranslation
  language: Language
  saving: boolean
  error: Error | null
  onSubmit: (
    changes: Partial<z.infer<typeof schema>>,
    saved?: (now: ArticleTranslation) => void,
  ) => void
}) {
  const canEdit = useCan('settings.edit')
  const {
    control,
    setValue,
    submit,
    discard,
    formState: { errors, isDirty },
  } = useZodForm({
    schema,
    values: toForm(article),
    record: article,
    serverError: error,
    onSubmit: (_values, changes, reset, opened) =>
      onSubmit(withSeen(changes, opened), (now) => reset(toForm(now))),
  })
  const html = useWatch({ control, name: 'translatedHtml' })
  const disabled = saving || !canEdit
  return (
    <form onSubmit={submit} noValidate className="space-y-page">
      <FormSection title={m.website_block_article()}>
        <Pair>
          <Original label={m.translations_original_article()}>
            {/* The API has taken out everything but simple formatting. */}
            <div className="rich-text" dangerouslySetInnerHTML={{ __html: article.html }} />
          </Original>
          <div className="grid min-w-0 content-start gap-2">
            {article.htmlOutdated && (
              <Outdated
                text={m.translations_original_article_has_changed_since()}
                disabled={disabled}
                onKeep={() => onSubmit({ translatedHtml: article.translatedHtml })}
              />
            )}
            <Controller
              control={control}
              name="translatedHtml"
              render={({ field }) => (
                <RichTextField
                  label={m.translations_language_article({ language: languageInText(language) })}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  disabled={disabled}
                  error={errors.translatedHtml?.message}
                />
              )}
            />
            {!html && !disabled && (
              <Button
                className="justify-self-start"
                onClick={() => setValue('translatedHtml', article.html, { shouldDirty: true })}
              >
                {m.translations_copy_article_to_translate_it()}
              </Button>
            )}
          </div>
        </Pair>
      </FormSection>
      <FormFooter
        needs="settings.edit"
        dirty={isDirty}
        saving={saving}
        error={error}
        submitLabel={m.translations_save_translation()}
        onDiscard={discard}
      />
    </form>
  )
}
