import type { ComponentProps } from "react";

type Variant = "primary" | "secondary" | "danger";

const styles: Record<Variant, string> = {
  primary: "bg-thread text-white hover:bg-thread/90",
  secondary: "border border-ink/30 bg-white text-ink hover:bg-ink/5",
  danger: "bg-danger text-white hover:bg-danger/90",
};

/** Minimum 44px tall: Apple's touch-target guideline for the iPad. */
export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center rounded-md px-5 font-medium disabled:opacity-60 ${styles[variant]} ${className}`}
      {...props}
    />
  );
}
