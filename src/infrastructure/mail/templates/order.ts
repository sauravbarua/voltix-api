import type {
  EmailJob,
  OrderConfirmationData,
  OrderShippedData,
  RefundNoticeData,
  RenderedEmail,
} from '../email-job';
import { links } from '../links';
import { button, escapeHtml, formatCents, layout } from './layout';

type JobOf<T extends EmailJob['template']> = Extract<EmailJob, { template: T }>;

function addressLines(address: OrderConfirmationData['shippingAddress']): string[] {
  return [
    `${address.firstName} ${address.lastName}`,
    address.line1,
    ...(address.line2 ? [address.line2] : []),
    `${address.postalCode} ${address.city}`,
    'France',
  ];
}

export function renderOrderConfirmation(
  job: JobOf<'ORDER_CONFIRMATION'>,
  webOrigin: string,
): RenderedEmail {
  const { firstName, orderId, orderNumber, lines, shippingAddress } = job.data;
  const link = links.order(webOrigin, orderId);
  const address = addressLines(shippingAddress);
  const totals: [string, number][] = [
    ['Sous-total', job.data.subtotalCents],
    ['Livraison', job.data.shippingCents],
    ['Total TTC', job.data.totalCents],
  ];

  const rows = lines
    .map(
      (line) =>
        `<tr><td style="padding:6px 0">${escapeHtml(line.name)} × ${line.quantity}</td><td align="right" style="padding:6px 0">${formatCents(line.unitPriceCents * line.quantity)}</td></tr>`,
    )
    .join('');
  const totalRows = totals
    .map(
      ([label, cents]) =>
        `<tr><td style="padding:4px 0;${label === 'Total TTC' ? 'font-weight:700' : ''}">${label}</td><td align="right" style="padding:4px 0;${label === 'Total TTC' ? 'font-weight:700' : ''}">${formatCents(cents)}</td></tr>`,
    )
    .join('');

  const html = layout(
    webOrigin,
    `Merci pour votre commande n° ${orderNumber}`,
    `<p>Bonjour ${escapeHtml(firstName)}, votre paiement est confirmé. Voici le récapitulatif de votre commande.${job.data.invoice ? ' Votre facture est jointe à ce message.' : ''}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;margin-top:16px">${rows}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;margin-top:8px">${totalRows}</table>
<p style="color:#6b7280;margin:4px 0 0">Dont TVA : ${formatCents(job.data.vatIncludedCents)}</p>
<h2 style="font-size:16px;margin:24px 0 8px">Adresse de livraison</h2>
<p style="margin:0">${address.map(escapeHtml).join('<br>')}</p>
${button('Voir ma commande', link)}`,
  );
  const text = [
    `Bonjour ${firstName},`,
    '',
    `Votre paiement est confirmé pour la commande n° ${orderNumber}.${job.data.invoice ? ' Votre facture est jointe à ce message.' : ''}`,
    '',
    ...lines.map(
      (line) =>
        `- ${line.name} × ${line.quantity} : ${formatCents(line.unitPriceCents * line.quantity)}`,
    ),
    '',
    ...totals.map(([label, cents]) => `${label} : ${formatCents(cents)}`),
    `Dont TVA : ${formatCents(job.data.vatIncludedCents)}`,
    '',
    'Adresse de livraison :',
    ...address,
    '',
    `Voir ma commande : ${link}`,
    '',
  ].join('\n');

  const { invoice } = job.data;
  return {
    to: job.to,
    subject: `Voltix : confirmation de votre commande n° ${orderNumber}`,
    html,
    text,
    ...(invoice
      ? {
          attachments: [
            {
              filename: invoice.filename,
              content: Buffer.from(invoice.pdfBase64, 'base64'),
              contentType: 'application/pdf',
            },
          ],
        }
      : {}),
  };
}

export function renderOrderShipped(job: JobOf<'ORDER_SHIPPED'>, webOrigin: string): RenderedEmail {
  const { firstName, orderId, orderNumber, carrier, trackingNumber }: OrderShippedData = job.data;
  const link = links.order(webOrigin, orderId);
  const details: [label: string, value: string][] = [];
  if (carrier) details.push(['Transporteur', carrier]);
  if (trackingNumber) details.push(['Numéro de suivi', trackingNumber]);
  const detailsHtml =
    details.length > 0
      ? `<p>${details.map(([label, value]) => `${label} : <strong>${escapeHtml(value)}</strong>`).join('<br>')}</p>`
      : '';

  const html = layout(
    webOrigin,
    `Votre commande n° ${orderNumber} est expédiée`,
    `<p>Bonjour ${escapeHtml(firstName)}, votre colis est en route.</p>
${detailsHtml}
${button('Suivre ma commande', link)}`,
  );
  const detailsText = details.map(([label, value]) => `${label} : ${value}\n`).join('');
  const text = `Bonjour ${firstName},\n\nVotre commande n° ${orderNumber} est expédiée.\n${detailsText}\nSuivre ma commande : ${link}\n`;

  return {
    to: job.to,
    subject: `Voltix : votre commande n° ${orderNumber} est expédiée`,
    html,
    text,
  };
}

export function renderRefundNotice(job: JobOf<'REFUND_NOTICE'>, webOrigin: string): RenderedEmail {
  const { firstName, orderId, orderNumber, amountCents }: RefundNoticeData = job.data;
  const link = links.order(webOrigin, orderId);
  const amount = formatCents(amountCents);

  const html = layout(
    webOrigin,
    `Remboursement de la commande n° ${orderNumber}`,
    `<p>Bonjour ${escapeHtml(firstName)},</p>
<p>Votre paiement a été reçu après l'expiration de la commande n° ${escapeHtml(orderNumber)}, qui n'a donc pas pu être honorée. Nous vous remboursons <strong>${amount}</strong>.</p>
<p>Le remboursement apparaît sur votre moyen de paiement sous quelques jours ouvrés.</p>
${button('Voir ma commande', link)}`,
  );
  const text = `Bonjour ${firstName},\n\nVotre paiement a été reçu après l'expiration de la commande n° ${orderNumber}, qui n'a donc pas pu être honorée. Nous vous remboursons ${amount}.\nLe remboursement apparaît sur votre moyen de paiement sous quelques jours ouvrés.\n\nVoir ma commande : ${link}\n`;

  return {
    to: job.to,
    subject: `Voltix : remboursement de la commande n° ${orderNumber}`,
    html,
    text,
  };
}
