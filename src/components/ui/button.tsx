"use client";

import type { ButtonHTMLAttributes } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "@/lib/cn";

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "soft"
  | "outline"
  | "ghost"
  | "danger"
  | "cta";

export type ButtonSize = "sm" | "md" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--acento)] text-[var(--on-acento)] hover:opacity-90 border border-transparent",
  secondary:
    "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface-3)] border border-[var(--border)]",
  soft: "bg-[var(--surface-2)] text-[var(--text)] hover:bg-[var(--surface-3)] border border-transparent",
  outline:
    "bg-transparent text-[var(--text)] hover:bg-[var(--surface-2)] border border-[var(--border)]",
  ghost:
    "bg-transparent text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-2)] border border-transparent",
  danger:
    "bg-[var(--text-out)] text-white hover:opacity-90 border border-transparent",
  cta: "bg-[var(--acento)] text-[var(--on-acento)] hover:opacity-90 border border-transparent font-medium",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "min-h-11 md:min-h-9 px-3 text-sm",
  md: "min-h-11 md:min-h-9 px-4 text-sm",
  icon: "min-h-11 min-w-11 md:min-h-9 md:min-w-9 p-2",
};

export function Button({
  variant = "primary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--acento)] disabled:pointer-events-none disabled:opacity-50 cursor-pointer",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    />
  );
}

export interface SubmitButtonProps extends Omit<ButtonProps, "type"> {
  pendingLabel?: string;
}

export function SubmitButton({
  children,
  pendingLabel,
  disabled,
  ...props
}: SubmitButtonProps) {
  const { pending } = useFormStatus();
  const isDisabled = Boolean(disabled || pending);

  return (
    <Button
      type="submit"
      disabled={isDisabled}
      aria-busy={pending}
      {...props}
    >
      {pending && pendingLabel ? pendingLabel : children}
    </Button>
  );
}
