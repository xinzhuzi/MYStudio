import type { ReactNode } from "react";
import { create } from "zustand";

export interface ConfirmRequestOptions {
  title: string;
  description?: string;
  details?: ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "default" | "destructive";
}

interface ConfirmRequest extends ConfirmRequestOptions {
  id: string;
  resolve: (ok: boolean) => void;
}

interface ConfirmDialogState {
  current: ConfirmRequest | null;
  queue: ConfirmRequest[];
  answer: (id: string, ok: boolean) => void;
  cancelAll: () => void;
}

let nextRequestId = 0;

export const useConfirmDialogStore = create<ConfirmDialogState>((set, get) => ({
  current: null,
  queue: [],
  answer: (id, ok) => {
    const { current, queue } = get();
    if (!current || current.id !== id) return;
    set({ current: queue[0] ?? null, queue: queue.slice(1) });
    current.resolve(ok);
  },
  cancelAll: () => {
    const { current, queue } = get();
    set({ current: null, queue: [] });
    current?.resolve(false);
    queue.forEach((request) => request.resolve(false));
  },
}));

export function requestConfirm(options: ConfirmRequestOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const request: ConfirmRequest = { ...options, id: `confirm-${++nextRequestId}`, resolve };
    useConfirmDialogStore.setState((state) => state.current
      ? { queue: [...state.queue, request] }
      : { current: request });
  });
}
