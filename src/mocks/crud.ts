import type { z } from 'zod'

import { ApiError } from '../lib/api/errors'
import type { Page, SortDirection } from '../lib/api/types'
import { route } from './server'
import type { MockRoute } from './server'

type SortValue = string | number | null

interface CrudMockOptions<TItem extends { id: number }, TCreate, TUpdate> {
  /** Collection path, e.g. `/users`. */
  path: string
  /** Singular name for error messages, e.g. `User`. */
  label: string
  /** The table. Create, update and delete change it in place. */
  rows: Array<TItem>
  /** Text the `q` param searches (case-insensitive substring match). */
  searchText: (row: TItem) => string
  /** Fields filterable by exact value; repeat a param to match any of several: `?status=a&status=b`. */
  filters: ReadonlyArray<keyof TItem & string>
  /** One accessor per accepted `sort` value. The first is used when `sort` is missing or unknown. */
  sorts: Record<string, (row: TItem) => SortValue>
  /** Fields whose value must be unique across the table, like an email. */
  unique?: ReadonlyArray<keyof TItem & string>
  create: { schema: z.ZodType<TCreate>; build: (values: TCreate, id: number) => TItem }
  update: { schema: z.ZodType<TUpdate>; apply: (row: TItem, values: TUpdate) => TItem }
  /**
   * Turns a stored row into the response body, e.g. to join in a referenced
   * record (`ownerId` becomes `owner: { id, name }`). Rows are sent as stored
   * when left out. Searching, filtering and sorting work on the stored rows.
   */
  present?: (row: TItem) => unknown
}

function intParam(value: string | null, fallback: number, min: number, max: number) {
  const parsed = Number(value)
  if (value === null || value === '' || !Number.isInteger(parsed)) return fallback
  return Math.min(max, Math.max(min, parsed))
}

/** Nulls always sort last; ties fall back to `id` so pages never shuffle. */
function compareBy<T extends { id: number }>(read: (row: T) => SortValue, dir: SortDirection) {
  const sign = dir === 'asc' ? 1 : -1
  return (a: T, b: T) => {
    const left = read(a)
    const right = read(b)
    if (left === right) return a.id - b.id
    if (left === null) return 1
    if (right === null) return -1
    const order =
      typeof left === 'number' && typeof right === 'number'
        ? left - right
        : String(left).localeCompare(String(right))
    return order * sign || a.id - b.id
  }
}

function paginate<T>(rows: ReadonlyArray<T>, page: number, pageSize: number): Page<T> {
  const start = (page - 1) * pageSize
  return {
    items: rows.slice(start, start + pageSize),
    total: rows.length,
    page,
    pageSize,
    pageCount: Math.ceil(rows.length / pageSize),
  }
}

/** Rejects an invalid body with a 422 carrying one message per field, like a real API would. */
function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body)
  if (result.success) return result.data
  const fieldErrors: Record<string, string> = {}
  for (const issue of result.error.issues) {
    fieldErrors[issue.path.map(String).join('.')] ??= issue.message
  }
  throw new ApiError('Some fields are invalid.', 422, fieldErrors)
}

/** The five REST routes for one collection, following the conventions in `createResource`. */
export function crudRoutes<TItem extends { id: number }, TCreate, TUpdate>(
  options: CrudMockOptions<TItem, TCreate, TUpdate>,
): Array<MockRoute> {
  const { path, label, rows, searchText, filters, sorts, unique = [] } = options
  const itemPath = `${path}/:id`
  const present = options.present ?? ((row: TItem): unknown => row)

  const find = (id: string) => {
    const row = rows.find((candidate) => String(candidate.id) === id)
    if (!row) throw new ApiError(`${label} ${id} doesn't exist.`, 404)
    return row
  }

  const assertUnique = (candidate: TItem) => {
    const fieldErrors: Record<string, string> = {}
    for (const field of unique) {
      const taken = rows.some((row) => row.id !== candidate.id && row[field] === candidate[field])
      if (taken) fieldErrors[field] = `Another ${label.toLowerCase()} already uses this ${field}.`
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ApiError(`This ${label.toLowerCase()} conflicts with an existing one.`, 409, fieldErrors)
    }
  }

  return [
    route('GET', path, ({ query }) => {
      const term = (query.get('q') ?? '').trim().toLowerCase()
      const sortKey = query.get('sort') ?? ''
      const read = Object.hasOwn(sorts, sortKey) ? sorts[sortKey] : Object.values(sorts)[0]
      const dir: SortDirection = query.get('dir') === 'desc' ? 'desc' : 'asc'
      const page = intParam(query.get('page'), 1, 1, Number.MAX_SAFE_INTEGER)
      const pageSize = intParam(query.get('pageSize'), 25, 1, 100)

      const matches = rows.filter(
        (row) =>
          (!term || searchText(row).toLowerCase().includes(term)) &&
          filters.every((field) => {
            const wanted = query.getAll(field)
            return wanted.length === 0 || wanted.includes(String(row[field]))
          }),
      )
      if (read) matches.sort(compareBy(read, dir))
      const result = paginate(matches, page, pageSize)
      return { ...result, items: result.items.map(present) }
    }),

    route('GET', itemPath, ({ params }) => present(find(params.id))),

    route('POST', path, ({ body }) => {
      const id = rows.reduce((max, row) => Math.max(max, row.id), 0) + 1
      const row = options.create.build(parseBody(options.create.schema, body), id)
      assertUnique(row)
      rows.push(row)
      return present(row)
    }),

    route('PATCH', itemPath, ({ params, body }) => {
      const row = find(params.id)
      const next = options.update.apply(row, parseBody(options.update.schema, body))
      assertUnique(next)
      rows[rows.indexOf(row)] = next
      return present(next)
    }),

    route('DELETE', itemPath, ({ params }) => {
      rows.splice(rows.indexOf(find(params.id)), 1)
    }),
  ]
}
