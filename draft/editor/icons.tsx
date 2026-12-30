import type { ReactNode } from "react";

const icon = (children: ReactNode) =>
  function Icon() {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        className="size-4"
      >
        {children}
      </svg>
    );
  };
export const EyeOffIcon = icon(
  <path d="M4 4l16 16M10 5.3A9.6 9.6 0 0 1 12 5c5.5 0 9 7 9 7a16 16 0 0 1-2.6 3.4M6.5 6.8A15.700 15.700 0 0 0 3 12s3.500 7 9 7a9 9 0 0 0 4.500-1.200M10 10.200a2.700 2.700 0 0 0 3.800 3.800" />,
);
export const UndoIcon = icon(
  <path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3" />,
);
export const RedoIcon = icon(
  <path d="m15 14 5-5-5-5M20 9H10a6 6 0 0 0 0 12h3" />,
);
export const ComputerIcon = icon(<path d="M3 5h18v11H3zM8 20h8M12 16v4" />);
export const PhoneIcon = icon(<path d="M7 3h10v18H7zM11 18h2" />);
