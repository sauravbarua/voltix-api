import type { Job } from 'bullmq';
import { testConfig } from '../../../test/helpers/test-config';
import type { EmailJob } from './email-job';
import { EmailProcessor } from './email.processor';
import { type MailTransport, MailService } from './mail.service';

const job = (data: EmailJob) => ({ data }) as Job<EmailJob>;
const otp: EmailJob = {
  template: 'EMAIL_VERIFICATION',
  to: 'camille@example.test',
  data: { firstName: 'Camille', code: '482913' },
};

function setup(sendMail: MailTransport['sendMail']) {
  const config = testConfig();
  const transport: MailTransport = { sendMail, close: vi.fn() };
  return { processor: new EmailProcessor(new MailService(transport, config), config), transport };
}

describe('EmailProcessor', () => {
  it('renders the job and sends it from MAIL_FROM', async () => {
    const sendMail = vi.fn().mockResolvedValue({});
    const { processor } = setup(sendMail);

    await processor.process(job(otp));

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Voltix <no-reply@voltix.test>',
        to: 'camille@example.test',
        subject: 'Voltix : votre code de vérification',
        html: expect.stringContaining('482913') as string,
        text: expect.stringContaining('482913') as string,
      }),
    );
  });

  it('lets a transport failure through, so that BullMQ retries the job', async () => {
    const { processor } = setup(vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED')));

    await expect(processor.process(job(otp))).rejects.toThrow('ECONNREFUSED');
  });
});
