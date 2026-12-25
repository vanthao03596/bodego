import { createResource } from '../../lib/crud/resource'
import { customerRowSchema, customerSchema, groupSchema } from './model'
import type { Customer, CustomerGroup, CustomerInput, CustomerRow, GroupInput } from './model'

export const customersResource = createResource<
  Customer,
  CustomerInput,
  Partial<CustomerInput>,
  CustomerRow
>({ key: 'customers', path: '/customers', schema: customerSchema, row: customerRowSchema })

export const customerSearch = (q: string) =>
  customersResource.queries.list({ q, sort: 'name', pageSize: 25 })

export const groupsResource = createResource<CustomerGroup, GroupInput, Partial<GroupInput>>({
  key: 'customer-groups',
  path: '/customer-groups',
  schema: groupSchema,
})

export const allGroupsQuery = groupsResource.queries.list({ pageSize: 100 })
