// @vitest-environment jsdom
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BottomSheet } from './BottomSheet';

function NestedSheetsHarness() {
  const [outerOpen, setOuterOpen] = useState(true);
  const [innerOpen, setInnerOpen] = useState(true);
  return (
    <div>
      <BottomSheet
        open={outerOpen}
        onClose={() => setOuterOpen(false)}
        title="Внешняя шторка"
      >
        <p>Outer body</p>
        <BottomSheet
          open={innerOpen}
          onClose={() => setInnerOpen(false)}
          title="Внутренняя шторка"
        >
          <p>Inner body</p>
        </BottomSheet>
      </BottomSheet>
    </div>
  );
}

describe('BottomSheet stack, scroll lock, and Escape behavior', () => {
  it('closes only the topmost sheet on Escape and keeps body scroll locked until last closes', () => {
    render(<NestedSheetsHarness />);

    expect(screen.getByText('Outer body')).toBeInTheDocument();
    expect(screen.getByText('Inner body')).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');

    // First Escape closes ONLY the inner (topmost) sheet
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Inner body')).not.toBeInTheDocument();
    expect(screen.getByText('Outer body')).toBeInTheDocument();
    // Scroll MUST stay locked while outer sheet is still open!
    expect(document.body.style.overflow).toBe('hidden');

    // Second Escape closes the outer sheet and unlocks body scroll
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByText('Outer body')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });
});
