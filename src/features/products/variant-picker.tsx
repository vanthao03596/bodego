import { SearchPicker } from '../../components/search-picker'
import { formatCount } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { t } from '../../lib/text'
import { Swatch } from '../colors/swatch'
import { variantSearch } from './api'
import { variantName } from './model'
import type { VariantRow } from './model'
import { Thumbnail } from './thumbnail'

/** Goes after the price. */
export const stockText = ({ tracked, available }: VariantRow) =>
  !tracked
    ? ''
    : available > 0
      ? t(', còn {count}', { count: formatCount(available) })
      : t(', hết hàng')

/** Finds something to sell. With a channel: only what's on sale there now. */
export function VariantPicker({
  channelId,
  ...props
}: {
  label: string
  channelId: number | null
  onPick: (variant: VariantRow) => void
  exclude?: ReadonlyArray<string>
  error?: string
}) {
  return (
    <SearchPicker
      placeholder={t('Tên hoặc SKU')}
      query={(q) => variantSearch(q, channelId)}
      items={({ items }) => items}
      option={(variant) => ({
        key: String(variant.id),
        label: variantName(variant.productTitle, variant.title),
        picture: (
          <>
            <Thumbnail imageId={variant.imageId} />
            {variant.color && <Swatch color={variant.color} />}
          </>
        ),
        detail: `${formatMoney(variant.price)}${stockText(variant)}`,
      })}
      {...props}
    />
  )
}
