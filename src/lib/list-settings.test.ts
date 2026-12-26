import { describe, expect, it } from 'vitest'

import { arrangeColumns, sameView, viewSearch } from './list-settings'

describe('arrangeColumns', () => {
  const columns = [
    { id: 'name' },
    { id: 'date' },
    { id: 'total' },
    { id: 'note', startsHidden: true },
  ]
  const arrange = (chosen?: { ordered: Array<string>; hidden: Array<string> }) => {
    const { ordered, hidden } = arrangeColumns(columns, chosen)
    return { ordered: ordered.map(({ id }) => id), hidden: [...hidden] }
  }

  it('starts with the order of the code', () => {
    expect(arrange()).toEqual({ ordered: ['name', 'date', 'total', 'note'], hidden: ['note'] })
  })

  it('follows the choice', () => {
    expect(arrange({ ordered: ['note', 'total', 'date'], hidden: ['date'] })).toEqual({
      ordered: ['name', 'note', 'total', 'date'],
      hidden: ['date'],
    })
  })

  it('always keeps the first column in place', () => {
    expect(arrange({ ordered: ['date', 'name', 'total', 'note'], hidden: ['name'] })).toEqual({
      ordered: ['name', 'date', 'total', 'note'],
      hidden: [],
    })
  })

  it('copes with columns that were added or removed since', () => {
    expect(arrange({ ordered: ['total', 'gone', 'date'], hidden: ['gone', 'date'] })).toEqual({
      ordered: ['name', 'total', 'note', 'date'],
      hidden: ['date', 'note'],
    })
    expect(arrange({ ordered: ['total'], hidden: [] }).ordered).toEqual([
      'name',
      'date',
      'total',
      'note',
    ])
  })
})

describe('viewSearch', () => {
  it('keeps the filters and sorting only', () => {
    const search = {
      q: '',
      sort: 'name',
      dir: 'asc',
      page: 3,
      pageSize: 50,
      view: 1,
      status: ['draft'],
      kinds: [],
      role: undefined,
    }
    expect(viewSearch(search)).toEqual({ sort: 'name', dir: 'asc', status: ['draft'] })
  })

  it('compares without looking at the order of the params', () => {
    expect(
      sameView({ sort: 'name', role: 'admin', page: 2 }, { role: 'admin', sort: 'name' }),
    ).toBe(true)
    expect(sameView({ sort: 'name' }, { sort: 'email' })).toBe(false)
  })
})
