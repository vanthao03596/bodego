import { Button } from '../../../components/button'
import { CheckboxField, TextField, TextareaField } from '../../../components/form-fields'
import { imageUrl } from '../../../features/products/model'
import {
  MAX_BANNERS,
  bannerLayoutLabels,
  bannerLayouts,
  linkText,
  newBanner,
} from '../../../features/website/model'
import type { BannerForm } from '../../../features/website/model'
import { counted } from '../../../lib/format'
import { m } from '../../../lib/text'
import { Choice, LinkField } from './website-fields'
import { WebsiteImageField } from './website-image'
import { PartList } from './website-parts'
import type { OpenPart, SettingsProps } from './website-parts'

const layoutOptions = bannerLayouts.map((value) => ({ value, label: bannerLayoutLabels[value] }))

/** The banners of a block, in order. The preview shows the one that is open. */
export function BannerSettings({ open, onOpen, ...props }: SettingsProps & OpenPart) {
  const { block, editor, problems, readOnly } = props
  return (
    <>
      <p className="text-sm text-muted-foreground">
        {m.website_banners_hint({ max: counted(MAX_BANNERS) })}
      </p>
      <PartList
        parts={block.banners}
        onPartsChange={(banners) => editor.setBlock(block.id, { banners })}
        look={(banner) => ({
          title: banner.title || m.website_untitled(),
          note: linkText(banner),
          hidden: !banner.visible,
          image: (
            <span className="aspect-12/7 w-14 shrink-0 overflow-hidden rounded-xs bg-muted">
              {banner.imageId && (
                <img src={imageUrl(banner.imageId)} alt="" className="size-full object-cover" />
              )}
            </span>
          ),
        })}
        label={m.website_order_of_banners()}
        most={MAX_BANNERS}
        addLabel={m.website_add_banner()}
        onNew={newBanner}
        error={problems.find(({ field }) => field === 'banners')?.message}
        {...{ open, onOpen, problems, readOnly }}
      >
        {(banner, onRemove) => <BannerFields {...props} banner={banner} onRemove={onRemove} />}
      </PartList>
    </>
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
    problems.find((one) => one.part === id && one.field === field)?.message
  const image = { onUploading, readOnly, disabled: readOnly }
  return (
    <>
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
    </>
  )
}
