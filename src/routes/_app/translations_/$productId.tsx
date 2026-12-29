import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { NotFoundPanel } from '../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../components/links'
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
import { idParam } from '../../../lib/routing'
import { languages, m } from '../../../lib/text'
import { TranslationForm } from './-components/translation-form'

export const Route = createFileRoute('/_app/translations_/$productId')({
  params: idParam('productId'),
  validateSearch: z.object({ language: z.enum(languages).optional().catch(undefined) }),
  loaderDeps: ({ search }) => search,
  context: ({ params, deps }) => ({
    translationQuery: productTranslationQuery(params.productId, translateInto(deps.language)),
  }),
  loader: ({ context }) => loadQuery(context.queryClient, context.translationQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.title ?? m.product(), m.translations()) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.product_not_found()}
      description={m.theres_no_product()}
      action={<ButtonLink to="/translations">{m.translations_all_translations()}</ButtonLink>}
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
        back={<BackLink to="/translations">{m.translations_all_translations()}</BackLink>}
        title={product.title}
        description={m.translations_language_translation({ language: languageInText(language) })}
        actions={
          <>
            <LanguageLinks />
            <ButtonLink to="/products/$productId" params={{ productId: product.id }}>
              {m.translations_edit_original()}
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
              toast.success(m.translations_saved_translation_of({ name: now.title }))
            },
          })
        }
      />
    </div>
  )
}
