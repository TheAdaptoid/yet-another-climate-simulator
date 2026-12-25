import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';

import { App } from '../src/App';

test('adds a click to the visible count', async () => {
  const user = userEvent.setup();
  render(<App />);

  const count = screen.getByRole('status');
  expect(count).toHaveTextContent(/^0$/);

  await user.click(screen.getByRole('button', { name: 'Add one' }));

  expect(count).toHaveTextContent(/^1$/);
});
