import nodemailer from 'nodemailer';
import { env } from '../config/env';
import { logger } from '../config/logger';

const transport = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;

/** Email channel. Without SMTP configured (development), messages are written to the log instead. */
export async function sendEmail(to: string, subject: string, html: string) {
  if (!transport) {
    logger.info({ to, subject, html }, '[mail:dev] email not sent (SMTP_URL unset)');
    return;
  }
  await transport.sendMail({ from: 'RMS <no-reply@rms.local>', to, subject, html });
}

/** SMS channel hook. Plug a provider (Twilio, MSG91, ...) here; logs in development. */
export async function sendSms(to: string, text: string) {
  logger.info({ to, text }, '[sms:dev] SMS not sent (no provider configured)');
}
