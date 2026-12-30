import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/lora/500.css'
import '@fontsource/nunito/400.css'
import '@fontsource/nunito/700.css'
import '@fontsource/playfair-display/500.css'
import '@fontsource/wix-madefor-display/500.css'
import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { Controller, useWatch } from 'react-hook-form'

import { ButtonAnchor } from '../../components/links'
import { FormFooter, FormSection } from '../../components/record'
import { toast } from '../../components/toaster'
import { ListSkeleton, PageHeader } from '../../components/ui'
import { pageTitle } from '../../config/app'
import { saveWebsiteSettings, websiteSettingsQuery } from '../../features/website/api'
import { toWebsiteForm, websiteFormSchema } from '../../features/website/model'
import { useCan } from '../../lib/auth/auth'
import { loadQuery } from '../../lib/route-loading'
import { m } from '../../lib/text'
import { useZodForm } from '../../lib/use-zod-form'
import { BannerSection } from './-components/website-banners'
import { WebsiteImageField } from './-components/website-image'
import { ColorSection, FontSection } from './-components/website-look'
import { WebsitePreview } from './-components/website-preview'

export const Route = createFileRoute('/_app/website')({
  loader: async ({ context }) => {
    await loadQuery(context.queryClient, websiteSettingsQuery)
  },
  head: () => ({ meta: [{ title: pageTitle(m.website()) }] }),
  pendingComponent: () => <ListSkeleton className="max-w-record" />,
  component: WebsitePage,
})

function WebsitePage() {
  const { data: settings } = useSuspenseQuery(websiteSettingsQuery)
  const canEdit = useCan('settings.edit')
  const save = useMutation(saveWebsiteSettings)
  const [uploads, setUploads] = useState(0)
  const [open, setOpen] = useState<number | null>(null)
  const {
    control,
    submit,
    discard,
    formState: { isDirty },
  } = useZodForm({
    schema: websiteFormSchema,
    values: toWebsiteForm(settings),
    record: settings,
    serverError: save.error,
    onSubmit: (values, _changes, reset, opened) =>
      save.mutate(
        { ...values, seen: opened },
        {
          onSuccess: (saved) => {
            reset(toWebsiteForm(saved))
            setOpen(null)
            toast.success(m.website_saved())
          },
        },
      ),
  })
  const [logoImageId, brandColor, groundColor, fonts, banners] = useWatch({
    control,
    name: ['logoImageId', 'brandColor', 'groundColor', 'fonts', 'banners'],
  })
  const disabled = save.isPending || !canEdit
  const shared = {
    control,
    disabled,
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
          <fieldset disabled={disabled} className="min-w-0 space-y-page">
            <BannerSection {...shared} open={open} onOpenChange={setOpen} />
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
                    disabled={disabled}
                    background={groundColor}
                    className="h-24 w-full max-w-xs"
                  />
                )}
              />
            </FormSection>
            <ColorSection control={control} />
            <FontSection control={control} />
          </fieldset>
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
