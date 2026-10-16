import type { ComponentProps } from "react";

type Variant = "primary" | "secondary" | "danger";

const styles: Record<Variant, string> = {
  // A darker bottom edge gives the filled buttons a little depth.
  primary: "bg-thread text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-ink",
  secondary: "border border-field bg-surface text-ink hover:bg-wash",
  danger: "bg-danger text-white shadow-[inset_0_-2px_0_rgb(0_0_0/0.18)] hover:bg-danger/90",
};

/** Minimum 44px tall: Apple's touch-target guideline for the iPad. */
export function Button({
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return (
    <button
      className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-control px-5 font-semibold transition-colors disabled:opacity-60 ${styles[variant]} ${className}`}
      {...props}
    />
  );
}
