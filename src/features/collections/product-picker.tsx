import { PickedList, SearchPicker } from '../../components/search-picker'
import { productSearch } from '../products/api'
import type { ProductRef } from './model'
import { m } from '../../lib/text'

/** Any number of products, found by typing. */
export function ProductPicker({
  label,
  value,
  onValueChange,
}: {
  label: string
  value: Array<ProductRef>
  onValueChange: (value: Array<ProductRef>) => void
}) {
  return (
    <div className="grid gap-2">
      <SearchPicker
        label={label}
        placeholder={m.collections_search_products()}
        query={productSearch}
        items={(page) => page.items}
        option={({ id, title }) => ({ key: String(id), label: title })}
        exclude={value.map(({ id }) => String(id))}
        onPick={({ id, title, status }) => onValueChange([...value, { id, title, status }])}
      />
      <PickedList
        items={value}
        option={({ id, title }) => ({ key: String(id), label: title })}
        onRemove={(product) => onValueChange(value.filter(({ id }) => id !== product.id))}
      />
    </div>
  )
}
