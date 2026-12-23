import { createHmac } from 'node:crypto';
import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from './bdd';
import { rampOriginForKey, signRampUrl } from './swapped-sign';

const { given, when, then, and } = bdd;

const SECRET = 'sk_sandbox_test_secret';

feature('Swapped Ramp URL signing', () => {
  scenario('the signature is the Base64 HMAC-SHA256 of the query, leading ? included', async () => {
    const input = given('a sandbox key pair, an asset and an address', () => ({
      publicKey: 'pk_sandbox_abc',
      secretKey: SECRET,
      currencyCode: 'BTC_BITCOIN',
      walletAddress: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
    }));
    const signed = await when('the URL is signed', () => signRampUrl(input));
    const [unsigned = '', signature = ''] = signed.split('&signature=');
    const query = unsigned.slice(unsigned.indexOf('?'));

    then('the query carries the three parameters in order', () =>
      expect(query).toBe(
        '?apiKey=pk_sandbox_abc&currencyCode=BTC_BITCOIN&walletAddress=bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh'
      )
    );
    and('the signature matches an independent HMAC of that exact string', () => {
      const expected = createHmac('sha256', SECRET).update(query).digest('base64');
      expect(decodeURIComponent(signature)).toBe(expected);
    });
    and('the signature is the last parameter', () =>
      expect(new URL(signed).search.endsWith(`&signature=${signature}`)).toBe(true)
    );
    and('the secret key is not in the URL', () => expect(signed).not.toContain(SECRET));
  });

  scenario('an asterisk is signed as %2A, the way http_build_query encodes it', async () => {
    const signed = await when('an address containing * is signed', () =>
      signRampUrl({
        publicKey: 'pk_live_abc',
        secretKey: SECRET,
        currencyCode: 'ETH_ETHEREUM',
        walletAddress: 'a*b',
      })
    );
    const query = signed.slice(signed.indexOf('?'), signed.indexOf('&signature='));
    then('the query holds %2A and no bare asterisk', () => {
      expect(query).toContain('walletAddress=a%2Ab');
      expect(query).not.toContain('*');
    });
    and('the signature covers the %2A form', () => {
      const expected = createHmac('sha256', SECRET).update(query).digest('base64');
      expect(new URL(signed).searchParams.get('signature')).toBe(expected);
    });
  });

  scenario('the key decides which Swapped host serves the widget', () => {
    then('a sandbox key opens the sandbox host', () =>
      expect(rampOriginForKey('pk_sandbox_abc')).toBe('https://sandbox.swapped.com')
    );
    and('a live key opens the live host', () =>
      expect(rampOriginForKey('pk_live_abc')).toBe('https://widget.swapped.com')
    );
  });
});
