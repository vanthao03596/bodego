import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import { Suspense, lazy, useId, useState } from 'react'

import { DateField } from '../../../components/date-field'
import {
  CheckboxGroup,
  ChoiceField,
  ErrorText,
  TextField,
  TextareaField,
} from '../../../components/form-fields'
import { Skeleton } from '../../../components/ui'
import { allCategoriesQuery } from '../../../features/categories/api'
import {
  isOver,
  pictureSideLabels,
  pictureSides,
  productCounts,
  productLookLabels,
  productLooks,
  productSourceLabels,
  productSources,
  wrongVideo,
} from '../../../features/website/model'
import type { BlockForm, Chosen } from '../../../features/website/model'
import { videoOf } from '../../../features/website/video'
import { formatCount } from '../../../lib/format'
import { m } from '../../../lib/text'
import { BannerSettings } from './website-banners'
import { Choice, CollectionField, LinkField } from './website-fields'
import { WebsiteImageField } from './website-image'
import { ItemsTitle, QuestionSettings, ReviewSettings } from './website-items'
import type { SettingsProps } from './website-parts'

// As large as the rest of the editor, and most pages have no article.
const RichTextField = lazy(() =>
  import('../../../features/media/rich-text-field').then((file) => ({
    default: file.RichTextField,
  })),
)

/** Everything that can be changed about one block. */
export function BlockSettings({
  part: open,
  onPart: onOpen,
  ...props
}: SettingsProps & {
  /** The banner, question or review that is open, by its id. */
  part: number | null
  onPart: (id: number | null) => void
}) {
  switch (props.block.type) {
    case 'banner':
      return <BannerSettings {...props} open={open} onOpen={onOpen} />
    case 'questions':
      return <QuestionSettings {...props} open={open} onOpen={onOpen} />
    case 'reviews':
      return <ReviewSettings {...props} open={open} onOpen={onOpen} />
    case 'video':
      return <VideoSettings {...props} />
    case 'countdown':
      return (
        <>
          <EndSettings {...props} />
          <WordSettings {...props} />
        </>
      )
    case 'collection':
      return (
        <CollectionField
          hint={m.website_collection_hint()}
          none={m.website_first_collection()}
          value={props.block.collection}
          onValueChange={(collection) => props.editor.setBlock(props.block.id, { collection })}
          disabled={props.readOnly}
        />
      )
    case 'categories':
      return <CategorySettings {...props} />
    case 'products':
      return <ProductSettings {...props} />
    case 'picture':
      return (
        <>
          <PictureSettings {...props} />
          <WordSettings {...props} />
        </>
      )
    case 'text':
      return <WordSettings {...props} />
    case 'article':
      return <ArticleSettings {...props} />
    case 'promises':
      return <PromiseSettings />
  }
}

function CategorySettings({ block, editor, problems, readOnly }: SettingsProps) {
  const id = useId()
  const { data } = useQuery(allCategoriesQuery)
  const { categories: chosen } = block
  const set = (categories: Array<Chosen> | null) => editor.setBlock(block.id, { categories })
  const loaded = (data?.items ?? []).map((one) => ({ id: one.id, title: one.name }))
  // Also those that didn't fit in what was loaded.
  const all = [
    ...loaded,
    ...(chosen ?? []).filter((one) => loaded.every((other) => other.id !== one.id)),
  ]
  return (
    <>
      <RadioGroup
        aria-label={m.website_which_categories()}
        value={chosen ? 'some' : 'all'}
        onValueChange={(next) => set(next === 'all' ? null : all)}
        disabled={readOnly || !data}
        className="grid gap-3"
      >
        {[
          {
            value: 'all',
            label: m.website_all_categories(),
            hint: m.website_all_categories_hint(),
          },
          {
            value: 'some',
            label: m.website_own_categories(),
            hint: m.website_own_categories_hint(),
          },
        ].map(({ value, label, hint }) => (
          <label key={value} htmlFor={`${id}-${value}`} className="flex items-start gap-2 text-sm">
            <Radio id={`${id}-${value}`} value={value} className="mt-0.5">
              <RadioIndicator />
            </Radio>
            <span>
              <span className="font-medium">{label}</span>
              <span className="block text-muted-foreground">{hint}</span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {chosen && (
        <fieldset disabled={readOnly} className="border-t border-border pt-4">
          <CheckboxGroup
            label={m.website_block_categories()}
            options={all.map(({ id: category, title }) => ({ id: category, name: title }))}
            value={chosen.map((one) => one.id)}
            onValueChange={(ids) => set(all.filter((one) => ids.includes(one.id)))}
            empty={m.website_no_categories()}
          />
        </fieldset>
      )}
      <ErrorText>{problems.find(({ field }) => field === 'categories')?.message}</ErrorText>
    </>
  )
}

function ProductSettings({ block, editor, problems, readOnly }: SettingsProps) {
  const { title, source, collection, look, count } = block
  const set = (...changes: [Parameters<typeof editor.setBlock>[1], string?]) =>
    editor.setBlock(block.id, ...changes)
  return (
    <>
      <TextField
        label={m.website_title()}
        hint={m.website_products_title_hint()}
        value={title}
        maxLength={100}
        autoComplete="off"
        disabled={readOnly}
        onChange={({ target }) => set({ title: target.value }, 'title')}
      />
      <ChoiceField
        label={m.website_products_from()}
        options={productSources}
        labels={productSourceLabels}
        value={source}
        onValueChange={(next) => next && set({ source: next })}
        disabled={readOnly}
      />
      {source === 'collection' && (
        <CollectionField
          error={problems.find(({ field }) => field === 'collection')?.message}
          value={collection}
          onValueChange={(next) => set({ collection: next })}
          disabled={readOnly}
        />
      )}
      <Choice
        label={m.website_products_look()}
        hint={look === 'band' ? m.website_look_band_hint() : undefined}
        options={productLooks.map((value) => ({ value, label: productLookLabels[value] }))}
        value={look}
        onValueChange={(next) => set({ look: next })}
        disabled={readOnly}
      />
      {look === 'grid' && (
        <Choice
          label={m.website_products_count()}
          options={productCounts.map((value) => ({
            value: String(value),
            label: formatCount(value),
          }))}
          value={String(count)}
          onValueChange={(next) => set({ count: Number(next) })}
          disabled={readOnly}
        />
      )}
    </>
  )
}

function PictureSettings({ block, editor, problems, onUploading, readOnly }: SettingsProps) {
  return (
    <>
      <WebsiteImageField
        label={m.image()}
        hint={m.website_picture_size()}
        error={problems.find(({ field }) => field === 'imageId')?.message}
        value={block.imageId}
        onValueChange={(imageId) => editor.setBlock(block.id, { imageId })}
        onUploading={onUploading}
        readOnly={readOnly}
        disabled={readOnly}
        className="aspect-4/3 max-h-44 w-full"
      />
      <Choice
        label={m.website_side()}
        hint={m.website_side_hint()}
        options={pictureSides.map((value) => ({ value, label: pictureSideLabels[value] }))}
        value={block.side}
        onValueChange={(side) => editor.setBlock(block.id, { side })}
        disabled={readOnly}
      />
    </>
  )
}

function WordSettings({ block, editor, problems, readOnly }: SettingsProps) {
  const { title, body, button, link } = block
  const wrong = (field: keyof BlockForm) => problems.find((one) => one.field === field)?.message
  return (
    <>
      <TextField
        label={m.website_title()}
        error={wrong('title')}
        value={title}
        maxLength={100}
        autoComplete="off"
        disabled={readOnly}
        onChange={({ target }) => editor.setBlock(block.id, { title: target.value }, 'title')}
      />
      <TextareaField
        label={m.website_body()}
        error={wrong('body')}
        rows={5}
        value={body}
        disabled={readOnly}
        onChange={({ target }) => editor.setBlock(block.id, { body: target.value }, 'body')}
      />
      <LinkField
        ofButton
        value={block}
        onValueChange={(next) => editor.setBlock(block.id, next)}
        error={wrong('target')}
        disabled={readOnly}
      />
      {link !== 'none' && (
        <TextField
          label={m.website_button()}
          placeholder={m.website_button_default()}
          value={button}
          maxLength={40}
          autoComplete="off"
          disabled={readOnly}
          onChange={({ target }) => editor.setBlock(block.id, { button: target.value }, 'button')}
        />
      )}
    </>
  )
}

function VideoSettings({ block, editor, problems, onUploading, readOnly }: SettingsProps) {
  const { video: address, imageId } = block
  // While someone types an address, it isn't one yet.
  const [left, setLeft] = useState(true)
  const video = videoOf(address)
  const problem = problems.find(({ field }) => field === 'video')?.message
  return (
    <>
      <div className="grid gap-1.5">
        <TextField
          label={m.website_video_link()}
          hint={m.website_video_hint()}
          error={problem ?? (left ? wrongVideo(address) : undefined)}
          value={address}
          autoComplete="off"
          inputMode="url"
          disabled={readOnly}
          onFocus={() => setLeft(false)}
          onBlur={() => setLeft(true)}
          onChange={({ target }) =>
            editor.setBlock(
              block.id,
              // The code for other websites is long, and all of it but the address means nothing here.
              {
                video: target.value.includes('<')
                  ? (videoOf(target.value)?.url ?? target.value)
                  : target.value,
              },
              'video',
            )
          }
        />
        {video && (
          <a
            href={video.url}
            target="_blank"
            rel="noreferrer"
            className="justify-self-start text-sm text-link hover:underline"
          >
            {m.website_video_open({ site: video.site })}
          </a>
        )}
      </div>
      <ItemsTitle block={block} editor={editor} readOnly={readOnly} />
      <WebsiteImageField
        label={m.website_video_cover()}
        hint={video?.stills.length ? m.website_video_cover_hint() : m.website_video_no_cover_hint()}
        value={imageId}
        onValueChange={(next) => editor.setBlock(block.id, { imageId: next })}
        onUploading={onUploading}
        readOnly={readOnly}
        disabled={readOnly}
        className={imageId ? 'aspect-video max-h-44 w-full' : 'w-full py-3'}
      />
    </>
  )
}

/** When a countdown ends. */
function EndSettings({ block, editor, problems, readOnly }: SettingsProps) {
  return (
    <>
      <DateField
        label={m.website_countdown_end()}
        hint={m.website_countdown_end_hint()}
        error={problems.find(({ field }) => field === 'endsAt')?.message}
        pickedTime="23:59"
        value={block.endsAt}
        onValueChange={(endsAt) => editor.setBlock(block.id, { endsAt }, 'endsAt')}
        disabled={readOnly}
      />
      {isOver(block) && (
        <p className="rounded-md bg-muted px-3 py-2.5 text-sm">{m.website_countdown_over_hint()}</p>
      )}
    </>
  )
}

function ArticleSettings({ block, editor, problems, readOnly }: SettingsProps) {
  return (
    <Suspense fallback={<Skeleton className="h-80" />}>
      <RichTextField
        inPage
        label={m.website_block_article()}
        value={block.html}
        onValueChange={(html) => editor.setBlock(block.id, { html }, 'html')}
        disabled={readOnly}
        error={problems.find(({ field }) => field === 'html')?.message}
      />
    </Suspense>
  )
}

/** Where the words of this block come from: there's nothing to change here. */
function PromiseSettings() {
  return (
    <>
      <p className="text-sm">{m.website_promises_info()}</p>
      <dl className="grid gap-3 text-sm">
        {(
          [
            { what: m.website_promises_delivery(), to: '/shipping', page: m.shipping() },
            { what: m.website_promises_returns(), to: '/return-policy', page: m.returns() },
            { what: m.website_promises_payment(), to: '/payments', page: m.payments() },
          ] as const
        ).map(({ what, to, page }) => (
          <div key={to}>
            <dt className="font-medium">{what}</dt>
            <dd>
              <Link to={to} className="text-link hover:underline">
                {page}
              </Link>
            </dd>
          </div>
        ))}
      </dl>
    </>
  )
}
