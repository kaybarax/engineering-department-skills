import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../cn';

const button = cva(
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-4 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-progress',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary',
        outline: 'border border-outline bg-canvas text-content',
        danger: 'bg-error text-on-error',
      },
    },
    defaultVariants: { variant: 'primary' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof button> {
  /** Keeps focus and announces the busy state; clicks are ignored while loading. */
  loading?: boolean;
}

export function Button({ className, variant, loading = false, type = 'button', onClick, ...props }: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={cn(button({ variant }), className)}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      onClick={(event) => {
        if (loading) event.preventDefault();
        else onClick?.(event);
      }}
    />
  );
}
