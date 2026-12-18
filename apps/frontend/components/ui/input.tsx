// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

import { Eye, EyeOff, X } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./button";
import { forwardRef, ComponentProps } from "react";
import { useState } from "react";

const INPUT_SIZE_CLASSES = {
  sm: "h-7 rounded-md px-2.5 text-xs",
  default: "h-8 rounded-lg px-3 text-[13px]",
  lg: "h-10 rounded-xl px-3.5 text-sm",
} as const;

interface InputProps extends ComponentProps<"input"> {
  inputSize?: keyof typeof INPUT_SIZE_CLASSES;
  showPassword?: boolean;
  onShowPasswordChange?: (show: boolean) => void;
  showClearIcon?: boolean;
  onClear?: () => void;
  containerClassName?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      type,
      inputSize = "default",
      containerClassName,
      showPassword,
      onShowPasswordChange,
      showClearIcon,
      onClear,
      value,
      onFocus,
      onBlur,
      ...props
    },
    ref
  ) => {
    const [isFocused, setIsFocused] = useState(false);

    const isPassword = type === "password";
    const showPasswordToggle = isPassword && onShowPasswordChange;
    const showClear =
      showClearIcon &&
      onClear &&
      value &&
      String(value).length > 0 &&
      isFocused;
    const inputType = isPassword && showPassword ? "text" : type;

    const hasIcons = showPasswordToggle || showClear;
    const iconCount = Number(showPasswordToggle) + Number(showClear);
    const paddingRight =
      iconCount === 2 ? "pr-20" : iconCount === 1 ? "pr-10" : "";

    return (
      <div className={cn(hasIcons ? "relative w-full" : "", containerClassName)}>
        <input
          type={inputType}
          className={cn(
            "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground dark:bg-input/30 border-input/90 flex w-full min-w-0 border bg-background/85 py-1 transition-[color,box-shadow] file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium hover:border-foreground/25 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
            INPUT_SIZE_CLASSES[inputSize],
            "focus-visible:outline-hidden focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-0",
            "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
            paddingRight,
            className
          )}
          ref={ref}
          value={value}
          onFocus={(e) => {
            setIsFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setIsFocused(false);
            onBlur?.(e);
          }}
          {...props}
        />
        {showClear && (
          <Button
            type="button"
            variant="text"
            size="icon"
            onMouseDown={(e) => {
              e.preventDefault();
              onClear?.();
            }}
            className="absolute right-0 top-0 h-full px-3 text-muted-foreground opacity-100!"
            aria-label="Clear input"
          >
            <X className="size-[0.85rem]!" />
          </Button>
        )}
        {showPasswordToggle && (
          <Button
            type="button"
            variant="text"
            size="icon"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onShowPasswordChange?.(!showPassword)}
            className={cn(
              "absolute top-0 h-full px-3 text-muted-foreground hover:text-foreground",
              showClear ? "right-10" : "right-0"
            )}
            aria-label={showPassword ? "Hide password" : "Show password"}
          >
            {showPassword ? (
              <Eye className="h-4 w-4" />
            ) : (
              <EyeOff className="h-4 w-4" />
            )}
          </Button>
        )}
      </div>
    );
  }
);
Input.displayName = "Input";

export { Input };
