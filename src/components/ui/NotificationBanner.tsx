import * as React from 'react'
import { AlertCircle, AlertTriangle, Info, X } from 'lucide-react'

export type BannerVariant = 'info' | 'warning' | 'danger'

export interface NotificationBannerProps {
  variant?: BannerVariant
  title?: string
  description: string
  action?: React.ReactNode
  onDismiss?: () => void
  className?: string
}

const bannerStyles: Record<
  BannerVariant,
  { container: string; iconColor: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  info: {
    container: 'bg-[#F7F9FC] border-[#E5E7EB] text-[#1A1F36]',
    iconColor: 'text-[#635BFF]',
    Icon: Info,
  },
  warning: {
    container: 'bg-[#FEF9E7] border-[#F5DA80] text-[#7A2E0E]',
    iconColor: 'text-[#A82C00]',
    Icon: AlertTriangle,
  },
  danger: {
    container: 'bg-[#FDF2F8] border-[#F2C9E3] text-[#831843]',
    iconColor: 'text-[#B3063D]',
    Icon: AlertCircle,
  },
}

export function NotificationBanner({
  variant = 'info',
  title,
  description,
  action,
  onDismiss,
  className = '',
}: NotificationBannerProps) {
  const { container, iconColor, Icon } = bannerStyles[variant]

  return (
    <div
      role="status"
      className={[
        'flex flex-col gap-3 rounded-[6px] border px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
        container,
        className,
      ].join(' ')}
    >
      <div className="flex items-start gap-2.5">
        <Icon className={['mt-0.5 h-4 w-4 shrink-0', iconColor].join(' ')} />
        <div className="text-[13px] leading-5">
          {title && <span className="font-semibold mr-1.5">{title}</span>}
          <span className="opacity-90">{description}</span>
        </div>
      </div>

      {(action || onDismiss) && (
        <div className="flex items-center gap-2 shrink-0">
          {action}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Fermer"
              className="rounded p-1 text-[#697386] hover:bg-black/5 hover:text-[#1A1F36] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  )
}
