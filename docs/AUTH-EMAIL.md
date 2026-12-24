# Sign-in email

Stackr signs people in with a link sent by email. Supabase Auth sends it. This
guide covers the template in this repo and the owner's steps to send it from a
`stackr.ie` address.

Nothing here is applied by a deploy. The template is pasted into the Supabase
dashboard by hand, and the mail provider and DNS are set up by the owner.

## What is in the repo

| File                                     | Dashboard template | Sent when                              |
| ---------------------------------------- | ------------------ | -------------------------------------- |
| `supabase/templates/magic-link.html`     | Magic link or OTP  | A confirmed address signs in           |
| `supabase/templates/confirm-signup.html` | Confirm sign up    | An address signs in for the first time |
| `supabase/templates/templates.json`      | Both               | Holds the subject line for each        |

Two templates are needed because one sign-in form sends two different emails.
Supabase's passwordless guide says a confirmed user "gets the **Magic link or
OTP** template" and a new user "gets the **Confirm sign up** template instead,
because the sign-in call also creates their account". Leave either one at its
default and some users still get the Supabase wording.

`scripts/email-templates.test.ts` guards both files. It runs with
`pnpm test:unit` and fails if a template:

- uses any variable other than `{{ .ConfirmationURL }}`
- has more than one link, or drops the link as plain text
- contains Supabase default wording
- loads anything from the network: an image, a font, a stylesheet, any URL
- uses a colour that the Afterlight theme in `apps/web/src/app/globals.css` does not define
- loses the expiry, "ignore this email" or recovery-phrase wording

### Choices made in the template

- **`{{ .ConfirmationURL }}`, not a token hash.** `/auth/callback` reads a
  `code` from the query string and exchanges it in the browser. That is what
  the confirmation URL produces. Supabase's guide suggests a
  `{{ .TokenHash }}` link for the PKCE flow (the sign-in flow that proves the
  same browser asked), but that needs an endpoint that calls `verifyOtp`.
  Changing it is an auth code change, not a template change.
- **No images, no web fonts, no `<style>` block.** Nothing can be tracked or
  blocked, and the wordmark is text. The fonts are system fonts.
- **Dark only.** Every cell sets its own background and text colour and the
  page declares `color-scheme: dark`. Some clients still repaint dark mail in
  light mode. The colour pairs keep their contrast when inverted. This is
  unverified in real clients: check it in step 6.
- **"Expires after one hour".** This is the Supabase default. If you change
  **Email OTP expiration**, change the sentence in both templates.

## Owner steps, in order

### 1. Pick a mail provider

This is your decision. The table quotes each provider's own pricing page, read
on 2026-12-24. Limits change: read the page again before you sign up.

| Provider                 | Free limit, as the provider states it                                                                                                                   | SMTP on the free plan             | Notes                                                                            | Source                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Resend                   | "$0/mo", 3,000 emails a month, "The Free plan is limited to 100 emails per day." 3 domains                                                              | Yes, "SMTP relay"                 | Listed in Supabase's SMTP guide                                                  | <https://resend.com/pricing>                                        |
| Mailjet                  | "$0/month", "6,000 emails/month", "200 emails per day"                                                                                                  | Yes, "APIs, SMTP Relay, Webhooks" |                                                                                  | <https://www.mailjet.com/pricing/>                                  |
| SMTP2GO                  | "free plan for up to 1,000 emails per month", "No credit card required"                                                                                 | Not stated on the page            | Daily and hourly limits are not stated on the page                               | <https://www.smtp2go.com/pricing/>                                  |
| Postmark                 | "$0.00/mo", "100 emails/month", "never expires"                                                                                                         | Not stated on the page            | Listed in Supabase's SMTP guide. The next plan is "$15.00/mo"                    | <https://postmarkapp.com/pricing>                                   |
| Amazon SES               | No free email count. New accounts get "up to $200 in AWS Free Tier credits", and "The free plan will be available for 6 months after account creation." | Yes                               | Listed in Supabase's SMTP guide. Then "$0.10 / 1,000 emails". Not free long term | <https://aws.amazon.com/ses/pricing/>                               |
| Cloudflare Email Service | Workers Free: "Free, to verified destination addresses only"                                                                                            | Not checked                       | Cannot reach users on the free plan. Workers Paid includes 3,000 a month         | <https://developers.cloudflare.com/email-service/platform/pricing/> |
| Brevo                    | Not read: the pricing page did not load                                                                                                                 | Not read                          | Listed in Supabase's SMTP guide                                                  | <https://www.brevo.com/pricing/>                                    |

Sign-in volume is low. Supabase caps auth email at 30 an hour once custom SMTP
is on, which is at most 720 a day. Any limit above that is not the constraint.
A daily cap of 100 is enough until Stackr has more than 100 sign-ins a day.
A monthly cap can bind first: Resend's 3,000 a month is about 96 a day over a
31-day month, and each resent link counts as an email.

Whichever you choose:

- **Turn link tracking and open tracking off.** Supabase's template guide says
  tracking "rewrites the links in Supabase email templates, and the rewritten
  links don't work". Tracking would also add the pixel this template leaves out.
- Create an SMTP credential that can only send, for this one domain.
- Keep the SMTP password in the provider and in Supabase. Never in this repo.

### 2. Decide the From address

Read on 2026-12-24, `stackr.ie` publishes records that say it sends no mail:

```text
stackr.ie         TXT  "v=spf1 -all"
_dmarc.stackr.ie  TXT  "v=DMARC1; p=reject; sp=reject; adkim=s; aspf=s"
stackr.ie         MX   0 .
```

Three consequences:

- **Mail from any `stackr.ie` address is rejected today.** `p=reject` tells
  receivers to refuse mail that fails the checks, and `sp=reject` extends that
  to every subdomain.
- **Alignment is strict.** `adkim=s` and `aspf=s` mean a DKIM signature or a
  bounce domain counts only if it matches the From domain exactly. DMARC passes
  when at least one of the two does. A signature for `send.stackr.ie` does not
  cover `no-reply@stackr.ie`.
- **`stackr.ie` receives no mail.** `MX 0 .` is a null MX. A reply to the
  sign-in email bounces. So does mail to any other `stackr.ie` mailbox, which
  is why the privacy page gives `contact@cteic.ie` for account deletion.

Two ways forward. This is your decision.

|                    | A: a subdomain, such as `no-reply@auth.stackr.ie`                                            | B: the bare domain, `no-reply@stackr.ie`                                      |
| ------------------ | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| DMARC              | Add `_dmarc.auth.stackr.ie` with its own policy. The record on `stackr.ie` stays at `reject` | Edit the existing record. Every address at `stackr.ie` shares the result      |
| SPF                | New record on the subdomain. The `-all` on `stackr.ie` stays                                 | Replace `v=spf1 -all` with the provider's value                               |
| Risk while testing | A mistake affects sign-in mail only                                                          | Relaxing the policy lets others spoof `stackr.ie` until it is tightened again |
| Fits the issue     | Check that a subdomain counts as "an address at stackr.ie" for you                           | Matches the wording exactly                                                   |

Supabase's SMTP guide recommends A: separate sending domains for auth mail,
"such as `auth.example.com`".

### 3. Add the DNS records

The provider shows the exact names and values after you add the domain. In
general there are three:

| Record                                             | What it does                                                                      | What to watch                                                                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| SPF, a TXT record starting `v=spf1`                | Lists the servers allowed to send for the domain                                  | One SPF record per name. Merge into an existing one, never add a second. Many providers put SPF on a bounce subdomain they name |
| DKIM, a TXT or CNAME under `<selector>._domainkey` | Publishes the key that signs each message                                         | Publish exactly what the provider gives. Under strict alignment the signing domain must equal the From domain                   |
| DMARC, a TXT record at `_dmarc.<domain>`           | Tells receivers what to do when SPF and DKIM both fail, and where to send reports | Start cautious, as below                                                                                                        |

Start the sending domain's DMARC policy at monitor-only, with a report address:

```text
v=DMARC1; p=none; rua=mailto:<a mailbox you read>
```

Why `p=none` first: it changes nothing about delivery, but receivers send daily
reports of what passed and failed. A wrong selector or a misaligned bounce
domain then shows up as a report line and not as lost sign-in emails. After a
week or two of clean reports, move to `p=quarantine`, then `p=reject`.

With option A this record goes on the subdomain and `stackr.ie` keeps `reject`
throughout. With option B it replaces a `reject` policy with a weaker one, so
keep that window short.

The report mailbox must exist. `stackr.ie` accepts no mail today, and a mailbox
on another domain needs that domain to publish a record accepting the reports.
Your provider's DMARC page explains it.

Wait for the provider to mark the domain verified before step 4.

### 4. Set custom SMTP in Supabase

Do this before the templates. Supabase's template guide says free projects
created on or after 3 June 2026 "can't change email templates while they use
the built-in email service". Custom SMTP lifts that.

1. Open `https://supabase.com/dashboard/project/_/auth/smtp` and pick the
   Stackr project.
2. Turn on custom SMTP.
3. Fill in the host, port, user and password from the provider.
4. Set the From address chosen in step 2 and the sender name `Stackr`.
5. Save.

The built-in service sends 2 messages an hour and only to members of the
Supabase organisation. Saving custom SMTP in the dashboard raises the limit to
30 an hour for any address. Supabase's "Change Auth rate limits" guide covers
raising it further.

### 5. Paste the templates

1. Open `https://supabase.com/dashboard/project/_/auth/templates`.
2. Open **Magic link or OTP**. Set the subject to the `magic_link` subject in
   `supabase/templates/templates.json`. Replace the whole body with the
   contents of `supabase/templates/magic-link.html`. Save.
3. Open **Confirm sign up**. Do the same with the `confirmation` subject and
   `supabase/templates/confirm-signup.html`. Save.
4. Open the Email provider settings under Sign In / Providers and check
   **Email OTP expiration** is 3600 seconds, to match "expires after one hour".

Templates cannot be applied to the hosted project from `supabase/config.toml`.
Supabase's local-development guide says those settings "are for local
development" and "For hosted projects, use the Email Templates page in the
dashboard." The Management API can set them too, but it needs an access token,
so it is left out here.

When a template changes in the repo, repeat this step. The dashboard copy is
what users get.

### 6. Test

1. Sign in on <https://stackr.ie/login> with an address that has never signed
   in. The **Confirm sign up** email should arrive. Open the link in the same
   browser and check you land on `/account`.
2. Sign out and sign in again with the same address. The **Magic link or OTP**
   email should arrive.
3. Repeat with a Gmail address and an Outlook address. In Gmail, open
   **Show original** and check DMARC reads `PASS`. That means SPF or DKIM
   passed and matched the From domain under the policy you published. One of
   the two is enough. Both reading `PASS` is better.
4. Check the published records:

   ```bash
   dig +short TXT _dmarc.<sending domain>
   dig +short TXT <sending domain>
   dig +short TXT <selector>._domainkey.<sending domain>
   ```

5. Read the email on a phone, and once in a client set to light mode.
6. Check the link in the email is the Supabase link, not a provider tracking
   link. A rewritten link means tracking is still on.
7. Watch the DMARC reports for a week before tightening the policy.

If the link opens to "Token has expired or is invalid" on a work mailbox, a
mail scanner used the link first. Supabase's template guide names "Safe Links
in Microsoft Defender for Office 365" and suggests sending a code instead of a
link. That is a product change, not a setting.

## Sources

Read on 2026-12-24.

- Email templates, variables, the free-plan rule, tracking and link scanners:
  <https://supabase.com/docs/guides/auth/auth-email-templates>
- Which template a sign-in sends, expiry and the PKCE template:
  <https://supabase.com/docs/guides/auth/auth-email-passwordless>
- Custom SMTP, limits and deliverability advice:
  <https://supabase.com/docs/guides/auth/auth-smtp>
- `config.toml` templates are for local development:
  <https://supabase.com/docs/guides/local-development/customizing-email-templates>
- Gmail's sender requirements:
  <https://support.google.com/a/answer/81126>
