import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog, closeWith } from '../../../../components/form-dialog'
import { CheckboxField, TextField } from '../../../../components/form-fields'
import { NumberField } from '../../../../components/number-input'
import { Quantities, ScanField, useQuantities } from '../../../../components/quantities'
import { transferActions } from '../../../../features/transfers/api'
import { transferLineName } from '../../../../features/transfers/model'
import type { Transfer } from '../../../../features/transfers/model'
import { counted } from '../../../../lib/format'
import { useOnceKey } from '../../../../lib/use-once-key'
import { m } from '../../../../lib/text'

interface Refusal {
  quantity: string
  note: string
}

/** Counts what arrived. What's broken or wrong is refused, and goes into no stock. */
export function ReceiveDialog({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const key = useOnceKey()
  const [refusals, setRefusals] = useState<Record<number, Refusal>>({})
  /** How many extra ones the person said yes to. */
  const [agreed, setAgreed] = useState(0)
  const receive = useMutation(transferActions.receive(transfer.id))

  const coming = transfer.lines.filter(({ remaining }) => remaining > 0)
  const refused = new Map(
    coming.map(({ id, remaining }) => {
      const quantity = Number(refusals[id]?.quantity || '0')
      return [id, Number.isInteger(quantity) && quantity <= remaining ? quantity : undefined]
    }),
  )
  const quantities = useQuantities(
    coming.map((line) => ({
      key: line.id,
      label: transferLineName(line),
      max: line.remaining - (refused.get(line.id) ?? 0),
      sku: line.sku,
    })),
    'all',
    // Between two locations nothing can be gained on the way.
    transfer.from === null,
  )
  const valid = quantities.valid && ![...refused.values()].includes(undefined)
  const items = coming.flatMap(({ id }, index) => {
    const quantity = Number(quantities.of(quantities.rows[index]))
    const rejected = refused.get(id) ?? 0
    if (quantity === 0 && rejected === 0) return []
    const note = refusals[id]?.note.trim()
    return { lineId: id, quantity, ...(rejected > 0 && { rejected, note }) }
  })

  return (
    <FormDialog
      title={m.transfers_receive_at({ to: transfer.to })}
      submitLabel={
        quantities.counting
          ? m.transfers_receive_of_items({
              count: counted(quantities.count),
              total: counted(quantities.total),
            })
          : m.receive()
      }
      wide
      pending={receive.isPending}
      error={receive.error}
      disabled={
        !valid || items.length === 0 || (quantities.extra > 0 && agreed !== quantities.extra)
      }
      onSubmit={() =>
        receive.mutate(
          { key, items, ...(quantities.extra > 0 && { allowExtra: true }) },
          closeWith(
            onClose,
            quantities.count > 0
              ? m.transfers_added_to_stock_at({ to: transfer.to })
              : m.transfers_recorded_rejected_items(),
          ),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-muted-foreground">{m.transfers_if_something_is_missing_enter()}</p>
      <ScanField quantities={quantities} />
      <Quantities
        quantities={quantities}
        footer={({ key: id, label }) => {
          const refusal = refusals[id]
          const change = (edit: Partial<Refusal>) =>
            setRefusals((prev) => ({ ...prev, [id]: { ...prev[id], ...edit } }))
          if (!refusal) {
            return (
              <Button
                size="sm"
                variant="ghost"
                className="flush-l justify-self-start text-muted-foreground"
                aria-label={m.transfers_some_are_damaged_or_wrong_name({ name: label })}
                onClick={() => change({ quantity: '1', note: '' })}
              >
                {m.transfers_some_are_damaged_or_wrong()}
              </Button>
            )
          }
          return (
            <div className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-3 rounded-md bg-muted p-3">
              <NumberField
                label={m.decline()}
                value={refusal.quantity}
                onValueChange={(quantity) => change({ quantity })}
                error={refused.get(id) === undefined ? m.transfers_more_than() : undefined}
              />
              <TextField
                label={m.reason()}
                autoComplete="off"
                placeholder={m.transfers_for_example()}
                maxLength={200}
                value={refusal.note}
                onValueChange={(note) => change({ note })}
              />
            </div>
          )
        }}
      />
      {quantities.extra > 0 && (
        <CheckboxField
          label={m.transfers_items_more_than_on_transfer({ count: counted(quantities.extra) })}
          hint={m.transfers_extra_ones_go_into_stock()}
          checked={agreed === quantities.extra}
          onCheckedChange={(checked) => setAgreed(checked ? quantities.extra : 0)}
        />
      )}
    </FormDialog>
  )
}
