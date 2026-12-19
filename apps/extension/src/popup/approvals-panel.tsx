import { CHAIN_LABELS } from '../grants.js';
import type { PopupStateSnapshot } from '../messages.js';
import { splitApprovalWarnings } from './approval-view.js';
import { styles } from './styles.js';

type PendingApproval = PopupStateSnapshot['pendingApprovals'][number];

interface ApprovalCardProps {
  request: PendingApproval;
  onResolve: (id: string, approved: boolean) => void;
}

function ApprovalCard({ request, onResolve }: ApprovalCardProps) {
  const { warnings, body } = splitApprovalWarnings(request.payloadDisplay);
  return (
    <div style={{ ...styles.card, borderColor: '#f5a623' }}>
      <div style={{ fontSize: 11, color: '#00d68f' }}>Verified origin: {request.origin}</div>
      <div style={{ fontWeight: 600 }}>
        {request.chain.toUpperCase()} · {request.summary}
      </div>
      <pre
        style={{
          background: '#000',
          border: '1px solid rgba(255,255,255,0.1)',
          padding: 8,
          fontSize: 11,
          margin: 0,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-all',
        }}
      >
        {body}
      </pre>
      {warnings.length > 0 ? (
        <div
          role="alert"
          style={{ ...styles.warningBox, display: 'flex', flexDirection: 'column', gap: 4 }}
        >
          <div>Check before approving</div>
          {warnings.map((warning, index) => (
            <div key={`${index}-${warning}`} style={{ fontWeight: 400 }}>
              {warning}
            </div>
          ))}
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          style={{ ...styles.dangerBtn, flex: 1 }}
          onClick={() => onResolve(request.id, false)}
        >
          Reject
        </button>
        <button
          style={{ ...styles.primaryBtn, flex: 1 }}
          onClick={() => onResolve(request.id, true)}
        >
          Approve
        </button>
      </div>
    </div>
  );
}

export interface ApprovalsPanelProps {
  snapshot: PopupStateSnapshot;
  onResolve: (id: string, approved: boolean) => void;
  onRevoke: (origin: string) => void;
}

export function ApprovalsPanel({ snapshot, onResolve, onRevoke }: ApprovalsPanelProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {snapshot.pendingApprovals.length === 0 ? (
        <div style={styles.card}>
          <div style={styles.muted}>No pending dapp connection or signing requests.</div>
        </div>
      ) : (
        snapshot.pendingApprovals.map((request) => (
          <ApprovalCard key={request.id} request={request} onResolve={onResolve} />
        ))
      )}

      {snapshot.approvedOrigins.length > 0 ? (
        <div style={styles.card}>
          <div style={{ fontWeight: 600, fontSize: 12 }}>Connected sites</div>
          {snapshot.approvedOrigins.map(({ origin, chains }) => (
            <div
              key={origin}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ fontSize: 11 }}>{origin}</span>
                <span style={styles.muted}>
                  {chains.map((chain) => CHAIN_LABELS[chain]).join(', ')}
                </span>
              </div>
              <button style={styles.secondaryBtn} onClick={() => onRevoke(origin)}>
                Revoke
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
