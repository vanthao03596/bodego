import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'

import type { AppliedFilter } from '../../../../components/list'
import { allCategoriesQuery } from '../../../../features/categories/api'
import { fullName, placeName } from '../../../../features/customers/address'
import { customersResource } from '../../../../features/customers/api'
import { toPhoneForm } from '../../../../features/customers/model'
import { productsResource } from '../../../../features/products/api'
import { usePermissions } from '../../../../lib/auth/auth'
import { t } from '../../../../lib/text'

const route = getRouteApi('/_app/orders')

/** The filters that a row of a report sets, by name. There's no field for them: a report is where they come from. */
export function useReportFilters() {
  const { productId, variantId, categoryId, customerId, city } = route.useSearch()
  const can = usePermissions()
  const { data: product } = useQuery({
    ...productsResource.queries.detail(productId ?? 0),
    enabled: productId !== undefined && can('products.view'),
  })
  const { data: customer } = useQuery({
    ...customersResource.queries.detail(customerId ?? 0),
    enabled: customerId !== undefined && can('customers.view'),
  })
  const { data: categories } = useQuery({
    ...allCategoriesQuery,
    enabled: categoryId !== undefined,
  })

  const number = (id: number) => t('số {id}', { id })
  const applied: Array<AppliedFilter> = []
  if (productId) {
    applied.push({
      label: t('Sản phẩm // one'),
      value: product?.title ?? number(productId),
      params: ['productId', 'variantId'],
    })
  }
  if (variantId) {
    applied.push({
      label: t('Phân loại'),
      value:
        product?.variants.find(({ id }) => id === variantId)?.optionValues.join(' / ') ||
        number(variantId),
      params: ['variantId'],
    })
  }
  if (categoryId) {
    applied.push({
      label: t('Danh mục // one'),
      value: categories?.items.find(({ id }) => id === categoryId)?.name ?? number(categoryId),
      params: ['categoryId'],
    })
  }
  if (customerId) {
    const name = fullName({ first: customer?.firstName, last: customer?.lastName })
    applied.push({
      label: t('Khách hàng // one'),
      value: name || toPhoneForm(customer?.phone ?? null) || customer?.email || number(customerId),
      params: ['customerId'],
    })
  }
  if (city)
    applied.push({ label: t('Khu vực // in reports'), value: placeName(city), params: ['city'] })
  return applied
}
