import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

const baseProps: IconProps = {
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
}

export function IconOverview(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <path d="M3 4h14v12H3z" />
      <path d="M3 8.5h14M8.5 8.5V16" />
    </svg>
  )
}

export function IconLeads(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <circle cx="10" cy="6.5" r="3" />
      <path d="M4.5 16.5c.8-2.8 3-4.5 5.5-4.5s4.7 1.7 5.5 4.5" />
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
      <rect x="3.25" y="3.25" width="5.5" height="5.5" rx="1.2" />
      <rect x="11.25" y="3.25" width="5.5" height="5.5" rx="1.2" />
      <rect x="3.25" y="11.25" width="5.5" height="5.5" rx="1.2" />
      <rect x="11.25" y="11.25" width="5.5" height="5.5" rx="1.2" />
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

export function IconTeam(props: IconProps) {
  return (
    <svg {...baseProps} {...props}>
      <rect x="3" y="4.5" width="14" height="11" rx="2" />
      <path d="M3 8.5h14" />
      <path d="M7 12h2.5" />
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
      <path d="M4.5 10h11" />
      <path d="M11 5.5 15.5 10 11 14.5" />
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
