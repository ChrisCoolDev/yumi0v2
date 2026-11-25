import * as React from 'react'
import { Loader2 } from 'lucide-react'

export type ButtonVariant = 'primary' | 'secondary' | 'subtle' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md'

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  icon?: React.ReactNode
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    'bg-[#635BFF] text-white border border-[#635BFF] hover:bg-[#5249F5] hover:border-[#5249F5] shadow-[0_1px_1px_0_rgba(10,33,86,0.16)] focus-visible:ring-[#635BFF]/30',
  secondary:
    'bg-white text-[#1A1F36] border border-[#E5E7EB] hover:bg-[#F7F9FC] shadow-[0_1px_1px_0_rgba(33,37,44,0.08)] focus-visible:ring-[#635BFF]/20',
  subtle:
    'bg-[#EBEEF1] text-[#393B3E] border border-[#EBEEF1] hover:bg-[#E2E6EA] focus-visible:ring-[#635BFF]/20',
  ghost:
    'bg-transparent text-[#444444] border border-transparent hover:bg-[#F7F9FC] hover:text-[#1A1F36] focus-visible:ring-[#635BFF]/20',
  danger:
    'bg-[#B3063D] text-white border border-[#B3063D] hover:bg-[#930532] shadow-[0_1px_1px_0_rgba(10,33,86,0.16)] focus-visible:ring-[#B3063D]/30',
}

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-[13px] gap-1.5',
  md: 'h-9 px-3.5 text-[14px] gap-2',
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      disabled,
      icon,
      children,
      className = '',
      type = 'button',
      ...props
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        className={[
          'inline-flex items-center justify-center rounded-[4px] font-medium whitespace-nowrap transition-colors cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          variantClasses[variant],
          sizeClasses[size],
          className,
        ].join(' ')}
        {...props}
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" /> : icon}
        {children}
      </button>
    )
  },
)

Button.displayName = 'Button'
