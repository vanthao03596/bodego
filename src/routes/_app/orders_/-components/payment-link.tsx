import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../../../components/button'
import { FormDialog } from '../../../../components/form-dialog'
import { TextField } from '../../../../components/form-fields'
import { toast } from '../../../../components/toaster'
import { formatMoney } from '../../../../lib/money'
import { errorMessage } from '../../../../lib/utils'
import { gatewayQuery, makePaymentLink } from '../../../../features/orders/api'
import type { Order } from '../../../../features/orders/model'
import { languageInText } from '../../../../features/regional/api'
import { shopRegion } from '../../../../lib/region'
import { m } from '../../../../lib/text'

/** Gets the address where the customer can pay online. Not there when the shop has no gateway. */
export function PaymentLinkButton({ order }: { order: Order }) {
  const { data: gateway } = useQuery(gatewayQuery)
  const link = useMutation(makePaymentLink(order.id))
  const [url, setUrl] = useState<string | null>(null)
  if (!gateway?.name) return null

  return (
    <>
      <Button
        className="sm:justify-self-end"
        disabled={link.isPending}
        onClick={() =>
          link.mutate(undefined, {
            onSuccess: (made) => setUrl(made.url),
            onError: (error) => toast.error(errorMessage(error)),
          })
        }
      >
        {m.orders_payment_link()}
      </Button>
      {url && (
        <FormDialog
          title={m.orders_payment_link()}
          submitLabel={m.orders_copy_link()}
          cancelLabel={m.close()}
          pending={false}
          error={null}
          onSubmit={() => {
            navigator.clipboard.writeText(url).then(
              () => {
                setUrl(null)
                toast.success(m.orders_copied_payment_link())
              },
              () => toast.error(m.orders_couldnt_copy_it()),
            )
          }}
          onClose={() => setUrl(null)}
        >
          <p className="text-sm text-muted-foreground">
            {m.orders_send_this_link_to_customer({ amount: formatMoney(-order.balance) })}
            {order.language !== shopRegion().region.language &&
              ` ${m.orders_customer_sees_payment_page_in({ language: languageInText(order.language) })}`}
          </p>
          <TextField
            label={m.address()}
            readOnly
            value={url}
            onFocus={(event) => event.target.select()}
            hint={gateway.name === 'fake' ? m.orders_this_is_test_gateway() : undefined}
          />
        </FormDialog>
      )}
    </>
  )
}
