import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createPaymentSession, paymentEnvironment, type CommandRunner } from './payment.js';
import { parseAgentPaymentPlan } from './plan.js';
import { parsePaymentAttributions } from '@stackr/payment-activity/attribution';
import { paymentFixture } from './test-fixture.js';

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
function output(value: unknown) {
  return { code: 0, stdout: JSON.stringify(value), stderr: '' };
}

describe('bounded regtest payment tool', () => {
  it('correlates an exact request amid unrelated payments and does not attribute cached access again', async () => {
    const source = fixture();
    let purchases = 0;
    const command: CommandRunner = vi.fn(async (_binary, args) => {
      if (args.includes('status')) return output({ connected: true, network: 'regtest' });
      purchases += 1;
      expect(args).toContain('--max-cost');
      expect(args[args.indexOf('--max-cost') + 1]).toBe('100');
      expect(args[args.indexOf('--max-fee') + 1]).toBe('10');
      expect(args[args.indexOf('--max-redirects') + 1]).toBe('0');
      const url = args.at(-1);
      if (!url) throw new Error('Missing URL.');
      if (purchases === 1) {
        source.insert('http://127.0.0.1:18430/api/cheap/quote?other=concurrent', 'b'.repeat(64));
        source.insert(url);
      }
      return output({ status_code: 200, l402_paid: purchases === 1, body: 'quote' });
    });
    const session = createPaymentSession(source.plan, command);
    expect(await session.buyQuote({})).toMatchObject({
      payment: 'settled',
      amountSat: '100',
      attribution: 'recorded',
    });
    expect(await session.buyQuote({})).toMatchObject({
      payment: 'cached-or-free',
      amountSat: '0',
      attribution: 'not-needed',
    });
    await expect(session.buyQuote({})).rejects.toThrow('limit');
    const claims = parsePaymentAttributions(
      readFileSync(source.plan.eventsDb + '.stackr-attribution.jsonl', 'utf8'),
    );
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({
      eventId: '2',
      model: 'ollama/test-model',
      agentId: 'quote-agent',
    });
    const otherModel = createPaymentSession({ ...source.plan, model: 'other-model' }, command);
    expect((await otherModel.buyQuote({})).payment).toBe('cached-or-free');
    expect(
      parsePaymentAttributions(
        readFileSync(source.plan.eventsDb + '.stackr-attribution.jsonl', 'utf8'),
      ),
    ).toEqual(claims);
  });
  it('never starts payment against a non-regtest backend', async () => {
    const source = fixture();
    const command = vi.fn(async () => output({ connected: true, network: 'mainnet' }));
    const session = createPaymentSession(source.plan, command);
    await expect(session.buyQuote({})).rejects.toThrow('stopped');
    expect(command).toHaveBeenCalledOnce();
    expect(source.db.prepare('SELECT * FROM events').all()).toHaveLength(0);
  });
  it('does not let the model choose destinations, identity or budgets', async () => {
    const source = fixture();
    const command = vi.fn();
    const session = createPaymentSession(source.plan, command);
    await expect(
      session.buyQuote({ model: 'pretend', url: 'https://elsewhere.example', maxCost: 9999 }),
    ).rejects.toThrow('no destination');
    expect(command).not.toHaveBeenCalled();
    expect(() =>
      parseAgentPaymentPlan(JSON.stringify({ ...source.plan, network: 'mainnet' })),
    ).toThrow();
    expect(() =>
      parseAgentPaymentPlan(
        JSON.stringify({ ...source.plan, serviceUrl: 'https://elsewhere.example' }),
      ),
    ).toThrow();
  });
  it('stops rather than guessing attribution or retrying after an uncertain payment', async () => {
    const source = fixture();
    const command = vi.fn(async (_binary, args: string[]) =>
      output(
        args.includes('status')
          ? { connected: true, network: 'regtest' }
          : { status_code: 200, l402_paid: true },
      ),
    );
    const session = createPaymentSession(source.plan, command);
    expect((await session.buyQuote({})).payment).toBe('unknown');
    await expect(session.buyQuote({})).rejects.toThrow('stopped');
    expect(command).toHaveBeenCalledTimes(2);
    expect(existsSync(source.plan.eventsDb + '.stackr-attribution.jsonl')).toBe(false);
  });
  it('does not follow a sidecar symlink, while preserving the settled payment outcome', async () => {
    const source = fixture();
    const target = join(source.plan.runtimeDirectory, 'do-not-change');
    writeFileSync(target, 'unchanged');
    symlinkSync(target, source.plan.eventsDb + '.stackr-attribution.jsonl');
    const command: CommandRunner = async (_binary, args) => {
      if (args.includes('status')) return output({ connected: true, network: 'regtest' });
      const url = args.at(-1);
      if (!url) throw new Error('Missing URL.');
      source.insert(url);
      return output({ status_code: 200, l402_paid: true });
    };
    expect(await createPaymentSession(source.plan, command).buyQuote({})).toMatchObject({
      payment: 'settled',
      attribution: 'unavailable',
    });
    expect(readFileSync(target, 'utf8')).toBe('unchanged');
  });
  it('removes inherited lnget overrides and external proxies from the child process', () => {
    expect(
      paymentEnvironment({
        LNGET_LN_LND_NETWORK: 'mainnet',
        lnget_events_db_path: '/other',
        HTTPS_PROXY: 'https://proxy.example',
        KEEP: 'value',
      }),
    ).toEqual({ KEEP: 'value' });
  });
});
