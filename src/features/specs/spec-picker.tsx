import { SearchPicker } from '../../components/search-picker'
import { specsResource, specTypeLabels } from './api'
import type { Spec } from './api'
import { createSpec } from './spec-dialog'
import { t } from '../../lib/text'

/** Finds one of the shop's specs, or makes it, to add it to something. */
export function SpecPicker({
  label,
  exclude,
  onPick,
}: {
  label: string
  /** The ids that are there already. */
  exclude: ReadonlyArray<number>
  onPick: (spec: Spec) => void
}) {
  return (
    <SearchPicker
      label={label}
      placeholder={t('Tìm hoặc tạo mới, ví dụ: Chất liệu')}
      query={(q) => specsResource.queries.list({ q, pageSize: 100 })}
      items={({ items }) => items}
      option={(spec) => ({
        key: String(spec.id),
        label: spec.name,
        detail: specTypeLabels[spec.type],
      })}
      exclude={exclude.map(String)}
      onPick={onPick}
      create={{
        ...createSpec,
        onPick,
        exists: (spec, q) => spec.name.toLowerCase() === q.toLowerCase(),
      }}
    />
  )
}
