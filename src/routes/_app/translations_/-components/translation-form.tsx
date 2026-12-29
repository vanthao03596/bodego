import type { ReactNode } from 'react'
import { Controller, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '../../../../components/button'
import { TextField } from '../../../../components/form-fields'
import { FormFooter, FormSection } from '../../../../components/record'
import { RichTextField } from '../../../../components/rich-text-field'
import { languageInText } from '../../../../features/translations/api'
import type { ProductTranslation, Word } from '../../../../features/translations/api'
import { FillSuggested, WordFields } from '../../../../features/translations/word-fields'
import { useCan } from '../../../../lib/auth/auth'
import { withSeen } from '../../../../lib/crud/seen'
import { t } from '../../../../lib/text'
import type { Language } from '../../../../lib/text'
import { useZodForm } from '../../../../lib/use-zod-form'

const schema = z.object({
  translatedTitle: z.string().trim().max(200, t('Nhập tối đa 200 ký tự.')),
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
      <FormSection title={t('Tên và mô tả')}>
        <Pair>
          <Original label={t('Tên gốc')}>
            <p className="break-words">{product.title}</p>
          </Original>
          <div className="grid gap-2">
            <TextField
              label={t('Tên {language}', { language: into })}
              error={errors.translatedTitle?.message}
              disabled={disabled}
              {...register('translatedTitle')}
            />
            {product.titleOutdated && (
              <Outdated
                text={t('Tên gốc đã đổi sau khi dịch.')}
                disabled={disabled}
                onKeep={() => onSubmit({ translatedTitle: product.translatedTitle })}
              />
            )}
          </div>
        </Pair>
        {(product.description || product.translatedDescription) && (
          <Pair>
            <Original label={t('Mô tả gốc')}>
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
                    label={t('Mô tả {language}', { language: into })}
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
                  {t('Chép mô tả gốc sang để dịch')}
                </Button>
              )}
              {product.descriptionOutdated && (
                <Outdated
                  text={t('Mô tả gốc đã đổi sau khi dịch.')}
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
          title={t('Các tên khác trên trang sản phẩm')}
          description={t(
            'Danh mục, phân loại và thông số dùng chung: sửa ở đây là sửa cho mọi sản phẩm có tên đó.',
          )}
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
        submitLabel={t('Lưu bản dịch')}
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
      {!disabled && <Button onClick={onKeep}>{t('Bản dịch vẫn đúng')}</Button>}
    </div>
  )
}
