import { useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, stripSearchParams } from '@tanstack/react-router'
import { z } from 'zod'

import { ListToolbar, SelectFilter } from '../../../components/list'
import { PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { languageInText } from '../../../features/regional/api'
import {
  otherLanguages,
  translateInto,
  translationCountsQuery,
  translationKindLabels,
  translationKinds,
  translationStateLabels,
} from '../../../features/translations/api'
import { LanguageLinks } from '../../../features/translations/language-links'
import { createListSearch } from '../../../lib/crud/list-search'
import { languages, t } from '../../../lib/text'

const search = createListSearch({
  sortKeys: ['title'],
  defaultSort: 'title',
  defaultPageSize: 50,
  filters: {
    kind: z.enum(translationKinds).default('product').catch('product'),
    /** Without it, the first one that the website has besides the shop's. */
    language: z.enum(languages).optional().catch(undefined),
    todo: z.literal('yes').optional().catch(undefined),
  },
})

export const Route = createFileRoute('/_app/translations')({
  validateSearch: search.schema,
  search: { middlewares: [stripSearchParams({ ...search.defaults, kind: 'product' })] },
  head: () => ({ meta: [{ title: pageTitle(t('Bản dịch')) }] }),
  component: TranslationsLayout,
})

function TranslationsLayout() {
  const { kind, language, todo } = Route.useSearch()
  const into = translateInto(language)
  const { data: counts } = useQuery(translationCountsQuery(into))
  return (
    <div className="space-y-page">
      <PageHeader
        title={t('Bản dịch')}
        description={t(
          'Những gì khách đọc trên trang bán hàng {language}. Chỗ nào chưa dịch thì khách thấy bản gốc.',
          { language: languageInText(into) },
        )}
        actions={otherLanguages().length > 1 && <LanguageLinks />}
      />
      <ListToolbar
        tabs={{
          label: t('Cần dịch gì'),
          views: translationKinds.map((one) => ({
            label: translationKindLabels[one],
            search: { kind: one, language },
            // Only what is left to do.
            count: counts?.[one] || undefined,
            selected: one === kind,
          })),
        }}
        view={{ kind, language }}
        placeholder={t('Tên')}
        filters={[todo]}
      >
        <SelectFilter
          label={t('Trạng thái')}
          param="todo"
          options={['yes']}
          labels={{ yes: translationStateLabels.missing }}
          value={todo}
          emptyLabel={t('Tất cả')}
        />
      </ListToolbar>
      <Outlet />
    </div>
  )
}
