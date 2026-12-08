/**
 * The text an OP_RETURN output carries, if it is text at all. Anyone can put
 * anything in one, so the caller must pass the result through the text safety
 * check before showing it.
 */

const OP_RETURN = 0x6a;
const OP_PUSHDATA1 = 0x4c;
const OP_PUSHDATA2 = 0x4d;
const MAX_DIRECT_PUSH = 0x4b;

function hexToBytes(hex: string): Uint8Array | undefined {
  if (!/^(?:[0-9a-f]{2})*$/.test(hex)) return undefined;
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

/** Concatenates the data pushes after OP_RETURN. Undefined on any other opcode. */
export function opReturnData(scriptHex: string): Uint8Array | undefined {
  const script = hexToBytes(scriptHex);
  if (script === undefined || script[0] !== OP_RETURN) return undefined;
  const chunks: Uint8Array[] = [];
  let at = 1;
  while (at < script.length) {
    const opcode = script[at] ?? 0;
    let length: number;
    let start: number;
    if (opcode >= 1 && opcode <= MAX_DIRECT_PUSH) {
      length = opcode;
      start = at + 1;
    } else if (opcode === OP_PUSHDATA1) {
      length = script[at + 1] ?? 0;
      start = at + 2;
    } else if (opcode === OP_PUSHDATA2) {
      length = (script[at + 1] ?? 0) | ((script[at + 2] ?? 0) << 8);
      start = at + 3;
    } else {
      return undefined;
    }
    if (start + length > script.length) return undefined;
    chunks.push(script.slice(start, start + length));
    at = start + length;
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const data = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    data.set(chunk, offset);
    offset += chunk.length;
  }
  return data;
}

/** The pushed data as UTF-8 text, or undefined when it is empty or not valid UTF-8. */
export function opReturnText(scriptHex: string): string | undefined {
  const data = opReturnData(scriptHex);
  if (data === undefined || data.length === 0) return undefined;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return undefined;
  }
}
