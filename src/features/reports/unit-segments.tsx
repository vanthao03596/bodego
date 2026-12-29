import { SegmentLink, SegmentedControl } from '../../components/links'
import { salesUnits } from './model'
import { subjectHeaders } from './subjects'
import { m } from '../../lib/text'

/** Days, weeks or months. For any route whose search has `by`. */
export function UnitSegments() {
  return (
    <SegmentedControl label={m.reports_split_by()}>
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
