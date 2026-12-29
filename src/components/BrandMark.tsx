interface BrandMarkProps {
  className?: string;
  showIcon?: boolean;
}

export function BrandMark({ className = '', showIcon = true }: BrandMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      {showIcon && (
        <svg
          width="26"
          height="26"
          viewBox="0 0 28 28"
          fill="none"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect width="28" height="28" rx="7" fill="#172554" className="dark:fill-[#6D5AE6]" />
          <path
            d="M7.5 19.5L13 8.5L16.5 15L20.5 10.5"
            stroke="#FFFFFF"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="20.5" cy="10.5" r="2" fill="#14B8A6" />
        </svg>
      )}
      <span className="font-display font-bold tracking-tight text-[#172554] dark:text-white text-[17px] leading-none">
        VidyaGuide AI
      </span>
    </span>
  );
}
