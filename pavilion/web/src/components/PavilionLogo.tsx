import React from 'react';

export function PavilionLogo({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <rect width="32" height="32" rx="7" className="fill-[var(--foreground)]" />
      <path
        d="M9 9.5h14M9 14h10M9 18.5h14M9 23h8"
        className="stroke-[var(--background)]"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="22.5" cy="23" r="1.5" className="fill-[var(--background)]" />
    </svg>
  );
}
