import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { isNotFound } from '@tanstack/react-router'
import { beforeEach, describe, expect, it } from 'vitest'

import { usersResource } from '../../features/users/api'
import { ann, fakeApi, staff } from '../../test/app'
import { session } from '../auth/session'

const { keys, mutations, queries } = usersResource

describe('createResource', () => {
  let api: ReturnType<typeof fakeApi>
  let queryClient: QueryClient
  beforeEach(() => {
    api = fakeApi()
    queryClient = new QueryClient()
    api.signedIn = staff(7, 'Grace')
    session.set(api.signedIn)
  })

  it('caches the item an update returns, and invalidates everything else', async () => {
    queryClient.setQueryData(keys.detail(1), ann)
    queryClient.setQueryData(['dashboard'], 'numbers')
    await new MutationObserver(queryClient, mutations.update(1)).mutate({ name: 'Bea' })

    expect(queryClient.getQueryData(keys.detail(1))).toEqual({ ...ann, name: 'Bea' })
    expect(queryClient.getQueryState(keys.detail(1))?.isInvalidated).toBe(false)
    expect(queryClient.getQueryState(['dashboard'])?.isInvalidated).toBe(true)
  })

  it('strips fields the API does not accept from an update', async () => {
    const values = { name: 'Bea', id: 99 }
    await new MutationObserver(queryClient, mutations.update(1)).mutate(values)
    expect(api.requests.at(-1)?.body).toEqual({ name: 'Bea' })
  })

  it('turns a 404 for one record into notFound()', async () => {
    const error: unknown = await queryClient.query(queries.detail(2)).catch((cause) => cause)
    expect(isNotFound(error)).toBe(true)
  })
})
