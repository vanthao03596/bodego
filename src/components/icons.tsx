import type { ReactNode, SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function Icon({ children, className = 'size-4', ...props }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {children}
    </svg>
  )
}

export const CheckIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M20 6L9 17l-5-5" />
  </Icon>
)

export const AlertIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v4.5M12 16h.01" />
  </Icon>
)

export const ChevronLeftIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M15 18l-6-6 6-6" />
  </Icon>
)

export const ClockIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Icon>
)

export const ChevronDownIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 9l6 6 6-6" />
  </Icon>
)

export const ChevronRightIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 18l6-6-6-6" />
  </Icon>
)

export const MoreIcon = (props: IconProps) => (
  <Icon {...props} strokeWidth={3}>
    <path d="M6 12h.01M12 12h.01M18 12h.01" />
  </Icon>
)

export const ColumnsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM9.5 4v16M14.5 4v16" />
  </Icon>
)

export const DownloadIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />
  </Icon>
)

export const EyeIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
    <circle cx="12" cy="12" r="2.75" />
  </Icon>
)

export const GripIcon = (props: IconProps) => (
  <Icon {...props} strokeWidth={3}>
    <path d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
  </Icon>
)

export const ArrowLeftIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M19 12H5M12 19l-7-7 7-7" />
  </Icon>
)

export const ArrowUpIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 19V5M5 12l7-7 7 7" />
  </Icon>
)

export const ArrowDownIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 5v14M19 12l-7 7-7-7" />
  </Icon>
)

export const SortIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M7 15l5 5 5-5M7 9l5-5 5 5" />
  </Icon>
)

export const SearchIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </Icon>
)

export const CloseIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M18 6L6 18M6 6l12 12" />
  </Icon>
)

export const DashboardIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="3" y="3" width="7" height="9" rx="1.5" />
    <rect x="14" y="3" width="7" height="5" rx="1.5" />
    <rect x="14" y="12" width="7" height="9" rx="1.5" />
    <rect x="3" y="16" width="7" height="5" rx="1.5" />
  </Icon>
)

export const ActivityIcon = (props: IconProps) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.5 2" />
  </Icon>
)

export const RolesIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6z" />
    <path d="m9 12 2 2 4-4" />
  </Icon>
)

export const UsersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
  </Icon>
)

export const PlusIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
)

export const TrashIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6" />
  </Icon>
)

export const TrendUpIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M22 7l-8.5 8.5-5-5L2 17M16 7h6v6" />
  </Icon>
)

export const TrendDownIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M22 17l-8.5-8.5-5 5L2 7M16 17h6v-6" />
  </Icon>
)

export const SignOutIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
  </Icon>
)

export const RefreshIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
  </Icon>
)

export const MenuIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 6h16M4 12h16M4 18h16" />
  </Icon>
)

export const OrdersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 3h12l2 5v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8l2-5zM4 8h16M9 12a3 3 0 0 0 6 0" />
  </Icon>
)

export const ProductsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12.6 3H20a1 1 0 0 1 1 1v7.4a1 1 0 0 1-.3.7l-8.6 8.6a1 1 0 0 1-1.4 0l-7.4-7.4a1 1 0 0 1 0-1.4L11.9 3.3a1 1 0 0 1 .7-.3zM16.5 7.5h.01" />
  </Icon>
)

export const ReviewsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9-4.3-4.1 5.9-.8z" />
  </Icon>
)

/** Filled, for how many a customer gave. */
export const StarIcon = (props: IconProps) => <ReviewsIcon fill="currentColor" {...props} />

export const ImagesIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM21 16l-5-5-9 9M8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z" />
  </Icon>
)

export const CollectionsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
  </Icon>
)

export const ColorsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 3s6.5 6.6 6.5 11.2a6.5 6.5 0 0 1-13 0C5.5 9.6 12 3 12 3zM12 17.5a3.3 3.3 0 0 0 3.3-3.3" />
  </Icon>
)

export const TranslationsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 6h11M8.5 3.5V6M12 6c-1 4-4 7.500-8 9M6 9c1 2.500 3 4.500 5.500 5.500M12 20.500l4.500-10 4.500 10M13.500 17h6" />
  </Icon>
)

export const SpecsIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 9.3h18M3 14.7h18M10 4v16" />
  </Icon>
)

export const InventoryIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 7.5L12 3l9 4.5v9L12 21l-9-4.5zM3 7.5l9 4.5 9-4.5M12 12v9" />
  </Icon>
)

export const CustomersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0" />
  </Icon>
)

export const DiscountsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 18L18 6M8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM16 17.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z" />
  </Icon>
)

export const GroupsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 5h16M4 12h16M4 19h10" />
  </Icon>
)

export const ShippingIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 6h11v11H3zM14 10h4l3 3v4h-7M7 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4z" />
  </Icon>
)

export const TaxesIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 21V3l2.500 1.500L10 3l2 1.500L14 3l2.500 1.500L19 3v18l-2.500-1.500L14 21l-2-1.500L10 21l-2.500-1.500zM14.500 9l-5 6M9.500 9.500h.01M14.500 14.500h.01" />
  </Icon>
)

export const PaymentsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M7 15h3" />
  </Icon>
)

export const ReturnsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 14l-5-5 5-5M4 9h10.500a5.500 5.500 0 0 1 0 11H9" />
  </Icon>
)

export const WebsiteIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM3 9.5h18M7 13h5M7 16h3M16 13h1.5v3H16z" />
  </Icon>
)

export const PagesIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 3h8l4 4v13a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM14 3v4h4M8.500 12h7M8.500 16h5" />
  </Icon>
)

export const GlobeIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c-5 5.500-5 12.500 0 18 5-5.500 5-12.500 0-18z" />
  </Icon>
)

export const LocationsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M12 21s7-6.2 7-11.5a7 7 0 1 0-14 0C5 14.800 12 21 12 21zM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z" />
  </Icon>
)

export const ChannelsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 10v10h16V10M3 10l2-6h14l2 6a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5" />
  </Icon>
)

export const PriceListsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M6 3h12v18H6zM9.5 8h5M9.500 12h5M9.500 16h3" />
  </Icon>
)

export const CategoriesIcon = (props: IconProps) => (
  <Icon {...props}>
    <rect x="9" y="3" width="6" height="5" rx="1" />
    <rect x="3" y="16" width="6" height="5" rx="1" />
    <rect x="15" y="16" width="6" height="5" rx="1" />
    <path d="M12 8v4M6 16v-4h12v4" />
  </Icon>
)

export const TransfersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
  </Icon>
)

export const BankTransfersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 10l8-6 8 6zM6 10v7M10 10v7M14 10v7M18 10v7M4 20h16" />
  </Icon>
)

export const PurchaseOrdersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 4H6v17h12V4h-3M9 2.500h6v3.500H9zM12 9.500v7M9 13.500l3 3 3-3" />
  </Icon>
)

export const SuppliersIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 21V10l6 4v-4l6 4V4h6v17zM7.500 17.500h2M14.500 17.500h2" />
  </Icon>
)

export const DraftsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M13 3H6v18h12v-8M10.500 13.500l8.500-8.500 1.500 1.500-8.500 8.500H10.500z" />
  </Icon>
)

export const SettingsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
    <circle cx="16" cy="7" r="2" />
    <circle cx="8" cy="17" r="2" />
  </Icon>
)

export const SidebarIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M5 4h14a1 1 0 011 1v14a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1zM9.5 4v16" />
  </Icon>
)

export const ReportsIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 20h16M7 20v-7M12 20V5M17 20v-10" />
  </Icon>
)

export const EyeOffIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M4 4l16 16M10 5.3a9.6 9.6 0 0 1 2-.3c5.5 0 9.5 7 9.5 7a16 16 0 0 1-2.8 3.6M6.4 6.9A15.7 15.7 0 0 0 2.5 12s3.5 7 9.5 7a9.5 9.5 0 0 0 4.6-1.2M10 10.2a2.7 2.7 0 0 0 3.8 3.8" />
  </Icon>
)

export const UndoIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />
  </Icon>
)

export const RedoIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />
  </Icon>
)

export const ComputerIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M3 5h18v11H3zM8 20h8M12 16v4" />
  </Icon>
)

export const PhoneIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M7 3h10v18H7zM11 18h2" />
  </Icon>
)

export const ExternalIcon = (props: IconProps) => (
  <Icon {...props}>
    <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  </Icon>
)
