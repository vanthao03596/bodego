import { createSettings } from '../../lib/crud/settings'
import { websiteSettingsSchema } from './model'
import type { WebsiteInput, WebsiteSettings } from './model'

export const { query: websiteSettingsQuery, save: saveWebsiteSettings } = createSettings<
  WebsiteSettings,
  Partial<WebsiteInput>
>('website-settings', websiteSettingsSchema)
