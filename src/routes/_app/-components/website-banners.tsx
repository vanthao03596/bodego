import { useRef } from 'react'
import { flushSync } from 'react-dom'

import { Button } from '../../../components/button'
import { CheckboxField, ErrorText, TextField, TextareaField } from '../../../components/form-fields'
import { ChevronRightIcon, PlusIcon } from '../../../components/icons'
import { Grip, Sortable } from '../../../components/sortable'
import { Badge } from '../../../components/ui'
import { imageUrl } from '../../../features/products/model'
import type { WebsiteEditor } from '../../../features/website/editor'
import {
  MAX_BANNERS,
  bannerLayoutLabels,
  bannerLayouts,
  linkText,
  newBanner,
} from '../../../features/website/model'
import type { BannerForm, BlockForm, Problem } from '../../../features/website/model'
import { counted } from '../../../lib/format'
import { m } from '../../../lib/text'
import { cn } from '../../../lib/utils'
import { Choice, LinkField } from './website-fields'
import { WebsiteImageField } from './website-image'

const layoutOptions = bannerLayouts.map((value) => ({ value, label: bannerLayoutLabels[value] }))

/** What the settings of every kind of block need. */
export interface SettingsProps {
  block: BlockForm
  editor: Pick<WebsiteEditor, 'setBlock' | 'setBanner'>
  /** What is wrong with this block. */
  problems: ReadonlyArray<Problem>
  /** Saving has to wait until it's `false` again. */
  onUploading: (uploading: boolean) => void
  readOnly: boolean
}

/** The banners of a block, in order. The preview shows the one that is open. */
export function BannerSettings({
  open,
  onOpen,
  ...props
}: SettingsProps & {
  open: number | null
  onOpen: (id: number | null) => void
}) {
  const { block, editor, problems, readOnly } = props
  const { banners } = block
  const add = useRef<HTMLButtonElement>(null)
  const setBanners = (next: Array<BannerForm>) => editor.setBlock(block.id, { banners: next })
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {m.website_banners_hint({ max: counted(MAX_BANNERS) })}
      </p>
      <Sortable
        label={m.website_order_of_banners()}
        items={banners}
        itemKey={({ id }) => String(id)}
        itemLabel={({ title }) => title || m.website_untitled()}
        onReorder={setBanners}
        disabled={readOnly || banners.length < 2}
        className="grid grid-cols-[minmax(0,1fr)] gap-2 empty:hidden"
        itemClassName="rounded-md border border-border-strong"
      >
        {(banner) => (
          <>
            <BannerRow
              banner={banner}
              movable={!readOnly && banners.length > 1}
              incomplete={problems.some((one) => one.banner === banner.id)}
              open={banner.id === open}
              onOpenChange={(opened) => onOpen(opened ? banner.id : null)}
            />
            {banner.id === open && (
              <BannerFields
                {...props}
                banner={banner}
                onRemove={() => {
                  flushSync(() => {
                    setBanners(banners.filter(({ id }) => id !== banner.id))
                    onOpen(null)
                  })
                  add.current?.focus()
                }}
              />
            )}
          </>
        )}
      </Sortable>
      <ErrorText>{problems.find(({ field }) => field === 'banners')?.message}</ErrorText>
      {!readOnly && (
        <Button
          ref={add}
          className="justify-self-start"
          disabled={banners.length >= MAX_BANNERS}
          onClick={() => {
            const banner = newBanner()
            setBanners([...banners, banner])
            onOpen(banner.id)
          }}
        >
          <PlusIcon />
          {m.website_add_banner()}
        </Button>
      )}
    </>
  )
}

function BannerRow({
  banner,
  movable,
  incomplete,
  open,
  onOpenChange,
}: {
  banner: BannerForm
  movable: boolean
  incomplete: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const title = banner.title || m.website_untitled()
  return (
    <div className="flex items-center gap-1 p-1.5">
      {movable && <Grip label={m.drag_name({ name: title })} className="shrink-0" />}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-sm p-1 text-start"
      >
        <span
          className={cn(
            'aspect-12/7 w-14 shrink-0 overflow-hidden rounded-xs bg-muted',
            !banner.visible && 'opacity-50',
          )}
        >
          {banner.imageId && (
            <img src={imageUrl(banner.imageId)} alt="" className="size-full object-cover" />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          <span className="block truncate text-xs text-muted-foreground">{linkText(banner)}</span>
        </span>
        {incomplete && <Badge tone="red">{m.website_incomplete()}</Badge>}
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
  banner,
  editor,
  problems,
  onUploading,
  readOnly,
  onRemove,
}: SettingsProps & { banner: BannerForm; onRemove: () => void }) {
  const { id, layout } = banner
  const picture = layout === 'picture'
  const set = (changes: Partial<BannerForm>, field?: string) => editor.setBanner(id, changes, field)
  const wrong = (field: keyof BannerForm) =>
    problems.find((one) => one.banner === id && one.field === field)?.message
  const image = { onUploading, readOnly, disabled: readOnly }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t border-border-strong p-3">
      <Choice
        label={m.website_layout()}
        hint={picture ? m.website_layout_picture_hint() : m.website_layout_split_hint()}
        options={layoutOptions}
        value={layout}
        onValueChange={(next) => set({ layout: next })}
        disabled={readOnly}
      />
      <WebsiteImageField
        {...image}
        label={m.image()}
        hint={m.website_image_size({ size: picture ? '1920 x 800' : '1500 x 1000' })}
        error={wrong('imageId')}
        value={banner.imageId}
        onValueChange={(imageId) => set({ imageId })}
        className={picture ? 'aspect-12/5' : 'aspect-3/2 max-h-40 w-full'}
      />
      <WebsiteImageField
        {...image}
        label={m.website_phone_image()}
        hint={picture ? m.website_phone_picture_hint() : m.website_phone_image_hint()}
        value={banner.phoneImageId}
        onValueChange={(phoneImageId) => set({ phoneImageId })}
        className={banner.phoneImageId ? 'h-40 w-full' : 'w-full py-3'}
      />
      <TextField
        label={picture ? m.website_picture_says() : m.website_title()}
        hint={picture ? m.website_picture_says_hint() : undefined}
        error={wrong('title')}
        value={banner.title}
        maxLength={100}
        autoComplete="off"
        disabled={readOnly}
        onChange={({ target }) => set({ title: target.value }, 'title')}
      />
      {!picture && (
        <TextareaField
          label={m.description()}
          rows={2}
          value={banner.body}
          maxLength={300}
          disabled={readOnly}
          onChange={({ target }) => set({ body: target.value }, 'body')}
        />
      )}
      <LinkField value={banner} onValueChange={set} error={wrong('target')} disabled={readOnly} />
      {!picture && banner.link !== 'none' && (
        <TextField
          label={m.website_button()}
          placeholder={m.website_button_default()}
          value={banner.button}
          maxLength={40}
          autoComplete="off"
          disabled={readOnly}
          onChange={({ target }) => set({ button: target.value }, 'button')}
        />
      )}
      <CheckboxField
        label={m.website_visible()}
        checked={banner.visible}
        onCheckedChange={(visible) => set({ visible })}
        disabled={readOnly}
      />
      {!readOnly && (
        <Button variant="danger" className="justify-self-start" onClick={onRemove}>
          {m.website_delete_banner()}
        </Button>
      )}
    </div>
  )
}
