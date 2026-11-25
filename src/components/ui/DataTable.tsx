import * as React from 'react'
import { Loader2 } from 'lucide-react'

export interface DataTableColumn<T> {
  key: string
  header: string
  align?: 'left' | 'right'
  className?: string
  render: (row: T) => React.ReactNode
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  rows: T[]
  rowKey: (row: T) => string
  loading?: boolean
  emptyTitle?: string
  emptyDescription?: string
  emptyAction?: React.ReactNode
  onRowClick?: (row: T) => void
  footerLabel?: string
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  emptyTitle = 'Aucun resultat',
  emptyDescription = 'Aucune donnee a afficher pour ces criteres.',
  emptyAction,
  onRowClick,
  footerLabel,
}: DataTableProps<T>) {
  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-[6px] border border-[#E5E7EB] bg-white py-16">
        <Loader2 className="h-5 w-5 animate-spin text-[#635BFF]" />
      </div>
    )
  }

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[6px] border border-[#E5E7EB] bg-white px-6 py-14 text-center">
        <p className="text-[14px] font-medium text-[#1A1F36]">{emptyTitle}</p>
        <p className="mt-1 max-w-sm text-[13px] text-[#697386]">{emptyDescription}</p>
        {emptyAction && <div className="mt-4">{emptyAction}</div>}
      </div>
    )
  }

  return (
    <div className="overflow-hidden bg-white">
      <div className="overflow-x-auto border-t border-b border-[#E5E7EB]">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-[#E5E7EB]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={[
                    'py-2.5 px-3 text-[12px] font-semibold text-[#1A1F36] whitespace-nowrap',
                    col.align === 'right' ? 'text-right' : 'text-left',
                    col.className ?? '',
                  ].join(' ')}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F3F7]">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={[
                  'transition-colors hover:bg-[#F7F9FC]',
                  onRowClick ? 'cursor-pointer' : '',
                ].join(' ')}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={[
                      'py-2.5 px-3 text-[13px] text-[#444444] whitespace-nowrap',
                      col.align === 'right' ? 'text-right' : 'text-left',
                      col.className ?? '',
                    ].join(' ')}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="px-3 py-2.5 text-[12px] text-[#697386]">
        {footerLabel ?? `${rows.length} resultat${rows.length > 1 ? 's' : ''}`}
      </div>
    </div>
  )
}
