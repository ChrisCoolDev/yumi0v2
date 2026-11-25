import * as React from 'react'

const baseControlClass =
  'w-full rounded-[4px] border border-[#E5E7EB] bg-white px-3 text-[14px] text-[#1A1F36] placeholder:text-[#A3ACBA] shadow-[0_1px_1px_0_rgba(33,37,44,0.04)] transition-colors focus:border-[#635BFF] focus:outline-none focus:ring-2 focus:ring-[#635BFF]/15 disabled:bg-[#F7F9FC] disabled:text-[#697386] disabled:cursor-not-allowed'

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', hasError = false, ...props }, ref) => (
    <input
      ref={ref}
      className={[
        baseControlClass,
        'h-9',
        hasError ? 'border-[#B3063D] focus:border-[#B3063D] focus:ring-[#B3063D]/15' : '',
        className,
      ].join(' ')}
      {...props}
    />
  ),
)
Input.displayName = 'Input'

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className = '', hasError = false, rows = 3, ...props }, ref) => (
    <textarea
      ref={ref}
      rows={rows}
      className={[
        baseControlClass,
        'py-2 resize-y',
        hasError ? 'border-[#B3063D] focus:border-[#B3063D] focus:ring-[#B3063D]/15' : '',
        className,
      ].join(' ')}
      {...props}
    />
  ),
)
Textarea.displayName = 'Textarea'

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className = '', hasError = false, children, ...props }, ref) => (
    <select
      ref={ref}
      className={[
        baseControlClass,
        'h-9 pr-8',
        hasError ? 'border-[#B3063D] focus:border-[#B3063D] focus:ring-[#B3063D]/15' : '',
        className,
      ].join(' ')}
      {...props}
    >
      {children}
    </select>
  ),
)
Select.displayName = 'Select'

export interface FormFieldProps {
  label: string
  htmlFor?: string
  helper?: string
  error?: string | null
  required?: boolean
  children: React.ReactNode
  className?: string
}

export function FormField({
  label,
  htmlFor,
  helper,
  error,
  required,
  children,
  className = '',
}: FormFieldProps) {
  return (
    <div className={['flex flex-col gap-1.5', className].join(' ')}>
      <label htmlFor={htmlFor} className="text-[13px] font-medium text-[#1A1F36]">
        {label}
        {required && <span className="ml-0.5 text-[#B3063D]">*</span>}
      </label>
      {children}
      {error ? (
        <p className="text-[12px] text-[#B3063D]">{error}</p>
      ) : helper ? (
        <p className="text-[12px] text-[#697386]">{helper}</p>
      ) : null}
    </div>
  )
}
