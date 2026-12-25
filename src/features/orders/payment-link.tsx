import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/button'
import { FormDialog } from '../../components/form-dialog'
import { TextField } from '../../components/form-fields'
import { toast } from '../../components/toaster'
import { formatMoney } from '../../lib/money'
import { errorMessage } from '../../lib/utils'
import { gatewayQuery, makePaymentLink } from './api'
import type { Order } from './model'

/** Gets the address where the customer can pay online. Not there when the shop has no gateway. */
export function PaymentLinkButton({ order }: { order: Order }) {
  const { data: gateway } = useQuery(gatewayQuery)
  const link = useMutation(makePaymentLink(order.id))
  const [url, setUrl] = useState<string | null>(null)
  if (!gateway?.name) return null

  return (
    <>
      <Button
        size="sm"
        disabled={link.isPending}
        onClick={() =>
          link.mutate(undefined, {
            onSuccess: (made) => setUrl(made.url),
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      >
        Payment link
      </Button>
      {url && (
        <FormDialog
          title="Payment link"
          submitLabel="Copy link"
          cancelLabel="Close"
          pending={false}
          error={null}
          onSubmit={() => {
            navigator.clipboard.writeText(url).then(
              () => {
                setUrl(null)
                toast.success('Copied the payment link.')
              },
              () => toast.error("Couldn't copy it. Select the address and copy it yourself."),
            )
          }}
          onClose={() => setUrl(null)}
        >
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Send this to the customer to collect {formatMoney(-order.balance)}. The payment shows up
            on this order by itself.
          </p>
          <TextField
            label="Address"
            readOnly
            value={url}
            onFocus={(event) => event.target.select()}
            hint={
              gateway.name === 'fake' ? 'This is a test gateway: no money is moved.' : undefined
            }
          />
        </FormDialog>
      )}
    </>
  )
}
