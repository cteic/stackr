import { revealHiddenCharacters } from '@stackr/features/safety';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { AddressDiff, SafeTextView } from './safe-text';

afterEach(cleanup);

describe('SafeTextView', () => {
  it('shows a hidden character as a labelled code point, not as text', () => {
    const { container } = render(<SafeTextView safe={revealHiddenCharacters('refund‮01')} />);

    expect(container.textContent).not.toContain('‮');
    expect(screen.getByLabelText(/hidden character U\+202E/)).toHaveProperty(
      'textContent',
      '[U+202E]'
    );
  });

  it('isolates the text inside a bdi element', () => {
    const { container } = render(<SafeTextView safe={revealHiddenCharacters('plain')} />);

    expect(container.querySelector('bdi')?.textContent).toBe('plain');
  });

  it('says when the text was cut short', () => {
    render(<SafeTextView safe={revealHiddenCharacters('abcdef', { maxLength: 3 })} />);

    expect(screen.getByLabelText('text cut short')).toBeTruthy();
  });
});

describe('AddressDiff', () => {
  it('highlights only the differing ranges', () => {
    const { container } = render(
      <AddressDiff address="1Fyxtzzzz5p7" differing={[{ start: 5, end: 9 }]} />
    );

    const marks = container.querySelectorAll('mark');
    expect(marks).toHaveLength(1);
    expect(marks[0]?.textContent).toBe('zzzz');
    expect(container.textContent).toBe('1Fyxtzzzz5p7');
  });
});
