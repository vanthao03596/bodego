import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { errorMessage } from '../../../../lib/utils'
import { refreshImages, uploadImage } from '../../../../features/media/api'
import type { ProductImage } from '../../../../features/products/model'

export interface ImageUpload {
  key: number
  file: File
  state: 'waiting' | 'uploading' | 'failed'
  error?: string
}

/** Uploads images at once, before the form is saved, and hands over each one that's ready. */
export function useImageUploads({
  onImage,
  onUploading,
}: {
  onImage: (image: ProductImage) => void
  onUploading: (uploading: boolean) => void
}) {
  const client = useQueryClient()
  const [uploads, setUploads] = useState<ReadonlyArray<ImageUpload>>([])
  const queue = useRef<Array<ImageUpload>>([])
  const running = useRef(false)
  const lastKey = useRef(0)

  const update = (key: number, changes: Partial<ImageUpload>) =>
    setUploads((now) =>
      now.map((upload) => (upload.key === key ? { ...upload, ...changes } : upload)),
    )
  const dismiss = (key: number) => {
    queue.current = queue.current.filter((upload) => upload.key !== key)
    setUploads((now) => now.filter((upload) => upload.key !== key))
  }

  // One at a time: decoding many large photos at once can crash a phone's browser.
  const run = async () => {
    if (running.current) return
    running.current = true
    onUploading(true)
    for (let next = queue.current.shift(); next; next = queue.current.shift()) {
      const { key, file } = next
      update(key, { state: 'uploading' })
      try {
        const { id } = await uploadImage(file)
        dismiss(key)
        onImage({ id, alt: '' })
      } catch (cause) {
        update(key, { state: 'failed', error: errorMessage(cause) })
      }
    }
    running.current = false
    onUploading(false)
    void refreshImages(client)
  }

  return {
    uploads,
    busy: uploads.some(({ state }) => state !== 'failed'),
    add: (files: ReadonlyArray<File>) => {
      const added = files.map((file): ImageUpload => ({
        key: ++lastKey.current,
        file,
        state: 'waiting',
      }))
      queue.current.push(...added)
      setUploads((now) => [...now, ...added])
      void run()
    },
    retry: (upload: ImageUpload) => {
      update(upload.key, { state: 'waiting', error: undefined })
      queue.current.push(upload)
      void run()
    },
    dismiss,
  }
}
