import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio'
import type { ReactNode } from 'react'
import { Controller, useController, useFieldArray, useFormState, useWatch } from 'react-hook-form'
import type { Control } from 'react-hook-form'

import { Button } from '../../../components/button'
import {
  ChoiceField,
  ErrorText,
  FormCheckboxField,
  TextField,
  TextareaField,
} from '../../../components/form-fields'
import { ChevronRightIcon, PlusIcon } from '../../../components/icons'
import { FormSection } from '../../../components/record'
import { PickedList, SearchPicker } from '../../../components/search-picker'
import { Grip, Sortable } from '../../../components/sortable'
import { Badge } from '../../../components/ui'
import { categoriesResource } from '../../../features/categories/api'
import { collectionsResource } from '../../../features/collections/api'
import { productSearch } from '../../../features/products/api'
import { imageUrl } from '../../../features/products/model'
import {
  bannerLayoutLabels,
  bannerLayouts,
  linkKindLabels,
  linkKinds,
  MAX_BANNERS,
  newBanner,
  pointsAtOne,
} from '../../../features/website/model'
import type {
  BannerForm,
  LinkKind,
  WebsiteForm,
  WebsiteInput,
} from '../../../features/website/model'
import { m } from '../../../lib/text'
import { cn } from '../../../lib/utils'
import { WebsiteImageField } from './website-image'

type FormControl = Control<WebsiteForm, unknown, WebsiteInput>

interface Shared {
  control: FormControl
  onUploading: (uploading: boolean) => void
  disabled: boolean
}

/** The banners of the home page, in order. One of them can be open, and the preview shows that one. */
export function BannerSection({
  open,
  onOpenChange,
  ...shared
}: Shared & { open: number | null; onOpenChange: (index: number | null) => void }) {
  const { control, disabled } = shared
  const { fields, append, remove, move } = useFieldArray({
    control,
    name: 'banners',
    keyName: 'key',
  })
  const banners = useWatch({ control, name: 'banners' })
  const rows = fields.flatMap(({ key }, index) =>
    index < banners.length ? [{ key, index, banner: banners[index] }] : [],
  )
  return (
    <FormSection title={m.website_banners()} description={m.website_banners_hint()}>
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">{m.website_no_banners()}</p>
      )}
      <Sortable
        label={m.website_order_of_banners()}
        items={rows}
        itemKey={({ key }) => key}
        itemLabel={({ banner }) => banner.title || m.website_untitled()}
        onReorder={(next) => {
          // One of them moved: up to the first place that changed, or down from there.
          const first = next.findIndex(({ index }, place) => index !== place)
          if (first < 0) return
          const down = next[first].index === first + 1
          const to = next.findIndex(({ index }) => index === first)
          move(down ? first : next[first].index, down ? to : first)
          if (open !== null) onOpenChange(next.findIndex(({ index }) => index === open))
        }}
        disabled={disabled || rows.length < 2}
        className="grid grid-cols-[minmax(0,1fr)] gap-2 empty:hidden"
        itemClassName="rounded-md border border-border-strong"
      >
        {({ banner, index }) => (
          <>
            <BannerRow
              banner={banner}
              movable={!disabled && rows.length > 1}
              open={open === index}
              onOpenChange={(opened) => onOpenChange(opened ? index : null)}
              wrong={<Problem control={control} index={index} />}
            />
            {open === index && (
              <BannerFields
                {...shared}
                index={index}
                banner={banner}
                onRemove={() => {
                  onOpenChange(null)
                  remove(index)
                }}
              />
            )}
          </>
        )}
      </Sortable>
      {!disabled && (
        <Button
          className="justify-self-start"
          disabled={rows.length >= MAX_BANNERS}
          onClick={() => {
            append(newBanner, { shouldFocus: false })
            onOpenChange(rows.length)
          }}
        >
          <PlusIcon />
          {m.website_add_banner()}
        </Button>
      )}
    </FormSection>
  )
}

/** Says that something is wrong with a banner that may be closed. */
function Problem({ control, index }: { control: FormControl; index: number }) {
  const { errors } = useFormState({ control })
  return errors.banners?.[index] && <Badge tone="red">{m.website_banner_incomplete()}</Badge>
}

function BannerRow({
  banner,
  movable,
  open,
  onOpenChange,
  wrong,
}: {
  banner: BannerForm
  movable: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  wrong: ReactNode
}) {
  return (
    <div className="flex items-center gap-2 p-2">
      {movable && <Grip label={m.drag_name({ name: banner.title || m.website_untitled() })} />}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-sm text-start"
      >
        <span
          className={cn(
            'aspect-12/5 w-20 shrink-0 overflow-hidden rounded-sm bg-muted',
            !banner.visible && 'opacity-50',
          )}
        >
          {banner.imageId && (
            <img src={imageUrl(banner.imageId)} alt="" className="size-full object-cover" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">
            {banner.title || m.website_untitled()}
          </span>
          <span className="block truncate text-xs text-muted-foreground">
            {linkKindLabels[banner.link]}
            {pointsAtOne(banner.link) && banner.target && `: ${banner.target.title}`}
          </span>
        </span>
        {wrong}
        {!banner.visible && <Badge>{m.website_hidden()}</Badge>}
        <ChevronRightIcon
          className={cn(
            'size-4 shrink-0 transition-[rotate] motion-reduce:transition-none',
            open ? '-rotate-90' : 'rotate-90',
          )}
        />
      </button>
    </div>
  )
}

function BannerFields({
  control,
  index,
  banner,
  onUploading,
  disabled,
  onRemove,
}: Shared & { index: number; banner: BannerForm; onRemove: () => void }) {
  const { errors } = useFormState({ control })
  const wrong = errors.banners?.[index]
  const at = `banners.${index}` as const
  const picture = banner.layout === 'picture'
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t border-border-strong p-4">
      <Controller
        control={control}
        name={`${at}.layout`}
        render={({ field: { value, onChange } }) => (
          <RadioGroup
            aria-label={m.website_layout()}
            value={value}
            onValueChange={onChange}
            className="grid gap-3 sm:grid-cols-2"
          >
            {bannerLayouts.map((layout) => (
              <label
                key={layout}
                htmlFor={`${at}-${layout}`}
                className="flex items-start gap-2 text-sm"
              >
                <Radio id={`${at}-${layout}`} value={layout} className="mt-0.5">
                  <RadioIndicator />
                </Radio>
                <span>
                  <span className="font-medium">{bannerLayoutLabels[layout]}</span>
                  <span className="block text-muted-foreground">
                    {layout === 'split'
                      ? m.website_layout_split_hint()
                      : m.website_layout_picture_hint()}
                  </span>
                </span>
              </label>
            ))}
          </RadioGroup>
        )}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={control}
          name={`${at}.imageId`}
          render={({ field: { value, onChange } }) => (
            <WebsiteImageField
              label={m.image()}
              hint={m.website_image_size({ size: picture ? '1920 x 800' : '1500 x 1000' })}
              error={wrong?.imageId?.message}
              value={value}
              onValueChange={onChange}
              onUploading={onUploading}
              disabled={disabled}
              className={picture ? 'aspect-12/5' : 'aspect-3/2 max-h-40 w-full'}
            />
          )}
        />
        <Controller
          control={control}
          name={`${at}.phoneImageId`}
          render={({ field: { value, onChange } }) => (
            <WebsiteImageField
              label={m.website_phone_image()}
              hint={picture ? m.website_phone_picture_hint() : m.website_phone_image_hint()}
              value={value}
              onValueChange={onChange}
              onUploading={onUploading}
              disabled={disabled}
              className="h-40 w-full"
            />
          )}
        />
      </div>
      <TextField
        label={picture ? m.website_picture_says() : m.website_title()}
        hint={picture ? m.website_picture_says_hint() : undefined}
        autoComplete="off"
        error={wrong?.title?.message}
        {...control.register(`${at}.title`)}
      />
      {!picture && (
        <TextareaField
          label={m.description()}
          rows={2}
          error={wrong?.body?.message}
          {...control.register(`${at}.body`)}
        />
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <LinkFields control={control} at={at} error={wrong?.target?.message} />
        {!picture && banner.link !== 'none' && (
          <TextField
            label={m.website_button()}
            placeholder={m.website_button_default()}
            autoComplete="off"
            error={wrong?.button?.message}
            {...control.register(`${at}.button`)}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FormCheckboxField control={control} name={`${at}.visible`} label={m.website_visible()} />
        {!disabled && (
          <Button variant="danger" onClick={onRemove}>
            {m.website_delete_banner()}
          </Button>
        )}
      </div>
    </div>
  )
}

function LinkFields({
  control,
  at,
  error,
}: {
  control: FormControl
  at: `banners.${number}`
  error?: string
}) {
  const link = useController({ control, name: `${at}.link` }).field
  const target = useController({ control, name: `${at}.target` }).field
  const { onChange, ...rest } = link
  return (
    <>
      <ChoiceField
        label={m.website_link()}
        options={linkKinds}
        labels={linkKindLabels}
        onValueChange={(next) => {
          onChange(next)
          target.onChange(null)
        }}
        {...rest}
      />
      {pointsAtOne(link.value) && (
        <LinkTarget
          kind={link.value}
          value={target.value}
          onValueChange={target.onChange}
          error={error}
        />
      )}
    </>
  )
}

/** The category, collection or product that a banner leads to. */
function LinkTarget({
  kind,
  value,
  onValueChange,
  error,
}: {
  kind: LinkKind
  value: BannerForm['target']
  onValueChange: (target: BannerForm['target']) => void
  error?: string
}) {
  if (value) {
    return (
      <div className="grid content-start gap-1.5">
        <span className="text-sm font-medium">{linkKindLabels[kind]}</span>
        <PickedList
          items={[value]}
          option={({ id, title }) => ({ key: String(id), label: title })}
          onRemove={() => onValueChange(null)}
        />
        <ErrorText>{error}</ErrorText>
      </div>
    )
  }
  const shared = { label: linkKindLabels[kind], placeholder: m.website_find_target(), error }
  if (kind === 'category') {
    return (
      <SearchPicker
        {...shared}
        query={(q) => categoriesResource.queries.list({ q, pageSize: 25 })}
        items={(page) => page.items}
        option={({ id, name }) => ({ key: String(id), label: name })}
        onPick={({ id, name }) => onValueChange({ id, title: name })}
      />
    )
  }
  if (kind === 'collection') {
    return (
      <SearchPicker
        {...shared}
        query={(q) => collectionsResource.queries.list({ q, pageSize: 25 })}
        items={(page) => page.items}
        option={({ id, title }) => ({ key: String(id), label: title })}
        onPick={({ id, title }) => onValueChange({ id, title })}
      />
    )
  }
  return (
    <SearchPicker
      {...shared}
      query={productSearch}
      items={(page) => page.items}
      option={({ id, title }) => ({ key: String(id), label: title })}
      onPick={({ id, title }) => onValueChange({ id, title })}
    />
  )
}
