export type CopyStatus = 'idle' | 'copied' | 'failed';
export type CopyText = (value: string) => void | Promise<void>;

export function buildCopyAccessibleName(label: string, context: string | undefined): string {
  return context === undefined || context === '' ? label : `${label} ${context}`;
}

export async function runCopyAction(copy: CopyText, value: string): Promise<'copied' | 'failed'> {
  try {
    await copy(value);
    return 'copied';
  } catch {
    return 'failed';
  }
}
