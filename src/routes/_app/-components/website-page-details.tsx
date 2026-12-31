import {
  CheckboxField,
  SelectField,
  TextField,
  TextareaField,
} from '../../../components/form-fields'
import { toHandle } from '../../../features/products/model'
import { pagePath, pagePolicyLabels } from '../../../features/website/model'
import type { OwnPage, PageDetails, PagePolicy } from '../../../features/website/model'
import { m } from '../../../lib/text'
import type { DetailsProps } from './website-editor'

const policyOptions = (Object.keys(pagePolicyLabels) as Array<PagePolicy>).map((value) => ({
  value,
  label: pagePolicyLabels[value],
}))

/** What a page of the shop's own has besides its blocks. */
export function PageDetailsSettings({
  record: { address, publishedAt },
  page: { title, handle, description, showTitle, inFooter, policy },
  onChange,
  problems,
  readOnly,
}: DetailsProps<PageDetails> & { record: OwnPage }) {
  const wrong = (field: keyof PageDetails) => problems.find((one) => one.field === field)?.message
  const moves = publishedAt !== null && handle !== '' && handle !== address
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 p-4">
      <TextField
        label={m.website_page_name()}
        error={wrong('title')}
        value={title}
        maxLength={100}
        autoComplete="off"
        disabled={readOnly}
        onChange={({ target }) =>
          onChange(
            // Its address follows, unless customers know it already or someone chose another one.
            publishedAt === null && handle === toHandle(title)
              ? { title: target.value, handle: toHandle(target.value) }
              : { title: target.value },
            'title',
          )
        }
      />
      <CheckboxField
        label={m.website_show_title()}
        hint={m.website_show_title_hint()}
        checked={showTitle}
        onCheckedChange={(next) => onChange({ showTitle: next })}
        disabled={readOnly}
      />
      <TextField
        label={m.address_on_website()}
        hint={moves ? m.website_handle_moves({ path: pagePath(address) }) : m.website_handle_hint()}
        error={wrong('handle')}
        value={handle}
        placeholder={toHandle(title)}
        maxLength={100}
        autoComplete="off"
        spellCheck={false}
        disabled={readOnly}
        onChange={({ target }) => onChange({ handle: target.value }, 'handle')}
      />
      <TextareaField
        label={m.website_page_description()}
        hint={m.website_page_description_hint()}
        error={wrong('description')}
        rows={3}
        value={description}
        disabled={readOnly}
        onChange={({ target }) => onChange({ description: target.value }, 'description')}
      />
      <SelectField<PagePolicy>
        label={m.website_policy()}
        hint={m.website_policy_hint()}
        error={wrong('policy')}
        options={policyOptions}
        value={policy}
        disabled={readOnly}
        onValueChange={(next) => onChange({ policy: next })}
      />
      {/* The website has a link to each of its policies there anyway. */}
      {policy === '' && (
        <CheckboxField
          label={m.website_in_footer()}
          hint={m.website_in_footer_hint()}
          checked={inFooter}
          onCheckedChange={(next) => onChange({ inFooter: next })}
          disabled={readOnly}
        />
      )}
    </div>
  )
}
