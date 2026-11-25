import * as React from 'react'
import { PlusCircle, X } from 'lucide-react'

export interface FilterPillOption {
  id: string
  label: string
  activeValue?: string | null
  onClick?: () => void
  onClear?: () => void
}

export interface FilterPillBarProps {
  filters: FilterPillOption[]
  rightActions?: React.ReactNode
  className?: string
}

export function FilterPillBar({ filters, rightActions, className = '' }: FilterPillBarProps) {
  return (
    <div className={['flex flex-wrap items-center justify-between gap-3', className].join(' ')}>
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((filter) => {
          const isActive = Boolean(filter.activeValue)
          if (isActive) {
            return (
              <div
                key={filter.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#635BFF] bg-white px-2.5 py-1 text-[12px] font-medium"
              >
                <button
                  type="button"
                  onClick={filter.onClear}
                  aria-label={`Effacer le filtre ${filter.label}`}
                  className="text-[#697386] hover:text-[#1A1F36] cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={filter.onClick}
                  className="inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="text-[#697386]">{filter.label}</span>
                  <span className="h-3 w-px bg-[#E5E7EB]" />
                  <span className="text-[#635BFF]">{filter.activeValue}</span>
                </button>
              </div>
            )
          }

          return (
            <button
              key={filter.id}
              type="button"
              onClick={filter.onClick}
              className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#CBD5E1] bg-white px-2.5 py-1 text-[12px] font-medium text-[#697386] hover:border-[#94A3B8] hover:text-[#1A1F36] transition-colors cursor-pointer"
            >
              <PlusCircle className="h-3 w-3 text-[#8792A2]" />
              <span>{filter.label}</span>
            </button>
          )
        })}
      </div>

      {rightActions && <div className="flex items-center gap-2">{rightActions}</div>}
    </div>
  )
}
