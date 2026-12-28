export function BrandMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="28" height="28" fill="#111110" />
      <rect x="3" y="3" width="22" height="22" stroke="#F5F2EB" strokeWidth="1" strokeOpacity="0.35" />
      <path d="M8 7.5H15.5C17.4 7.5 18.75 8.8 18.75 10.6C18.75 12.4 17.4 13.7 15.5 13.7H8V7.5Z" stroke="#F5F2EB" strokeWidth="1.6" />
      <path d="M8 13.7H16.8C18.8 13.7 20.25 15.05 20.25 17C20.25 18.95 18.8 20.3 16.8 20.3H8V13.7Z" stroke="#F5F2EB" strokeWidth="1.6" />
      <rect x="20" y="5" width="3" height="3" fill="#C43A22" />
    </svg>
  )
}
