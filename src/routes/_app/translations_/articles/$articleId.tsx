import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { NotFoundPanel } from '../../../../components/boundaries'
import { BackLink, ButtonLink } from '../../../../components/links'
import { RecordHeader, RecordPending } from '../../../../components/record'
import { toast } from '../../../../components/toaster'
import { pageTitle } from '../../../../config/app'
import { languageInText } from '../../../../features/regional/api'
import {
  articleTranslationQuery,
  pageOf,
  saveArticleTranslation,
  translateInto,
} from '../../../../features/translations/api'
import { LanguageLinks } from '../../../../features/translations/language-links'
import { loadQuery } from '../../../../lib/route-loading'
import { idParam } from '../../../../lib/routing'
import { languages, m } from '../../../../lib/text'
import { ArticleForm } from '../-components/article-form'

export const Route = createFileRoute('/_app/translations_/articles/$articleId')({
  params: idParam('articleId'),
  validateSearch: z.object({ language: z.enum(languages).optional().catch(undefined) }),
  loaderDeps: ({ search }) => search,
  context: ({ params, deps }) => ({
    translationQuery: articleTranslationQuery(params.articleId, translateInto(deps.language)),
  }),
  loader: ({ context }) => loadQuery(context.queryClient, context.translationQuery),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: pageTitle(
          loaderData ? pageOf(loaderData) : m.website_block_article(),
          m.translations(),
        ),
      },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.translations_article_not_found()}
      description={m.translations_article_not_found_hint()}
      action={<AllLink />}
    />
  ),
  component: ArticleTranslationPage,
})

const AllLink = () => (
  <ButtonLink to="/translations" search={{ kind: 'article' }}>
    {m.translations_all_translations()}
  </ButtonLink>
)

function ArticleTranslationPage() {
  const { translationQuery } = Route.useRouteContext()
  const { data: article } = useSuspenseQuery(translationQuery)
  const language = translateInto(Route.useSearch().language)
  const save = useMutation(saveArticleTranslation(article.id, language))

  return (
    // Another article or language is another form.
    <div key={`${article.id} ${language}`} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <BackLink to="/translations" search={{ kind: 'article' }}>
            {m.translations_all_translations()}
          </BackLink>
        }
        title={pageOf(article)}
        description={m.translations_language_translation({ language: languageInText(language) })}
        actions={
          <>
            <LanguageLinks />
            {article.pageId === null ? (
              <ButtonLink to="/website">{m.translations_edit_original()}</ButtonLink>
            ) : (
              <ButtonLink to="/website/pages/$pageId" params={{ pageId: article.pageId }}>
                {m.translations_edit_original()}
              </ButtonLink>
            )}
          </>
        }
      />
      <ArticleForm
        article={article}
        language={language}
        saving={save.isPending}
        error={save.error}
        onSubmit={(changes, saved) =>
          save.mutate(changes, {
            onSuccess: (now) => {
              saved?.(now)
              toast.success(m.translations_saved_translation_of({ name: pageOf(now) }))
            },
          })
        }
      />
    </div>
  )
}
