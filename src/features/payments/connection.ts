import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'

const watcherSchema = z.object({
  id: z.string(),
  /** What people say, such as ApiPay. */
  name: z.string(),
  /** Where a shop has its account. */
  website: z.string(),
  whatItNeeds: z.string(),
  whereToFindKeys: z.string(),
})
/** A company that can watch the shop's bank account, and tell it about transfers. */
export type Watcher = z.infer<typeof watcherSchema>

/** Every one that the server knows. Only for people who can change the payment settings. */
export const watchersQuery = queryOptions({
  queryKey: ['bank-watchers'],
  queryFn: async ({ signal }) => {
    const schema = z.object({ items: z.array(watcherSchema) })
    return (await http.get('/bank-connection/watchers', schema, { signal })).items
  },
  staleTime: Infinity, // A part of the server's program.
})

/** The shop's account at a watcher. There is one at a time. */
const connectionSchema = z.object({
  /** Whether the server can keep keys. It needs SECRETS_KEY for that. */
  available: z.boolean(),
  /** The id of the watcher. Empty without a connection, like its name. */
  watcher: z.string(),
  name: z.string(),
  /** The address where it reports transfers. The shop gives it to them by itself. */
  reportTo: z.string(),
  connected: z.boolean(),
  /** Transfers that arrive pay for their order. Otherwise staff record them. */
  automatic: z.boolean(),
  /** Enough of the access key to recognize it. */
  key: z.string(),
  /** It's a key of the sandbox, where the money isn't real. */
  test: z.boolean(),
  bank: z.string(),
  account: z.string(),
  holder: z.string(),
  /** Otherwise the watcher can't reach `reportTo`, and the server asks every minute. */
  reports: z.boolean(),
  problem: z.enum(['', 'key', 'plan', 'account', 'inactive', 'failed']),
  /** When a check last worked. */
  checkedAt: z.string().nullable(),
})
export type BankConnection = z.infer<typeof connectionSchema>

const accountsSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      bank: z.string(),
      account: z.string(),
      holder: z.string(),
      active: z.boolean(),
    }),
  ),
  test: z.boolean(),
})
export type BankAccounts = z.infer<typeof accountsSchema>

/** What an admin copies from a watcher. Empty: the ones that are connected. They never come back from the API. */
interface Keys {
  watcher: string
  accessKey: string
  secretKey: string
}

/** Only for people who can change the payment settings. */
export const connectionQuery = queryOptions({
  queryKey: ['bank-connection'],
  queryFn: ({ signal }) => http.get('/bank-connection', connectionSchema, { signal }),
})

/** The account in the payment settings can change with it, and a check can find new transfers. */
const saved = async (connection: BankConnection, client: QueryClient) => {
  await client.cancelQueries({ queryKey: connectionQuery.queryKey })
  client.setQueryData(connectionQuery.queryKey, connection)
  await client.invalidateQueries()
}

export const findAccounts = mutationOptions({
  mutationFn: (body: Keys) => http.post('/bank-connection/accounts', accountsSchema, { body }),
})

export const connectBank = mutationOptions({
  mutationFn: (body: Keys & { bankId: string; bankBin: string; bankName: string }) =>
    http.put('/bank-connection', connectionSchema, { body }),
  onSuccess: (connection, _body, _onMutateResult, { client }) => saved(connection, client),
})

export const switchAutomatic = mutationOptions({
  mutationFn: (automatic: boolean) =>
    http.patch('/bank-connection', connectionSchema, { body: { automatic } }),
  onSuccess: (connection, _automatic, _onMutateResult, { client }) => saved(connection, client),
})

export const checkConnection = mutationOptions({
  mutationFn: () => http.post('/bank-connection/check', connectionSchema),
  onSuccess: (connection, _body, _onMutateResult, { client }) => saved(connection, client),
})

export const disconnectBank = mutationOptions({
  mutationFn: () => http.delete('/bank-connection'),
  onSuccess: (_data, _body, _onMutateResult, { client }) => client.invalidateQueries(),
})
