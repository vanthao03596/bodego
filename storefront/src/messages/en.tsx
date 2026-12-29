import { Link } from '@tanstack/react-router'

import { hasVietQR } from '../lib/payment'
import type { Messages } from '.'

const count = (number: number, one: string, many: string) =>
  `${number} ${number === 1 ? one : many}`

/** Within a sentence. "Postcode" becomes "postcode", and "ZIP code" stays. */
const lower = (text: string) => text.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())

export const en: Messages = {
  paths: {
    'san-pham': 'products',
    'danh-muc': 'categories',
    'bo-suu-tap': 'collections',
    'tim-kiem': 'search',
    'so-sanh': 'compare',
    'dat-hang': 'checkout',
    'don-hang': 'orders',
    'tra-cuu-don': 'track-order',
    'chinh-sach': 'policies',
    'giao-hang': 'delivery',
    'doi-tra': 'returns',
    'thanh-toan': 'payment',
    'bao-mat': 'privacy',
    'dieu-kien': 'terms',
  },
  params: { loc: 'filter', sap: 'sort', trang: 'page', sp: 'products', ma: 'number' },
  sorts: {
    'ban-chay': 'popular',
    moi: 'newest',
    'gia-tang': 'price',
    'gia-giam': 'price-desc',
  },

  unnamedShop: '[Shop name]',
  offline: "Couldn't connect. Check your connection and try again.",
  trouble: 'Something went wrong on our side. Wait a moment and try again.',
  optional: '(optional)',
  soldOut: 'Sold out',
  free: 'Free',
  from: 'From',
  priceBefore: 'Price before',
  yes: 'Yes',
  no: 'No',
  am: 'AM',
  pm: 'PM',
  arrives: (when) => `Arrives around ${when}`,
  days: (days) => `${days.join('–')} ${days.at(-1) === 1 ? 'day' : 'days'}`,
  hours: (hours) => count(hours, 'hour', 'hours'),
  minutes: (minutes) => count(minutes, 'minute', 'minutes'),
  products: (number) => count(number, 'product', 'products'),
  quantity: (number) => `Quantity ${number}`,
  allProducts: 'All products',
  seeProducts: 'See products',
  seeAllProducts: 'See all products',
  specs: 'Specifications',
  otherSpecs: 'Other details',
  chatOnZalo: 'Message us on Zalo',
  trackOrder: 'Track your order',
  ways: {
    cod: { title: 'Cash on delivery', hint: 'Pay the courier in cash' },
    code: { title: 'Bank transfer with a QR code', hint: 'You see the code after you order' },
    bank_transfer: { title: 'Bank transfer', hint: 'You see where to send it after you order' },
    online: {
      title: 'Card or digital wallet',
      hint: 'You pay on a secure page right after you order',
    },
  },
  payBy: (ways) => {
    const names = { cod: 'cash on delivery', bank_transfer: 'bank transfer', online: 'card' }
    const list = new Intl.ListFormat('en', { type: 'disjunction' }).format(
      ways.map((way) => names[way]),
    )
    return list.charAt(0).toUpperCase() + list.slice(1)
  },
  subtotal: 'Subtotal',
  discount: 'Discount',
  delivery: 'Delivery',
  tax: (name) => name,
  taxIncluded: (name) => `Includes ${name}`,
  total: 'Total',

  layout: {
    skip: 'Skip to the content',
    offer: 'Offer',
    freeFrom: (amount) => `Free delivery on orders from ${amount}`,
    categories: 'Categories',
    menu: 'Menu',
    openMenu: 'Open the menu',
    closeMenu: 'Close the menu',
    search: 'Search products',
    cart: (number) => (number > 0 ? `Cart, ${count(number, 'item', 'items')}` : 'Cart'),
    help: 'Help',
    taxCode: 'Tax number',
    address: 'Address',
    phone: 'Phone',
    email: 'Email',
  },
  problems: {
    notFound: "We can't find this page",
    notFoundHint: 'The product may no longer be available, or a part of the link is missing.',
    notLoaded: "This page didn't load",
    notLoadedHint: 'Check your connection and try again.',
    retry: 'Try again',
  },
  home: {
    categories: 'Product categories',
    popular: 'Best sellers',
    newest: 'New in',
    seeAll: 'See all',
    range: (products, from) => `${products}, from ${from}.`,
    seeCollection: (title) => `Shop ${title}`,
  },
  promises: {
    delivery: (days) => (days ? `Nationwide delivery in ${days}` : 'Nationwide delivery'),
    freeFrom: (amount) => `, free on orders from ${amount}`,
    returns: (days) => `Returns within ${count(days, 'day', 'days')}`,
    returnsHint: 'Counted from the day it arrives',
    orCode: 'Or a bank transfer with a QR code',
    orTransfer: 'Or by bank transfer',
    orCard: 'Or by card',
    orTransferOrCard: 'Or by bank transfer or card',
  },
  listing: {
    sortNames: {
      'ban-chay': 'Best selling',
      moi: 'Newest',
      'gia-tang': 'Price, low to high',
      'gia-giam': 'Price, high to low',
    },
    categories: 'Category',
    all: 'All',
    filters: 'Filters',
    openFilters: (number) => (number > 0 ? `Filter (${number})` : 'Filter'),
    closeFilters: 'Close the filters',
    sort: 'Sort',
    removeFilter: (name, value) => `Remove the filter ${name} ${value}`,
    clearFilters: 'Clear filters',
    heading: 'Products',
    nothing: 'No products match.',
    more: (number) => `Show ${count(number, 'more product', 'more products')}`,
    show: (number) => (number > 0 ? `Show ${count(number, 'product', 'products')}` : 'No products'),
    results: (query) => `Results for “${query}”`,
  },
  card: {
    colors: (names) => `Comes in ${names}`,
  },
  product: {
    breadcrumb: 'Breadcrumb',
    taxAdded: (name) => `Price without ${name}`,
    choose: (option) => `Choose ${lower(option)}`,
    chooseFirst: (option) => `Choose the ${lower(option)} before you add it to your cart.`,
    add: 'Add to cart',
    left: (number) => `Only ${number} left`,
    soldOut: 'sold out',
    arrival: (when) => <>Order today, and it arrives around {when}. </>,
    delivers: 'We deliver nationwide. ',
    fee: (fee) => `Delivery: ${fee}`,
    description: 'Description',
    allSpecs: (number) => `Show all ${number} specifications`,
    fewerSpecs: 'Show fewer',
    deliveryAndReturns: 'Delivery and returns',
    returns: (days) => `Return it within ${count(days, 'day', 'days')} of delivery`,
    howToReturn: 'How returns work',
    related: 'Goes well with',
    buy: 'Buy',
    photo: (title, number) => `${title}, photo ${number}`,
    photos: 'Product photos',
    thumbnails: 'All photos',
    showPhoto: (number) => `Show photo ${number}`,
  },
  compare: {
    title: 'Compare products',
    button: 'Compare',
    add: (title) => `Compare ${title}`,
    chosen: 'Products to compare',
    most: (most) => `Choose up to ${most} products.`,
    full: (most) => `${most} products are the most you can compare.`,
    needsMore: 'Choose another product to compare it with.',
    clear: 'Remove all products to compare',
    open: (number) => `Compare ${number} products`,
    chooseMore: 'Choose more products',
    addProduct: 'Add a product',
    nothing:
      'There is nothing to compare yet. Open a product and press Compare, then choose another one.',
    onlyDifferent: 'Only show differences',
    price: 'Price',
    remove: (title) => `Remove ${title}`,
    options: 'Options',
    unknown: 'Not known',
    allSame: 'These products have the same specifications.',
    noSpecs: "These products don't have specifications yet.",
  },
  cart: {
    title: 'Cart',
    close: 'Close the cart',
    total: 'Estimated total',
    order: 'Checkout',
    empty: 'Your cart is empty.',
    untilFree: (amount) => `Add ${amount} more for free delivery`,
    isFree: 'This order has free delivery',
    quantityOf: (title) => `Quantity of ${title}`,
    less: 'One less',
    more: 'One more',
    remove: 'Remove',
    removeLine: (title) => `Remove ${title} from the cart`,
    soldOut: 'This has just sold out. Remove it to order the rest.',
    onlyLeft: (number) => `Only ${number} left. Lower the quantity.`,
    gone: 'This cart no longer exists. Please reload the page.',
    ordered: 'This cart was ordered somewhere else, or no longer exists. Please reload the page.',
  },
  checkout: {
    title: 'Checkout',
    back: 'Back to the shop',
    empty: 'Your cart is empty',
    emptyHint: 'Choose a product, then come back here to order it.',
    summary: 'Your order',
    seeOrder: (items) => `See your order (${count(items, 'item', 'items')})`,
    recipient: 'Recipient',
    name: 'Full name',
    nameMissing: "Enter the recipient's name.",
    phone: 'Phone number',
    email: 'Email',
    emailHint: 'We write to you when we have your order and when we send it.',
    address: 'Delivery address',
    note: 'Note for the courier',
    delivery: 'Delivery method',
    noDelivery: "We don't deliver to this address yet.",
    askShop: (link) => <> {link} for help.</>,
    payment: 'Payment method',
    noPayment: "We aren't taking orders on this website at the moment.",
    totalChanged: (total) => `The total is now ${total}. Check it, then press Place order.`,
    quantityChanged: 'A quantity in your cart has just changed. Check it, then press Place order.',
    offline: "Couldn't connect. Check your connection and press again. You won't order twice.",
    notInStock:
      "We don't have enough of something in your cart. Open the cart to lower its quantity or remove it.",
    openCart: 'Open the cart',
    order: (total) => (total ? `Place order, ${total}` : 'Place order'),
    consent: (link) => (
      <>
        By placing your order, you agree to our {link('dieu-kien', 'terms of sale')} and{' '}
        {link('bao-mat', 'privacy policy')}.
      </>
    ),
    code: 'Discount code',
    codeMissing: 'Enter a discount code.',
    useCode: 'Apply',
    dropCode: (code) => `Remove the code ${code}`,
  },
  phoneProblems: {
    missing: 'Enter a phone number we can call about the delivery.',
    notDigits: 'A phone number only has digits.',
    noZero: 'A phone number starts with 0.',
    tooShort: (missing) =>
      `${count(missing, 'digit is', 'digits are')} missing from this phone number.`,
    tooLong: (extra) => `This phone number has ${count(extra, 'digit', 'digits')} too many.`,
    unknown: 'No phone number starts like this. Please check it.',
  },
  emailProblems: {
    noAt: 'This email address has no @. Correct it or leave it empty.',
    wrong: "This email address isn't right. Correct it or leave it empty.",
  },
  address: {
    labels: {
      address1: 'Street address',
      address2: 'Apartment, floor',
      ward: 'Ward',
      city: 'City',
      state: 'State',
      postcode: 'Postcode',
      province: 'Province',
      prefecture: 'Prefecture',
      county: 'County',
      municipality: 'City or municipality',
      emirate: 'Emirate',
      area: 'Area',
      district: 'District',
      subdistrict: 'Subdistrict',
      barangay: 'Barangay',
      suburb: 'Suburb',
      colonia: 'Colonia',
      bairro: 'Bairro',
      zip: 'ZIP code',
      eircode: 'Eircode',
    },
    streetMissing: 'Enter the street address.',
    enter: (label) => `Enter the ${lower(label)}.`,
    choose: (label) => `Choose the ${lower(label)}.`,
    chooseFromList: (label) => `Choose the ${lower(label)} from the list.`,
    province: 'Province or city',
    provinceMissing: 'Choose the province or city.',
    provinceFirst: 'Choose the province or city first.',
    ward: 'Ward',
    wardMissing: 'Choose the ward.',
    typeToFind: 'Type to search',
    notFound: 'Nothing found.',
  },
  order: {
    title: (number) => `Order ${number}`,
    untitled: 'Order',
    is: {
      cancelled: (number) => `Order ${number} was cancelled`,
      refused: (number) => `Order ${number} couldn't be delivered`,
      delivered: (number) => `Order ${number} was delivered`,
      inTransit: (number) => `Order ${number} is on its way`,
      transfer: (number) => `Order ${number} is waiting for your bank transfer`,
      online: (number) => `Order ${number} is waiting for your payment`,
      processing: (number) => `Order ${number} is waiting for your bank to confirm`,
      preparing: (number) => `Order ${number} is being prepared`,
    },
    received: (number) => `We've received your order ${number}`,
    next: (arrival, cash) => (
      <>
        {arrival ? <>It arrives around {arrival}</> : "We're preparing it"}
        {cash && <>, and you pay {cash} to the courier</>}.
      </>
    ),
    transferLater: (amount, by) =>
      ` We'll contact you about transferring ${amount}${by ? ` before ${by}, after which the order is cancelled` : ''}.`,
    emails: (email) => `We'll email ${email} to confirm it and when it's on its way. `,
    keepNumber: (number) =>
      `Keep the order number ${number}: with your phone number, it's how you track this order.`,
    track: 'Track your order',
    continue: 'Continue shopping',
    items: 'Your order',
    returned: (number) => `${number} returned`,
    removed: (number) => `${number} removed`,
    totalNow: 'After changes',
    due: 'Still to pay',
    deliverTo: 'Deliver to',
    placed: 'Order placed',
    cancelled: 'Cancelled',
    awaits: {
      transfer: 'Waiting for your bank transfer',
      online: 'Waiting for your payment',
      processing: 'Waiting for your bank to confirm',
    },
    paid: "We've received your payment",
    payBy: (amount, by) => `${amount}, before ${by}`,
    onItsWay: 'On its way',
    refused: "Couldn't be delivered",
    sentParcel: (number) => `Parcel ${number} sent`,
    sent: 'Sent',
    tracking: (number) => `tracking number ${number}`,
    delivered: 'Delivered',
    payOnDelivery: (amount) => `Pay ${amount} when it arrives`,
    done: ', done',
    toCome: ', still to come',
  },
  transfer: {
    title: (amount, number) => `Transfer ${amount} to complete order ${number}`,
    hint: 'Open your banking app and scan the code. It has the amount and the reference.',
    guideHint:
      'Send it as described below, with this reference so that we know it is for your order.',
    reference: (number) => `Order ${number}`,
    code: (amount, note) => `QR code to transfer ${amount} with the reference ${note}`,
    fileName: (note) => `qr-code-${note}.png`,
    save: 'Save the QR code',
    bank: 'Bank',
    account: 'Account number',
    holder: 'Account holder',
    amount: 'Amount',
    note: 'Reference',
    waiting: 'Waiting for your bank transfer.',
    waitingHint: " This page changes by itself once we've confirmed your payment.",
    deadline: (by) => <>Please pay before {by}. An order that isn't paid by then is cancelled.</>,
    copy: (what) => `Copy the ${lower(what)}`,
    copied: (what) => `Copied the ${lower(what)}`,
  },
  payment: {
    title: (amount, number) => `Pay ${amount} to complete order ${number}`,
    hint: 'You pay by card or digital wallet on a secure page.',
    pay: (amount) => `Pay ${amount}`,
    deadline: (by) => <>Please pay before {by}. An order that isn't paid by then is cancelled.</>,
    received: "We've received your payment. ",
    processing: (amount) => (
      <>
        Your bank is confirming the payment of {amount}, which can take a few days. We'll prepare
        your order as soon as we have it.
      </>
    ),
  },
  lookup: {
    number: 'Order number',
    numberMissing: 'Enter the order number, such as 1142.',
    phone: 'Phone number you ordered with',
    phoneMissing: 'Enter the phone number you ordered with.',
    find: 'View order',
  },
  returns: {
    title: 'Returns and exchanges',
    ask: 'Return or exchange something',
    askMore: 'Return or exchange something else',
    until: (day) => `Until the end of ${day}`,
    exchangeSent: ' What you get instead is sent to you as a part of this order.',
    requested: "We're looking at your request. Don't send anything back yet.",
    approved: (name) =>
      `We've approved this. Contact us to arrange how to send it back, and write ${name} on the parcel.`,
    closed: 'This is finished.',
    declined: (reason) => `We can't accept this request${reason ? `: ${reason}` : '.'}`,
    exchangeName: (name) => `Exchange ${name}`,
    returnName: (name) => `Return ${name}`,
    sendBack: 'To send back',
    getInstead: 'You get',
    postage: 'Return postage you pay',
    nothingChosen: 'Choose what you want to return or exchange.',
    unfinished: 'Something above still needs an answer.',
    offline:
      "Couldn't connect. Check your connection and press again. Your request won't be sent twice.",
    send: 'Send request',
    cancel: 'Cancel',
    hint: "We look at your request and answer here. Don't send anything back yet.",
    quantity: 'Quantity',
    reason: 'Reason',
    chooseReason: 'Choose a reason',
    reasonMissing: 'Choose a reason.',
    wish: 'You want',
    note: 'Anything else we should know',
    swapGone: 'This has just sold out. Choose something else.',
    refund: 'Your money back',
    swapSame: (title) => ['Another one of the same', title].filter(Boolean).join(', '),
    swapFor: (title) => `Exchange for ${title}`,
    reasons: {
      too_small: 'Too small',
      too_large: 'Too large',
      changed_mind: 'I changed my mind',
      not_as_described: 'Not as described',
      wrong_item: 'I got the wrong item',
      defective: 'Faulty or damaged',
      other: 'Another reason',
    },
  },

  policies: {
    'giao-hang': {
      title: 'Delivery',
      body: ({ shop, formatFee, formatMoney, howLong }) => (
        <>
          <p>We deliver nationwide. You see the delivery fee before you order.</p>
          <ul>
            {shop.deliveries.map((way) => (
              <li key={way.name}>
                {way.name}: {formatFee(way.price)}
                {howLong(way) && `, arrives in ${howLong(way)}`}
                {way.freeFrom !== null && `, free on orders from ${formatMoney(way.freeFrom)}`}.
              </li>
            ))}
          </ul>
          <p>
            The fee and the time can depend on where you live. The checkout always shows the right
            ones.
          </p>
        </>
      ),
    },
    'doi-tra': {
      title: 'Returns and refunds',
      body: ({ shop }) =>
        shop.returnDays > 0 ? (
          <>
            <p>
              You can return or exchange something within {count(shop.returnDays, 'day', 'days')} of
              getting it.{' '}
              {shop.returnsOnline ? (
                <>
                  Open the page of your order or <Link to="/tra-cuu-don">look it up</Link>, choose
                  what you want to return or exchange, and wait for our approval before you send it
                  back.
                </>
              ) : (
                'Contact us with your order number before you send it back.'
              )}
            </p>
            <p>We refund you once we have the items back and have checked them.</p>
          </>
        ) : (
          <p>We're still writing this page. Contact us if you need to return something.</p>
        ),
    },
    'thanh-toan': {
      title: 'Payment',
      body: ({ shop, formatMinutes }) => {
        const cancelled =
          shop.payWithin > 0 &&
          ` An order that isn't paid within ${formatMinutes(shop.payWithin)} is cancelled.`
        const about = {
          cod: 'Cash on delivery: you pay the courier in cash.',
          bank_transfer: (
            <>
              {hasVietQR(shop)
                ? 'Bank transfer with a QR code: you see the code after you order, with the amount and the reference in it.'
                : 'Bank transfer: you see where to send it after you order.'}{' '}
              We send your order once we have your payment.{cancelled}
            </>
          ),
          online: (
            <>
              Card or digital wallet: you pay right after you order, on the page of our payment
              provider. We never see your card number.{cancelled}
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
      title: 'Privacy',
      body: ({ site, shop }) => (
        <>
          <p>
            When you order, we keep your name, phone number,{' '}
            {shop.emails && 'email address if you enter one, '}
            address and what you ordered. We use them to deliver your order, to contact you about it
            and to handle returns, and only give the carrier what it needs to deliver.
            {shop.paymentMethods.includes('online') &&
              ' If you pay by card or digital wallet, our payment provider gets the order number, the amount and your email address.'}
          </p>
          <p>
            This website keeps one cookie, to remember your cart. It doesn't use cookies for
            advertising or tracking.
          </p>
          <p>
            You can ask us to show, correct or delete your details
            {site.phone || site.email
              ? ` at ${[site.phone, site.email].filter(Boolean).join(' or ')}`
              : ' by contacting us'}
            .
          </p>
        </>
      ),
    },
    'dieu-kien': {
      title: 'Terms of sale',
      body: ({ shop }) => (
        <>
          <p>
            You don't need an account to buy something. We have your order once the page shows its
            number.
            {shop.taxIncluded && ` The prices on this website include ${shop.taxName}.`}
            {shop.taxAdded &&
              ` The prices on this website don't include ${shop.taxName}, which is added in the cart.`}{' '}
            The total of your order is the one you see when you press Place order.
          </p>
          <p>
            If something has just sold out or a price has just changed, the page tells you, so that
            you can check your order before you place it.
          </p>
        </>
      ),
    },
  },
}
