import type { ReactNode } from 'react'

const Icon = ({
  children,
  className = 'size-4 shrink-0',
}: {
  children: ReactNode
  className?: string
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    className={className}
  >
    {children}
  </svg>
)
type Props = { className?: string }

export const FolderIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </Icon>
)
export const FolderPlusIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 10.5v5M9.5 13h5" />
  </Icon>
)
export const UploadIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M12 16V5M7.5 9.5 12 5l4.5 4.5M5 19.5h14" />
  </Icon>
)
export const GridIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />
  </Icon>
)
export const SmallGridIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 4h4v4H4zM10 4h4v4h-4zM16 4h4v4h-4zM4 10h4v4H4zM10 10h4v4h-4zM16 10h4v4h-4zM4 16h4v4H4zM10 16h4v4h-4zM16 16h4v4h-4z" />
  </Icon>
)
export const BroomIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M20 4l-7 7M8 10l6 6M8 10c-2 .5-4 2-5 5l6 6c3-1 4.5-3 5-5M6.5 18.5l2-2" />
  </Icon>
)
export const SwapIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 8h14M14.5 4.5 18 8l-3.5 3.5M20 16H6M9.5 12.5 6 16l3.5 3.5" />
  </Icon>
)
export const ListIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  </Icon>
)
export const NumbersIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M10 6h10M10 12h10M10 18h10M4 4.5h1V10M4 10h2M6 19.5H4c0-1.6 2-2 2-3.3S4.3 14.7 4 15.7" />
  </Icon>
)
export const TableIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 5h16v14H4zM4 10h16M4 14.5h16M12 10v9" />
  </Icon>
)
export const BoldIcon = (props: Props) => (
  <Icon {...props}>
    <path strokeWidth="2.25" d="M7 5h5.5a3.5 3.5 0 0 1 0 7H7zM7 12h6.5a3.5 3.5 0 0 1 0 7H7z" />
  </Icon>
)
export const ItalicIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M10 5h8M6 19h8M14.5 5l-5 14" />
  </Icon>
)
export const HeadingIcon = (props: Props) => (
  <Icon {...props}>
    <path strokeWidth="2.25" d="M5 5v14M17 5v14M5 12h12" />
  </Icon>
)
export const SubheadingIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M8 9v10M16 9v10M8 14h8" />
  </Icon>
)
export const AddImageIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M12 5H5a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 5 19h13a1.5 1.5 0 0 0 1.5-1.5V12M3.5 16l4.5-4.5 7 7M12.5 16l2.5-2.5 4 4M18.5 3v6M15.5 6h6" />
  </Icon>
)
export const CropIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M7 2v15h15M2 7h15v15" />
  </Icon>
)
export const RotateIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M20 12a8 8 0 1 1-2.5-5.8M20 3v4.5h-4.5" />
  </Icon>
)
export const FlipIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M12 3v18M8.5 7 3 17h5.5zM15.5 7 21 17h-5.5z" />
  </Icon>
)
export const LinkIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />
  </Icon>
)
export const ServerIcon = (props: Props) => (
  <Icon {...props}>
    <rect x="3" y="4" width="18" height="7" rx="1.5" />
    <rect x="3" y="13" width="18" height="7" rx="1.5" />
    <path d="M7 7.5h.01M7 16.5h.01" />
  </Icon>
)
export const AlignLeftIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 5h16M4 19h16M4 9h8v6H4z" />
  </Icon>
)
export const AlignCenterIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 5h16M4 19h16M8 9h8v6H8z" />
  </Icon>
)
export const AlignRightIcon = (props: Props) => (
  <Icon {...props}>
    <path d="M4 5h16M4 19h16M12 9h8v6h-8z" />
  </Icon>
)
