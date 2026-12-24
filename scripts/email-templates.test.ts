import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Guards the sign-in emails in supabase/templates. They are pasted into the
// hosted project's Email Templates page by hand (docs/AUTH-EMAIL.md), so this
// is the only check they get before a user reads them.

const root = fileURLToPath(new URL('..', import.meta.url));
const templatesDir = join(root, 'supabase/templates');

interface TemplateEntry {
  dashboard_name: string;
  subject: string;
  content_path: string;
}

function isTemplateEntry(value: unknown): value is TemplateEntry {
  return (
    typeof value === 'object' &&
    value !== null &&
    'dashboard_name' in value &&
    typeof value.dashboard_name === 'string' &&
    'subject' in value &&
    typeof value.subject === 'string' &&
    'content_path' in value &&
    typeof value.content_path === 'string'
  );
}

function loadManifest(): [string, TemplateEntry][] {
  const parsed: unknown = JSON.parse(readFileSync(join(templatesDir, 'templates.json'), 'utf8'));
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('templates.json is not an object');
  }
  return Object.entries(parsed).map(([key, entry]) => {
    if (!isTemplateEntry(entry)) {
      throw new Error(`templates.json entry ${key} is missing a field`);
    }
    return [key, entry];
  });
}

/** Colours the first-visit theme defines, so the email cannot drift from it. */
function afterlightColours(): Set<string> {
  const css = readFileSync(join(root, 'apps/web/src/app/globals.css'), 'utf8');
  const block = /^\.theme-afterlight \{([^}]*)\}/m.exec(css);
  if (!block?.[1]) {
    throw new Error('globals.css has no .theme-afterlight block');
  }
  return new Set(
    Array.from(block[1].matchAll(/#[0-9a-f]{6}\b/gi), (match) => match[0].toLowerCase())
  );
}

/** The words a reader sees: tags dropped, white space collapsed. */
function visibleText(html: string): string {
  const body = html.slice(html.indexOf('<body'));
  return body
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LINK = '{{ .ConfirmationURL }}';

// Wording of the Supabase default emails, plus the vendor's name.
const DEFAULT_PHRASES = [
  'supabase',
  'magic link',
  'follow this link',
  'log in',
  'confirm your signup',
  'confirm your mail',
  'confirm your user',
];

const manifest = loadManifest();

describe('sign-in email templates', () => {
  it('covers both emails a sign-in can send', () => {
    // A first sign-in sends "Confirm sign up"; later ones send "Magic link or OTP".
    expect(manifest.map(([key]) => key).sort()).toEqual(['confirmation', 'magic_link']);
  });

  describe.each(manifest)('%s', (_key, entry) => {
    const html = readFileSync(join(templatesDir, entry.content_path), 'utf8');
    const text = visibleText(html);

    it('names Stackr in the subject and repeats the subject as the title', () => {
      expect(entry.subject).toContain('Stackr');
      expect(html).toContain(`<title>${entry.subject}</title>`);
    });

    it('uses only the sign-in link variable', () => {
      const variables = Array.from(html.matchAll(/\{\{[^}]*\}\}/g), (match) => match[0]);
      expect(variables.length).toBeGreaterThan(0);
      expect(new Set(variables)).toEqual(new Set([LINK]));
    });

    it('has one button, and it opens the sign-in link', () => {
      const anchors = Array.from(html.matchAll(/<a\b[^>]*>/gi), (match) => match[0]);
      expect(anchors).toHaveLength(1);
      expect(anchors[0]).toContain(`href="${LINK}"`);
    });

    it('shows the link as plain text as well', () => {
      expect(text).toContain(LINK);
      const outsideAnchors = html.replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, '');
      expect(visibleText(outsideAnchors)).toContain(LINK);
    });

    it('hides nothing from the reader', () => {
      expect(html).not.toContain('<!--');
      expect(html).not.toMatch(/display\s*:\s*none|visibility\s*:\s*hidden/i);
      expect(html).not.toMatch(/<[^>]*\shidden[\s=>]/i);
    });

    it('carries no Supabase default wording', () => {
      const markup = `${entry.subject} ${html}`.toLowerCase();
      const words = text.toLowerCase();
      for (const phrase of DEFAULT_PHRASES) {
        expect(markup, phrase).not.toContain(phrase);
        expect(words, phrase).not.toContain(phrase);
      }
    });

    it('loads nothing from the network', () => {
      // No literal URL at all: the only address is the template variable.
      expect(html).not.toMatch(/https?:|\/\/[a-z0-9]/i);
      expect(html).not.toMatch(/<(img|picture|svg|link|style|script|iframe|object|embed|video)\b/i);
      expect(html).not.toMatch(/\bsrc\s*=|\bbackground\s*=|url\(|@import|@font-face/i);
    });

    it('styles with inline attributes only', () => {
      expect(html).not.toMatch(/\bclass\s*=/);
    });

    it('takes every colour from the Afterlight theme', () => {
      const allowed = afterlightColours();
      const used = Array.from(html.matchAll(/#[0-9a-f]{3,8}\b/gi), (match) =>
        match[0].toLowerCase()
      );
      expect(used.length).toBeGreaterThan(0);
      for (const colour of used) {
        expect(allowed, colour).toContain(colour);
      }
      // A named colour or an rgb() value has no hex token, so check each colour value as well.
      const declared = Array.from(
        html.matchAll(
          /(?:\b(?:background(?:-color)?|color)\s*:|\b(?:bgcolor|color)\s*=\s*")\s*([^;"]+)/gi
        ),
        (match) => (match[1] ?? '').trim().toLowerCase()
      );
      expect(declared.length).toBeGreaterThan(0);
      for (const colour of declared) {
        expect(allowed, colour).toContain(colour);
      }
    });

    it('says what the link does, that it expires, and to ignore it if unasked', () => {
      expect(text).toMatch(/This link signs you in/);
      expect(text).toMatch(/expires after one hour/);
      expect(text).toMatch(/Did not ask for this\? Ignore this email/);
    });

    it('mentions the recovery phrase only to say Stackr never asks for it', () => {
      const mentions = text.match(/recovery phrase/gi) ?? [];
      expect(mentions).toHaveLength(1);
      expect(text).toMatch(/Stackr will never ask for your recovery phrase\b/);
    });

    it('fits a phone: fluid width, capped, with a viewport', () => {
      expect(html).toContain('name="viewport"');
      expect(html).toMatch(/style="[^"]*\bmax-width: 480px/);
      expect(html).not.toMatch(/\bwidth="\d+"/);
      expect(html).not.toMatch(/(?<![-\w])width\s*:\s*\d+(?:px)?\s*[;"]/i);
    });
  });
});
