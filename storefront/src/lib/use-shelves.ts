import { useEffect, useRef, useState } from 'react'

import { getProducts } from '../shop/products.functions'
import { collectionOf } from './home'
import type { Block, Shelf, Shop } from './shop'

/** The most that a block shows, so that another number needs nothing new. */
const MOST = 12

/** What a block needs, as text: two that show the same share it. */
function shelfKey(block: Block, shop: Shop) {
  if (block.type !== 'collection' && block.type !== 'products') return undefined
  const place = collectionOf(block, shop)
  if (!place && (block.type === 'collection' || block.source === 'collection')) return undefined
  const newest = block.type === 'products' && block.source === 'newest'
  return JSON.stringify([place?.id ?? null, newest, block.type === 'collection'])
}

async function load(key: string, shop: Shop): Promise<Shelf> {
  const [id, newest, priced] = JSON.parse(key) as [number | null, boolean, boolean]
  const place = shop.collections.find((one) => one.id === id)
  const collection = place?.slug
  const [products, cheapest] = await Promise.all([
    getProducts({ data: { collection, sort: newest ? 'newest' : 'popular', pageSize: MOST } }),
    priced && getProducts({ data: { collection, sort: 'price', pageSize: 1 } }),
  ])
  const from = cheapest ? (cheapest.items.at(0)?.price ?? null) : null
  return { place: place ?? null, total: products.total, from, items: products.items }
}

/** The blocks of the preview with their products, each once it has arrived. */
export function useShelves(blocks: Array<Omit<Block, 'shelf'>>, shop: Shop): Array<Block> {
  const [shelves, setShelves] = useState<Record<string, Shelf>>({})
  const asked = useRef(new Set<string>())
  const wanted = blocks.map((block) => {
    const whole = { ...block, shelf: null }
    return { block: whole, key: shelfKey(whole, shop) }
  })
  useEffect(() => {
    for (const { key } of wanted) {
      if (!key || asked.current.has(key)) continue
      asked.current.add(key)
      load(key, shop).then(
        (shelf) => setShelves((all) => ({ ...all, [key]: shelf })),
        // The next change tries again. Until then its place stays empty.
        () => asked.current.delete(key),
      )
    }
  })
  return wanted.map(({ block, key }) => {
    const shelf = key === undefined ? undefined : shelves[key]
    return {
      ...block,
      shelf: shelf ? { ...shelf, items: shelf.items.slice(0, block.count) } : null,
    }
  })
}
