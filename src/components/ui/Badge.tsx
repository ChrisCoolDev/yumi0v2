import * as React from 'react'

export type BadgeVariant = 'neutral' | 'success' | 'warning' | 'danger' | 'primary'

export interface BadgeProps {
  variant?: BadgeVariant
  icon?: React.ReactNode
  children: React.ReactNode
  className?: string
}

const badgeClasses: Record<BadgeVariant, string> = {
  neutral: 'bg-[#E4ECEC] text-[#545969] border-[#CBD5D6]',
  success: 'bg-[#CEF6BB] text-[#05690D] border-[#B4E1A2]',
  warning: 'bg-[#FCEEBA] text-[#A82C00] border-[#F5DA80]',
  danger: 'bg-[#F9E4F1] text-[#B3063D] border-[#F2C9E3]',
  primary: 'bg-[#EEF2FF] text-[#635BFF] border-[#C7D2FE]',
}

export function Badge({ variant = 'neutral', icon, children, className = '' }: BadgeProps) {
  return (
    <span
      className={[
        'inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[12px] font-medium leading-4 whitespace-nowrap',
        badgeClasses[variant],
        className,
      ].join(' ')}
    >
      {children}
      {icon && <span className="inline-flex items-center shrink-0">{icon}</span>}
    </span>
  )
}
