import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import PrivacyPage from './page';

vi.mock('@/components/header', () => ({ Header: () => null }));
vi.mock('@/components/footer', () => ({ Footer: () => null }));

afterEach(() => cleanup());

it('names every way a recovery phrase can leave the mobile app', () => {
  render(<PrivacyPage />);
  const section = screen.getByText(/A recovery phrase leaves the app only if/);
  expect(section.textContent).toMatch(/share sheet/);
  expect(section.textContent).toMatch(/clipboard/);
  expect(section.textContent).toMatch(/60 seconds/);
  expect(screen.queryByText(/the only time a recovery phrase leaves the app/)).toBeNull();
});
