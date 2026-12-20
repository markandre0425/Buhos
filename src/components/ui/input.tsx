import * as React from 'react';
import { cn } from '@/lib/utils';

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, type, placeholder, id, ...props }, ref) => {
  const generatedId = React.useId();
  const inputId = id ?? generatedId;

  if (!placeholder) {
    return (
      <input
        id={id}
        type={type}
        className={cn(
          'flex h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }

  return (
    <div className="relative w-full">
      <input
        id={inputId}
        type={type}
        placeholder=" "
        className={cn(
          'peer flex h-12 w-full rounded-lg border border-input bg-card px-3 pt-4 pb-1 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        ref={ref}
        {...props}
      />
      <label
        htmlFor={inputId}
        className="pointer-events-none absolute left-3 top-1/2 max-w-[calc(100%-1.5rem)] -translate-y-1/2 truncate text-sm text-muted-foreground transition-all duration-150 peer-focus:top-1.5 peer-focus:translate-y-0 peer-focus:text-[11px] peer-focus:font-medium peer-focus:text-primary peer-[:not(:placeholder-shown)]:top-1.5 peer-[:not(:placeholder-shown)]:translate-y-0 peer-[:not(:placeholder-shown)]:text-[11px] peer-[:not(:placeholder-shown)]:font-medium"
      >
        {placeholder}
      </label>
    </div>
  );
});
Input.displayName = 'Input';
