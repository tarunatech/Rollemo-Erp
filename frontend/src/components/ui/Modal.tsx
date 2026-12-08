import { X } from 'lucide-react';
import type { ReactNode } from 'react';

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function Modal({ open, onClose, title, children, footer }: ModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-lg border border-[#E5E2DA] bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#E5E2DA] px-5 py-3.5">
          <h3 className="text-base font-bold text-[#1E1F22]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded p-1 text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] bg-[#FAF9F5] px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
