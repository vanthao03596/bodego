import { SegmentLink, SegmentedControl } from '../../components/links'
import { salesUnits } from './model'
import { subjectHeaders } from './subjects'
import { t } from '../../lib/text'

/** Days, weeks or months. For any route whose search has `by`. */
export function UnitSegments() {
  return (
    <SegmentedControl label={t('Chia theo')}>
      {salesUnits.map((unit) => (
        <SegmentLink
          key={unit}
          to="."
          search={(prev) => ({ ...prev, by: unit })}
          activeOptions={{ exact: true }}
          resetScroll={false}
        >
          {subjectHeaders[unit]}
        </SegmentLink>
      ))}
    </SegmentedControl>
  )
}
