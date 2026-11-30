import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';

interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'md' | 'lg';
  children: ReactNode;
  footer?: ReactNode;
}

const SheetDepthContext = createContext<number>(0);

interface SheetEntry {
  id: string;
  depth: number;
  order: number;
}

// Global stack of currently open BottomSheets:
// - Reference-counts body scroll lock so closing a nested sheet doesn't unlock scroll.
// - Picks topmost sheet by highest (depth, order) so even simultaneously mounted nested sheets
//   resolve inner-first, and sibling sheets opened later win by order.
const openSheetStack: SheetEntry[] = [];
let nextOrder = 1;

function getTopmostSheetId(): string | null {
  if (openSheetStack.length === 0) return null;
  let top = openSheetStack[0];
  for (let i = 1; i < openSheetStack.length; i++) {
    const cur = openSheetStack[i];
    if (
      cur.depth > top.depth ||
      (cur.depth === top.depth && cur.order > top.order)
    ) {
      top = cur;
    }
  }
  return top.id;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function BottomSheet({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  children,
  footer,
}: BottomSheetProps) {
  const parentDepth = useContext(SheetDepthContext);
  const myDepth = parentDepth + 1;
  const sheetId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Touch swipe-down gesture state
  const touchStartYRef = useRef<number | null>(null);
  const [dragY, setDragY] = useState(0);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    openSheetStack.push({ id: sheetId, depth: myDepth, order: nextOrder++ });
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const container = dialogRef.current;
      if (!container) return;
      if (!container.contains(document.activeElement)) {
        const firstFocusable = container.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        (firstFocusable ?? container).focus({ preventScroll: true });
      }
    }, 10);

    const onKeyDown = (e: KeyboardEvent) => {
      if (getTopmostSheetId() !== sheetId) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onCloseRef.current();
        return;
      }

      if (e.key === 'Tab') {
        const container = dialogRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;

        if (e.shiftKey) {
          if (!active || active === first || !container.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !container.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      const idx = openSheetStack.findIndex((entry) => entry.id === sheetId);
      if (idx !== -1) {
        openSheetStack.splice(idx, 1);
      }
      if (openSheetStack.length === 0) {
        document.body.style.overflow = '';
      }
      setDragY(0);
      if (
        previousFocusRef.current &&
        typeof previousFocusRef.current.focus === 'function' &&
        document.contains(previousFocusRef.current)
      ) {
        previousFocusRef.current.focus({ preventScroll: true });
      }
    };
  }, [open, sheetId, myDepth]);

  if (!open) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartYRef.current === null) return;
    const delta = e.touches[0].clientY - touchStartYRef.current;
    if (delta > 0) {
      setDragY(delta);
    }
  };

  const handleTouchEnd = () => {
    if (dragY >= 90) {
      setDragY(0);
      touchStartYRef.current = null;
      onClose();
    } else {
      setDragY(0);
      touchStartYRef.current = null;
    }
  };

  const maxWidthClass = size === 'lg' ? 'max-w-lg sm:max-w-xl' : 'max-w-lg';

  return (
    <SheetDepthContext.Provider value={myDepth}>
      <div
        className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div
          className="fixed inset-0 bg-black/70 backdrop-blur-[2px] transition-opacity"
          onClick={onClose}
        />
        <div
          ref={dialogRef}
          tabIndex={-1}
          style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
          className={`relative z-10 flex max-h-[90dvh] w-full ${maxWidthClass} flex-col rounded-t-2xl border border-border-subtle bg-surface-alt shadow-2xl focus:outline-none sm:rounded-2xl ${
            dragY === 0 ? 'transition-transform duration-150' : ''
          }`}
        >
          {/* Swipeable handle + Header */}
          <div
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="touch-none select-none"
          >
            <div className="flex justify-center pt-2.5 sm:hidden">
              <div className="h-1.5 w-11 rounded-full bg-border-subtle" />
            </div>

            <div className="flex items-start justify-between gap-3 border-b border-border-muted px-4 py-3">
              <div className="min-w-0">
                <h2 className="truncate text-base font-semibold text-text-primary">
                  {title}
                </h2>
                {subtitle && (
                  <p className="mt-0.5 truncate text-xs text-text-muted">{subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Закрыть"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-text-muted transition-colors hover:bg-surface-hover hover:text-text-primary active:scale-95"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>

          {/* Optional footer */}
          {footer && (
            <div className="border-t border-border-muted bg-bg-elevated px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] sm:pb-3">
              {footer}
            </div>
          )}
        </div>
      </div>
    </SheetDepthContext.Provider>
  );
}
