export interface TabItem {
  id: string
  label: string
  count?: number
}

export interface TabsProps {
  items: TabItem[]
  activeId: string
  onChange: (id: string) => void
  className?: string
}

export function Tabs({ items, activeId, onChange, className = '' }: TabsProps) {
  return (
    <div
      role="tablist"
      className={['flex items-center gap-6 border-b border-[#E5E7EB] overflow-x-auto', className].join(' ')}
    >
      {items.map((item) => {
        const active = item.id === activeId
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={[
              'relative py-2.5 text-[14px] font-medium whitespace-nowrap transition-colors cursor-pointer border-b-2 -mb-px',
              active
                ? 'border-[#635BFF] text-[#635BFF]'
                : 'border-transparent text-[#697386] hover:text-[#1A1F36]',
            ].join(' ')}
          >
            <span>{item.label}</span>
            {item.count !== undefined && (
              <span
                className={[
                  'ml-2 rounded-full px-1.5 py-0.5 text-[11px] font-medium',
                  active ? 'bg-[#EEF2FF] text-[#635BFF]' : 'bg-[#F7F9FC] text-[#697386]',
                ].join(' ')}
              >
                {item.count}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
