import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from '@ui-sdk/react/segmented-control'
import { useDeferredValue, useState } from 'react'

import { GroupPicker } from '../../../components/group-picker'
import type { GroupOption } from '../../../components/group-picker'
import { categoriesResource } from '../../../features/categories/api'
import { collectionsResource } from '../../../features/collections/api'
import { productsResource } from '../../../features/products/api'
import { pagesResource } from '../../../features/website/api'
import {
  linkKindLabels,
  pageStateLabels,
  pageStateOf,
  pointsAtOne,
} from '../../../features/website/model'
import type { Chosen, LinkForm, LinkKind } from '../../../features/website/model'
import { useCan } from '../../../lib/auth/auth'
import { m } from '../../../lib/text'
import { plain } from '../../../lib/utils'

/** One of a few, all in view. */
export function Choice<T extends string>({
  label,
  hint,
  options,
  value,
  onValueChange,
  disabled,
}: {
  label: string
  hint?: string
  options: ReadonlyArray<{ value: T; label: string }>
  value: T
  onValueChange: (value: T) => void
  disabled: boolean
}) {
  return (
    <div className="grid gap-1.5">
      <span aria-hidden="true" className="text-sm font-medium">
        {label}
      </span>
      <SegmentedControl<T>
        aria-label={label}
        value={value}
        onValueChange={(next) => next && onValueChange(next)}
        disabled={disabled}
        className="flex w-full"
      >
        <SegmentedControlIndicator />
        {options.map((option) => (
          <SegmentedControlItem
            key={option.value}
            value={option.value}
            className="flex-1 justify-center"
          >
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** Of each kind, so that all kinds are in view. Typing finds the others. */
const FEW = 8

/** What a search needs. `text` is null while the list is closed. */
function useSearch(text: string | null) {
  const q = useDeferredValue(text?.trim() ?? '')
  const params = { q, pageSize: FEW }
  const shared = { enabled: text !== null, placeholderData: keepPreviousData } as const
  return { q, params, shared }
}

interface Link extends GroupOption, LinkForm {}

/** One box for every place that a banner or a button can lead to. */
export function LinkField({
  value,
  onValueChange,
  ofButton = false,
  error,
  disabled,
}: {
  value: LinkForm
  onValueChange: (value: LinkForm) => void
  /** Nothing else can be clicked, so without a place there is no button. */
  ofButton?: boolean
  error?: string
  disabled: boolean
}) {
  const toLink = (link: LinkKind, target: Chosen | null = null): Link => {
    const kind = ofButton && link === 'none' ? m.website_no_button() : linkKindLabels[link]
    const chosen = pointsAtOne(link) ? `${kind}: ${m.website_no_target()}` : kind
    return { key: `${link} ${target?.id ?? ''}`, label: target?.title ?? chosen, link, target }
  }
  const fixedLinks = (['none', 'all', 'newest'] as const).map((link) => toLink(link))
  const [text, setText] = useState<string | null>(null)
  const { q, params, shared } = useSearch(text)
  const seesProducts = useCan('products.view')
  const ofProducts = { ...shared, enabled: shared.enabled && seesProducts }
  const categories = useQuery({ ...categoriesResource.queries.list(params), ...shared })
  const collections = useQuery({ ...collectionsResource.queries.list(params), ...ofProducts })
  const products = useQuery({ ...productsResource.queries.list(params), ...ofProducts })
  const pages = useQuery({ ...pagesResource.queries.list(params), ...shared })
  const searches = seesProducts ? [categories, collections, products, pages] : [categories, pages]
  const ofPage = value.link === 'page'
  const hint = ofButton
    ? ofPage
      ? m.website_button_page_hint()
      : m.website_button_hint()
    : ofPage
      ? m.website_target_page_hint()
      : m.website_target_hint()
  return (
    <GroupPicker
      label={ofButton ? m.website_button_link() : m.website_link()}
      hint={pointsAtOne(value.link) ? hint : undefined}
      error={error}
      placeholder={m.website_find_target()}
      value={toLink(value.link, value.target)}
      onValueChange={({ link, target }) => onValueChange({ link, target })}
      onSearch={setText}
      failed={searches.find(({ error: failed }) => failed)?.error ?? null}
      pending={searches.some(({ isPending }) => isPending)}
      groups={[
        { items: fixedLinks.filter(({ label }) => plain(label).includes(plain(q))) },
        {
          label: m.categories(),
          items: (categories.data?.items ?? []).map(({ id, name }) =>
            toLink('category', { id, title: name }),
          ),
        },
        {
          label: m.collections(),
          items: (collections.data?.items ?? []).map(({ id, title }) =>
            toLink('collection', { id, title }),
          ),
        },
        {
          label: m.products(),
          items: (products.data?.items ?? []).map(({ id, title }) =>
            toLink('product', { id, title }),
          ),
        },
        {
          label: m.website_pages(),
          items: (pages.data?.items ?? []).map((page) => {
            const { id, title } = page
            const state = pageStateOf(page)
            const note = state === 'visible' ? undefined : pageStateLabels[state]
            return { ...toLink('page', { id, title }), note }
          }),
        },
      ]}
      disabled={disabled}
    />
  )
}

interface CollectionChoice extends GroupOption {
  collection: Chosen | null
}
const toChoice = (collection: Chosen): CollectionChoice => ({
  key: String(collection.id),
  label: collection.title,
  collection,
})

export function CollectionField({
  value,
  onValueChange,
  hint,
  error,
  none,
  disabled,
}: {
  value: Chosen | null
  onValueChange: (value: Chosen | null) => void
  hint?: string
  error?: string
  /** What it means that none is chosen. Without this, one has to be. */
  none?: string
  disabled: boolean
}) {
  const [text, setText] = useState<string | null>(null)
  const { q, params, shared } = useSearch(text)
  const collections = useQuery({ ...collectionsResource.queries.list(params), ...shared })
  const without: CollectionChoice = { key: 'none', label: none ?? '', collection: null }
  return (
    <GroupPicker
      label={m.website_link_collection()}
      hint={hint}
      error={error}
      placeholder={m.website_find_collection()}
      value={value ? toChoice(value) : without}
      onValueChange={({ collection }) => onValueChange(collection)}
      onSearch={setText}
      failed={collections.error}
      pending={collections.isPending}
      groups={[
        { items: none !== undefined && plain(none).includes(plain(q)) ? [without] : [] },
        { items: (collections.data?.items ?? []).map(({ id, title }) => toChoice({ id, title })) },
      ]}
      disabled={disabled}
    />
  )
}
