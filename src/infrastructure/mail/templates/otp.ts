import { type EmailJob, OTP_VALIDITY_MINUTES, type RenderedEmail } from '../email-job';
import { escapeHtml, layout } from './layout';

type OtpJob = Extract<EmailJob, { template: 'EMAIL_VERIFICATION' | 'PASSWORD_RESET' }>;

const COPY = {
  EMAIL_VERIFICATION: {
    subject: 'Voltix : votre code de vérification',
    title: 'Vérifiez votre adresse e-mail',
    intro: 'Merci de votre inscription. Saisissez ce code pour vérifier votre adresse e-mail :',
  },
  PASSWORD_RESET: {
    subject: 'Voltix : votre code de réinitialisation',
    title: 'Réinitialisez votre mot de passe',
    intro: 'Vous avez demandé à réinitialiser votre mot de passe. Saisissez ce code :',
  },
} as const;

export function renderOtp(job: OtpJob, webOrigin: string): RenderedEmail {
  const { subject, title, intro } = COPY[job.template];
  const { firstName, code } = job.data;
  const validity = `Ce code expire dans ${OTP_VALIDITY_MINUTES} minutes.`;
  const ignore = "Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet e-mail.";

  const html = layout(
    webOrigin,
    title,
    `<p>Bonjour ${escapeHtml(firstName)},</p>
<p>${intro}</p>
<p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:24px 0">${escapeHtml(code)}</p>
<p>${validity}</p>
<p style="color:#6b7280">${ignore}</p>`,
  );
  const text = `Bonjour ${firstName},\n\n${intro}\n\n${code}\n\n${validity}\n${ignore}\n`;
  return { to: job.to, subject, html, text };
}
