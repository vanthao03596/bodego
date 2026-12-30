import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { Button } from '../src/components/button'
import {
  CategoriesIcon,
  CloseIcon,
  CollectionsIcon,
  CustomersIcon,
  DashboardIcon,
  InventoryIcon,
  OrdersIcon,
  PlusIcon,
  ProductsIcon,
  SettingsIcon,
} from '../src/components/icons'
import { Toaster, toast } from '../src/components/toaster'
import { Card, CardHeader } from '../src/components/ui'
import { ImagesIcon } from '../src/features/media/icons'
import { Library } from '../src/features/media/library'
import type { LibraryData } from '../src/features/media/library'
import type { MediaFile, Storage, Upload } from '../src/features/media/model'
import { MediaPicker } from '../src/features/media/picker'
import { startWithRegion } from '../src/lib/region'
import { cn } from '../src/lib/utils'
import './draft.css'
import { sampleFiles, sampleFolders } from './samples'

startWithRegion({
  country: 'VN',
  currency: 'VND',
  currencyDigits: 0,
  locale: 'vi-VN',
  language: 'vi',
  timezone: 'Asia/Ho_Chi_Minh',
  dateFormat: 'dd/MM/yyyy',
  timeFormat: '24h',
  taxName: 'VAT',
})

let next = 100

/** Stands in for the API: everything lives until the page is reloaded. */
function useSampleData(): LibraryData {
  const [files, setFiles] = useState(sampleFiles)
  const [folders, setFolders] = useState(sampleFolders)
  const [uploads, setUploads] = useState<Array<Upload>>([])
  const [storage, setStorage] = useState<Storage>('s3')
  const uploaded = useRef(new Map<string, string>())
  const count = (ids: ReadonlyArray<unknown>) => `${ids.length} ảnh`

  return {
    files,
    folders,
    uploads,
    storage,
    onStorageChange: setStorage,
    upload(added, folderId, onUploaded) {
      for (const [order, file] of added.entries()) {
        const key = next++
        // The API compares what's in the files. Here the same name and size will do.
        const known = uploaded.current.get(`${file.name}/${file.size}`)
        if (known && files.some((one) => one.id === known)) {
          setUploads((list) => [
            ...list,
            { key, name: file.name, progress: 100, existingId: known },
          ])
          onUploaded(known)
          continue
        }
        const id = `new-${key}`
        const url = URL.createObjectURL(file)
        setUploads((list) => [...list, { key, name: file.name, progress: 0 }])
        const picture = new Image()
        const update = (change: Partial<Upload>) =>
          setUploads((list) => list.map((one) => (one.key === key ? { ...one, ...change } : one)))
        picture.addEventListener('error', () => update({ error: 'Không đọc được ảnh này' }))
        picture.addEventListener('load', () => {
          let progress = 0
          const timer = setInterval(
            () => {
              progress += 12 + Math.random() * 14
              update({ progress: Math.min(100, progress) })
              if (progress < 100) return
              clearInterval(timer)
              setFiles((list) => [
                {
                  id,
                  name: file.name.replace(/\.[^.]+$/, ''),
                  url,
                  folderId,
                  width: picture.naturalWidth,
                  height: picture.naturalHeight,
                  size: file.size,
                  type: file.type,
                  createdAt: new Date().toISOString(),
                  createdBy: 'Thảo',
                  uses: [],
                },
                ...list,
              ])
              uploaded.current.set(`${file.name}/${file.size}`, id)
              onUploaded(id)
            },
            110 + order * 25,
          )
        })
        picture.src = url
      }
    },
    dismissUploads: () =>
      setUploads((list) => list.filter((one) => one.progress < 100 && !one.error)),
    move(ids, folderId) {
      setFiles((list) => list.map((file) => (ids.includes(file.id) ? { ...file, folderId } : file)))
      const name = folders.find(({ id }) => id === folderId)?.name
      toast.success(
        name ? `Đã chuyển ${count(ids)} vào “${name}”` : `Đã bỏ ${count(ids)} khỏi thư mục`,
      )
    },
    rename: (id, name) =>
      setFiles((list) => list.map((file) => (file.id === id ? { ...file, name } : file))),
    remove(ids) {
      setFiles((list) => list.filter((file) => !ids.includes(file.id)))
      toast.success(`Đã xóa ${count(ids)}`)
    },
    addFolder(name, parentId) {
      const id = next++
      setFolders((list) => [...list, { id, parentId, name }])
      return id
    },
    renameFolder: (id, name) =>
      setFolders((list) => list.map((folder) => (folder.id === id ? { ...folder, name } : folder))),
    removeFolder(id) {
      const parentId = folders.find((folder) => folder.id === id)?.parentId ?? null
      setFolders((list) =>
        list
          .filter((folder) => folder.id !== id)
          .map((folder) => (folder.parentId === id ? { ...folder, parentId } : folder)),
      )
      setFiles((list) =>
        list.map((file) => (file.folderId === id ? { ...file, folderId: parentId } : file)),
      )
      toast.success('Đã xóa thư mục')
    },
    saveCrop(file, blob, [width, height], replace) {
      const changed = {
        url: URL.createObjectURL(blob),
        width,
        height,
        size: blob.size,
        type: blob.type,
      }
      if (replace) {
        setFiles((list) => list.map((one) => (one.id === file.id ? { ...one, ...changed } : one)))
        toast.success('Đã thay ảnh')
      } else {
        const copy: MediaFile = {
          ...file,
          ...changed,
          id: `new-${next++}`,
          name: `${file.name} (đã cắt)`,
          createdAt: new Date().toISOString(),
          uses: [],
        }
        setFiles((list) => [copy, ...list])
        toast.success('Đã lưu thành ảnh mới')
      }
    },
  }
}

const menu = [
  { icon: DashboardIcon, label: 'Tổng quan' },
  { icon: OrdersIcon, label: 'Đơn hàng' },
  { icon: ProductsIcon, label: 'Sản phẩm', page: 'product' },
  { icon: ImagesIcon, label: 'Thư viện ảnh', page: 'media', sub: true },
  { icon: CollectionsIcon, label: 'Bộ sưu tập', sub: true },
  { icon: CategoriesIcon, label: 'Danh mục', sub: true },
  { icon: InventoryIcon, label: 'Kho hàng' },
  { icon: CustomersIcon, label: 'Khách hàng' },
  { icon: SettingsIcon, label: 'Cài đặt' },
] as const

function Draft() {
  const data = useSampleData()
  const [page, setPage] = useState<'media' | 'product'>('media')
  const [selected, setSelected] = useState<Array<string>>([])

  return (
    <div className="grid h-dvh grid-rows-[auto_minmax(0,1fr)] md:grid-cols-[14rem_minmax(0,1fr)] md:grid-rows-1">
      <aside className="flex min-w-0 flex-col border-border bg-surface max-md:border-b md:border-r md:px-3 md:py-3">
        <p className="hidden h-control items-center pl-2.5 text-sm font-semibold tracking-tight md:flex">
          Bodego
        </p>
        <nav aria-label="Chính" className="flex gap-1 p-2 md:mt-3 md:grid md:gap-0.5 md:p-0">
          {menu.map((entry) => {
            const { icon: Icon, label } = entry
            const to = 'page' in entry ? entry.page : undefined
            const sub = 'sub' in entry
            return (
              <Button
                key={label}
                variant="ghost"
                disabled={!to}
                aria-current={to === page ? 'page' : undefined}
                onClick={() => to && setPage(to)}
                className={cn(
                  'h-auto justify-start gap-2.5 px-2.5 py-1.5 text-muted-foreground disabled:opacity-100 pointer-coarse:py-3',
                  !to && 'max-md:hidden',
                  sub && 'md:pl-9 md:font-normal md:[&_svg]:hidden',
                  to === page && 'bg-muted text-foreground',
                )}
              >
                <Icon />
                {label}
              </Button>
            )
          })}
          <span className="ml-auto self-center pr-2 text-xs text-muted-foreground md:hidden">
            Bản nháp, dữ liệu mẫu
          </span>
        </nav>
        <p className="mt-auto hidden rounded-md bg-muted px-3 py-2.5 text-xs text-muted-foreground md:block">
          Bản nháp để xem thử, dùng dữ liệu mẫu. Tải lại trang là về như cũ. Bấm “Sản phẩm” để thử
          chọn ảnh từ thư viện.
        </p>
      </aside>

      {page === 'media' ? (
        <main className="flex min-h-0 min-w-0 flex-col gap-4 md:px-6 md:py-6">
          <h1 className="w-full px-4 pt-4 text-2xl font-semibold tracking-tight md:p-0">
            Thư viện ảnh
          </h1>
          <Card className="min-h-0 w-full flex-1 overflow-hidden max-md:rounded-none max-md:border-x-0 max-md:border-b-0">
            <Library data={data} selected={selected} onSelectedChange={setSelected} />
          </Card>
        </main>
      ) : (
        <Product data={data} />
      )}
      <Toaster />
    </div>
  )
}

function Product({ data }: { data: LibraryData }) {
  const [images, setImages] = useState(['sample-2', 'sample-3', 'sample-4'])
  const [picking, setPicking] = useState(false)
  return (
    <main className="min-h-0 space-y-page overflow-y-auto px-4 py-6 md:px-6">
      <h1 className="text-2xl font-semibold tracking-tight">Áo thun cotton cổ tròn</h1>
      <Card className="mx-0! max-w-3xl">
        <CardHeader
          title="Hình ảnh"
          actions={
            <Button onClick={() => setPicking(true)}>
              <ImagesIcon />
              Chọn từ thư viện
            </Button>
          }
        />
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-3 p-card">
          {images.map((id) => {
            const file = data.files.find((one) => one.id === id)
            if (!file) return null
            return (
              <li key={id} className="group/image relative">
                <img
                  src={file.url}
                  alt={file.name}
                  className="aspect-square w-full rounded-md border border-border object-cover"
                />
                <Button
                  size="sm"
                  aria-label={`Gỡ ${file.name}`}
                  onClick={() => setImages(images.filter((other) => other !== id))}
                  className="absolute! top-1 right-1 border-border bg-surface"
                >
                  <CloseIcon />
                </Button>
              </li>
            )
          })}
          <li>
            <Button
              onClick={() => setPicking(true)}
              className="aspect-square h-auto w-full flex-col border-dashed text-muted-foreground"
            >
              <PlusIcon />
              Thêm ảnh
            </Button>
          </li>
        </ul>
      </Card>
      {picking && (
        <MediaPicker
          data={data}
          title="Chọn ảnh cho sản phẩm"
          onPick={(ids) => {
            setImages((list) => [...new Set([...list, ...ids])])
            setPicking(false)
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </main>
  )
}

createRoot(document.getElementById('app')!).render(<Draft />)
