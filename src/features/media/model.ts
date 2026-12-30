export interface Folder {
  id: number
  parentId: number | null
  name: string
}

export interface MediaUse {
  kind: 'product' | 'website'
  label: string
}

export interface MediaFile {
  id: string
  name: string
  url: string
  folderId: number | null
  width: number
  height: number
  /** Bytes. */
  size: number
  type: string
  createdAt: string
  createdBy: string
  uses: Array<MediaUse>
}

export interface Upload {
  key: number
  name: string
  progress: number
  error?: string
  /** The same picture was there already. */
  existingId?: string
}

/** What is on screen: every file, those in no folder, those shown nowhere, or one folder. */
export type Place = 'all' | 'loose' | 'unused' | number

export type Sort = 'newest' | 'oldest' | 'name' | 'size'

export const formatSize = (bytes: number) =>
  bytes >= 1e9
    ? `${(bytes / 1e9).toLocaleString('vi', { maximumFractionDigits: 1 })} GB`
    : bytes >= 1e6
      ? `${(bytes / 1e6).toLocaleString('vi', { maximumFractionDigits: 1 })} MB`
      : `${Math.max(1, Math.round(bytes / 1e3)).toLocaleString('vi')} KB`

export const typeName = (type: string) =>
  ({ 'image/webp': 'WebP', 'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/gif': 'GIF' })[type] ??
  'SVG'

/** From the top down to the folder. */
export function pathTo(folders: ReadonlyArray<Folder>, id: number): Array<Folder> {
  const folder = folders.find((one) => one.id === id)
  if (!folder) return []
  return [...(folder.parentId === null ? [] : pathTo(folders, folder.parentId)), folder]
}

/** The folder and everything below it. */
export function within(folders: ReadonlyArray<Folder>, id: number): Array<number> {
  return [
    id,
    ...folders.filter((one) => one.parentId === id).flatMap((one) => within(folders, one.id)),
  ]
}

export type Storage = 's3' | 'local'
