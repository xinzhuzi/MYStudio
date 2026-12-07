import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "./alert-dialog";
import { Button } from "./button";

interface ConfirmDialogProps {
  title: string;
  description?: string;
  details?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "default" | "destructive";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loading?: boolean;
  onConfirm: () => void;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
}

export function ConfirmDialog({
  open, onOpenChange, title, description, details, confirmText = "继续操作",
  cancelText = "取消", variant = "default", loading = false, onConfirm,
  onOpenAutoFocus, onCloseAutoFocus,
}: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!loading) onOpenChange(next); }}>
      <AlertDialogContent
        className="flex max-h-[85vh] w-[min(480px,calc(100vw-2rem))] flex-col gap-0 overflow-hidden p-0"
        aria-busy={loading}
        onEscapeKeyDown={(event) => { if (loading) event.preventDefault(); }}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <AlertDialogHeader className="shrink-0 border-b border-border/60 px-6 pb-4 pr-12 pt-5 text-left">
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <div className="min-h-0 overflow-y-auto px-6 py-4 scrollbar-thin">
          <AlertDialogDescription className={description ? "whitespace-pre-wrap leading-6" : "sr-only"}>
            {description ?? title}
          </AlertDialogDescription>
          {details}
        </div>
        <AlertDialogFooter className="shrink-0 gap-2 border-t border-border/60 bg-card/40 px-6 py-4 sm:space-x-0">
          <AlertDialogCancel type="button" disabled={loading}>{cancelText}</AlertDialogCancel>
          <Button type="button" className="h-auto min-h-8 min-w-0 whitespace-normal break-words" variant={variant === "destructive" ? "destructive" : "primary"} disabled={loading} onClick={onConfirm}>
            {loading && <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />}
            {confirmText}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
