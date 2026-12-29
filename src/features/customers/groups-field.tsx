import { useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/button'
import { CheckboxGroup } from '../../components/form-fields'
import { PlusIcon } from '../../components/icons'
import { useCan } from '../../lib/auth/auth'
import { allGroupsQuery } from './api'
import { GroupDialog } from './group-dialog'
import { m } from '../../lib/text'

/** Any number of customer groups. A group that's missing can be made on the spot. */
export function GroupsField({
  label,
  value,
  onValueChange,
}: {
  label: string
  value: ReadonlyArray<number>
  onValueChange: (value: Array<number>) => void
}) {
  const { data: groups } = useSuspenseQuery(allGroupsQuery)
  const canCreate = useCan('settings.edit')
  const [creating, setCreating] = useState(false)
  return (
    <>
      <CheckboxGroup
        label={label}
        options={groups.items}
        value={value}
        onValueChange={onValueChange}
        empty={m.customers_no_groups_yet()}
      />
      {canCreate && (
        <Button className="justify-self-start" onClick={() => setCreating(true)}>
          <PlusIcon />
          {m.customers_create_group()}
        </Button>
      )}
      {creating && (
        <GroupDialog
          group={null}
          onClose={() => setCreating(false)}
          onSaved={({ id }) => onValueChange([...value, id])}
        />
      )}
    </>
  )
}
