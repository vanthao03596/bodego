import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { createListSearch } from './list-search'

const { schema, defaults } = createListSearch({
  sortKeys: ['name', 'createdAt'],
  defaultSort: 'name',
  filters: { role: z.enum(['admin', 'viewer']).optional().catch(undefined) },
})

describe('createListSearch', () => {
  it('fills in the defaults', () => {
    expect(schema.parse({})).toEqual(defaults)
  })

  it('keeps valid values', () => {
    const search = {
      q: 'ann',
      sort: 'createdAt',
      dir: 'desc',
      page: 3,
      pageSize: 50,
      role: 'admin',
    }
    expect(schema.parse(search)).toEqual(search)
  })

  it('falls back field by field for a hand-edited URL', () => {
    const search = { q: 'ann', sort: 'password', dir: 'up', page: -1, pageSize: 7, role: 'root' }
    expect(schema.parse(search)).toEqual({ ...defaults, q: 'ann' })
  })
})
