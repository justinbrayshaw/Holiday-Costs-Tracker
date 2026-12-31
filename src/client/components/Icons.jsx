import React from 'react';

function SvgIcon({ className = 'h-4 w-4', children, ...rest }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...rest}
    >
      {children}
    </svg>
  );
}

/* --- Primary Navigation Icons --- */

export function HomeIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
      <path d="M9.5 21v-6.5h5V21" />
    </SvgIcon>
  );
}

export function TrendingUpIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
      <polyline points="16 7 22 7 22 13" />
    </SvgIcon>
  );
}

export function LuggageIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <rect x="4" y="6" width="16" height="14" rx="2" />
      <path d="M9 6v14" />
      <path d="M15 6v14" />
      <path d="M7 20v1" />
      <path d="M17 20v1" />
    </SvgIcon>
  );
}

export function PiggyBankIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M19 10c0-3.3-3.1-6-7-6-2.8 0-5.2 1.4-6.3 3.5L3 8v4l2.2.7C6.1 15 8.2 16.7 11 17v3h2.5v-2.8h2V20H18v-3.5c1.2-.8 2-2.2 2-3.5h1.5v-3H19z" />
      <path d="M10 7.5h4" />
      <circle cx="7.5" cy="10.5" r="0.75" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function SettingsIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </SvgIcon>
  );
}

export function ShieldIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </SvgIcon>
  );
}

export function UsersIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </SvgIcon>
  );
}

/* --- Action & UI Control Icons --- */

export function PlusIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </SvgIcon>
  );
}

export function ScaleIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M12 3v18" />
      <path d="M5 7h14" />
      <path d="m3 14 2-7 2 7a3 3 0 0 1-4 0z" />
      <path d="m17 14 2-7 2 7a3 3 0 0 1-4 0z" />
      <path d="M8 21h8" />
    </SvgIcon>
  );
}

export function WalletIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
      <path d="M16 14h2" />
    </SvgIcon>
  );
}

export function CalendarIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4" />
      <path d="M8 2v4" />
      <path d="M3 10h18" />
    </SvgIcon>
  );
}

export function ClockIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="12" cy="12" r="9" />
      <polyline points="12 7 12 12 15.5 14" />
    </SvgIcon>
  );
}

export function AlertTriangleIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </SvgIcon>
  );
}

export function ReceiptIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M5 3v18l3-2 2 2 2-2 2 2 2-2 3 2V3z" />
      <path d="M9 8h6" />
      <path d="M9 12h6" />
      <path d="M9 16h4" />
    </SvgIcon>
  );
}

export function CheckIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polyline points="20 6 9 17 4 12" />
    </SvgIcon>
  );
}

export function CheckCircleIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="12" cy="12" r="9" />
      <polyline points="9 12.5 11.2 14.7 15.5 9.8" />
    </SvgIcon>
  );
}

export function XIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </SvgIcon>
  );
}

export function UndoIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M3 7v6h6" />
      <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
    </SvgIcon>
  );
}

export function MoreHorizontalIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function EditIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4z" />
    </SvgIcon>
  );
}

export function CopyIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <rect x="9" y="9" width="13" height="13" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </SvgIcon>
  );
}

export function TrashIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </SvgIcon>
  );
}

export function EyeIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
      <circle cx="12" cy="12" r="3" />
    </SvgIcon>
  );
}

export function EyeOffIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a19.7 19.7 0 0 1 5.06-5.94" />
      <path d="M9.9 4.24A10.9 10.9 0 0 1 12 4c6.5 0 10 8 10 8a19.8 19.8 0 0 1-3.17 4.28" />
      <path d="M14.12 14.12a3 3 0 0 1-4.24-4.24" />
      <line x1="2" y1="2" x2="22" y2="22" />
    </SvgIcon>
  );
}

export function SunIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </SvgIcon>
  );
}

export function MoonIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </SvgIcon>
  );
}

export function ArrowLeftIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="m12 19-7-7 7-7" />
      <path d="M19 12H5" />
    </SvgIcon>
  );
}

export function ArrowRightIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </SvgIcon>
  );
}

export function ChevronDownIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polyline points="6 9 12 15 18 9" />
    </SvgIcon>
  );
}

export function ChevronRightIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polyline points="9 18 15 12 9 6" />
    </SvgIcon>
  );
}

export function LogOutIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </SvgIcon>
  );
}

export function DownloadIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </SvgIcon>
  );
}

export function UploadIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </SvgIcon>
  );
}

export function SlidersIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="2" y1="14" x2="6" y2="14" />
      <line x1="10" y1="8" x2="14" y2="8" />
      <line x1="18" y1="16" x2="22" y2="16" />
    </SvgIcon>
  );
}

export function BarChartIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <line x1="18" y1="20" x2="18" y2="10" />
      <line x1="12" y1="20" x2="12" y2="4" />
      <line x1="6" y1="20" x2="6" y2="14" />
      <line x1="2" y1="20" x2="22" y2="20" />
    </SvgIcon>
  );
}

export function ActivityIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
    </SvgIcon>
  );
}

export function DatabaseIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    </SvgIcon>
  );
}

export function ExternalLinkIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" y1="14" x2="21" y2="3" />
    </SvgIcon>
  );
}

export function SparklesIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
      <path d="M5 19l.7 2L7.7 21.7l-2 .7L5 24l-.7-1.6-2-.7 2-.7L5 19z" />
    </SvgIcon>
  );
}

export function RefreshIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </SvgIcon>
  );
}

export function TargetIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function TagIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
      <circle cx="7" cy="7" r="1.25" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function VideoIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <polygon points="23 7 16 12 23 17 23 7" />
      <rect x="1" y="5" width="15" height="14" rx="2" />
    </SvgIcon>
  );
}

export function FileTextIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
      <line x1="10" y1="9" x2="8" y2="9" />
    </SvgIcon>
  );
}

export function ImageIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <circle cx="8.5" cy="8.5" r="1.5" />
      <polyline points="21 15 16 10 5 21" />
    </SvgIcon>
  );
}

export function PaperclipIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </SvgIcon>
  );
}

/* --- Expense Category Icons --- */

export function PlaneIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z" />
    </SvgIcon>
  );
}

export function BedIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M2 4v16" />
      <path d="M2 8h18a2 2 0 0 1 2 2v10" />
      <path d="M2 17h20" />
      <path d="M6 8v9" />
    </SvgIcon>
  );
}

export function BanknoteIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6 12h.01" />
      <path d="M18 12h.01" />
    </SvgIcon>
  );
}

export function AnchorIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="12" cy="5" r="2.5" />
      <line x1="12" y1="22" x2="12" y2="7.5" />
      <path d="M5 12H2a10 10 0 0 0 20 0h-3" />
      <line x1="8" y1="10" x2="16" y2="10" />
    </SvgIcon>
  );
}

export function CarIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M19 17h2a1 1 0 0 0 1-1v-3l-2-5a2 2 0 0 0-1.9-1.3H5.9A2 2 0 0 0 4 8l-2 5v3a1 1 0 0 0 1 1h2" />
      <circle cx="7" cy="17" r="2" />
      <circle cx="17" cy="17" r="2" />
      <path d="M9 17h6" />
    </SvgIcon>
  );
}

export function ShieldCheckIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <polyline points="9 12 11 14 15 10" />
    </SvgIcon>
  );
}

export function CompassIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <circle cx="12" cy="12" r="9" />
      <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
    </SvgIcon>
  );
}

export function BusIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <rect x="4" y="4" width="16" height="14" rx="2" />
      <path d="M4 11h16" />
      <path d="M8 18v2" />
      <path d="M16 18v2" />
      <circle cx="8" cy="14.5" r="0.75" fill="currentColor" stroke="none" />
      <circle cx="16" cy="14.5" r="0.75" fill="currentColor" stroke="none" />
    </SvgIcon>
  );
}

export function GraduationCapIcon({ className }) {
  return (
    <SvgIcon className={className}>
      <path d="m22 10-10-5-10 5 10 5 10-5z" />
      <path d="M6 12v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5" />
      <path d="M22 10v6" />
    </SvgIcon>
  );
}

const CATEGORY_ICON_MAP = {
  Flights: PlaneIcon,
  Hotels: BedIcon,
  'Travel Money': BanknoteIcon,
  'Boat Charter': AnchorIcon,
  'Car Hire': CarIcon,
  Insurance: ShieldCheckIcon,
  Activities: CompassIcon,
  'Airport Transfers': BusIcon,
  'Classes / Tuition': GraduationCapIcon,
  Other: ReceiptIcon,
};

/**
 * Renders the consistent vector icon for a given expense category, falling back to `TagIcon`
 * for custom user-added categories.
 */
export function CategoryIcon({ category, className = 'h-3.5 w-3.5' }) {
  const Icon = CATEGORY_ICON_MAP[category] || TagIcon;
  return <Icon className={className} />;
}

/**
 * Compact badge pairing a category's icon and name.
 */
export function CategoryPill({ category, className = '' }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300 ${className}`}
    >
      <CategoryIcon category={category} className="h-3 w-3 shrink-0 text-slate-500 dark:text-slate-400" />
      <span>{category}</span>
    </span>
  );
}
