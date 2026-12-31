import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

import { shortcutOf } from '../../../src/features/website/preview'
import type { FromPreview, ToPreview } from '../../../src/features/website/preview'
import { articleColumn } from '../components/article'
import { Footer } from '../components/footer'
import { Header } from '../components/header'
import { HomeBlock, PageTitle, homeLook } from '../components/home'
import { pageHead } from '../lib/head'
import { isEmpty } from '../lib/home'
import { lookStyles } from '../lib/look'
import { toPreviewSchema } from '../lib/preview'
import type { Shop } from '../lib/shop'
import { useShelves } from '../lib/use-shelves'
import { useShop } from '../lib/use-shop'
import styles from '../preview.css?url'
import { getPanel } from '../shop/shop.functions'

/**
 * The home page, or one of the shop's own, while staff put it together, for the frame in the panel. It draws what the panel
 * tells it, and tells the panel what was clicked. By itself it shows nothing.
 */
export const Route = createFileRoute('/xem-truoc')({
  loader: () => getPanel(),
  staleTime: Infinity,
  // Browsers go by this one and leave out the x-frame-options that every page has: see vite.config.ts.
  headers: ({ loaderData }) => ({
    'content-security-policy': `frame-ancestors ${loaderData ?? "'none'"}`,
  }),
  head: ({ matches }) => {
    const head = pageHead(matches, { title: undefined, path: '/xem-truoc', hidden: true })
    return { ...head, links: [...head.links, { rel: 'stylesheet', href: styles }] }
  },
  component: Preview,
})

/** What goes through banners and opens questions still works, on a page where nothing else does. */
const works =
  '[data-slot="carousel-indicator"], [data-slot="carousel-next"], [data-slot="carousel-previous"], summary'

function Preview() {
  const panel = Route.useLoaderData()
  const about = useShop()
  const [state, setState] = useState<ToPreview>()

  useEffect(() => {
    const tell = (message: FromPreview) => window.parent.postMessage(message, panel)
    const onMessage = ({ source, origin, data }: MessageEvent<unknown>) => {
      if (source !== window.parent || origin !== panel) return
      const message = toPreviewSchema.safeParse(data)
      if (message.success) setState(message.data)
    }
    const onClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return
      const add = event.target.closest<HTMLElement>('[data-add]')
      const block = event.target.closest<HTMLElement>('[data-block]')
      if (!event.target.closest(works)) {
        event.preventDefault()
        event.stopPropagation()
      }
      if (add) {
        const { add: after } = add.dataset
        tell({ from: 'preview', type: 'add', after: after ? Number(after) : null })
      } else if (block) {
        tell({ from: 'preview', type: 'choose', block: Number(block.dataset.block) })
      } else if (event.target.closest('[data-title]')) {
        tell({ from: 'preview', type: 'choose', block: 'title' })
      } else if (event.target.closest('header')) {
        tell({ from: 'preview', type: 'choose', block: 'look' })
      }
    }
    const onKey = (event: KeyboardEvent) => {
      const key = shortcutOf(event)
      if (!key) return
      event.preventDefault()
      tell({ from: 'preview', type: 'key', key })
    }
    window.addEventListener('message', onMessage)
    // Before any link or button hears of it.
    document.addEventListener('click', onClick, true)
    document.addEventListener('keydown', onKey)
    tell({ from: 'preview', type: 'ready' })
    return () => {
      window.removeEventListener('message', onMessage)
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [panel])

  if (!state) return null
  const { logo, ...look } = state.look
  const shop: Shop = {
    ...about.shop,
    look: { ...look, logo: logo ? { id: logo, width: null, height: null } : null },
  }
  return (
    <>
      <style>{lookStyles(shop.look)}</style>
      <div
        className="flex min-h-dvh flex-col"
        style={{ '--k': String(1 / state.scale) } as CSSProperties}
      >
        <Header shop={shop} site={about.site} />
        <div className="flex flex-1 flex-col">
          <Blocks state={state} shop={shop} />
        </div>
        <Footer site={about.site} pages={shop.pages} />
      </div>
    </>
  )
}

function Blocks({ state, shop }: { state: ToPreview; shop: Shop }) {
  const { title, chosen, over, slide, scrolls, canAdd, still, texts } = state
  const blocks = useShelves(state.blocks, shop)
  // Which banner, question or review each block shows, from 1. The panel says so, and the arrows below banners work too.
  const [pages, setPages] = useState<Record<number, number>>({})
  const [told, setTold] = useState('')
  const now = `${chosen} ${slide}`
  if (chosen !== null && told !== now) {
    setTold(now)
    setPages({ ...pages, [chosen]: slide + 1 })
  }

  const scrolled = useRef(0)
  useLayoutEffect(() => {
    if (scrolled.current === scrolls || chosen === null) return
    const atOnce = scrolled.current === 0 || matchMedia('(prefers-reduced-motion: reduce)').matches
    if (bringIntoView(blockOf(chosen), atOnce ? 'instant' : 'smooth')) scrolled.current = scrolls
  }, [scrolls, chosen])
  // Who opens another question or review wants to see that one.
  const opened = useRef({ chosen, slide })
  useEffect(() => {
    const before = opened.current
    opened.current = { chosen, slide }
    if (chosen === null || before.chosen !== chosen || before.slide === slide) return
    bringIntoView(
      `${blockOf(chosen)} :is(details, li):nth-of-type(${slide + 1})`,
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    )
  }, [chosen, slide])
  // Who changes the title wants to see it.
  const titled = useRef(title)
  useEffect(() => {
    if (titled.current === title) return
    titled.current = title
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [title])
  // As wide as another device now, everything is elsewhere.
  useEffect(() => {
    if (chosen === null) return
    const onResize = () => bringIntoView(blockOf(chosen), 'instant')
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [chosen])

  return (
    <main className={homeLook}>
      {title !== null && (
        <div data-title className="edited-title">
          <PageTitle over={blocks.at(0)}>{title}</PageTitle>
        </div>
      )}
      {blocks.map((block, index) => (
        <div
          key={block.id}
          data-block={block.id}
          data-chosen={block.id === chosen || undefined}
          data-over={block.id === over || undefined}
          className="edited"
        >
          {isEmpty(block, shop) ? (
            <p className={block.type === 'article' ? articleColumn : 'shell'}>
              <span className="block rounded-md border border-dashed border-input px-6 py-12 text-center text-muted-foreground">
                {texts.nothing}
              </span>
            </p>
          ) : (
            <HomeBlock
              block={block}
              first={index === 0}
              below={title !== null}
              paging={{
                page: pages[block.id] ?? (block.type === 'banner' ? 1 : undefined),
                onPageChange: (page) => setPages((all) => ({ ...all, [block.id]: page })),
              }}
            />
          )}
          {!still && (
            <span className="edited-frame">
              <span className="edited-name">{texts.names[block.type]}</span>
            </span>
          )}
          {canAdd && (
            <button
              type="button"
              data-add={block.id}
              aria-label={texts.add}
              title={texts.add}
              className="edited-add"
            >
              +
            </button>
          )}
        </div>
      ))}
      {blocks.length === 0 && canAdd && (
        <button
          type="button"
          data-add=""
          className="mx-auto my-24 rounded-md border border-dashed border-input px-10 py-12 text-lg"
        >
          {texts.start}
        </button>
      )}
    </main>
  )
}

/** The website's own header stays at the top and covers what is under it. */
const HEADER = 72

const blockOf = (id: number) => `[data-block="${id}"]`

/** Scrolls to what isn't all visible. False if there is nothing like it. */
function bringIntoView(selector: string, behavior: 'instant' | 'smooth') {
  const target = document.querySelector(selector)
  if (!target) return false
  const { top, bottom } = target.getBoundingClientRect()
  if (top < HEADER || bottom > window.innerHeight) {
    window.scrollTo({ top: window.scrollY + top - HEADER - 40, behavior })
  }
  return true
}
