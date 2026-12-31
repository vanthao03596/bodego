import { useEffect, useRef, useState } from 'react'

import { videoOf } from '../../../src/features/website/video'
import type { Video } from '../../../src/features/website/video'
import { imageOf } from '../lib/images'
import type { Block } from '../lib/shop'
import { m } from '../paraglide/messages'
import { PlayIcon } from './icons'

/** A video from another site. That site gets no word of the customer until they play it. */
export function VideoBlock({ block, first }: { block: Block; first: boolean }) {
  const { title, image } = block
  const video = videoOf(block.video)
  const [playing, setPlaying] = useState<string>()
  if (!video) return null
  return (
    <section className="shell flex flex-col items-center gap-4 md:gap-6">
      {title && (
        <h2 className="heading max-w-[60rem] text-center text-[1.75rem] text-balance md:text-[2.5rem]">
          {title}
        </h2>
      )}
      <div
        className={`relative w-full overflow-hidden rounded-lg bg-tile ${video.tall ? 'aspect-9/16 max-w-[22rem]' : 'aspect-video max-w-[64rem]'}`}
      >
        {playing === video.player ? (
          <Player address={video.player} title={title || m.video()} />
        ) : (
          <Cover
            key={image?.id ?? video.url}
            video={video}
            pictures={image ? [imageOf(image.id, 'large')] : video.stills.map((src) => ({ src }))}
            title={title}
            first={first}
            onPlay={() => setPlaying(video.player)}
          />
        )}
      </div>
    </section>
  )
}

function Player({ address, title }: { address: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  // It takes the place of the link that was pressed.
  useEffect(() => frame.current?.focus(), [])
  return (
    <iframe
      ref={frame}
      src={address}
      title={title}
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      // YouTube plays nothing for a page that doesn't say who it is.
      referrerPolicy="strict-origin-when-cross-origin"
      className="absolute inset-0 size-full border-0 bg-black"
    />
  )
}

/** YouTube has a grey picture this wide for one that it doesn't have. */
const MISSING = 120

interface CoverProps {
  video: Video
  /** The first one that there is covers it, or else the shop's fabric. */
  pictures: Array<{ src: string; srcSet?: string; sizes?: string }>
  title: string
  first: boolean
  onPlay: () => void
}

/** What people press to play it. Without scripts, it's a link to where the video is. */
function Cover({ video, pictures, title, first, onPlay }: CoverProps) {
  const [index, setIndex] = useState(0)
  const image = useRef<HTMLImageElement>(null)
  const picture = pictures.at(index)
  const next = () => setIndex(index + 1)
  const check = () => {
    if (pictures.length > 1 && image.current?.naturalWidth === MISSING) next()
  }
  // It may have arrived, or failed, before the page came to life.
  useEffect(() => {
    if (!image.current?.complete) return
    if (image.current.naturalWidth === 0) next()
    else check()
  })
  return (
    <a
      href={video.url}
      target="_blank"
      rel="noreferrer"
      aria-label={title ? m.video_play_title({ title }) : m.video_play()}
      onClick={(event) => {
        event.preventDefault()
        onPlay()
      }}
      className={`group absolute inset-0 flex items-center justify-center rounded-lg -outline-offset-4 ${picture ? '' : 'on-brand bg-(image:--band-image) bg-cover bg-center'}`}
    >
      {picture && (
        <img
          ref={image}
          {...picture}
          alt=""
          loading={first ? 'eager' : 'lazy'}
          fetchPriority={first ? 'high' : 'auto'}
          decoding="async"
          onLoad={check}
          onError={next}
          className="absolute inset-0 size-full object-cover"
        />
      )}
      <span
        className={`relative flex size-16 items-center justify-center rounded-full shadow-lg transition-[scale] duration-150 ease-out motion-safe:group-hover:scale-105 motion-safe:group-active:scale-95 md:size-20 ${picture ? 'bg-primary text-primary-foreground' : 'bg-background text-ink'}`}
      >
        <PlayIcon width="45%" height="45%" />
      </span>
    </a>
  )
}
