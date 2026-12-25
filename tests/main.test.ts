import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  document.body.replaceChildren();
});

test('mounts the starter in its root element', async () => {
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);

  await act(async () => {
    await import('../src/main');
  });

  expect(screen.getByRole('heading', { name: 'React starter' })).toBeVisible();
});

test('reports a missing root element', async () => {
  await expect(import('../src/main')).rejects.toThrow('Missing #root element');
});
