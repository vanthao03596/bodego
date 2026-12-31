import { describe, expect, it } from 'vitest'

import { changesOf, open as openRecord, step } from './editor'
import { blockSummary, checkWebsite, lookFields, newBlock, toForm, toPreviewBlock } from './model'
import type { BlockForm, WebsiteLook, WebsiteSettings } from './model'

type Block = WebsiteSettings['blocks'][number]
const block = (id: number, title: string, changes: Partial<Block> = {}): Block => ({
  id,
  type: 'products',
  visible: true,
  collectionId: null,
  collectionTitle: '',
  title,
  source: 'popular',
  look: 'grid',
  count: 8,
  categories: [],
  banners: [],
  imageId: null,
  side: 'left',
  body: '',
  button: '',
  link: 'none',
  linkId: null,
  linkTitle: '',
  html: '',
  ...changes,
})
const settings: WebsiteSettings = {
  logoImageId: null,
  brandColor: '#2b3a63',
  groundColor: '#f3f1ec',
  fonts: 'modern',
  blocks: [block(1, 'Một'), block(2, 'Hai')],
  draft: null,
  webUrl: '',
}

const open = (record: WebsiteSettings) => openRecord<WebsiteLook>(record, lookFields)
type History = ReturnType<typeof open>
const change = (
  history: History,
  edit: (blocks: Array<BlockForm>) => Array<BlockForm>,
  { field, at = 0 }: { field?: string; at?: number } = {},
) =>
  step(history, {
    type: 'change',
    change: (page) => ({ ...page, blocks: edit(page.blocks) }),
    field,
    at,
  })
const write = (history: History, title: string, at: number) =>
  change(history, ([first, ...rest]) => [{ ...first, title }, ...rest], { field: '1 title', at })
const titles = ({ now }: History) => now.blocks.map(({ title }) => title)
const sentOf = changesOf
/** Publishes it the way the API does: what isn't there yet, or anymore, gets a new id. */
const save = (history: History, first: number) => {
  let id = first
  const { blocks = [] } = sentOf(history)
  const there = new Set(history.record.blocks.map((one) => one.id))
  const record = {
    ...settings,
    blocks: blocks.map((one) => block(there.has(one.id) ? one.id : id++, one.title)),
  }
  return step(history, { type: 'saved', record, sent: history.now })
}

describe('The steps of the home page', () => {
  it('takes back what was typed in one go, and brings it back', () => {
    let history = open(settings)
    history = write(history, 'M', 0)
    history = write(history, 'Mới', 500)
    history = write(history, 'Mới nhất', 5000)
    expect(history.past).toHaveLength(2)
    history = step(history, { type: 'undo' })
    expect(titles(history)).toEqual(['Mới', 'Hai'])
    history = step(history, { type: 'undo' })
    expect(titles(history)).toEqual(['Một', 'Hai'])
    history = step(history, { type: 'redo' })
    expect(titles(history)).toEqual(['Mới', 'Hai'])
    // Going another way from here: what came after is gone.
    history = write(history, 'Khác', 9000)
    expect(history.future).toEqual([])
  })

  it('has no step for what changes nothing', () => {
    const history = open(settings)
    expect(change(history, (blocks) => blocks.map((one) => ({ ...one })))).toBe(history)
  })

  it('knows a block that was added by its new id once it is saved', () => {
    let history = open(settings)
    history = change(history, (blocks) => [...blocks, { ...newBlock('products'), title: 'Ba' }])
    expect(sentOf(history).blocks?.map(({ id }) => id)).toEqual([1, 2, 0])
    history = save(history, 3)
    expect(history.now).toEqual(history.saved)
    history = change(history, (blocks) => blocks.toReversed())
    expect(sentOf(history).blocks?.map(({ id }) => id)).toEqual([3, 2, 1])
  })

  it('adds a block anew that was deleted, saved and brought back', () => {
    let history = open(settings)
    history = change(history, (blocks) => blocks.slice(1))
    history = save(history, 3)
    history = step(history, { type: 'undo' })
    expect(titles(history)).toEqual(['Một', 'Hai'])
    history = save(history, 3)
    expect(history.now).toEqual(history.saved)
    history = change(history, (blocks) => blocks.toReversed())
    expect(sentOf(history).blocks?.map(({ id }) => id)).toEqual([2, 3])
  })

  it('keeps what was changed while it was being saved', () => {
    const sent = write(open(settings), 'Đã gửi', 0)
    const later = write(sent, 'Viết tiếp', 5000)
    const history = step(later, {
      type: 'saved',
      record: { ...settings, blocks: [block(1, 'Đã gửi'), block(2, 'Hai')] },
      sent: sent.now,
    })
    expect(titles(history)).toEqual(['Viết tiếp', 'Hai'])
    expect(history.saved.blocks[0].title).toBe('Đã gửi')
  })

  it('tells the new blocks of a draft apart, and goes on with them once they are published', () => {
    const record = { ...settings, blocks: [block(1, 'Một'), block(0, 'Ba'), block(0, 'Bốn')] }
    const draft = open(record)
    const ids = draft.now.blocks.map(({ id }) => id)
    expect(new Set(ids).size).toBe(3)
    const published = { ...record, blocks: [block(1, 'Một'), block(8, 'Ba'), block(9, 'Bốn')] }
    let history = write(draft, 'Một!', 0)
    history = step(history, { type: 'undo' })
    history = step(history, { type: 'saved', record: published, sent: history.now })
    expect(history.now.blocks.map(({ id }) => id)).toEqual(ids)
    expect(history.future).toHaveLength(1)
    history = change(history, (blocks) => blocks.toReversed())
    expect(sentOf(history).blocks?.map(({ id }) => id)).toEqual([9, 8, 1])
  })

  it('takes what someone else changed, and forgets the steps that would undo it', () => {
    let history = open(settings)
    history = step(history, {
      type: 'change',
      change: (page) => ({ ...page, fonts: 'soft' as const }),
      at: 0,
    })
    const record = { ...settings, fonts: 'soft' as const, blocks: [block(7, 'Của người khác')] }
    history = step(history, { type: 'saved', record, sent: history.now })
    expect(titles(history)).toEqual(['Của người khác'])
    expect(history).toMatchObject({ past: [], now: { fonts: 'soft' } })
    expect(sentOf(history)).toEqual({})
  })

  it('brings a draft back that was thrown away', () => {
    let history = open({ ...settings, blocks: [block(1, 'Nháp'), block(0, 'Mới')] })
    history = step(history, { type: 'discarded', record: settings })
    expect(titles(history)).toEqual(['Một', 'Hai'])
    expect(sentOf(history)).toEqual({})
    history = step(history, { type: 'undo' })
    expect(sentOf(history).blocks?.map(({ id, title }) => [id, title])).toEqual([
      [1, 'Nháp'],
      [0, 'Mới'],
    ])
  })

  it('sends only what differs', () => {
    const history = step(open(settings), {
      type: 'change',
      change: (page) => ({ ...page, fonts: 'soft' as const }),
      at: 0,
    })
    expect(sentOf(history)).toEqual({ fonts: 'soft' })
  })
})

it('takes back an article that someone writes without a pause in parts', () => {
  let history = open(settings)
  for (let at = 0; at < 10_000; at += 500) history = write(history, `Lúc ${at}`, at)
  history = step(history, { type: 'undo' })
  expect(titles(history)).toEqual(['Lúc 5500', 'Hai'])
})

describe('What can be saved', () => {
  const problemsOf = (blocks: Array<Block>) =>
    checkWebsite(toForm<WebsiteLook>({ ...settings, blocks }, lookFields)).map(({ field }) => field)

  it('needs what each kind of block is about', () => {
    expect(problemsOf([block(1, '', { source: 'collection' })])).toEqual(['collection'])
    expect(problemsOf([block(1, '', { type: 'collection' })])).toEqual([])
    // An empty one can wait, as long as customers don't see it.
    expect(problemsOf([block(1, '', { type: 'banner' })])).toEqual(['banners'])
    expect(problemsOf([block(1, '', { type: 'banner', visible: false })])).toEqual([])
    expect(problemsOf([block(1, ' ', { type: 'picture', body: '\n' })])).toEqual([
      'imageId',
      'title',
    ])
    expect(problemsOf([block(1, '', { type: 'text', body: 'Chào bạn' })])).toEqual([])
    expect(problemsOf([block(1, '', { type: 'article', html: '<p>&nbsp;</p><p></p>' })])).toEqual([
      'html',
    ])
    expect(problemsOf([block(1, '', { type: 'article', html: '<img src="/images/a">' })])).toEqual(
      [],
    )
    // Someone deleted the product that the button led to.
    expect(problemsOf([block(1, 'Chào', { type: 'text', link: 'product' })])).toEqual(['target'])
  })
})

it('calls an article by its first words', () => {
  const summary = (html: string) => blockSummary({ ...newBlock('article'), html })
  expect(summary('<h2>Đo &amp; chọn</h2><p>Dùng <strong>thước</strong></p>')).toBe(
    'Đo & chọn Dùng thước',
  )
  expect(summary('<figure><img src="/images/a" alt="x"></figure>')).toBe('Ảnh')
  expect(summary('')).toBe('Chưa có chữ')
  // Cut off in the middle of a tag, it doesn't show that tag.
  expect(summary(`<p>${'a '.repeat(495)}</p><p><strong>`.slice(0, 1000))).not.toContain('<')
})

describe('What the preview draws', () => {
  it('has something to click on, and a button once it leads somewhere', () => {
    const text = newBlock('text')
    expect(toPreviewBlock(text)).toMatchObject({ title: 'Tiêu đề', body: '', link: 'none' })
    expect(toPreviewBlock({ ...text, body: ' Chào bạn ' })).toMatchObject({
      title: '',
      body: 'Chào bạn',
    })
    const target = { id: 5, title: 'Áo' }
    expect(toPreviewBlock({ ...text, link: 'category' }).link).toBe('none')
    expect(toPreviewBlock({ ...text, link: 'category', target }).link).toBe('category')
  })
})
