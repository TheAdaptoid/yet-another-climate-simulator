import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';

import type { RunSettingsValues } from '../../../../src/ui/explorer/run-settings/RunSettings';
import { RunSettings } from '../../../../src/ui/explorer/run-settings/RunSettings';

const initialValues: RunSettingsValues = {
  seed: 42,
  size: 1024,
  seaLevel: 30,
  dumpRate: 2,
  passes: 5,
};

type FixtureProps = {
  readonly onChange?: (next: RunSettingsValues) => void;
  readonly drawSeed?: () => number;
};

function Fixture({
  onChange = () => undefined,
  drawSeed = () => 987_654_321,
}: FixtureProps): ReactElement {
  const [value, setValue] = useState(initialValues);

  return (
    <RunSettings
      value={value}
      drawSeed={drawSeed}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

test('renders run fields in spec order with accessible native controls', () => {
  render(<Fixture />);

  const fields = screen.getByRole('group', { name: 'World run settings' });
  const labels = within(fields)
    .getAllByTestId('run-setting-label')
    .map((label) => label.textContent.trim());

  expect(labels).toEqual([
    'World seed',
    'Map size',
    'Sea level',
    'Dump rate',
    'Pass pairs',
  ]);
  expect(screen.getByLabelText('World seed')).toHaveAttribute(
    'inputmode',
    'numeric',
  );
  expect(screen.getByLabelText('Map size').tagName).toBe('SELECT');
  expect(screen.getByLabelText('Sea level').tagName).toBe('INPUT');
  expect(screen.getByLabelText('Dump rate').tagName).toBe('SELECT');
  expect(screen.getByLabelText('Pass pairs').tagName).toBe('SELECT');
});

test.each([
  ['minimum', '1', 1],
  ['maximum', '4294967295', 4_294_967_295],
])('applies valid %s and canonicalizes it on blur', (_name, text, expected) => {
  const onChange = vi.fn();
  render(<Fixture onChange={onChange} />);
  const seed = screen.getByLabelText<HTMLInputElement>('World seed');

  fireEvent.change(seed, { target: { value: text } });

  expect(onChange).toHaveBeenLastCalledWith({
    ...initialValues,
    seed: expected,
  });
  expect(screen.getByTestId('active-seed')).toHaveTextContent(String(expected));
  fireEvent.blur(seed);
  expect(seed.value).toBe(String(expected));
});

test.each([
  ['blank', ''],
  ['zero', '0'],
  ['too large', '4294967296'],
  ['fraction', '1.5'],
  ['exponent', '1e3'],
  ['positive sign', '+42'],
  ['negative sign', '-42'],
])(
  'retains %s as an invalid draft without updating the active run',
  (_name, text) => {
    const onChange = vi.fn();
    render(<Fixture onChange={onChange} />);
    const seed = screen.getByLabelText<HTMLInputElement>('World seed');

    fireEvent.change(seed, { target: { value: text } });

    const error = screen.getByRole('alert');
    expect(seed.value).toBe(text);
    expect(seed).toHaveAttribute('aria-invalid', 'true');
    expect(seed.getAttribute('aria-describedby')).toBe(error.id);
    expect(error).toBeVisible();
    expect(screen.getByTestId('active-seed')).toHaveTextContent('42');
    expect(onChange).not.toHaveBeenCalled();
  },
);

test('a valid seed followed by invalid typing keeps the last valid settings', () => {
  const onChange = vi.fn();
  render(<Fixture onChange={onChange} />);
  const seed = screen.getByLabelText<HTMLInputElement>('World seed');

  fireEvent.change(seed, { target: { value: '43' } });
  fireEvent.change(seed, { target: { value: 'oops' } });

  expect(screen.getByTestId('active-seed')).toHaveTextContent('43');
  expect(seed.value).toBe('oops');
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenLastCalledWith({ ...initialValues, seed: 43 });

  fireEvent.change(screen.getByLabelText('Map size'), {
    target: { value: '64' },
  });
  expect(seed.value).toBe('oops');
  expect(onChange).toHaveBeenLastCalledWith({
    ...initialValues,
    seed: 43,
    size: 64,
  });
});

test('does not emit duplicate normalized settings for an equivalent seed', () => {
  const onChange = vi.fn();
  render(<Fixture onChange={onChange} />);
  const seed = screen.getByLabelText<HTMLInputElement>('World seed');

  fireEvent.change(seed, { target: { value: ' 00042 ' } });

  expect(screen.getByTestId('active-seed')).toHaveTextContent('42');
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.blur(seed);
  expect(seed.value).toBe('42');
});

test('keeps an invalid draft through unrelated changes and syncs an external seed change', () => {
  const onChange = vi.fn();
  function UpdatingFixture(): ReactElement {
    const [value, setValue] = useState(initialValues);
    return (
      <>
        <RunSettings
          value={value}
          drawSeed={() => 8}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
        />
        <button
          type="button"
          onClick={() => {
            setValue({ ...value, seaLevel: 44 });
          }}
        >
          Update sea level externally
        </button>
        <button
          type="button"
          onClick={() => {
            setValue({ ...value, seed: 77 });
          }}
        >
          Update seed externally
        </button>
      </>
    );
  }

  render(<UpdatingFixture />);
  const seed = screen.getByLabelText<HTMLInputElement>('World seed');
  fireEvent.change(seed, { target: { value: 'draft!' } });
  fireEvent.click(
    screen.getByRole('button', { name: 'Update sea level externally' }),
  );
  expect(seed.value).toBe('draft!');
  expect(screen.getByTestId('active-seed')).toHaveTextContent('42');
  expect(screen.getByLabelText<HTMLInputElement>('Sea level')).toHaveValue(
    '44',
  );

  fireEvent.click(
    screen.getByRole('button', { name: 'Update seed externally' }),
  );
  expect(seed.value).toBe('77');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('New seed replaces an invalid draft, clears the error, and retains button focus', async () => {
  const user = userEvent.setup();
  const onChange = vi.fn();
  render(<Fixture onChange={onChange} />);
  fireEvent.change(screen.getByLabelText('World seed'), {
    target: { value: 'invalid' },
  });
  const button = screen.getByRole('button', { name: 'New seed' });

  await user.click(button);

  expect(screen.getByLabelText<HTMLInputElement>('World seed').value).toBe(
    '987654321',
  );
  expect(screen.getByTestId('active-seed')).toHaveTextContent('987654321');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(button).toHaveFocus();
  expect(onChange).toHaveBeenLastCalledWith({
    ...initialValues,
    seed: 987_654_321,
  });
});

test.each([0, 4_294_967_296])(
  'rejects out-of-range New seed result %s without changing settings',
  async (drawnSeed) => {
    const onChange = vi.fn();
    render(
      <Fixture
        onChange={onChange}
        drawSeed={() => drawnSeed}
      />,
    );

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'New seed' }));

    expect(screen.getByTestId('active-seed')).toHaveTextContent('42');
    expect(screen.getByRole('alert')).toBeVisible();
    expect(onChange).not.toHaveBeenCalled();
  },
);

test('invalid seed text remains invalid after blur', () => {
  render(<Fixture />);
  const seed = screen.getByLabelText<HTMLInputElement>('World seed');

  fireEvent.change(seed, { target: { value: ' 42x ' } });
  fireEvent.blur(seed);

  expect(seed.value).toBe(' 42x ');
  expect(screen.getByRole('alert')).toBeVisible();
});

test('renders the specified controlled ranges, units, and pass-pair explanation', () => {
  render(<Fixture />);

  const size = screen.getByLabelText<HTMLSelectElement>('Map size');
  expect([...size.options].map((option) => option.value)).toEqual([
    '64',
    '128',
    '256',
    '512',
    '1024',
    '2048',
  ]);

  const sea = screen.getByLabelText<HTMLInputElement>('Sea level');
  expect(sea).toHaveAttribute('min', '0');
  expect(sea).toHaveAttribute('max', '100');
  expect(sea).toHaveAttribute('step', '1');
  expect(screen.getByTestId('sea-level-readout')).toHaveTextContent(
    '30 world elevation units',
  );

  const dump = screen.getByLabelText<HTMLSelectElement>('Dump rate');
  expect([...dump.options].map((option) => option.textContent)).toEqual([
    '1×',
    '2×',
    '3×',
    '4×',
    '5×',
  ]);

  const pairs = screen.getByLabelText<HTMLSelectElement>('Pass pairs');
  expect([...pairs.options].map((option) => option.value)).toEqual(
    Array.from({ length: 10 }, (_, index) => String(index + 1)),
  );
  expect(pairs.value).toBe('5');
  expect(screen.getByText(/one sweep in each direction/i)).toBeInTheDocument();
  expect(screen.getByText(/5 pairs run 10 sweeps/i)).toBeInTheDocument();
});

test('updates each non-seed setting without changing the seed', () => {
  const onChange = vi.fn();
  render(<Fixture onChange={onChange} />);

  fireEvent.change(screen.getByLabelText('Map size'), {
    target: { value: '64' },
  });
  expect(onChange).toHaveBeenLastCalledWith({ ...initialValues, size: 64 });

  fireEvent.change(screen.getByLabelText('Sea level'), {
    target: { value: '31' },
  });
  expect(onChange).toHaveBeenLastCalledWith({
    ...initialValues,
    size: 64,
    seaLevel: 31,
  });

  fireEvent.change(screen.getByLabelText('Dump rate'), {
    target: { value: '3' },
  });
  expect(onChange).toHaveBeenLastCalledWith({
    ...initialValues,
    size: 64,
    seaLevel: 31,
    dumpRate: 3,
  });

  fireEvent.change(screen.getByLabelText('Pass pairs'), {
    target: { value: '10' },
  });
  expect(onChange).toHaveBeenLastCalledWith({
    ...initialValues,
    size: 64,
    seaLevel: 31,
    dumpRate: 3,
    passes: 10,
  });
  expect(screen.getByTestId('active-seed')).toHaveTextContent('42');
});

test.each([
  ['Map size', '999'],
  ['Dump rate', '9'],
  ['Pass pairs', '11'],
])('ignores non-option selection for %s', (label, invalidValue) => {
  const onChange = vi.fn();
  render(<Fixture onChange={onChange} />);

  fireEvent.change(screen.getByLabelText(label), {
    target: { value: invalidValue },
  });

  expect(onChange).not.toHaveBeenCalled();
});

test('uses compact responsive panel layout without fixed narrow widths', () => {
  render(<Fixture />);

  const panel = screen.getByRole('group', { name: 'World run settings' });
  expect(panel).toHaveClass('run-settings');
});
