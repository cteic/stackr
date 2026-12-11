import type { InputRowView, OutputRowView } from '@stackr/features/explain';
import { Badge, CopyButton } from '@stackr/ui';

import { AddressDiff, SafeTextView } from './safe-text';

export function truncateMiddle(value: string, head = 8, tail = 6): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}

const CELL = 'px-3 py-2 align-top';
const HEAD_CELL = `${CELL} text-left text-xs font-medium uppercase tracking-widest text-muted-foreground`;

function Destination({ row }: { row: OutputRowView }) {
  if (row.lookAlike !== undefined) {
    return (
      <div className="flex flex-col gap-1">
        <AddressDiff address={row.destination} differing={row.lookAlike.differing} />
        <span className="text-xs text-muted-foreground">
          Yours:{' '}
          <AddressDiff address={row.lookAlike.ownedAddress} differing={row.lookAlike.differing} />
        </span>
      </div>
    );
  }
  return (
    <span className="font-mono" title={row.destination}>
      {truncateMiddle(row.destination)}
    </span>
  );
}

export interface OutputsTableProps {
  outputs: readonly OutputRowView[];
}

export function OutputsTable({ outputs }: OutputsTableProps) {
  return (
    <div
      className="overflow-x-auto border border-border"
      tabIndex={0}
      aria-label="Outputs, scrolls sideways"
    >
      <table className="w-full min-w-[34rem] text-sm">
        <caption className="sr-only">Transaction outputs</caption>
        <thead className="border-b border-border bg-muted">
          <tr>
            <th scope="col" className={HEAD_CELL}>
              #
            </th>
            <th scope="col" className={`${HEAD_CELL} text-right`}>
              Amount
            </th>
            <th scope="col" className={HEAD_CELL}>
              Pays to
            </th>
            <th scope="col" className={HEAD_CELL}>
              Type
            </th>
          </tr>
        </thead>
        <tbody>
          {outputs.map((row) => (
            <tr key={row.index} className="border-b border-border last:border-b-0">
              <td className={`${CELL} font-mono text-muted-foreground`}>{row.index}</td>
              <td className={`${CELL} text-right font-mono`}>
                <div>{row.amount.sats}</div>
                <div className="text-xs text-muted-foreground">{row.amount.btc}</div>
              </td>
              <td className={CELL}>
                <div className="flex flex-wrap items-center gap-2">
                  <Destination row={row} />
                  <CopyButton text={row.destination} label="Copy" aria-label={row.copyName} />
                  {row.owner !== undefined && <Badge variant="success">Yours: {row.owner}</Badge>}
                  {row.lookAlike !== undefined && (
                    <Badge variant="error">Look-alike of {row.lookAlike.label}</Badge>
                  )}
                </div>
                {row.message !== undefined && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Message: <SafeTextView safe={row.message} className="text-foreground" />
                  </p>
                )}
              </td>
              <td className={`${CELL} text-muted-foreground`}>{row.scriptType}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export interface InputsTableProps {
  inputs: readonly InputRowView[];
}

export function InputsTable({ inputs }: InputsTableProps) {
  return (
    <div
      className="overflow-x-auto border border-border"
      tabIndex={0}
      aria-label="Inputs, scrolls sideways"
    >
      <table className="w-full min-w-[34rem] text-sm">
        <caption className="sr-only">Transaction inputs</caption>
        <thead className="border-b border-border bg-muted">
          <tr>
            <th scope="col" className={HEAD_CELL}>
              #
            </th>
            <th scope="col" className={HEAD_CELL}>
              Spends
            </th>
            <th scope="col" className={HEAD_CELL}>
              Sequence
            </th>
            <th scope="col" className={HEAD_CELL}>
              Notes
            </th>
          </tr>
        </thead>
        <tbody>
          {inputs.map((row) => (
            <tr key={row.index} className="border-b border-border last:border-b-0">
              <td className={`${CELL} font-mono text-muted-foreground`}>{row.index}</td>
              <td className={CELL}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono" title={row.outpoint}>
                    {truncateMiddle(row.outpoint, 10, 8)}
                  </span>
                  <CopyButton
                    text={row.outpoint}
                    label="Copy"
                    aria-label={`Copy outpoint of input ${row.index}`}
                  />
                </div>
              </td>
              <td className={`${CELL} font-mono`}>{row.sequence}</td>
              <td className={`${CELL} text-muted-foreground`}>{row.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
