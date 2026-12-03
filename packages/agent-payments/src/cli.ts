import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { parseAgentPaymentPlan } from './plan.js';
import { runLocalPaymentAgent } from './agent.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { plan: { type: 'string' } } });
  if (!values.plan) throw new Error('A private operator plan is required.');
  const plan = parseAgentPaymentPlan(readFileSync(values.plan, 'utf8'));
  const result = await runLocalPaymentAgent(plan);
  const directory = join(plan.runtimeDirectory, 'audit');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  writeFileSync(join(directory, result.runId + '.json'), JSON.stringify(result, null, 2), {
    flag: 'wx',
    mode: 0o600,
  });
  console.log(JSON.stringify(result, null, 2));
  if (!result.completed) process.exitCode = 1;
}

main().catch(() => {
  console.error(
    'Agent run stopped. Inspect the private runtime audit and payment database before retrying.',
  );
  process.exitCode = 1;
});
