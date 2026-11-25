export interface KpiFilterTab {
  id: string
  label: string
  value: string | number
}

export interface KpiFilterTabsProps {
  items: KpiFilterTab[]
  activeId: string
  onChange: (id: string) => void
  className?: string
}

export function KpiFilterTabs({
  items,
  activeId,
  onChange,
  className = '',
}: KpiFilterTabsProps) {
  return (
    <div
      className={[
        'grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6',
        className,
      ].join(' ')}
    >
      {items.map((item) => {
        const active = item.id === activeId
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            className={[
              'flex flex-col items-start rounded-[6px] border px-3.5 py-2.5 text-left transition-all cursor-pointer',
              active
                ? 'border-[#635BFF] bg-white ring-1 ring-[#635BFF]'
                : 'border-[#E5E7EB] bg-white hover:border-[#CBD5E1]',
            ].join(' ')}
          >
            <span
              className={[
                'text-[13px] font-medium',
                active ? 'text-[#635BFF]' : 'text-[#697386]',
              ].join(' ')}
            >
              {item.label}
            </span>
            <span className="mt-1 text-[16px] font-semibold text-[#1A1F36] tabular-nums">
              {item.value}
            </span>
          </button>
        )
      })}
    </div>
  )
}
