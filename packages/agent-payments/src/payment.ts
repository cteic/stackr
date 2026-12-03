import { execFile } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  constants,
  fstatSync,
  mkdirSync,
  openSync,
  writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  ATTRIBUTION_LIMIT,
  parsePaymentAttributions,
  type PaymentAttribution,
} from '@stackr/payment-activity/attribution';
import { parseAgentPaymentPlan, type AgentPaymentPlan } from './plan.js';

export const MAX_TOOL_CALLS = 2;
export const MAX_COST_SAT = 100;
export const MAX_FEE_SAT = 10;

export interface CommandResult {
  code: number | null;
  stdout: string;
  stderr: string;
}
export interface CommandRunner {
  (binary: string, args: string[], cwd: string): Promise<CommandResult>;
}
export interface PurchaseResult {
  requestId: string;
  statusCode: number | null;
  payment: 'settled' | 'cached-or-free' | 'unknown';
  amountSat: string | null;
  feeSat: string | null;
  attribution: 'recorded' | 'unavailable' | 'not-needed';
  body: string;
}
export interface PaymentSession {
  runId: string;
  buyQuote(argumentsValue: unknown): Promise<PurchaseResult>;
}

export function paymentEnvironment(input: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(input))
    if (
      !name.toUpperCase().startsWith('LNGET_') &&
      !['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY'].includes(name.toUpperCase())
    )
      environment[name] = value;
  return environment;
}

export function executeLnget(binary: string, args: string[], cwd: string): Promise<CommandResult> {
  return new Promise(resolve => {
    execFile(
      binary,
      args,
      {
        cwd,
        encoding: 'utf8',
        timeout: 20_000,
        maxBuffer: 2_000_000,
        env: paymentEnvironment(process.env),
      },
      (error, stdout, stderr) => {
        let code: number | null = null;
        if (error === null) code = 0;
        else if (typeof error.code === 'number') code = error.code;
        resolve({ code, stdout, stderr });
      },
    );
  });
}

function objectValue(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function commandObject(result: CommandResult): Record<string, unknown> | null {
  for (const candidate of [result.stdout, ...result.stderr.split(String.fromCharCode(10))]) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (objectValue(value)) return value;
    } catch {
      continue;
    }
  }
  return null;
}

function configText(plan: AgentPaymentPlan, directory: string): string {
  return [
    'l402:',
    '  max_cost_sats: 100',
    '  max_fee_sats: 10',
    '  payment_timeout: 10s',
    '  auto_pay: true',
    'http:',
    '  timeout: 10s',
    '  max_redirects: 0',
    'output:',
    '  format: json',
    '  progress: false',
    '  verbose: false',
    'ln:',
    '  mode: lnd',
    '  lnd:',
    '    host: ' + JSON.stringify(plan.lndHost),
    '    tls_cert: ' + JSON.stringify(plan.tlsCert),
    '    macaroon: ' + JSON.stringify(plan.macaroon),
    '    network: regtest',
    '  lnc:',
    '    sessions_dir: ' + JSON.stringify(join(directory, 'sessions')),
    'tokens:',
    '  dir: ' + JSON.stringify(join(plan.runtimeDirectory, 'cache', plan.agentId)),
    'events:',
    '  enabled: true',
    '  db_path: ' + JSON.stringify(plan.eventsDb),
    '',
  ].join(String.fromCharCode(10));
}

function matchingPayment(
  path: string,
  url: string,
): {
  eventId: string;
  paymentHash: string;
  amountSat: string;
  feeSat: string;
  statusCode: number;
} | null {
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(path, { readOnly: true, allowExtension: false });
    const rows = database
      .prepare(
        "SELECT CAST(id AS TEXT) AS id, payment_hash, CAST(amount_sat AS TEXT) AS amount_sat, CAST(fee_sat AS TEXT) AS fee_sat, status_code FROM events WHERE url=? AND method='GET' AND scheme='l402' AND status='success'",
      )
      .all(url);
    if (rows.length !== 1) return null;
    const row = rows[0];
    if (
      !row ||
      typeof row.id !== 'string' ||
      !/^[1-9][0-9]{0,18}$/.test(row.id) ||
      typeof row.payment_hash !== 'string' ||
      !/^[0-9a-f]{64}$/.test(row.payment_hash) ||
      typeof row.amount_sat !== 'string' ||
      !/^(0|[1-9][0-9]{0,2})$/.test(row.amount_sat) ||
      Number(row.amount_sat) > MAX_COST_SAT ||
      typeof row.fee_sat !== 'string' ||
      !/^(0|[1-9][0-9]?)$/.test(row.fee_sat) ||
      Number(row.fee_sat) > MAX_FEE_SAT ||
      typeof row.status_code !== 'number' ||
      !Number.isInteger(row.status_code) ||
      row.status_code < 100 ||
      row.status_code > 599
    )
      return null;
    return {
      eventId: row.id,
      paymentHash: row.payment_hash,
      amountSat: row.amount_sat,
      feeSat: row.fee_sat,
      statusCode: row.status_code,
    };
  } catch {
    return null;
  } finally {
    database?.close();
  }
}

function appendAttribution(path: string, claim: PaymentAttribution): void {
  const line = JSON.stringify(claim) + String.fromCharCode(10);
  parsePaymentAttributions(line);
  const descriptor = openSync(
    path + '.stackr-attribution.jsonl',
    constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW,
    0o600,
  );
  try {
    const info = fstatSync(descriptor);
    if (
      !info.isFile() ||
      (info.mode & 0o077) !== 0 ||
      info.size + Buffer.byteLength(line) > ATTRIBUTION_LIMIT
    )
      throw new Error('Attribution log is unavailable.');
    appendFileSync(descriptor, line, 'utf8');
  } finally {
    closeSync(descriptor);
  }
}

export function createPaymentSession(
  input: AgentPaymentPlan,
  runCommand: CommandRunner = executeLnget,
): PaymentSession {
  const plan = parseAgentPaymentPlan(JSON.stringify(input));
  const runId = randomUUID();
  const directory = join(plan.runtimeDirectory, 'runs', runId);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  mkdirSync(join(plan.runtimeDirectory, 'cache', plan.agentId), { recursive: true, mode: 0o700 });
  const configuration = join(directory, 'lnget.yaml');
  writeFileSync(configuration, configText(plan, directory), { mode: 0o600, flag: 'wx' });
  const common = [
    '--config',
    configuration,
    '--logfile',
    join(directory, 'lnget.log'),
    '--debuglevel',
    'error',
    '--json',
  ];
  let calls = 0;
  let blocked = false;
  let inFlight = false;
  return {
    runId,
    async buyQuote(argumentsValue) {
      if (!objectValue(argumentsValue) || Object.keys(argumentsValue).length !== 0)
        throw new Error('The payment tool accepts no destination, identity or budget arguments.');
      if (blocked || inFlight || calls >= MAX_TOOL_CALLS)
        throw new Error('The payment run is stopped or its call limit is reached.');
      calls += 1;
      inFlight = true;
      try {
        const status = await runCommand(plan.lngetBinary, [...common, 'ln', 'status'], directory);
        const backend = commandObject(status);
        if (
          status.code !== 0 ||
          !backend ||
          backend.connected !== true ||
          backend.network !== 'regtest'
        ) {
          blocked = true;
          throw new Error('A connected regtest backend is required before payment.');
        }
        const requestId = randomUUID();
        const url = new URL(plan.serviceUrl);
        url.searchParams.set('stackr_request_id', requestId);
        const result = await runCommand(
          plan.lngetBinary,
          [
            ...common,
            '--max-cost',
            String(MAX_COST_SAT),
            '--max-fee',
            String(MAX_FEE_SAT),
            '--max-redirects',
            '0',
            '--method',
            'GET',
            '--print-body',
            '-o',
            'response.json',
            url.href,
          ],
          directory,
        );
        const output = commandObject(result);
        const payment = matchingPayment(plan.eventsDb, url.href);
        const body = output && typeof output.body === 'string' ? output.body.slice(0, 2048) : '';
        if (payment) {
          let recorded = false;
          try {
            appendAttribution(plan.eventsDb, {
              version: 1,
              network: 'regtest',
              eventId: payment.eventId,
              paymentHash: payment.paymentHash,
              agentId: plan.agentId,
              model: 'ollama/' + plan.model,
              runId,
              requestId,
              recordedAt: new Date().toISOString(),
            });
            recorded = true;
          } catch {
            recorded = false;
          }
          return {
            requestId,
            statusCode: payment.statusCode,
            payment: 'settled',
            amountSat: payment.amountSat,
            feeSat: payment.feeSat,
            attribution: recorded ? 'recorded' : 'unavailable',
            body,
          };
        }
        if (
          result.code === 0 &&
          output?.l402_paid === false &&
          typeof output.status_code === 'number'
        )
          return {
            requestId,
            statusCode: output.status_code,
            payment: 'cached-or-free',
            amountSat: '0',
            feeSat: '0',
            attribution: 'not-needed',
            body,
          };
        blocked = true;
        return {
          requestId,
          statusCode: null,
          payment: 'unknown',
          amountSat: null,
          feeSat: null,
          attribution: 'unavailable',
          body: 'Payment outcome is uncertain. Do not retry automatically.',
        };
      } catch {
        blocked = true;
        throw new Error('The test payment run stopped. No automatic retry is allowed.');
      } finally {
        inFlight = false;
      }
    },
  };
}
