import { pageMetadata } from '@/lib/page-metadata';
import type { Metadata } from 'next';

/**
 * `/agent` is a client-rendered page, so its metadata lives in this layout.
 * The machine endpoint it describes stays at `/mcp`.
 */
export const metadata: Metadata = pageMetadata({
  title: 'Agent: A Read-Only View for Your AI Agent | Stackr',
  description:
    'What an AI agent can read through Stackr: the balance of one public address at a time. It cannot sign, pay, trade or read a whole account. Sample answers included.',
  path: '/agent',
});

export default function AgentLayout({ children }: { children: React.ReactNode }) {
  return children;
}
