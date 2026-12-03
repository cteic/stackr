import type { Metadata } from 'next';

/** Inherits the /labs noindex and no-canonical settings; only the title changes. */
export const metadata: Metadata = {
  title: 'Explain | Stackr Labs',
  description:
    'Decode a Lightning invoice or a raw Bitcoin transaction in your browser. Unlisted Stackr experiment.',
};

export default function ExplainLayout({ children }: { children: React.ReactNode }) {
  return children;
}
