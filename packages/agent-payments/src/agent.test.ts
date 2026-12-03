import { afterEach, describe, expect, it, vi } from 'vitest';
import { runLocalPaymentAgent } from './agent.js';
import { paymentFixture } from './test-fixture.js';
import type { CommandRunner } from './payment.js';

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanup.reverse()) dispose();
  cleanup.length = 0;
});
function fixture() {
  const source = paymentFixture();
  cleanup.push(source.dispose);
  return source;
}
async function inspectModel() {
  return { digest: 'c'.repeat(64), thinking: false };
}
function response(model: string, calls = false) {
  return {
    model,
    done: true,
    message: {
      role: 'assistant',
      content: calls ? '' : 'The tool returned the quote.',
      ...(calls ? { tool_calls: [{ function: { name: 'buy_quote', arguments: {} } }] } : {}),
    },
  };
}

describe('actual-model agent controller', () => {
  it('executes a model-requested tool and feeds its result back before completion', async () => {
    const source = fixture();
    let round = 0;
    const chat = vi.fn(async (body: Record<string, unknown>) => {
      round += 1;
      if (round > 1) expect(JSON.stringify(body.messages)).toContain('quote-body');
      return response('test-model', round === 1);
    });
    const command: CommandRunner = async (_binary, args) => {
      if (args.includes('status'))
        return {
          code: 0,
          stdout: JSON.stringify({ connected: true, network: 'regtest' }),
          stderr: '',
        };
      const url = args.at(-1);
      if (!url) throw new Error('Missing URL.');
      source.insert(url);
      return {
        code: 0,
        stdout: JSON.stringify({ status_code: 200, l402_paid: true, body: 'quote-body' }),
        stderr: '',
      };
    };
    const result = await runLocalPaymentAgent(source.plan, { chat, inspectModel, command });
    expect(result).toMatchObject({
      completed: true,
      model: 'ollama/test-model',
      toolCalls: 1,
      outcomes: [{ payment: 'settled', attribution: 'recorded' }],
    });
    expect(chat).toHaveBeenCalledTimes(2);
  });
  it('does not execute tools when the provider reports a different model', async () => {
    const source = fixture();
    const command = vi.fn();
    const result = await runLocalPaymentAgent(source.plan, {
      chat: async () => response('unexpected-model', true),
      inspectModel,
      command,
    });
    expect(result.completed).toBe(false);
    expect(command).not.toHaveBeenCalled();
  });
  it('does not count a textual claim of payment as an agent payment', async () => {
    const source = fixture();
    const command = vi.fn();
    const result = await runLocalPaymentAgent(source.plan, {
      chat: async () => response('test-model'),
      inspectModel,
      command,
    });
    expect(result).toMatchObject({ completed: false, toolCalls: 0, outcomes: [] });
    expect(command).not.toHaveBeenCalled();
  });
  it('rejects identity or budget fields smuggled into tool arguments', async () => {
    const source = fixture();
    const command = vi.fn();
    const chat = async () => ({
      model: 'test-model',
      done: true,
      message: {
        role: 'assistant',
        content: '',
        tool_calls: [
          { function: { name: 'buy_quote', arguments: { model: 'pretend', maxCost: 9999 } } },
        ],
      },
    });
    const result = await runLocalPaymentAgent(source.plan, { chat, inspectModel, command });
    expect(result.completed).toBe(false);
    expect(command).not.toHaveBeenCalled();
  });
});
