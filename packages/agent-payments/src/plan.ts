import { isAbsolute } from 'node:path';

export interface AgentPaymentPlan {
  version: 1;
  network: 'regtest';
  agentId: string;
  model: string;
  lngetBinary: string;
  lndHost: string;
  tlsCert: string;
  macaroon: string;
  eventsDb: string;
  runtimeDirectory: string;
  serviceUrl: string;
}

function pathValue(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= 4096 &&
    isAbsolute(value) &&
    !Array.from(value).some(character => character.charCodeAt(0) < 32)
  );
}

export function parseAgentPaymentPlan(input: string): AgentPaymentPlan {
  if (input.length > 32768) throw new Error('Invalid agent payment plan.');
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    throw new Error('Invalid agent payment plan.');
  }
  const keys = [
    'version',
    'network',
    'agentId',
    'model',
    'lngetBinary',
    'lndHost',
    'tlsCert',
    'macaroon',
    'eventsDb',
    'runtimeDirectory',
    'serviceUrl',
  ];
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).some(key => !keys.includes(key)) ||
    !('version' in value) ||
    value.version !== 1 ||
    !('network' in value) ||
    value.network !== 'regtest' ||
    !('agentId' in value) ||
    typeof value.agentId !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value.agentId) ||
    !('model' in value) ||
    typeof value.model !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_.:/@-]{0,99}$/.test(value.model) ||
    !('lngetBinary' in value) ||
    !pathValue(value.lngetBinary) ||
    !('tlsCert' in value) ||
    !pathValue(value.tlsCert) ||
    !('macaroon' in value) ||
    !pathValue(value.macaroon) ||
    !('eventsDb' in value) ||
    !pathValue(value.eventsDb) ||
    !('runtimeDirectory' in value) ||
    !pathValue(value.runtimeDirectory) ||
    !('lndHost' in value) ||
    typeof value.lndHost !== 'string' ||
    !/^127[.]0[.]0[.]1:[1-9][0-9]{3,4}$/.test(value.lndHost) ||
    !('serviceUrl' in value) ||
    typeof value.serviceUrl !== 'string'
  )
    throw new Error('Invalid agent payment plan.');
  let url: URL;
  try {
    url = new URL(value.serviceUrl);
  } catch {
    throw new Error('Invalid agent service.');
  }
  if (
    url.protocol !== 'http:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('The payment service must be an explicit loopback endpoint.');
  if (Number(value.lndHost.split(':')[1]) > 65535) throw new Error('Invalid test node port.');
  return {
    version: 1,
    network: 'regtest',
    agentId: value.agentId,
    model: value.model,
    lngetBinary: value.lngetBinary,
    lndHost: value.lndHost,
    tlsCert: value.tlsCert,
    macaroon: value.macaroon,
    eventsDb: value.eventsDb,
    runtimeDirectory: value.runtimeDirectory,
    serviceUrl: url.href,
  };
}
