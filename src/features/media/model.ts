import { z } from 'zod'

import { formatCount } from '../../lib/format'
import { shopRegion } from '../../lib/region'
import { m } from '../../lib/text'

const imageFields = {
  id: z.string(),
  /** Without the ending of a file name. Empty for some from before images had names. */
  name: z.string(),
  folderId: z.number().int().nullable(),
  contentType: z.string(),
  /** In bytes. */
  size: z.number().int(),
  /** Zero until the server has measured one from before. */
  width: z.number().int(),
  height: z.number().int(),
  createdAt: z.string(),
  /** How many places show it. */
  uses: z.number().int(),
}
export const mediaImageSchema = z.object(imageFields)
export type MediaImage = z.infer<typeof mediaImageSchema>
/** What has to be known about an image to do something with many of them. */
export type Chosen = Pick<MediaImage, 'id' | 'name' | 'size' | 'uses'>

const mediaUseSchema = z.object({
  /** `description`: the one of a product. */
  kind: z.enum(['product', 'description', 'logo', 'banner', 'block', 'draft', 'schedule', 'page']),
  /** Of the product, or of the page of the shop's own. */
  id: z.number().int(),
  /** Of the product, the page, the banner or the block. */
  title: z.string(),
})
export type MediaUse = z.infer<typeof mediaUseSchema>

export const mediaDetailSchema = z.object({
  ...imageFields,
  createdBy: z.string(),
  /** The first 50. */
  usedBy: z.array(mediaUseSchema),
})

const folderSchema = z.object({
  id: z.number().int(),
  parentId: z.number().int().nullable(),
  name: z.string(),
  /** How many images are right in it. */
  count: z.number().int(),
})
export type Folder = z.infer<typeof folderSchema>
export const newFolderSchema = folderSchema

export const foldersSchema = z.object({
  folders: z.array(folderSchema),
  count: z.number().int(),
  size: z.number().int(),
  loose: z.number().int(),
  unused: z.number().int(),
  unusedSize: z.number().int(),
})
export type Folders = z.infer<typeof foldersSchema>

export const storageSchema = z.object({
  store: z.enum(['database', 'local', 's3']),
  /** The folder or bucket. */
  where: z.string(),
  /** How many images still have to be moved there. */
  waiting: z.number().int(),
  /** Those of them in a place that the server doesn't know anymore. */
  stuck: z.number().int(),
  works: z.boolean(),
})
export type Storage = z.infer<typeof storageSchema>

/** What is on screen: every image, those in no folder, those shown nowhere, or one folder. */
export type Place = 'all' | 'loose' | 'unused' | number

export const sorts = ['newest', 'oldest', 'name', 'size'] as const
export type Sort = (typeof sorts)[number]

/** The part of the library that is on screen, as the address of the page has it. */
export interface LibraryView {
  place: Place
  q: string
  sort: Sort
}
export const libraryViewSchema = z.object({
  place: z
    .union([z.enum(['all', 'loose', 'unused']), z.number().int().positive()])
    .default('all')
    .catch('all'),
  q: z.string().trim().max(100).default('').catch(''),
  sort: z.enum(sorts).default('newest').catch('newest'),
})
export const firstView: LibraryView = { place: 'all', q: '', sort: 'newest' }

/** "1,5 MB" */
export function formatSize(bytes: number) {
  const { decimal } = shopRegion().numbers
  if (bytes >= 1e9) return `${decimal.format(bytes / 1e9)} GB`
  if (bytes >= 1e6) return `${decimal.format(bytes / 1e6)} MB`
  return `${formatCount(Math.max(1, Math.round(bytes / 1e3)))} KB`
}

export const formatPixels = ({ width, height }: { width: number; height: number }) =>
  width > 0 ? `${width} × ${height}` : ''

const types: Record<string, [name: string, ending: string] | undefined> = {
  'image/webp': ['WebP', 'webp'],
  'image/jpeg': ['JPEG', 'jpg'],
  'image/png': ['PNG', 'png'],
  'image/gif': ['GIF', 'gif'],
}
export const typeName = (type: string) => types[type]?.[0] ?? type
export const nameOf = ({ name }: { name: string }) => name || m.media_unnamed()
/** For its file on someone's computer, where some characters can't be in a name. */
export const fileName = ({ name, contentType }: Pick<MediaImage, 'name' | 'contentType'>) =>
  `${nameOf({ name }).replaceAll(/[\\/:*?"<>|]/g, '-')}.${types[contentType]?.[1] ?? 'img'}`
/** What an uploaded file is called in the library. */
export const nameFrom = (file: File) =>
  file.name
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .normalize('NFC')
    .slice(0, 200)

/** From the top down to the folder. */
export function pathTo(folders: ReadonlyArray<Folder>, id: number | null): Array<Folder> {
  const folder = folders.find((one) => one.id === id)
  return folder ? [...pathTo(folders, folder.parentId), folder] : []
}

/** The folder and everything below it. */
export function within(folders: ReadonlyArray<Folder>, id: number): Array<Folder> {
  return folders
    .filter((one) => one.id === id)
    .concat(folders.filter((one) => one.parentId === id).flatMap((one) => within(folders, one.id)))
}

/** With the folders below it, so that a folder of folders doesn't look empty. */
export const countIn = (folders: ReadonlyArray<Folder>, id: number) =>
  within(folders, id).reduce((sum, { count }) => sum + count, 0)
