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
import { t } from '../../../../lib/text'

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
        {t('Link thanh toán')}
      </Button>
      {url && (
        <FormDialog
          title={t('Link thanh toán')}
          submitLabel={t('Sao chép link')}
          cancelLabel={t('Đóng')}
          pending={false}
          error={null}
          onSubmit={() => {
            navigator.clipboard.writeText(url).then(
              () => {
                setUrl(null)
                toast.success(t('Đã sao chép link thanh toán.'))
              },
              () => toast.error(t('Không sao chép được. Hãy chọn địa chỉ rồi tự sao chép.')),
            )
          }}
          onClose={() => setUrl(null)}
        >
          <p className="text-sm text-muted-foreground">
            {t(
              'Gửi link này cho khách để thu {amount}. Khi khách trả tiền, đơn hàng tự cập nhật.',
              { amount: formatMoney(-order.balance) },
            )}
            {order.language !== shopRegion().region.language &&
              ` ${t('Khách thấy trang thanh toán bằng {language}.', { language: languageInText(order.language) })}`}
          </p>
          <TextField
            label={t('Địa chỉ')}
            readOnly
            value={url}
            onFocus={(event) => event.target.select()}
            hint={
              gateway.name === 'fake'
                ? t('Đây là cổng thanh toán thử, không có tiền thật được chuyển.')
                : undefined
            }
          />
        </FormDialog>
      )}
    </>
  )
}
