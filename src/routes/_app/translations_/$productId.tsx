import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { NotFoundPanel } from '../../../components/boundaries'
import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { pageTitle } from '../../../config/app'
import { languageInText } from '../../../features/regional/api'
import {
  productTranslationQuery,
  saveProductTranslation,
  translateInto,
} from '../../../features/translations/api'
import { LanguageLinks } from '../../../features/translations/language-links'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { languages, t } from '../../../lib/text'
import { TranslationForm } from './-components/translation-form'

export const Route = createFileRoute('/_app/translations_/$productId')({
  params: {
    parse: ({ productId }) => ({ productId: parseIdParam(productId) }),
    stringify: ({ productId }) => ({ productId: String(productId) }),
  },
  validateSearch: z.object({ language: z.enum(languages).optional().catch(undefined) }),
  loaderDeps: ({ search }) => search,
  context: ({ params, deps }) => ({
    translationQuery: productTranslationQuery(params.productId, translateInto(deps.language)),
  }),
  loader: ({ context }) => loadQuery(context.queryClient, context.translationQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.title ?? t('Sản phẩm // one'), t('Bản dịch')) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy sản phẩm')}
      description={t('Không có sản phẩm nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/translations">{t('Tất cả bản dịch')}</ButtonLink>}
    />
  ),
  component: ProductTranslationPage,
})

function ProductTranslationPage() {
  const { translationQuery } = Route.useRouteContext()
  const { data: product } = useSuspenseQuery(translationQuery)
  const language = translateInto(Route.useSearch().language)
  const save = useMutation(saveProductTranslation(product.id, language))

  return (
    // Another product or language is another form.
    <div key={`${product.id} ${language}`} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/translations" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả bản dịch')}
          </ButtonLink>
        }
        title={product.title}
        description={t('Bản dịch {language}', { language: languageInText(language) })}
        actions={
          <>
            <LanguageLinks />
            <ButtonLink to="/products/$productId" params={{ productId: product.id }}>
              {t('Sửa bản gốc')}
            </ButtonLink>
          </>
        }
      />
      <TranslationForm
        product={product}
        language={language}
        saving={save.isPending}
        error={save.error}
        onSubmit={(changes, saved) =>
          save.mutate(changes, {
            onSuccess: (now) => {
              saved?.(now)
              toast.success(t('Đã lưu bản dịch của {name}.', { name: now.title }))
            },
          })
        }
      />
    </div>
  )
}
