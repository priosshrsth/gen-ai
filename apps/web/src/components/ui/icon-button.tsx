"use client";

import type { ComponentProps } from "react";

import { Tooltip } from "./tooltip";

interface IconButtonProps extends ComponentProps<"button"> {
  label: string;
  side?: "top" | "bottom" | "left" | "right";
  size?: "sm" | "md";
}

export function IconButton({
  label,
  side,
  size = "sm",
  className = "",
  children,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label} side={side}>
      <button
        type="button"
        aria-label={label}
        className={`flex shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-subtle hover:text-foreground focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:outline-none ${
          size === "sm" ? "size-7" : "size-9"
        } ${className}`}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
}
