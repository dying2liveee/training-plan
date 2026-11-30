// @vitest-environment jsdom
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { NumericInput } from './NumericInput';

function Harness({ initial, min, max, integer }: { initial: number; min?: number; max?: number; integer?: boolean }) {
  const [val, setVal] = useState(initial);
  return (
    <div>
      <NumericInput
        value={val}
        min={min}
        max={max}
        integer={integer}
        onCommit={setVal}
        ariaLabel="num-field"
      />
      <output data-testid="committed">{val}</output>
    </div>
  );
}

describe('NumericInput mobile ergonomics', () => {
  it('allows erasing 85 completely and typing 78 even with min=25', async () => {
    const user = userEvent.setup();
    render(<Harness initial={85} min={25} max={250} />);

    const input = screen.getByLabelText('num-field') as HTMLInputElement;
    expect(input.value).toBe('85');

    await user.click(input);
    await user.keyboard('{Backspace}{Backspace}');
    expect(input.value).toBe('');

    await user.keyboard('78');
    expect(input.value).toBe('78');
    expect(screen.getByTestId('committed').textContent).toBe('78');
  });

  it('allows typing trailing decimal separator like 85. -> 85.5 without rollback', async () => {
    const user = userEvent.setup();
    render(<Harness initial={85} min={25} max={250} />);

    const input = screen.getByLabelText('num-field') as HTMLInputElement;
    await user.click(input);
    await user.keyboard('.5');
    expect(input.value).toBe('85.5');
    expect(screen.getByTestId('committed').textContent).toBe('85.5');
  });

  it('allows clearing integer reps 1 and typing 6 without turning into 16', async () => {
    const user = userEvent.setup();
    render(<Harness initial={1} min={1} max={30} integer />);

    const input = screen.getByLabelText('num-field') as HTMLInputElement;
    await user.click(input);
    await user.keyboard('{Backspace}6');
    expect(input.value).toBe('6');
    expect(screen.getByTestId('committed').textContent).toBe('6');
  });
});
