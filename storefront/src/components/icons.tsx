import type { SVGProps } from 'react'

function Icon({ children, width = 22, height = 22, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      // Not attributes: ui-sdk's stylesheet makes icons in its buttons smaller.
      style={{ width, height }}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {children}
    </svg>
  )
}

type Props = SVGProps<SVGSVGElement>

export const MenuIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 7h16M4 12h16M4 17h16" />
  </Icon>
)
export const SearchIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </Icon>
)
export const GlobeIcon = (props: Props) => (
  <Icon {...props}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17" />
  </Icon>
)
export const BagIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M5 8h14l1 12H4L5 8ZM8.5 8V7a3.5 3.5 0 0 1 7 0v1" />
  </Icon>
)
export const BackIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m14.5 5-7 7 7 7" />
  </Icon>
)
export const DownIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m6 9.5 6 6 6-6" />
  </Icon>
)
export const CloseIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m6 6 12 12M18 6 6 18" />
  </Icon>
)
export const FilterIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
    <circle cx="15" cy="8" r="2" />
    <circle cx="9" cy="16" r="2" />
  </Icon>
)
export const MinusIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M6 12h12" />
  </Icon>
)
export const PlusIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M6 12h12M12 6v12" />
  </Icon>
)
export const CheckIcon = (props: Props) => (
  <Icon {...props}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </Icon>
)
export const TruckIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z" />
    <circle cx="7.5" cy="17.5" r="1.8" />
    <circle cx="17" cy="17.5" r="1.8" />
  </Icon>
)
export const SwapIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5" />
  </Icon>
)
export const CashIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3 6.5h18v11H3z" />
    <circle cx="12" cy="12" r="2.5" />
  </Icon>
)
export const CopyIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M9 9h11v11H9zM15 9V4H4v11h5" />
  </Icon>
)
export const ChatIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 5h16v11h-9l-4 4v-4H4z" />
  </Icon>
)
