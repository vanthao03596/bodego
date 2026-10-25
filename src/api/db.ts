import type {
  Customer,
  CustomerStatus,
  CustomerTier,
  Order,
  OrderEvent,
  OrderItem,
  OrderStatus,
} from './types'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/** Timestamps are generated relative to page load so the dashboard always has recent data. */
export const NOW = Date.now()

/** mulberry32: a tiny seeded PRNG, so every reload produces the same customers and orders. */
function createRandom(seed: number) {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const random = createRandom(20_261_023)

function between(min: number, max: number) {
  return min + Math.floor(random() * (max - min + 1))
}

function pick<T>(items: ReadonlyArray<T>): T {
  return items[Math.floor(random() * items.length)]
}

function shuffle<T>(items: ReadonlyArray<T>): Array<T> {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function weighted<T>(options: ReadonlyArray<readonly [T, number]>): T {
  const total = options.reduce((sum, [, weight]) => sum + weight, 0)
  let roll = random() * total
  for (const [value, weight] of options) {
    roll -= weight
    if (roll < 0) return value
  }
  return options[options.length - 1][0]
}

const products = [
  { sku: 'DSK-100', name: 'Standing desk', unitPriceCents: 54_900 },
  { sku: 'CHR-210', name: 'Ergonomic chair', unitPriceCents: 38_900 },
  { sku: 'MON-270', name: '27-inch 4K monitor', unitPriceCents: 42_900 },
  { sku: 'ARM-020', name: 'Monitor arm', unitPriceCents: 12_900 },
  { sku: 'KBD-075', name: 'Mechanical keyboard', unitPriceCents: 14_900 },
  { sku: 'MSE-030', name: 'Wireless mouse', unitPriceCents: 6_900 },
  { sku: 'LMP-040', name: 'Desk lamp', unitPriceCents: 7_900 },
  { sku: 'HUB-010', name: 'USB-C hub', unitPriceCents: 5_900 },
  { sku: 'CAM-108', name: 'HD webcam', unitPriceCents: 9_900 },
  { sku: 'HDP-350', name: 'Noise-cancelling headphones', unitPriceCents: 29_900 },
  { sku: 'MAT-090', name: 'Desk mat', unitPriceCents: 3_400 },
  { sku: 'CBL-005', name: 'Cable kit', unitPriceCents: 2_400 },
  { sku: 'FTR-060', name: 'Footrest', unitPriceCents: 4_900 },
  { sku: 'SPK-220', name: 'Bookshelf speakers', unitPriceCents: 19_900 },
  { sku: 'DOC-400', name: 'Laptop dock', unitPriceCents: 24_900 },
] as const

const firstNames = [
  'Ava', 'Liam', 'Maya', 'Noah', 'Zoe', 'Ethan', 'Isla', 'Lucas', 'Nora',
  'Owen', 'Ruby', 'Felix', 'Hana', 'Leo', 'Mila', 'Arjun', 'Sofia', 'Kai',
  'Elena', 'Omar', 'Priya', 'Jonas', 'Chloe', 'Mateo',
]
const lastNames = [
  'Nguyen', 'Patel', 'Garcia', 'Kim', 'Müller', 'Rossi', 'Okafor', 'Silva',
  'Cohen', 'Tanaka', 'Dubois', 'Larsen', 'Novak', 'Haddad', 'Walsh',
  'Moreno', 'Ivanova', 'Chen', 'Kowalski', 'Andersen',
]
const countries = [
  'United States', 'Canada', 'United Kingdom', 'Germany', 'France',
  'Netherlands', 'Australia', 'Japan', 'Brazil', 'Spain', 'Vietnam', 'India',
]
const emailDomains = ['example.com', 'mail.test', 'inbox.test', 'work.test']

function createCustomers(count: number) {
  const handles = new Map<string, number>()

  return Array.from({ length: count }, (_, index) => {
    const first = pick(firstNames)
    const last = pick(lastNames)
    const handle = `${first}.${last}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
    const seen = (handles.get(handle) ?? 0) + 1
    handles.set(handle, seen)

    // Skewed toward recent sign-ups so the "new customers" figures look like a growing store.
    const daysAgo = Math.floor(720 * random() ** 1.6)

    const customer: Customer = {
      id: index + 1,
      name: `${first} ${last}`,
      email: `${seen > 1 ? `${handle}${seen}` : handle}@${pick(emailDomains)}`,
      country: pick(countries),
      tier: weighted<CustomerTier>([
        ['standard', 70],
        ['plus', 22],
        ['vip', 8],
      ]),
      status: weighted<CustomerStatus>([
        ['active', 82],
        ['inactive', 13],
        ['blocked', 5],
      ]),
      createdAt: new Date(NOW - daysAgo * DAY - between(0, DAY - 1)).toISOString(),
    }
    // A heavy tail of loyal customers who place most of the orders.
    return { customer, loyalty: 0.2 + random() ** 3 * 10 }
  })
}

function statusForAge(daysAgo: number): OrderStatus {
  if (daysAgo < 1) {
    return weighted<OrderStatus>([['pending', 45], ['paid', 47], ['cancelled', 8]])
  }
  if (daysAgo < 4) {
    return weighted<OrderStatus>([['pending', 6], ['paid', 34], ['shipped', 52], ['cancelled', 8]])
  }
  if (daysAgo < 9) {
    return weighted<OrderStatus>([['shipped', 30], ['delivered', 60], ['cancelled', 6], ['refunded', 4]])
  }
  return weighted<OrderStatus>([['delivered', 88], ['cancelled', 6], ['refunded', 6]])
}

function historyFor(status: OrderStatus, placedAt: number): Array<OrderEvent> {
  const events: Array<OrderEvent> = [{ status: 'pending', at: new Date(placedAt).toISOString() }]
  let last = placedAt
  const add = (next: OrderStatus, hoursLater: number) => {
    last = Math.max(last + 60_000, Math.min(last + hoursLater * HOUR, NOW - 60_000))
    events.push({ status: next, at: new Date(last).toISOString() })
  }

  if (status === 'cancelled') {
    add('cancelled', between(1, 20))
    return events
  }
  if (status === 'pending') return events

  add('paid', random() * 2)
  if (status === 'paid') return events
  add('shipped', between(18, 40))
  if (status === 'shipped') return events
  add('delivered', between(48, 96))
  if (status === 'refunded') add('refunded', between(24, 120))
  return events
}

function createOrders(
  people: ReadonlyArray<{ customer: Customer; loyalty: number }>,
): Array<Order> {
  const byJoinDate = [...people].sort((a, b) =>
    a.customer.createdAt.localeCompare(b.customer.createdAt),
  )
  const joinedAt = byJoinDate.map(({ customer }) => Date.parse(customer.createdAt))
  const drafts: Array<Omit<Order, 'id'>> = []

  for (let daysAgo = 179; daysAgo >= 0; daysAgo--) {
    // Gentle growth over the six months, plus day-to-day noise.
    const perDay = Math.round(4 + (180 - daysAgo) / 30 + random() * 5)

    for (let n = 0; n < perDay; n++) {
      const placedAt = NOW - daysAgo * DAY - between(0, DAY - 1)
      let eligible = 0
      while (eligible < joinedAt.length && joinedAt[eligible] < placedAt) eligible++
      if (eligible === 0) continue

      const buyer = weighted(
        byJoinDate.slice(0, eligible).map((person) => [person.customer, person.loyalty] as const),
      )

      const lineCount = weighted([[1, 50], [2, 30], [3, 15], [4, 5]])
      const items: Array<OrderItem> = shuffle(products)
        .slice(0, lineCount).map((product) => ({
        ...product,
        quantity: weighted([[1, 70], [2, 22], [3, 8]]),
      }))
      const subtotalCents = items.reduce(
        (sum, item) => sum + item.unitPriceCents * item.quantity,
        0,
      )
      const shippingCents = subtotalCents >= 10_000 ? 0 : 900
      const status = statusForAge(daysAgo)

      drafts.push({
        customerId: buyer.id,
        createdAt: new Date(placedAt).toISOString(),
        status,
        items,
        subtotalCents,
        shippingCents,
        totalCents: subtotalCents + shippingCents,
        events: historyFor(status, placedAt),
      })
    }
  }

  return drafts
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((draft, index) => ({ id: 10_001 + index, ...draft }))
}

const people = createCustomers(240)

export const db = {
  customers: people.map(({ customer }) => customer),
  orders: createOrders(people),
}

/** Statuses whose money the store actually keeps. */
export function countsAsRevenue(status: OrderStatus) {
  return status === 'paid' || status === 'shipped' || status === 'delivered'
}
