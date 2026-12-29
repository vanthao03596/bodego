import { taxName } from '../../../lib/format'
import { Link, createFileRoute, linkOptions } from '@tanstack/react-router'

import { Card, CardHeader, PageHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { usePermissions } from '../../../lib/auth/auth'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/reports/')({
  head: () => ({ meta: [{ title: pageTitle(t('Báo cáo')) }] }),
  component: ReportsPage,
})

// Each report is also in the menu: `config/navigation.ts`.
const groups = [
  {
    title: t('Bán hàng'),
    reports: linkOptions([
      {
        to: '/reports/sales',
        label: t('Bán hàng và lãi gộp'),
        about: t('Theo ngày, sản phẩm, danh mục, kênh bán, khu vực, khách hàng và nhân viên.'),
      },
      {
        to: '/reports/returns',
        label: t('Hoàn và hủy'),
        about: t('Bao nhiêu đơn bị hủy, không nhận, trả lại, vì sao, ở sản phẩm và khu vực nào.'),
      },
      {
        to: '/reports/discounts',
        label: t('Hiệu quả khuyến mãi'),
        about: t('Mỗi mã có bao nhiêu đơn, đã giảm bao nhiêu, mang về bao nhiêu doanh thu.'),
      },
      {
        to: '/reports/customers',
        label: t('Khách mới và quay lại'),
        about: t('Số khách và doanh thu của từng nhóm qua từng tháng.'),
      },
    ]),
  },
  {
    title: t('Tiền và thuế'),
    reports: linkOptions([
      {
        to: '/reports/payments',
        label: t('Tiền đã thu'),
        about: t('Thu và hoàn từng ngày, theo hình thức thanh toán.'),
      },
      {
        to: '/reports/unpaid',
        label: t('Đơn chưa thu tiền'),
        about: t('Ai còn thiếu bao nhiêu, chờ mấy ngày rồi, đơn nào đã giao mà tiền chưa về.'),
      },
      {
        to: '/reports/tax',
        get label() {
          return t('{tax} và sổ doanh thu', { tax: taxName() })
        },
        get about() {
          return t('Doanh thu và {tax} từng tháng, kèm từng chứng từ để đưa kế toán.', {
            tax: taxName(),
          })
        },
      },
    ]),
  },
  {
    title: t('Kho'),
    needs: 'inventory.view',
    reports: linkOptions([
      {
        to: '/reports/stock',
        label: t('Xuất nhập tồn'),
        about: t(
          'Đầu kỳ, nhập, xuất, cuối kỳ của từng mặt hàng, từng địa điểm, và giá trị còn lại.',
        ),
      },
      {
        to: '/reports/stock-health',
        label: t('Hàng sắp hết và tồn lâu'),
        about: t(
          'Còn đủ bán mấy ngày, món nào lâu không ai mua, bao nhiêu vốn đang nằm trong kho.',
        ),
      },
    ]),
  },
] as const

function ReportsPage() {
  const can = usePermissions()
  const shown = groups.filter((group) => !('needs' in group) || can(group.needs))
  return (
    <div className="space-y-page">
      <PageHeader title={t('Báo cáo')} />
      <div className="grid items-start gap-page lg:grid-cols-2">
        {shown.map(({ title, reports }) => (
          <Card key={title}>
            <CardHeader title={title} />
            <ul className="mt-3 divide-y divide-divider border-t border-divider">
              {reports.map(({ label, about, ...link }) => (
                <li key={link.to}>
                  <Link
                    {...link}
                    className="block px-card py-3 text-sm transition-colors hover:bg-muted/50 focus-visible:-outline-offset-2 active:bg-muted"
                  >
                    <span className="font-medium">{label}</span>
                    <span className="block text-muted-foreground">{about}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  )
}
