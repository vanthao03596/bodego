import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { hasVietQR } from '../lib/payment'
import type { PaymentMethod } from '../lib/payment'
import type { About } from '.'

/** Within a sentence. "Mã ZIP" becomes "mã ZIP". */
const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)

/**
 * Everything the website says, in Vietnamese. The other languages say the same: one that lacks something
 * doesn't compile. What the API says, such as in emails, is in `api/internal/text`.
 */
export const vi = {
  /** The addresses of pages. `src/routes` has them in Vietnamese: see `lib/addresses.ts`. */
  paths: {
    'san-pham': 'san-pham',
    'danh-muc': 'danh-muc',
    'bo-suu-tap': 'bo-suu-tap',
    'tim-kiem': 'tim-kiem',
    'so-sanh': 'so-sanh',
    'dat-hang': 'dat-hang',
    'don-hang': 'don-hang',
    'tra-cuu-don': 'tra-cuu-don',
    'chinh-sach': 'chinh-sach',
    'giao-hang': 'giao-hang',
    'doi-tra': 'doi-tra',
    'thanh-toan': 'thanh-toan',
    'bao-mat': 'bao-mat',
    'dieu-kien': 'dieu-kien',
  },
  /** What comes after the question mark. */
  params: { loc: 'loc', sap: 'sap', trang: 'trang', sp: 'sp', ma: 'ma' },
  sorts: {
    'ban-chay': 'ban-chay',
    moi: 'moi',
    'gia-tang': 'gia-tang',
    'gia-giam': 'gia-giam',
  },

  unnamedShop: '[Tên shop]',
  offline: 'Chưa kết nối được. Kiểm tra mạng rồi thử lại.',
  trouble: 'Shop đang gặp trục trặc. Hãy đợi một chút rồi thử lại.',
  optional: '(không bắt buộc)',
  soldOut: 'Hết hàng',
  free: 'Miễn phí',
  /** Before the lowest of several prices. */
  from: 'Từ',
  priceBefore: 'Giá trước đây',
  yes: 'Có',
  no: 'Không',
  /** Before and after noon. */
  am: 'SA',
  pm: 'CH',
  /** `when` is a day, or two with a dash. */
  arrives: (when: string) => `Nhận khoảng ${when}`,
  /** One number, or the least and the most. */
  days: (days: Array<number>) => `${days.join('–')} ngày`,
  hours: (hours: number) => `${hours} giờ`,
  minutes: (minutes: number) => `${minutes} phút`,
  products: (count: number) => `${count} sản phẩm`,
  quantity: (count: number) => `Số lượng ${count}`,
  allProducts: 'Tất cả sản phẩm',
  seeProducts: 'Xem sản phẩm',
  seeAllProducts: 'Xem tất cả sản phẩm',
  specs: 'Thông số',
  /** The ones that belong to no group. */
  otherSpecs: 'Thông tin khác',
  chatOnZalo: 'Nhắn Zalo cho shop',
  trackOrder: 'Tra cứu đơn hàng',
  /** The ways to pay, and what each means. */
  ways: {
    cod: { title: 'Trả tiền khi nhận hàng', hint: 'Đưa tiền mặt cho người giao' },
    code: { title: 'Chuyển khoản bằng mã QR', hint: 'Mã hiện ra sau khi đặt hàng' },
    bank_transfer: {
      title: 'Chuyển khoản ngân hàng',
      hint: 'Cách chuyển hiện ra sau khi đặt hàng',
    },
    online: {
      title: 'Thẻ hoặc ví điện tử',
      hint: 'Trả ngay sau khi đặt hàng, trên trang thanh toán bảo mật',
    },
  },
  /** In one line, all that the shop takes. */
  payBy: (ways: Array<PaymentMethod>) => {
    const names = {
      cod: 'trả tiền khi nhận hàng',
      bank_transfer: 'chuyển khoản',
      online: 'trả bằng thẻ',
    }
    const list = new Intl.ListFormat('vi', { type: 'disjunction' }).format(
      ways.map((way) => names[way]),
    )
    return list.charAt(0).toUpperCase() + list.slice(1)
  },
  /** The parts of what an order costs. */
  subtotal: 'Tiền hàng',
  discount: 'Giảm giá',
  delivery: 'Phí ship',
  tax: (name: string) => `Thuế ${name}`,
  taxIncluded: (name: string) => `Đã gồm ${name}`,
  total: 'Tổng cộng',

  layout: {
    skip: 'Tới nội dung chính',
    offer: 'Ưu đãi',
    freeFrom: (amount: string) => `Miễn phí ship cho đơn từ ${amount}`,
    categories: 'Danh mục',
    menu: 'Menu',
    openMenu: 'Mở menu',
    closeMenu: 'Đóng menu',
    search: 'Tìm sản phẩm',
    cart: (count: number) => (count > 0 ? `Giỏ hàng, ${count} món` : 'Giỏ hàng'),
    help: 'Trợ giúp',
    taxCode: 'Mã số thuế',
    address: 'Địa chỉ',
    phone: 'Điện thoại',
    email: 'Email',
  },
  problems: {
    notFound: 'Không tìm thấy trang này',
    notFoundHint: 'Sản phẩm có thể đã ngừng bán, hoặc đường dẫn bị thiếu.',
    notLoaded: 'Trang chưa tải được',
    notLoadedHint: 'Kiểm tra kết nối mạng rồi thử lại.',
    retry: 'Thử lại',
  },
  home: {
    categories: 'Danh mục sản phẩm',
    popular: 'Bán chạy',
    newest: 'Hàng mới về',
    seeAll: 'Xem tất cả',
    range: (products: string, from: string) => `${products}, từ ${from}.`,
    seeCollection: (title: string) => `Xem ${lower(title)}`,
  },
  promises: {
    delivery: (days?: string) => ['Giao toàn quốc', days].filter(Boolean).join(' '),
    freeFrom: (amount: string) => `, miễn phí cho đơn từ ${amount}`,
    returns: (days: number) => `Đổi trả trong ${days} ngày`,
    returnsHint: 'Tính từ lúc nhận hàng',
    /** After paying in cash. A code is for a bank transfer. */
    orCode: 'Hoặc chuyển khoản bằng mã QR',
    orTransfer: 'Hoặc chuyển khoản',
    orCard: 'Hoặc trả bằng thẻ',
    orTransferOrCard: 'Hoặc chuyển khoản, trả bằng thẻ',
  },
  listing: {
    sortNames: {
      'ban-chay': 'Bán chạy',
      moi: 'Mới nhất',
      'gia-tang': 'Giá thấp đến cao',
      'gia-giam': 'Giá cao đến thấp',
    },
    categories: 'Loại sản phẩm',
    all: 'Tất cả',
    filters: 'Bộ lọc',
    openFilters: (count: number) => (count > 0 ? `Lọc (${count})` : 'Lọc'),
    closeFilters: 'Đóng bộ lọc',
    sort: 'Sắp xếp',
    removeFilter: (name: string, value: string) => `Bỏ lọc ${name} ${value}`,
    clearFilters: 'Bỏ lọc',
    heading: 'Sản phẩm',
    nothing: 'Không có sản phẩm nào phù hợp.',
    more: (count: number) => `Xem thêm ${count} sản phẩm`,
    show: (count: number) => (count > 0 ? `Xem ${count} sản phẩm` : 'Không có sản phẩm nào'),
    results: (query: string) => `Kết quả cho “${query}”`,
  },
  card: {
    colors: (names: string) => `Màu: ${names}`,
  },
  product: {
    breadcrumb: 'Đường dẫn',
    taxAdded: (name: string) => `Giá chưa gồm ${name}`,
    choose: (option: string) => `Chọn ${option.toLowerCase()}`,
    chooseFirst: (option: string) => `Chọn ${option.toLowerCase()} trước khi thêm vào giỏ.`,
    add: 'Thêm vào giỏ',
    left: (count: number) => `Chỉ còn ${count} chiếc`,
    /** After the name of something that can be chosen. */
    soldOut: 'hết hàng',
    arrival: (when: ReactNode) => <>Đặt hôm nay, nhận khoảng {when}. </>,
    delivers: 'Giao toàn quốc. ',
    fee: (fee: string) => `Ship ${fee}`,
    description: 'Mô tả',
    allSpecs: (count: number) => `Xem tất cả ${count} thông số`,
    fewerSpecs: 'Thu gọn',
    deliveryAndReturns: 'Giao hàng và đổi trả',
    returns: (days: number) => `Đổi trả trong ${days} ngày từ lúc nhận hàng`,
    howToReturn: 'Xem cách đổi trả',
    related: 'Mặc cùng',
    buy: 'Mua',
    photo: (title: string, number: number) => `${title}, ảnh ${number}`,
    photos: 'Ảnh sản phẩm',
    thumbnails: 'Các ảnh',
    showPhoto: (number: number) => `Xem ảnh ${number}`,
  },
  compare: {
    title: 'So sánh sản phẩm',
    button: 'So sánh',
    add: (title: string) => `So sánh ${title}`,
    chosen: 'Sản phẩm để so sánh',
    most: (most: number) => `Chọn tối đa ${most} sản phẩm.`,
    full: (most: number) => `Đã đủ ${most} sản phẩm.`,
    needsMore: 'Chọn thêm sản phẩm để so sánh.',
    clear: 'Bỏ so sánh tất cả',
    open: (count: number) => `So sánh ${count} sản phẩm`,
    chooseMore: 'Chọn thêm sản phẩm',
    addProduct: 'Thêm sản phẩm',
    nothing:
      'Chưa có sản phẩm nào để so sánh. Mở một sản phẩm rồi bấm So sánh, sau đó chọn thêm sản phẩm khác.',
    onlyDifferent: 'Chỉ hiện điểm khác nhau',
    price: 'Giá',
    remove: (title: string) => `Bỏ ${title}`,
    /** The options of the products, above their specs. */
    options: 'Có thể chọn',
    unknown: 'Chưa có thông tin',
    allSame: 'Các sản phẩm này giống nhau về mọi thông số.',
    noSpecs: 'Các sản phẩm này chưa có thông số.',
  },
  cart: {
    title: 'Giỏ hàng',
    close: 'Đóng giỏ hàng',
    total: 'Tổng tạm tính',
    order: 'Đặt hàng',
    empty: 'Bạn chưa chọn sản phẩm nào.',
    untilFree: (amount: string) => `Mua thêm ${amount} để được miễn phí ship`,
    isFree: 'Đơn này được miễn phí ship',
    quantityOf: (title: string) => `Số lượng ${title}`,
    less: 'Bớt một',
    more: 'Thêm một',
    remove: 'Bỏ',
    removeLine: (title: string) => `Bỏ ${title} khỏi giỏ`,
    soldOut: 'Vừa hết hàng. Hãy bỏ khỏi giỏ để đặt các món khác.',
    onlyLeft: (count: number) => `Chỉ còn ${count} chiếc. Hãy bớt số lượng.`,
    gone: 'Giỏ hàng này không còn nữa. Hãy tải lại trang.',
    ordered: 'Giỏ hàng này đã được đặt ở nơi khác hoặc không còn nữa. Hãy tải lại trang.',
  },
  checkout: {
    title: 'Đặt hàng',
    back: 'Quay lại mua hàng',
    empty: 'Giỏ hàng đang trống',
    emptyHint: 'Chọn sản phẩm rồi quay lại đây để đặt hàng.',
    summary: 'Đơn hàng',
    seeOrder: (items: number) => `Xem đơn hàng (${items} món)`,
    recipient: 'Người nhận',
    name: 'Họ tên',
    nameMissing: 'Nhập họ tên người nhận.',
    phone: 'Số điện thoại',
    email: 'Email',
    emailHint: 'Shop báo vào đây khi nhận đơn và khi gửi hàng.',
    address: 'Địa chỉ nhận hàng',
    note: 'Ghi chú cho người giao',
    delivery: 'Cách giao',
    noDelivery: 'Shop chưa giao được tới địa chỉ này.',
    /** The link is to a chat with the shop. */
    askShop: (link: ReactNode) => <> {link} để được giúp.</>,
    payment: 'Cách trả tiền',
    noPayment: 'Shop đang tạm ngừng nhận đơn trên trang web.',
    totalChanged: (total: string) => `Tổng tiền vừa đổi thành ${total}. Xem lại rồi bấm Đặt hàng.`,
    quantityChanged: 'Số lượng trong giỏ vừa đổi. Xem lại rồi bấm Đặt hàng.',
    offline: 'Chưa kết nối được. Kiểm tra mạng rồi bấm lại, đơn sẽ không bị đặt hai lần.',
    notInStock: 'Có món trong giỏ không đủ hàng. Hãy mở giỏ hàng để bớt số lượng hoặc bỏ món đó.',
    openCart: 'Mở giỏ hàng',
    order: (total?: string) => (total ? `Đặt hàng, ${total}` : 'Đặt hàng'),
    /** `link` makes one to a policy. */
    consent: (link: (page: string, text: string) => ReactNode) => (
      <>
        Bấm Đặt hàng là bạn đồng ý với {link('dieu-kien', 'điều kiện mua hàng')} và{' '}
        {link('bao-mat', 'chính sách bảo mật')}.
      </>
    ),
    code: 'Mã giảm giá',
    codeMissing: 'Nhập mã giảm giá.',
    useCode: 'Áp dụng',
    dropCode: (code: string) => `Bỏ mã ${code}`,
  },
  phoneProblems: {
    missing: 'Nhập số điện thoại để shop gọi khi giao.',
    notDigits: 'Số điện thoại chỉ có chữ số.',
    noZero: 'Số điện thoại bắt đầu bằng số 0.',
    tooShort: (missing: number) => `Số điện thoại còn thiếu ${missing} số.`,
    tooLong: (extra: number) => `Số điện thoại thừa ${extra} số.`,
    unknown: 'Không có đầu số này. Kiểm tra lại số điện thoại.',
  },
  emailProblems: {
    noAt: 'Email còn thiếu @. Sửa lại hoặc để trống.',
    wrong: 'Email này chưa đúng. Sửa lại hoặc để trống.',
  },
  address: {
    /** By `labels` in `api/internal/address/countries.json`. */
    labels: {
      address1: 'Số nhà, tên đường',
      address2: 'Căn hộ, tầng',
      ward: 'Phường, xã',
      city: 'Thành phố',
      state: 'Bang',
      postcode: 'Mã bưu chính',
      province: 'Tỉnh',
      prefecture: 'Tỉnh',
      county: 'Hạt',
      municipality: 'Thành phố, huyện',
      emirate: 'Tiểu vương quốc',
      area: 'Khu vực',
      district: 'Quận, huyện',
      subdistrict: 'Phường, xã',
      barangay: 'Barangay',
      suburb: 'Khu vực',
      colonia: 'Khu dân cư (colonia)',
      bairro: 'Khu phố (bairro)',
      zip: 'Mã ZIP',
      eircode: 'Eircode',
    },
    streetMissing: 'Nhập số nhà và tên đường.',
    enter: (label: string) => `Nhập ${lower(label)}.`,
    choose: (label: string) => `Chọn ${lower(label)}.`,
    chooseFromList: (label: string) => `Chọn ${lower(label)} có trong danh sách.`,
    /** In Vietnam both are chosen from a list. */
    province: 'Tỉnh, thành phố',
    provinceMissing: 'Chọn tỉnh, thành phố.',
    provinceFirst: 'Chọn tỉnh, thành phố trước.',
    ward: 'Phường, xã',
    wardMissing: 'Chọn phường, xã.',
    typeToFind: 'Gõ để tìm',
    notFound: 'Không tìm thấy.',
  },
  order: {
    title: (number: string) => `Đơn ${number}`,
    untitled: 'Đơn hàng',
    /** The state of the whole order. */
    is: {
      cancelled: (number: string) => `Đơn ${number} đã huỷ`,
      refused: (number: string) => `Đơn ${number} giao không thành công`,
      delivered: (number: string) => `Đơn ${number} đã giao`,
      inTransit: (number: string) => `Đơn ${number} đang giao`,
      transfer: (number: string) => `Đơn ${number} đang chờ chuyển khoản`,
      online: (number: string) => `Đơn ${number} đang chờ thanh toán`,
      processing: (number: string) => `Đơn ${number} đang chờ ngân hàng xác nhận`,
      preparing: (number: string) => `Đơn ${number} đang được chuẩn bị`,
    },
    received: (number: string) => `Đã nhận đơn ${number}`,
    /** What happens next, and what is paid in cash then. */
    next: (arrival?: ReactNode, cash?: ReactNode) => (
      <>
        {arrival ? <>Bạn sẽ nhận hàng khoảng {arrival}</> : 'Shop đang chuẩn bị hàng'}
        {cash && <> và trả {cash} cho người giao</>}.
      </>
    ),
    transferLater: (amount: string, by?: string) =>
      ` Shop sẽ liên hệ để bạn chuyển khoản ${amount}${by ? ` trước ${by}, sau đó đơn sẽ tự huỷ` : ''}.`,
    emails: (email: string) => `Shop gửi email xác nhận và tin giao hàng tới ${email}. `,
    keepNumber: (number: string) => `Lưu mã đơn ${number} để tra cứu bằng số điện thoại đặt hàng.`,
    track: 'Theo dõi đơn hàng',
    continue: 'Mua tiếp',
    items: 'Đơn hàng',
    returned: (count: number) => `Đã trả lại ${count}`,
    removed: (count: number) => `Đã bỏ ${count}`,
    totalNow: 'Sau khi thay đổi',
    due: 'Còn phải trả',
    deliverTo: 'Giao đến',
    placed: 'Đã đặt hàng',
    cancelled: 'Đã huỷ',
    /** What the shop waits for. */
    awaits: {
      transfer: 'Chờ chuyển khoản',
      online: 'Chờ thanh toán',
      processing: 'Chờ ngân hàng xác nhận',
    },
    paid: 'Shop đã nhận tiền',
    payBy: (amount: string, by: string) => `${amount}, trước ${by}`,
    onItsWay: 'Đang giao',
    refused: 'Giao không thành công',
    sentParcel: (number: number) => `Đã gửi kiện ${number}`,
    sent: 'Đã gửi hàng',
    tracking: (number: string) => `mã vận đơn ${number}`,
    delivered: 'Đã giao',
    payOnDelivery: (amount: string) => `Trả ${amount} khi nhận`,
    /** For who can't see the marks of the steps. */
    done: ', xong',
    toCome: ', chưa tới',
  },
  transfer: {
    title: (amount: string, number: string) => `Chuyển ${amount} để xong đơn ${number}`,
    hint: 'Mở app ngân hàng và quét mã. Số tiền và nội dung đã điền sẵn.',
    /** For a shop that says itself where to send the money. */
    guideHint: 'Chuyển theo hướng dẫn dưới đây, ghi đúng nội dung để shop nhận ra đơn của bạn.',
    /** What to write with the transfer, in letters that any bank takes. */
    reference: (number: string) => `DH${number}`,
    code: (amount: string, note: string) => `Mã QR chuyển ${amount}, nội dung ${note}`,
    fileName: (note: string) => `ma-qr-${note}.png`,
    save: 'Lưu ảnh mã QR',
    bank: 'Ngân hàng',
    account: 'Số tài khoản',
    holder: 'Chủ tài khoản',
    amount: 'Số tiền',
    note: 'Nội dung',
    waiting: 'Đang chờ chuyển khoản.',
    waitingHint: ' Trang này tự đổi khi shop xác nhận đã nhận tiền.',
    deadline: (by: ReactNode) => (
      <>Hãy chuyển trước {by}. Sau lúc đó, đơn chưa trả tiền sẽ tự huỷ.</>
    ),
    copy: (what: string) => `Chép ${what.toLowerCase()}`,
    copied: (what: string) => `Đã chép ${what.toLowerCase()}`,
  },
  payment: {
    title: (amount: string, number: string) => `Trả ${amount} để xong đơn ${number}`,
    hint: 'Bạn trả bằng thẻ hoặc ví điện tử trên trang thanh toán bảo mật.',
    pay: (amount: string) => `Trả ${amount}`,
    deadline: (by: ReactNode) => <>Hãy trả trước {by}. Sau lúc đó, đơn chưa trả tiền sẽ tự huỷ.</>,
    received: 'Shop đã nhận được tiền. ',
    processing: (amount: ReactNode) => (
      <>
        Ngân hàng của bạn đang xác nhận khoản {amount}, có thể mất vài ngày. Shop chuẩn bị hàng ngay
        khi nhận được tiền.
      </>
    ),
  },
  lookup: {
    number: 'Mã đơn',
    numberMissing: 'Nhập mã đơn, ví dụ 1142.',
    phone: 'Số điện thoại đặt hàng',
    phoneMissing: 'Nhập số điện thoại lúc đặt hàng.',
    find: 'Xem đơn hàng',
  },
  returns: {
    title: 'Đổi trả',
    ask: 'Đổi hoặc trả hàng',
    askMore: 'Đổi hoặc trả món khác',
    until: (day: string) => `Đến hết ngày ${day}`,
    /** What they get instead of their money is on its way with the order. */
    exchangeSent: ' Hàng đổi được gửi cho bạn trong đơn này.',
    requested: 'Đang chờ shop duyệt. Bạn chưa cần gửi hàng về.',
    approved: (name: string) =>
      `Shop đã duyệt. Liên hệ shop để hẹn cách gửi hàng về, và ghi ${name} lên kiện hàng.`,
    closed: 'Shop đã xử lý xong.',
    declined: (reason: string) => `Shop không nhận yêu cầu này${reason ? `: ${reason}` : '.'}`,
    exchangeName: (name: string) => `Đổi hàng ${name}`,
    returnName: (name: string) => `Trả hàng ${name}`,
    sendBack: 'Gửi về',
    getInstead: 'Đổi lấy',
    postage: 'Phí gửi trả bạn chịu',
    nothingChosen: 'Chọn món bạn muốn đổi hoặc trả.',
    unfinished: 'Còn chỗ chưa chọn ở phía trên.',
    offline: 'Chưa kết nối được. Kiểm tra mạng rồi bấm lại, yêu cầu sẽ không bị gửi hai lần.',
    send: 'Gửi yêu cầu',
    cancel: 'Thôi',
    hint: 'Shop xem yêu cầu rồi trả lời tại đây. Bạn chưa cần gửi hàng về.',
    quantity: 'Số lượng',
    reason: 'Lý do',
    chooseReason: 'Chọn lý do',
    reasonMissing: 'Chọn lý do.',
    wish: 'Bạn muốn',
    note: 'Nói thêm cho shop',
    swapGone: 'Loại này vừa hết hàng. Chọn loại khác.',
    refund: 'Nhận lại tiền',
    /** The title is empty for a product without options. */
    swapSame: (title: string) => ['Đổi cái khác cùng loại', title].filter(Boolean).join(' '),
    swapFor: (title: string) => `Đổi sang ${title}`,
    reasons: {
      too_small: 'Quá nhỏ',
      too_large: 'Quá lớn',
      changed_mind: 'Mình đổi ý',
      not_as_described: 'Không giống mô tả',
      wrong_item: 'Shop giao sai món',
      defective: 'Bị lỗi hoặc hư hỏng',
      other: 'Lý do khác',
    },
  },

  /**
   * The shop's terms, by the last part of their address. They only say what the site does or what is in
   * the settings. The shop still has to read them and add its own rules before it opens.
   */
  policies: {
    'giao-hang': {
      title: 'Giao hàng',
      body: ({ shop, formatFee, formatMoney, howLong }: About): ReactNode => (
        <>
          <p>Shop giao hàng trên toàn quốc. Phí ship hiện ra trước khi bạn đặt hàng.</p>
          <ul>
            {shop.deliveries.map((way) => (
              <li key={way.name}>
                {way.name}: {formatFee(way.price)}
                {howLong(way) && `, nhận hàng sau ${howLong(way)}`}
                {way.freeFrom !== null && `, miễn phí cho đơn từ ${formatMoney(way.freeFrom)}`}.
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
      body: ({ shop }: About): ReactNode =>
        shop.returnDays > 0 ? (
          <>
            <p>
              Bạn đổi hoặc trả hàng được trong {shop.returnDays} ngày từ ngày nhận.{' '}
              {shop.returnsOnline ? (
                <>
                  Mở trang đơn hàng hoặc <Link to="/tra-cuu-don">tra cứu đơn</Link>, chọn món muốn
                  đổi hay trả, rồi đợi shop duyệt trước khi gửi hàng về.
                </>
              ) : (
                'Hãy liên hệ shop kèm mã đơn trước khi gửi hàng về.'
              )}
            </p>
            <p>Shop hoàn tiền sau khi nhận lại và kiểm tra hàng.</p>
          </>
        ) : (
          <p>Shop đang viết phần này. Hãy liên hệ shop nếu bạn cần đổi hoặc trả hàng.</p>
        ),
    },
    'thanh-toan': {
      title: 'Thanh toán',
      body: ({ shop, formatMinutes }: About): ReactNode => {
        const cancelled =
          shop.payWithin > 0 && ` Đơn chưa trả tiền sau ${formatMinutes(shop.payWithin)} sẽ tự huỷ.`
        const about = {
          cod: 'Trả tiền khi nhận hàng: bạn đưa tiền mặt cho người giao.',
          bank_transfer: (
            <>
              {hasVietQR(shop)
                ? 'Chuyển khoản bằng mã QR: mã hiện ra sau khi bạn đặt hàng, đã có sẵn số tiền và nội dung.'
                : 'Chuyển khoản ngân hàng: cách chuyển hiện ra sau khi bạn đặt hàng.'}{' '}
              Shop gửi hàng sau khi nhận được tiền.{cancelled}
            </>
          ),
          online: (
            <>
              Thẻ hoặc ví điện tử: bạn trả ngay sau khi đặt hàng, trên trang của bên xử lý thanh
              toán. Shop không thấy số thẻ của bạn.{cancelled}
            </>
          ),
        }
        return (
          <ul>
            {shop.paymentMethods.map((way) => (
              <li key={way}>{about[way]}</li>
            ))}
          </ul>
        )
      },
    },
    'bao-mat': {
      title: 'Bảo mật thông tin',
      body: ({ site, shop }: About): ReactNode => (
        <>
          <p>
            Khi bạn đặt hàng, shop lưu họ tên, số điện thoại,{' '}
            {shop.emails && 'email nếu bạn điền, '}
            địa chỉ và các món đã đặt. Shop dùng những thông tin này để giao hàng, liên hệ về đơn
            hàng và xử lý đổi trả, và chỉ đưa cho bên vận chuyển phần cần để giao hàng.
            {shop.paymentMethods.includes('online') &&
              ' Nếu bạn trả bằng thẻ hoặc ví điện tử, bên xử lý thanh toán nhận mã đơn, số tiền và email của bạn.'}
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
      body: ({ shop }: About): ReactNode => (
        <>
          <p>
            Bạn không cần tài khoản để mua hàng. Đơn được ghi nhận khi trang hiện mã đơn.
            {shop.taxIncluded && ` Giá trên trang đã gồm ${shop.taxName}.`}
            {shop.taxAdded &&
              ` Giá trên trang chưa gồm ${shop.taxName}, phần này được cộng thêm trong giỏ hàng.`}{' '}
            Tổng tiền của đơn là số hiện ra lúc bạn bấm Đặt hàng.
          </p>
          <p>Nếu có món vừa hết hoặc giá vừa đổi, trang sẽ báo để bạn xem lại trước khi đặt.</p>
        </>
      ),
    },
  },
}
