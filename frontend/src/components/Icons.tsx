import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

const baseProps: IconProps = {
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.65,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
}

export function IconOverview(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <rect x="3" y="3" width="6" height="6" rx="1.2" />
      <rect x="11" y="3" width="6" height="4" rx="1.2" />
      <rect x="11" y="9" width="6" height="8" rx="1.2" />
      <rect x="3" y="11" width="6" height="6" rx="1.2" />
    </svg>
  )
}

export function IconLeads(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="9.5" cy="6.5" r="3" />
      <path d="M4 16.5c.8-2.8 2.9-4.5 5.5-4.5s4.7 1.7 5.5 4.5" />
      <path d="M15.5 4.5v3M14 6h3" />
    </svg>
  )
}

export function IconCustomers(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="8" cy="6.5" r="2.75" />
      <path d="M3.25 16c.7-2.6 2.5-4 4.75-4s4.05 1.4 4.75 4" />
      <path d="M13.5 5a2.25 2.25 0 0 1 0 4.5" />
      <path d="M14.5 12.2c1.4.4 2.5 1.5 3 3.3" />
    </svg>
  )
}

export function IconCatalog(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M10 2.75 16.5 6.5v7L10 17.25 3.5 13.5v-7L10 2.75Z" />
      <path d="M3.5 6.5 10 10.25 16.5 6.5M10 10.25v7" />
    </svg>
  )
}

export function IconTax(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M5 15L15 5" />
      <circle cx="6.5" cy="6.5" r="1.75" />
      <circle cx="13.5" cy="13.5" r="1.75" />
    </svg>
  )
}

export function IconQuotations(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M5.5 3h6.5l3.5 3.5V16a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      <path d="M12 3v3.5h3.5" />
      <path d="M7.5 10h5M7.5 13h3.5" />
    </svg>
  )
}

export function IconInvoices(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M5 3.5h10a1 1 0 0 1 1 1V17l-2.5-1.5L11 17l-2.5-1.5L6 17l-2-1.2V4.5a1 1 0 0 1 1-1Z" />
      <path d="M7.5 8h5M7.5 11.25h3.5" />
    </svg>
  )
}

export function IconPayments(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <rect x="2.75" y="4.5" width="14.5" height="11" rx="2" />
      <path d="M2.75 8.5h14.5M6 12.25h3" />
    </svg>
  )
}

export function IconTeam(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <rect x="3" y="4.5" width="14" height="11" rx="2" />
      <path d="M3 8.5h14M7 12h3" />
    </svg>
  )
}

export function IconAccount(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="10" cy="10" r="7" />
      <circle cx="10" cy="8" r="2.25" />
      <path d="M5.75 15.2c1-1.9 2.5-2.7 4.25-2.7s3.25.8 4.25 2.7" />
    </svg>
  )
}

export function IconArrowRight(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M4.5 10h11M11 5.5 15.5 10 11 14.5" />
    </svg>
  )
}

export function IconSearch(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="9" cy="9" r="5.25" />
      <path d="m13 13 3.5 3.5" />
    </svg>
  )
}

export function IconCheck(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="m4.5 10.5 3.5 3.5 7.5-8" />
    </svg>
  )
}

export function IconSun(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="10" cy="10" r="3.25" />
      <path d="M10 2.5v1.75M10 15.75v1.75M2.5 10h1.75M15.75 10h1.75M4.7 4.7l1.25 1.25M14.05 14.05l1.25 1.25M15.3 4.7l-1.25 1.25M5.95 14.05 4.7 15.3" />
    </svg>
  )
}

export function IconMoon(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M15.8 12.2A6.5 6.5 0 0 1 7.8 4.2a6.5 6.5 0 1 0 8 8Z" />
    </svg>
  )
}

export function IconPlus(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M10 4.5v11M4.5 10h11" />
    </svg>
  )
}

export function IconSidebar(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <rect x="3" y="3.5" width="14" height="13" rx="2" />
      <path d="M7.5 3.5v13" />
    </svg>
  )
}

export function IconBell(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M15 13.5H5l1.2-1.8V8.5a3.8 3.8 0 0 1 7.6 0v3.2l1.2 1.8Z" />
      <path d="M8.5 15.5a1.6 1.6 0 0 0 3 0" />
    </svg>
  )
}

export function IconPalette(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="10" cy="10" r="7" />
      <circle cx="7.5" cy="8.5" r="1" fill="currentColor" />
      <circle cx="11" cy="7" r="1" fill="currentColor" />
      <circle cx="13" cy="10" r="1" fill="currentColor" />
    </svg>
  )
}

export function IconClose(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="m5.5 5.5 9 9M14.5 5.5l-9 9" />
    </svg>
  )
}

export function IconFilter(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M3.5 5h13l-5 5.75V15l-3 1.5v-5.75L3.5 5Z" />
    </svg>
  )
}

export function IconDownload(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M10 3.5v9M6.5 9.5 10 13l3.5-3.5M4 16h12" />
    </svg>
  )
}

export function IconReports(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M3.5 16.5h13" />
      <rect x="5" y="10" width="2.5" height="6.5" rx="0.5" />
      <rect x="8.75" y="6.5" width="2.5" height="10" rx="0.5" />
      <rect x="12.5" y="3.5" width="2.5" height="13" rx="0.5" />
    </svg>
  )
}
