import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { useConfirmDialogStore, type ConfirmRequestOptions } from "@/stores/app/confirm-dialog-store";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "./alert-dialog";
import { Button } from "./button";

interface ConfirmDialogProps extends ConfirmRequestOptions {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  loading?: boolean;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open, onOpenChange, title, description, confirmText = "继续操作",
  cancelText = "取消", variant = "default", loading = false, onConfirm,
}: ConfirmDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!loading) onOpenChange(next); }}>
      <AlertDialogContent
        className="flex max-h-[85vh] w-[min(480px,calc(100vw-2rem))] flex-col gap-0 overflow-hidden p-0"
        aria-busy={loading}
        onEscapeKeyDown={(event) => { if (loading) event.preventDefault(); }}
      >
        <AlertDialogHeader className="shrink-0 border-b border-border/60 px-6 pb-4 pr-12 pt-5 text-left">
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <div className="min-h-0 overflow-y-auto px-6 py-4 scrollbar-thin">
          <AlertDialogDescription className={description ? "whitespace-pre-wrap leading-6" : "sr-only"}>
            {description ?? title}
          </AlertDialogDescription>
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

let activeConfirmHost: symbol | null = null;

export function GlobalConfirmDialog() {
  const current = useConfirmDialogStore((state) => state.current);
  useEffect(() => {
    const host = Symbol("confirm-dialog-host");
    activeConfirmHost = host;
    return () => {
      // A StrictMode probe or replacement host takes ownership before this runs.
      queueMicrotask(() => {
        if (activeConfirmHost !== host) return;
        activeConfirmHost = null;
        useConfirmDialogStore.getState().cancelAll();
      });
    };
  }, []);

  if (!current) return null;
  const answer = (ok: boolean) => useConfirmDialogStore.getState().answer(current.id, ok);
  return <ConfirmDialog key={current.id} {...current} open onOpenChange={(open) => { if (!open) answer(false); }} onConfirm={() => answer(true)} />;
}
