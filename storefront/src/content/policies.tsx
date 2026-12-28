import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { formatMinutes, howLong } from '../lib/format'
import { moneyOf } from '../lib/money'
import type { Shop } from '../lib/shop'
import type { Site } from '../server/env.server'

interface Policy {
  title: string
  body: (about: { shop: Shop; site: Site }) => ReactNode
}

/**
 * The shop's terms, by the last part of their address. They only say what the site does or what is
 * in the settings. The shop still has to read them and add its own rules before it opens.
 */
export const policies: Record<string, Policy> = {
  'giao-hang': {
    title: 'Giao hàng',
    body: ({ shop }) => (
      <>
        <p>Shop giao hàng trên toàn quốc. Phí ship hiện ra trước khi bạn đặt hàng.</p>
        <ul>
          {shop.deliveries.map((way) => (
            <li key={way.name}>
              {way.name}: {moneyOf(shop).formatFee(way.price)}
              {howLong(way) && `, nhận hàng sau ${howLong(way)}`}
              {way.freeFrom !== null &&
                `, miễn phí cho đơn từ ${moneyOf(shop).formatMoney(way.freeFrom)}`}
              .
            </li>
          ))}
        </ul>
        <p>
          Phí và thời gian có thể khác tuỳ tỉnh, thành phố. Trang đặt hàng luôn cho thấy đúng số.
        </p>
      </>
    ),
  },
  'doi-tra': {
    title: 'Đổi trả và hoàn tiền',
    body: ({ shop }) =>
      shop.returnDays > 0 ? (
        <>
          <p>
            Bạn đổi hoặc trả hàng được trong {shop.returnDays} ngày từ ngày nhận.{' '}
            {shop.returnsOnline ? (
              <>
                Mở trang đơn hàng hoặc <Link to="/tra-cuu-don">tra cứu đơn</Link>, chọn món muốn đổi
                hay trả, rồi đợi shop duyệt trước khi gửi hàng về.
              </>
            ) : (
              'Hãy liên hệ shop kèm mã đơn trước khi gửi hàng về.'
            )}
          </p>
          <p>Shop hoàn tiền sau khi nhận lại và kiểm tra hàng.</p>
        </>
      ) : (
        <Unfinished />
      ),
  },
  'thanh-toan': {
    title: 'Thanh toán',
    body: ({ shop, site }) => (
      <ul>
        <li>Trả tiền khi nhận hàng: bạn đưa tiền mặt cho người giao.</li>
        {site.transfer && (
          <li>
            Chuyển khoản bằng mã QR: mã hiện ra sau khi bạn đặt hàng, đã có sẵn số tiền và nội dung.
            Shop gửi hàng sau khi nhận được tiền.
            {shop.payWithin > 0 &&
              ` Đơn chưa trả tiền sau ${formatMinutes(shop.payWithin)} sẽ tự huỷ.`}
          </li>
        )}
      </ul>
    ),
  },
  'bao-mat': {
    title: 'Bảo mật thông tin',
    body: ({ site, shop }) => (
      <>
        <p>
          Khi bạn đặt hàng, shop lưu họ tên, số điện thoại, {shop.emails && 'email nếu bạn điền, '}
          địa chỉ và các món đã đặt. Shop dùng những thông tin này để giao hàng, liên hệ về đơn hàng
          và xử lý đổi trả, và chỉ đưa cho bên vận chuyển phần cần để giao hàng.
        </p>
        <p>
          Trang web lưu một cookie để nhớ giỏ hàng của bạn. Trang không dùng cookie quảng cáo hay
          theo dõi.
        </p>
        <p>
          Bạn có thể yêu cầu xem, sửa hoặc xoá thông tin của mình
          {site.phone || site.email
            ? ` qua ${[site.phone, site.email].filter(Boolean).join(' hoặc ')}`
            : ' bằng cách liên hệ shop'}
          .
        </p>
      </>
    ),
  },
  'dieu-kien': {
    title: 'Điều kiện mua hàng',
    body: ({ shop }) => (
      <>
        <p>
          Bạn không cần tài khoản để mua hàng. Đơn được ghi nhận khi trang hiện mã đơn.
          {shop.taxIncluded && ' Giá trên trang đã gồm VAT.'}
          {shop.taxAdded &&
            ' Giá trên trang chưa gồm VAT, phần này được cộng thêm trong giỏ hàng.'}{' '}
          Tổng tiền của đơn là số hiện ra lúc bạn bấm Đặt hàng.
        </p>
        <p>Nếu có món vừa hết hoặc giá vừa đổi, trang sẽ báo để bạn xem lại trước khi đặt.</p>
      </>
    ),
  },
}

function Unfinished() {
  return <p>Shop đang viết phần này. Hãy liên hệ shop nếu bạn cần đổi hoặc trả hàng.</p>
}
