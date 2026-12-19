import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('apps/web/src/app/globals.css scrollbar theme tokens', () => {
  it('defines theme-token scrollbar rules for standard and WebKit engines', () => {
    const cssPath = resolve(__dirname, '../app/globals.css');
    const css = readFileSync(cssPath, 'utf8');

    expect(css).toContain('scrollbar-width: thin');
    expect(css).toContain('scrollbar-color: var(--color-input) transparent');
    expect(css).toContain('::-webkit-scrollbar');
    expect(css).toContain('::-webkit-scrollbar-thumb');
    expect(css).toContain('border-radius: var(--radius-sm)');
    expect(css).toContain('::-webkit-scrollbar-thumb:hover');
    expect(css).toContain('var(--color-muted-foreground)');
  });
});
