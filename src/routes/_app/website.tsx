import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/lora/500.css'
import '@fontsource/nunito/400.css'
import '@fontsource/nunito/700.css'
import '@fontsource/playfair-display/500.css'
import '@fontsource/wix-madefor-display/500.css'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useId, useState } from 'react'
import { flushSync } from 'react-dom'
import { Controller, useWatch } from 'react-hook-form'

import { ButtonAnchor } from '../../components/links'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { saveWebsiteSettings, websiteSettingsQuery } from '../../features/website/api'
import { toWebsiteForm, websiteFormSchema } from '../../features/website/model'
import { useCan } from '../../lib/auth/auth'
import { withSeen } from '../../lib/crud/seen'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'
import { useZodForm } from '../../lib/use-zod-form'
import { BannerSection } from './-components/website-banners'
import { WebsiteImageField } from './-components/website-image'
import { ColorSection, FontSection, ownColorsId } from './-components/website-look'
import { WebsitePreview } from './-components/website-preview'

export const Route = createFileRoute('/_app/website')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, websiteSettingsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.website()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-record" />,
  component: WebsitePage,
})

/** Not at once: what was just added takes a moment to be there. */
const goTo = (id: string) => setTimeout(() => document.getElementById(id)?.focus())

function WebsitePage() {
  const { data: settings } = useSuspenseQuery(websiteSettingsQuery)
  const canEdit = useCan('settings.edit')
  const save = useMutation(saveWebsiteSettings)
  const [uploads, setUploads] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const id = useId()
  /** Opens a banner that may be off the screen, and goes there. */
  const show = (index: number) => {
    flushSync(() => setOpen(index))
    goTo(`${id}-${index}`)
  }
  const {
    control,
    getValues,
    setValue,
    submit,
    discard,
    formState: { isDirty },
  } = useZodForm({
    schema: websiteFormSchema,
    values: toWebsiteForm(settings),
    record: settings,
    serverError: save.error,
    onSubmit: (_values, changes, reset, opened) =>
      save.mutate(withSeen(changes, opened), {
        onSuccess: (saved) => {
          reset(toWebsiteForm(saved))
          setOpen(null)
          toast.success(m.website_saved())
        },
      }),
    onInvalid: ({ banners: wrong }) => {
      const first = Array.isArray(wrong) ? wrong.findIndex((one) => one !== undefined) : -1
      if (first >= 0) show(first)
      else goTo(ownColorsId)
    },
  })
  const [logoImageId, brandColor, groundColor, fonts, banners] = useWatch({
    control,
    name: ['logoImageId', 'brandColor', 'groundColor', 'fonts', 'banners'],
  })
  const shared = {
    control,
    readOnly: !canEdit,
    disabled: save.isPending || !canEdit,
    onUploading: (uploading: boolean) => setUploads((count) => count + (uploading ? 1 : -1)),
  }

  return (
    <div className="max-w-record space-y-page">
      <PageHeader
        title={m.website()}
        description={m.website_what_customers_see()}
        actions={
          settings.webUrl && (
            <ButtonAnchor href={settings.webUrl} target="_blank" rel="noreferrer">
              {m.website_open()}
            </ButtonAnchor>
          )
        }
      />
      <form onSubmit={submit} noValidate>
        <div className="grid items-start gap-page lg:grid-cols-[minmax(0,1fr)_24rem]">
          <div className="min-w-0 space-y-page">
            <BannerSection
              {...shared}
              id={id}
              open={open}
              onOpenChange={setOpen}
              onShow={show}
              onImage={(banner, field, image) => {
                // By now, the one that it was uploaded for may have moved or be gone.
                const index = getValues('banners').findIndex((one) => one.id === banner)
                if (index < 0) return
                setValue(`banners.${index}.${field}`, image, {
                  shouldDirty: true,
                  shouldValidate: image !== null,
                })
              }}
            />
            <fieldset disabled={shared.disabled} className="min-w-0 space-y-page">
              <FormSection title={m.website_logo()}>
                <Controller
                  control={control}
                  name="logoImageId"
                  render={({ field: { value, onChange } }) => (
                    <WebsiteImageField
                      label={m.image()}
                      hint={m.website_logo_hint()}
                      value={value}
                      onValueChange={onChange}
                      onUploading={shared.onUploading}
                      readOnly={shared.readOnly}
                      disabled={shared.disabled}
                      background={groundColor}
                      className="h-24 w-full max-w-xs"
                    />
                  )}
                />
              </FormSection>
              <ColorSection control={control} />
              <FontSection control={control} />
            </fieldset>
          </div>
          <div className="lg:sticky lg:top-page">
            <WebsitePreview
              look={{ logoImageId, brandColor, groundColor, fonts, banners }}
              open={open}
            />
          </div>
        </div>
        <FormFooter
          needs="settings.edit"
          dirty={isDirty}
          saving={save.isPending}
          waiting={uploads > 0 && m.website_uploading()}
          error={save.error}
          submitLabel={m.save_changes()}
          onDiscard={discard}
        />
      </form>
    </div>
  )
}
