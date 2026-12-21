import { permanentRedirect } from 'next/navigation';

// `/wallet` has no page of its own: `/wallet/add` and the address-keyed detail
// routes live under it. A parent path that 404s reads as a broken site to a
// visitor who trims the URL, so it redirects to the one static page below it.
export default function WalletIndexPage() {
  permanentRedirect('/wallet/add');
}
