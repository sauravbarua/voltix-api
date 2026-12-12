import { UnrecoverableError } from 'bullmq';
import type { EmailJob, RenderedEmail } from './email-job';
import { renderOrderConfirmation, renderOrderShipped, renderRefundNotice } from './templates/order';
import { renderOtp } from './templates/otp';

export function renderEmail(job: EmailJob, webOrigin: string): RenderedEmail {
  switch (job.template) {
    case 'EMAIL_VERIFICATION':
    case 'PASSWORD_RESET':
      return renderOtp(job, webOrigin);
    case 'ORDER_CONFIRMATION':
      return renderOrderConfirmation(job, webOrigin);
    case 'ORDER_SHIPPED':
      return renderOrderShipped(job, webOrigin);
    case 'REFUND_NOTICE':
      return renderRefundNotice(job, webOrigin);
    default: {
      // A job of a template this build does not know can never succeed: do not retry it.
      const { template } = job as { template: string };
      throw new UnrecoverableError(`Unknown email template: ${template}`);
    }
  }
}
