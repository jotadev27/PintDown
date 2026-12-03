import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-70",
  secondary: "border border-line-strong bg-paper text-ink hover:border-ink disabled:opacity-60",
  ghost: "text-muted hover:bg-surface hover:text-ink disabled:opacity-60",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: Variant;
}

/** 44 px minimum tap target; steps on hover, presses on click (see .step). */
export function Button({ variant = "primary", className = "", type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={`step inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-5 font-medium select-none disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
