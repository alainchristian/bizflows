export function BrandMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="28" height="28" rx="7" fill="#2563EB" />
      <path
        d="M8.5 8H15.25C17.0449 8 18.5 9.45507 18.5 11.25C18.5 13.0449 17.0449 14.5 15.25 14.5H8.5V8Z"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 14.5H16.5C18.433 14.5 20 16.067 20 18C20 19.933 18.433 21.5 16.5 21.5H8.5V14.5Z"
        fill="#FFFFFF"
        fillOpacity="0.2"
        stroke="#FFFFFF"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  )
}
