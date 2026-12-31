import { useState } from 'react'

import { imageOf } from '../lib/images'
import type { ImageSize } from '../lib/images'
import { PhotoIcon } from './icons'

interface PhotoProps {
  id: string | null
  alt: string
  size: ImageSize
  /** The photo that people see first, which shouldn't wait for the others. */
  first?: boolean
  /** Lies on top of another one, and appears softly once it has arrived. */
  fade?: boolean
}

/** A product photo that fills the box around it, or a quiet sign that there is none. */
export function Photo({ id, alt, size, first, fade = false }: PhotoProps) {
  const [broken, setBroken] = useState<string>()
  const [ready, setReady] = useState(!fade)
  if (!id || broken === id) {
    // Over another photo, that one is better than a sign.
    return fade ? null : <NoPhoto />
  }
  return (
    <img
      {...imageOf(id, size)}
      alt={alt}
      width={600}
      height={750}
      loading={first ? 'eager' : 'lazy'}
      fetchPriority={first ? 'high' : 'auto'}
      decoding="async"
      onLoad={() => setReady(true)}
      onError={() => setBroken(id)}
      className={`size-full object-cover transition-opacity duration-200 motion-reduce:transition-none ${fade ? 'bg-tile' : ''} ${ready ? '' : 'opacity-0'}`}
    />
  )
}

export function NoPhoto() {
  return (
    <span className="@container flex size-full items-center justify-center text-ink opacity-25">
      <PhotoIcon width="clamp(1rem, 24cqw, 3rem)" height="auto" strokeWidth={1.2} />
    </span>
  )
}

/**
 * A photo that can change. The new one goes on top of the ones before it, so that nobody sees an
 * empty tile while it is on its way.
 */
export function ChangingPhoto({ id, alt, size, first }: Omit<PhotoProps, 'fade'>) {
  const [ids, setIds] = useState([id])
  if (ids.at(-1) !== id) setIds([...ids.filter((one) => one !== id), id])
  return ids.map((one) => (
    <div key={one} className="absolute inset-0">
      <Photo
        id={one}
        alt={one === id ? alt : ''}
        size={size}
        first={first || ids.length > 1}
        fade={ids.length > 1}
      />
    </div>
  ))
}
