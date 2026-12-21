'use client';

import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva } from 'class-variance-authority';
import { cn } from '../../lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-40 cursor-pointer',
  {
    variants: {
      variant: {
        default:    'bg-secondary text-foreground border border-border hover:bg-accent',
        primary:    'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive:'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline:    'border border-border bg-transparent hover:bg-accent hover:text-foreground',
        ghost:      'hover:bg-accent hover:text-foreground',
        link:       'text-primary underline-offset-4 hover:underline',
        // backward compat with old ui.js
        amber:      'border border-amber/30 text-amber hover:bg-amber/10',
      },
      size: {
        default: 'h-9 px-4 py-2 text-[13px]',
        sm:      'h-8 px-3 text-[12px]',
        lg:      'h-10 px-8 text-[14px]',
        icon:    'h-9 w-9',
        // backward compat
        xs:      'h-6 px-2 text-[10px]',
        md:      'h-10 px-4 text-[13px]',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props}
    />
  );
});
Button.displayName = 'Button';

export { Button, buttonVariants };
