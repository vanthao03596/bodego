import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { formatMoney } from '../../lib/money'
import { shopRegion } from '../../lib/region'
import { m } from '../../lib/text'
import type { Language } from '../../lib/text'
import { liveLookQuery, pagesResource } from './api'
import { asNew, newBanner, newBlock, newItem, toInput } from './model'
import type { BlockForm, BlockType, Content, PageDetails } from './model'

/*
 * What a new page can start with. The words are in the language of the shop's customers, whoever
 * adds the page. They only say what the settings say. What a shop has to decide or tell by itself
 * is in square brackets, and the editor finds those: see `blanksOf`.
 */

export const pageStarts = [
  'blank',
  'article',
  'about',
  'sale',
  'returns',
  'sizes',
  'questions',
] as const
export type PageStart = (typeof pageStarts)[number]
export const pageStartLabels: Record<PageStart, { label: string; hint: string }> = {
  blank: { label: m.website_start_blank(), hint: m.website_start_blank_hint() },
  article: { label: m.website_block_article(), hint: m.website_start_article_hint() },
  about: { label: m.website_start_about(), hint: m.website_start_about_hint() },
  sale: { label: m.website_start_sale(), hint: m.website_start_sale_hint() },
  returns: { label: m.website_start_returns(), hint: m.website_start_returns_hint() },
  sizes: { label: m.website_start_sizes(), hint: m.website_start_sizes_hint() },
  questions: { label: m.website_start_questions(), hint: m.website_start_questions_hint() },
}

const factsSchema = z.object({
  /** 0: the shop promises nothing. */
  returnDays: z.number(),
  returnsOnline: z.boolean(),
  deliveries: z.array(
    z.object({
      name: z.string(),
      price: z.number(),
      /** What an order has to cost to be sent for free. */
      freeFrom: z.number().nullable(),
      minDays: z.number().nullable(),
      maxDays: z.number().nullable(),
    }),
  ),
  paymentMethods: z.array(z.enum(['cod', 'bank_transfer', 'online'])),
})
/** What customers are told about the shop's settings. */
export type ShopFacts = z.infer<typeof factsSchema>

/** What a template is filled in with. */
interface Shop {
  facts: ShopFacts
  /** The ones on the home page: a page with images of the shop looks like the shop's. */
  images: ReadonlyArray<string>
}

const imagesOf = ({ blocks }: Content<object>) => [
  ...new Set(
    blocks
      .filter(({ visible }) => visible)
      .flatMap(({ banners, imageId }) => [...banners.map((banner) => banner.imageId), imageId])
      .filter((id) => id !== null),
  ),
]

export const templateShopQuery = () => {
  const { language } = shopRegion().region
  return queryOptions({
    queryKey: ['template-shop', language],
    queryFn: async ({ client, signal }): Promise<Shop> => {
      const [facts, home] = await Promise.all([
        http.get('/store/shop', factsSchema, { signal, language }),
        client.query(liveLookQuery),
      ])
      return { facts, images: imagesOf(home) }
    },
  })
}

/** Says a message in the language of the customers. */
const sayIn =
  (locale: Language) =>
  <T extends object>(
    message: (values: T, options: { locale: Language }) => string,
    values = {} as T,
  ) =>
    message(values, { locale })
type Say = ReturnType<typeof sayIn>

/** What the page is called, unless staff call it something else. */
export function templateTitle(start: PageStart, language = shopRegion().region.language) {
  const say = sayIn(language)
  switch (start) {
    case 'about':
      return say(m.website_start_about)
    case 'sale':
      return say(m.website_template_sale_name)
    case 'returns':
      return say(m.website_start_returns)
    case 'sizes':
      return say(m.website_start_sizes)
    case 'questions':
      return say(m.website_block_questions)
    default:
      return ''
  }
}

const wrap = (tag: string) => (inner: string) => `<${tag}>${inner}</${tag}>`
const [p, h2, strong, th, td] = ['p', 'h2', 'strong', 'th', 'td'].map(wrap)
const list = (tag: 'ul' | 'ol', items: Array<string>) =>
  wrap(tag)(items.map((item) => wrap('li')(p(item))).join(''))
const table = ([head, ...rows]: Array<Array<string>>) =>
  wrap('table')(
    wrap('tbody')(
      [head.map((cell) => th(p(cell))), ...rows.map((row) => row.map((cell) => td(p(cell))))]
        .map((cells) => wrap('tr')(cells.join('')))
        .join(''),
    ),
  )

const block = (type: BlockType, changes: Partial<BlockForm> = {}): BlockForm => ({
  ...newBlock(type),
  ...changes,
})
const questions = (title: string, all: Array<[question: string, answer: string]>) =>
  block('questions', {
    title,
    items: all.map(([question, answer]) => ({ ...newItem(), title: question, body: answer })),
  })

/** More of them don't fit into an answer. */
const MOST_DELIVERIES = 10

const howLong = (say: Say, { deliveries }: ShopFacts) =>
  deliveries
    .slice(0, MOST_DELIVERIES)
    .flatMap(({ name, minDays, maxDays }) => {
      const days = [...new Set([minDays, maxDays].filter((day) => day !== null))]
      const range = days.join(' – ')
      return days.length > 0
        ? say(m.website_template_delivery_days, { name, range, most: Math.max(...days) })
        : []
    })
    .join('\n') || say(m.website_template_delivery_open)

const howMuch = (say: Say, { deliveries }: ShopFacts) =>
  deliveries.length > 0
    ? [
        ...deliveries.slice(0, MOST_DELIVERIES).map(({ name, price, freeFrom }) => {
          if (price === 0) return say(m.website_template_fee_free, { name })
          const fee = formatMoney(price)
          return freeFrom === null
            ? say(m.website_template_fee, { name, fee })
            : say(m.website_template_fee_free_from, { name, fee, amount: formatMoney(freeFrom) })
        }),
        say(m.website_template_fee_note),
      ].join('\n')
    : say(m.website_template_fee_open)

const waysToPay = (say: Say, { paymentMethods }: ShopFacts) =>
  paymentMethods
    .map((way) =>
      say(
        {
          cod: m.website_template_pay_cod,
          bank_transfer: m.website_template_pay_transfer,
          online: m.website_template_pay_online,
        }[way],
      ),
    )
    .join('\n') || say(m.website_template_pay_open)

const about = (say: Say, { images }: Shop) => [
  block('picture', {
    imageId: images.at(0) ?? null,
    title: say(m.website_template_story_title),
    body: `${say(m.website_template_story)}\n\n${say(m.website_template_story_now)}`,
  }),
  block('text', {
    title: say(m.website_template_belief_title),
    body: say(m.website_template_belief),
    button: say(m.website_template_see_products),
    link: 'all',
  }),
  block('picture', {
    imageId: images.at(1) ?? null,
    side: 'right',
    title: say(m.website_template_people_title),
    body: `${say(m.website_template_people)}\n\n${say(m.website_template_contact)}`,
  }),
  block('promises'),
]

const sale = (say: Say, { facts, images }: Shop) => [
  block('banner', {
    banners: [
      {
        ...newBanner(),
        imageId: images.at(0) ?? null,
        title: say(m.website_template_sale_banner),
        body: say(m.website_template_sale_dates),
        button: say(m.website_template_sale_buy),
      },
    ],
  }),
  block('countdown', {
    title: say(m.website_template_sale_ends),
    body: say(m.website_template_sale_before),
  }),
  block('products', { title: say(m.website_template_sale_products) }),
  questions(say(m.website_template_sale_questions), [
    [say(m.website_template_sale_until), say(m.website_template_sale_until_answer)],
    [say(m.website_template_sale_codes), say(m.website_template_sale_codes_answer)],
    [
      say(m.website_template_sale_returns),
      facts.returnDays > 0
        ? say(m.website_template_sale_returns_answer, { days: facts.returnDays })
        : say(m.website_template_returns_open),
    ],
    [say(m.website_template_how_long), howLong(say, facts)],
  ]),
  block('promises'),
]

const returns = (say: Say, { facts: { returnDays: days, returnsOnline, paymentMethods } }: Shop) =>
  [
    h2(say(m.website_template_period)),
    p(
      days > 0
        ? say(m.website_template_period_days, { days })
        : say(m.website_template_period_open),
    ),
    h2(say(m.website_template_accepted)),
    list('ul', [say(m.website_template_accepted_new), say(m.website_template_accepted_faulty)]),
    h2(say(m.website_template_refused)),
    p(say(m.website_template_refused_open)),
    h2(say(m.website_template_steps)),
    list('ol', [
      days > 0 && returnsOnline
        ? say(m.website_template_step_online, {
            link: `<a href="/tra-cuu-don">${say(m.website_template_order_page)}</a>`,
          })
        : say(m.website_template_step_contact),
      say(m.website_template_step_wait),
      say(m.website_template_step_send),
    ]),
    h2(say(m.website_template_postage)),
    table([
      [say(m.website_template_reason), say(m.website_template_who_pays)],
      [say(m.website_template_reason_faulty), say(m.website_template_shop_pays)],
      [say(m.website_template_reason_other), say(m.website_template_pays_open)],
    ]),
    h2(say(m.website_template_refund)),
    p(say(m.website_template_refund_when)),
    ...(paymentMethods.includes('cod') ? [p(say(m.website_template_refund_cash))] : []),
    h2(say(m.website_template_help)),
    p(say(m.website_template_contact)),
  ].join('')

/** Of nobody in particular: they are in brackets, to show how to write one. */
const sizeChart = [
  ['S', '[80 – 84]', '[62 – 66]', '[86 – 90]'],
  ['M', '[84 – 88]', '[66 – 70]', '[90 – 94]'],
  ['L', '[88 – 92]', '[70 – 74]', '[94 – 98]'],
  ['XL', '[92 – 96]', '[74 – 78]', '[98 – 102]'],
]
const sizes = (say: Say, { facts: { returnDays: days } }: Shop) =>
  [
    p(say(m.website_template_measure_how)),
    h2(say(m.website_template_measure)),
    list('ul', [
      say(m.website_template_chest_how),
      say(m.website_template_waist_how),
      say(m.website_template_hips_how),
    ]),
    h2(say(m.website_template_chart)),
    table([
      [
        say(m.website_template_size),
        say(m.website_template_chest),
        say(m.website_template_waist),
        say(m.website_template_hips),
      ],
      ...sizeChart.map(([size, ...cells]) => [strong(size), ...cells]),
    ]),
    h2(say(m.website_template_between)),
    p(say(m.website_template_ask_size)),
    ...(days > 0 ? [p(say(m.website_template_wrong_size, { days }))] : []),
  ].join('')

const answers = (say: Say, { facts }: Shop) => [
  questions(say(m.website_template_ordering), [
    [say(m.website_template_account), say(m.website_template_account_answer)],
    [say(m.website_template_paying), waysToPay(say, facts)],
    [say(m.website_template_find_order), say(m.website_template_find_order_answer)],
    [say(m.website_template_change_order), say(m.website_template_change_order_answer)],
  ]),
  questions(say(m.website_template_delivery), [
    [say(m.website_template_how_long), howLong(say, facts)],
    [say(m.website_template_delivery_fee), howMuch(say, facts)],
  ]),
  questions(say(m.website_template_returns), [
    [
      say(m.website_template_can_return),
      facts.returnDays > 0
        ? say(m.website_template_can_return_answer, { days: facts.returnDays })
        : say(m.website_template_returns_open),
    ],
    [
      say(m.website_template_how_return),
      facts.returnDays > 0 && facts.returnsOnline
        ? say(m.website_template_how_return_online)
        : say(m.website_template_how_return_contact),
    ],
    [say(m.website_template_when_refund), say(m.website_template_when_refund_answer)],
  ]),
]

type Template = Pick<PageDetails, 'showTitle' | 'inFooter' | 'policy'> & {
  blocks: Array<BlockForm>
}
export function templateOf(
  start: PageStart,
  shop: Shop,
  language = shopRegion().region.language,
): Template {
  const say = sayIn(language)
  const page = { showTitle: true, inFooter: true, policy: '' } as const
  const article = (html: string) => [block('article', { html })]
  switch (start) {
    case 'blank':
      return { ...page, inFooter: false, blocks: [] }
    case 'article':
      return { ...page, inFooter: false, blocks: article('') }
    case 'about':
      return { ...page, blocks: about(say, shop) }
    case 'sale':
      // Its banner says what it's about.
      return { ...page, showTitle: false, inFooter: false, blocks: sale(say, shop) }
    case 'returns':
      return { ...page, policy: 'returns', blocks: article(returns(say, shop)) }
    case 'sizes':
      return { ...page, blocks: article(sizes(say, shop)) }
    case 'questions':
      return { ...page, blocks: answers(say, shop) }
  }
}

/** Adds a page. It says what the settings say at that moment. */
export const startPage = mutationOptions({
  mutationFn: async ({ title, start }: { title: string; start: PageStart }, { client }) => {
    const shop = await client.query(templateShopQuery())
    return pagesResource.api.create({ title, ...asNew(toInput(templateOf(start, shop))) })
  },
  onSuccess: (page, _input, _result, { client }: { client: QueryClient }) =>
    pagesResource.saved(client, page),
})
