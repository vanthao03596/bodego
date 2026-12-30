import { createSettings } from '../../lib/crud/settings'
import { uploadImage } from '../products/api'
import { websiteSettingsSchema } from './model'
import type { WebsiteInput, WebsiteSettings } from './model'

export const { query: websiteSettingsQuery, save: saveWebsiteSettings } = createSettings<
  WebsiteSettings,
  Partial<WebsiteInput>
>('website-settings', websiteSettingsSchema)

/** For the logo and the banners. It takes the permission to change settings, not products. */
export const uploadWebsiteImage = (file: File) => uploadImage(file, '/website/images')
