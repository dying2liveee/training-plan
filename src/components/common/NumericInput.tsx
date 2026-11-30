import { useEffect, useState } from 'react';

interface NumericInputProps {
  value: number | null;
  onCommit: (next: number) => void;
  min?: number;
  max?: number;
  integer?: boolean;
  allowNegative?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Mobile-friendly numeric input that NEVER overwrites intermediate user input while typing.
 * Allows freely clearing the field, deleting digits (e.g. 85 -> 8 -> "" -> 78),
 * or typing trailing decimal separators ("85." or "85,").
 * Commits valid numbers within [min, max] live and clamps/restores gracefully on blur.
 */
export function NumericInput({
  value,
  onCommit,
  min,
  max,
  integer = false,
  allowNegative = false,
  placeholder,
  ariaLabel,
  className = '',
}: NumericInputProps) {
  const [text, setText] = useState<string>(() =>
    value != null && Number.isFinite(value) ? String(value) : '',
  );
  const [focused, setFocused] = useState(false);

  // Sync external prop changes only when the user is NOT actively editing the field
  useEffect(() => {
    if (!focused) {
      setText(value != null && Number.isFinite(value) ? String(value) : '');
    }
  }, [value, focused]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setText(raw);

    const trimmed = raw.trim();
    if (
      trimmed === '' ||
      trimmed === '-' ||
      trimmed === '.' ||
      trimmed === ',' ||
      trimmed.endsWith('.') ||
      trimmed.endsWith(',')
    ) {
      return;
    }

    const normalized = trimmed.replace(',', '.');
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) return;
    if (!allowNegative && parsed < 0) return;

    const finalNum = integer ? Math.round(parsed) : Number(parsed.toFixed(4));
    if (min !== undefined && finalNum < min) return;
    if (max !== undefined && finalNum > max) return;

    onCommit(finalNum);
  };

  const handleBlur = () => {
    setFocused(false);
    const normalized = text.trim().replace(',', '.');
    const parsed = Number(normalized);

    if (normalized === '' || !Number.isFinite(parsed)) {
      // Restore last valid value
      setText(value != null && Number.isFinite(value) ? String(value) : '');
      return;
    }

    let clamped = integer ? Math.round(parsed) : Number(parsed.toFixed(4));
    if (!allowNegative && clamped < 0) clamped = 0;
    if (min !== undefined && clamped < min) clamped = min;
    if (max !== undefined && clamped > max) clamped = max;

    setText(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      value={text}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={handleBlur}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={className}
    />
  );
}
