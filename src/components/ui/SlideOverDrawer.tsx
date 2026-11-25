import * as React from 'react'
import { X } from 'lucide-react'

export interface SlideOverDrawerProps {
  open: boolean
  title: string
  subtitle?: string
  onClose: () => void
  children: React.ReactNode
  footer?: React.ReactNode
}

export function SlideOverDrawer({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
}: SlideOverDrawerProps) {
  React.useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0A2540]/30 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        className="flex h-full w-full max-w-md flex-col border-l border-[#E5E7EB] bg-white shadow-[-8px_0_24px_rgba(26,31,54,0.12)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#E5E7EB] px-6 py-4">
          <div>
            <h2 className="text-[16px] font-semibold text-[#1A1F36]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[13px] text-[#697386]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="rounded p-1 text-[#697386] hover:bg-[#F7F9FC] hover:text-[#1A1F36] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[#E5E7EB] bg-[#F7F9FC] px-6 py-3.5">
            {footer}
          </div>
        )}
      </aside>
    </div>
  )
}
