import { useEffect, useRef, useState } from 'react'

import { videoOf } from '../../../src/features/website/video'
import type { Block } from '../lib/shop'
import { m } from '../paraglide/messages'
import { PlayIcon } from './icons'

/** A video from another site. That site hears nothing of the customer until they play it. */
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
        className={`relative w-full overflow-hidden rounded-lg on-brand bg-(image:--band-image) bg-cover bg-center ${video.tall ? 'aspect-9/16 max-w-[22rem]' : 'aspect-video max-w-[64rem]'}`}
      >
        {playing === video.player ? (
          <Player address={video.player} title={title || m.video()} />
        ) : (
          <a
            href={video.url}
            target="_blank"
            rel="noreferrer"
            aria-label={title ? m.video_play_title({ title }) : m.video_play()}
            onClick={(event) => {
              event.preventDefault()
              setPlaying(video.player)
            }}
            className="group absolute inset-0 flex items-center justify-center"
          >
            {image || video.stills.length > 0 ? (
              <Cover
                key={image?.id ?? video.url}
                sources={image ? [`/images/${image.id}`] : video.stills}
                first={first}
              />
            ) : null}
            <span className="relative flex size-16 items-center justify-center rounded-full bg-background text-ink shadow-lg transition-[scale] duration-150 ease-out motion-safe:group-hover:scale-105 motion-safe:group-active:scale-95 md:size-20">
              <PlayIcon width="45%" height="45%" />
            </span>
          </a>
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
      allowFullScreen
      // YouTube plays nothing for a page that it doesn't know.
      referrerPolicy="strict-origin-when-cross-origin"
      className="absolute inset-0 size-full border-0 bg-black"
    />
  )
}

/** YouTube answers with a grey picture this wide for one that it doesn't have. */
const MISSING = 120

/** The first of the pictures that there is. */
function Cover({ sources, first }: { sources: Array<string>; first: boolean }) {
  const [index, setIndex] = useState(0)
  const image = useRef<HTMLImageElement>(null)
  const next = () => setIndex(index + 1)
  const check = () => {
    if (sources.length > 1 && image.current?.naturalWidth === MISSING) next()
  }
  // It may have arrived, or failed, before the page came to life.
  useEffect(() => {
    if (!image.current?.complete) return
    if (image.current.naturalWidth === 0) next()
    else check()
  })
  if (index >= sources.length) return null
  return (
    <img
      ref={image}
      src={sources[index]}
      alt=""
      loading={first ? 'eager' : 'lazy'}
      fetchPriority={first ? 'high' : 'auto'}
      decoding="async"
      onLoad={check}
      onError={next}
      className="absolute inset-0 size-full object-cover"
    />
  )
}
