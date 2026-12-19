import type { SignerChain } from '@stackr/signer';
import type { CSSProperties } from 'react';

export const CHAIN_COLORS: Record<SignerChain, string> = {
  btc: '#f7931a',
  stx: '#7f80ff',
  eth: '#849eff',
  sol: '#b97cff',
  sui: '#4da2ff',
};

const shell: CSSProperties = {
  padding: 16,
  display: 'flex',
  flexDirection: 'column',
  gap: 12,
  minHeight: 560,
};

const card: CSSProperties = {
  background: '#060606',
  border: '1px solid rgba(255,255,255,0.12)',
  padding: 12,
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
};

const input: CSSProperties = {
  width: '100%',
  background: '#0a0a0a',
  color: '#e8e8e8',
  border: '1px solid rgba(255,255,255,0.2)',
  padding: '8px 10px',
  fontSize: 12,
};

const primaryBtn: CSSProperties = {
  background: '#00d68f',
  color: '#000000',
  border: '1px solid #00d68f',
  padding: '9px 12px',
  fontSize: 12,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.6,
};

const secondaryBtn: CSSProperties = {
  background: '#121212',
  color: '#e8e8e8',
  border: '1px solid rgba(255,255,255,0.16)',
  padding: '7px 10px',
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
};

const dangerBtn: CSSProperties = {
  background: '#000000',
  color: '#ff5247',
  border: '1px solid #ff5247',
  padding: '7px 10px',
  fontSize: 11,
  textTransform: 'uppercase',
  letterSpacing: 0.5,
};

const muted: CSSProperties = { color: 'rgba(255,255,255,0.52)', fontSize: 11 };

const errorBox: CSSProperties = {
  border: '1px solid #ff5247',
  color: '#ff5247',
  padding: 8,
  fontSize: 11,
};

const warningBox: CSSProperties = {
  border: '1px solid #f5a623',
  background: 'rgba(245,166,35,0.12)',
  color: '#f5a623',
  padding: 8,
  fontSize: 11,
  fontWeight: 700,
};

export const styles = {
  shell,
  card,
  input,
  primaryBtn,
  secondaryBtn,
  dangerBtn,
  muted,
  errorBox,
  warningBox,
};

export function truncateMiddle(value: string): string {
  return value.length <= 16 ? value : `${value.slice(0, 8)}…${value.slice(-6)}`;
}
