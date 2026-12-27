import { useState } from 'react'

interface PhotoProps {
  id: string | null
  alt: string
  className?: string
  /** The photo that people see first, which shouldn't wait for the others. */
  first?: boolean
}

/** A product photo that fills the box around it. Without one the box stays a plain tile. */
export function Photo({ id, alt, className = '', first }: PhotoProps) {
  const [broken, setBroken] = useState<string>()
  if (!id || broken === id) return null
  return (
    <img
      src={`/images/${id}`}
      alt={alt}
      width={600}
      height={720}
      loading={first ? 'eager' : 'lazy'}
      fetchPriority={first ? 'high' : 'auto'}
      decoding="async"
      onError={() => setBroken(id)}
      className={`size-full object-cover ${className}`}
    />
  )
}
