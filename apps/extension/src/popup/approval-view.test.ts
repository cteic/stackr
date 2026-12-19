import { describe, expect, it } from 'vitest';

import { splitApprovalWarnings } from './approval-view.js';

describe('splitApprovalWarnings', () => {
  it('pulls the signer warning lines out of the description', () => {
    const view = splitApprovalWarnings(
      [
        'Fee payer: you',
        'Instruction 1: Transfer 1 SOL',
        'WARNING: instruction 2 calls a program this wallet does not recognise',
        'WARNING: instruction 3 sets a new authority on a token account',
      ].join('\n')
    );
    expect(view.warnings).toEqual([
      'instruction 2 calls a program this wallet does not recognise',
      'instruction 3 sets a new authority on a token account',
    ]);
    expect(view.body).toBe('Fee payer: you\nInstruction 1: Transfer 1 SOL');
  });

  it('leaves a plain description alone', () => {
    expect(splitApprovalWarnings('Sign in to Stackr')).toEqual({
      warnings: [],
      body: 'Sign in to Stackr',
    });
  });
});
