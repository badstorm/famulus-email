// The `mail:` section as JSON Schema, for the CLI and the app; and the check of a mailbox with it.
import { ImapFlow } from 'imapflow';
import * as nodemailer from 'nodemailer';
import { parseMailConfig } from './config';

export const MAIL_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    host: { type: 'string', title: 'IMAP server', examples: ['imap.example.com'], description: 'Empty: the module is off' },
    port: { type: 'integer', title: 'IMAP port', minimum: 1, maximum: 65535, default: 993 },
    username: { type: 'string', title: 'Username', description: 'Also the address replies come from' },
    password: { type: 'string', title: 'Password', writeOnly: true, description: 'Or MAIL_PASSWORD' },
    folder: { type: 'string', title: 'Folder', default: 'INBOX' },
    ssl_verify: { type: 'boolean', title: 'Verify the certificate', default: true },
    ignore_senders: {
      type: 'array', title: 'Senders to ignore', items: { type: 'string', minLength: 1 },
      description: 'Addresses, "@domain" or "user@" prefixes',
    },
    smtp_host: { type: 'string', title: 'SMTP server', description: 'Empty: no replies' },
    smtp_port: { type: 'integer', title: 'SMTP port', minimum: 1, maximum: 65535, default: 587 },
    smtp_secure: { type: 'boolean', title: 'SMTP over TLS', description: 'Default: only on port 465' },
    approve_replies: {
      type: 'boolean', title: 'Approve every reply', default: false,
      description: 'A reply goes out only once the owner approves it (chat, famulus requests answer, the app)',
    },
  },
};

/** Logs in with a `mail:` section (environment overrides applied): the folder's message counts, and whether SMTP answers. */
export async function checkMailbox(section: any): Promise<{ imap: { messages: number; unseen: number }; smtp: string }> {
  const mail = parseMailConfig({ mail: section });
  if (!mail?.host) throw new Error('mail.host is empty: the module is off');
  const client: any = new ImapFlow({
    host: mail.host,
    port: mail.port,
    secure: mail.port === 993,
    auth: { user: mail.username, pass: mail.password },
    tls: { rejectUnauthorized: mail.sslVerify !== false },
    logger: false,
    emitLogs: false,
  });
  let imap: { messages: number; unseen: number };
  try {
    await client.connect();
    const status = await client.status(mail.folder, { messages: true, unseen: true });
    imap = { messages: status.messages ?? 0, unseen: status.unseen ?? 0 };
  } catch (exc: any) {
    throw new Error(`IMAP ${mail.host}:${mail.port}: ${exc?.responseText || exc?.message || exc}`);
  } finally {
    await client.logout().catch(() => {});
  }
  if (!mail.smtpHost) return { imap, smtp: 'off (no smtp_host)' };
  const transport = nodemailer.createTransport({
    host: mail.smtpHost,
    port: mail.smtpPort || 587,
    secure: mail.smtpSecure ?? mail.smtpPort === 465,
    auth: { user: mail.username, pass: mail.password },
  });
  try {
    await transport.verify();
  } catch (exc: any) {
    throw new Error(`SMTP ${mail.smtpHost}:${mail.smtpPort || 587}: ${exc?.message || exc}`);
  } finally {
    transport.close();
  }
  return { imap, smtp: 'ok' };
}
