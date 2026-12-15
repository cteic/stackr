import type { BackupBanner as BannerVariant } from '@/lib/backup-status';
import { Badge, Button, Card, Row, Value } from '@stackr/wallet-ui';
import { Link } from 'expo-router';

interface BackupBannerProps {
  variant: BannerVariant;
  onDismiss: () => void;
}

/**
 * The deferred-backup nudge on the Balance screen. Neutral is dismissable for
 * the session; urgent (funds on unbacked-up local chains) is not — the keys
 * exist only on this device until the phrase is written down.
 */
export function BackupBanner({ variant, onDismiss }: BackupBannerProps) {
  if (variant === 'hidden') return null;
  const urgent = variant === 'urgent';

  return (
    <Card borderColor={urgent ? '$destructive' : '$border'} gap="$2">
      <Badge tone={urgent ? 'danger' : 'warning'}>
        {urgent ? 'Back up your wallet — funds at risk' : 'Back up your wallet'}
      </Badge>
      <Value tone="muted" fontSize="$2">
        {urgent
          ? 'Your Bitcoin, Stacks and Sui keys exist only on this phone. If it is lost before you back up, those funds are gone.'
          : 'Your Bitcoin, Stacks and Sui keys live only on this device until you save the recovery phrase.'}
      </Value>
      <Row gap="$2">
        <Link href="/(wallet)/backup" asChild>
          <Button variant="primary" size="sm" flexGrow={1}>
            Back up now
          </Button>
        </Link>
        {urgent ? null : (
          <Button variant="ghost" size="sm" onPress={onDismiss}>
            Later
          </Button>
        )}
      </Row>
    </Card>
  );
}
