import { describe, expect, it } from 'vitest'

import { safeRedirectPath } from './routing'

describe('safeRedirectPath', () => {
  it.each(['/users', '/users?q=ann&page=2', '/users/1/edit#top', '/loginhistory'])(
    'allows %j',
    (path) => expect(safeRedirectPath(path)).toBe(path),
  )

  it.each([
    undefined,
    '',
    'users',
    'https://example.org',
    'javascript:alert(1)',
    '//example.org',
    '/\\example.org',
    '/\t/example.org',
    '/\n/example.org',
    '/login',
    '/login/',
    '/login?redirect=/users',
    '/logout',
    '/logout#x',
  ])('rejects %j', (path) => expect(safeRedirectPath(path)).toBeUndefined())
})
