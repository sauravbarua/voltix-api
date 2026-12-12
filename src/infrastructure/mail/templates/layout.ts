import { links } from '../links';

const BRAND_COLOR = '#0b5fff';
const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatCents(cents: number): string {
  return euro.format(cents / 100);
}

export function button(label: string, href: string): string {
  return `<p style="margin:24px 0"><a href="${escapeHtml(href)}" style="background:${BRAND_COLOR};color:#ffffff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block">${escapeHtml(label)}</a></p>`;
}

/** The shared frame: Voltix header, content, footer. Content is trusted HTML built by the templates. */
export function layout(webOrigin: string, title: string, content: string): string {
  return `<!doctype html>
<html lang="fr">
<body style="margin:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:8px">
<tr><td style="padding:20px 32px;border-bottom:3px solid ${BRAND_COLOR}"><a href="${escapeHtml(links.home(webOrigin))}" style="font-size:24px;font-weight:700;color:${BRAND_COLOR};text-decoration:none">Voltix</a></td></tr>
<tr><td style="padding:32px;font-size:15px;line-height:1.5">
<h1 style="margin:0 0 16px;font-size:20px">${escapeHtml(title)}</h1>
${content}
</td></tr>
<tr><td style="padding:16px 32px;font-size:12px;color:#6b7280;border-top:1px solid #e5e7eb">Voltix, votre boutique d'électronique. Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.</td></tr>
</table></td></tr></table>
</body>
</html>`;
}
