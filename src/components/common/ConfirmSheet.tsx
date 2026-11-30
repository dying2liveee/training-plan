import { BottomSheet } from './BottomSheet';

interface ConfirmSheetProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmSheet({
  open,
  title,
  description,
  confirmLabel = 'Подтвердить',
  destructive = true,
  onConfirm,
  onCancel,
}: ConfirmSheetProps) {
  return (
    <BottomSheet open={open} onClose={onCancel} title={title} subtitle={description}>
      <div className="flex gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[46px] flex-1 rounded-xl border border-border-subtle bg-surface-hover text-sm font-medium text-text-primary active:scale-95"
        >
          Отмена
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className={`min-h-[46px] flex-1 rounded-xl text-sm font-semibold active:scale-95 ${
            destructive
              ? 'bg-rose-600 text-white'
              : 'bg-btn-primary-bg text-btn-primary-text'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </BottomSheet>
  );
}
