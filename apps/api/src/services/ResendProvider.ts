import {randomUUID} from 'node:crypto';
import {SES_ACCOUNT_SUPPRESSION} from '@plunk/types';
import {Resend, type WebhookEventPayload, type GetDomainResponseSuccess} from 'resend';
import {htmlToPlainText, type RawMessageParams} from '../utils/mime.js';

function address({name, email}: RawMessageParams['from']) {
  if (/[\r\n<>]/.test(email) || /[\r\n]/.test(name ?? '')) throw new Error('Invalid mailbox');
  return name ? JSON.stringify(name) + ' <' + email + '>' : email;
}

/** One trusted instance per sending domain. DNS is owned by Resend, never modified by Plunk. */
export class ResendProvider {
  private readonly client: Resend;
  private cached?: {expires: number; domain: GetDomainResponseSuccess};

  constructor(
    key: string,
    private readonly domainId: string,
    private readonly webhookSecret: string,
    private readonly scopedDomain?: string,
  ) {
    this.client = new Resend(key);
  }

  private async domain() {
    if (this.cached && this.cached.expires > Date.now()) return this.cached.domain;
    const {data, error} = await this.client.domains.get(this.domainId);
    if (error) throw new Error('Resend domain lookup failed: ' + error.name);
    this.cached = {domain: data, expires: Date.now() + 60000};
    return data;
  }

  async status(name: string) {
    // A sending-only key cannot read /domains. Resend enforces verification and the
    // domain restriction on every send. The operator verifies DNS before provisioning.
    if (this.scopedDomain) return name.toLowerCase() === this.scopedDomain.toLowerCase() ? 'Success' : 'Pending';
    const domain = await this.domain();
    return domain.name.toLowerCase() === name.toLowerCase() &&
      domain.status === 'verified' &&
      domain.capabilities?.sending === 'enabled'
      ? 'Success'
      : 'Pending';
  }

  async send(message: RawMessageParams, emailId?: string) {
    const sender = message.from.email.split('@');
    if (sender.length !== 2 || (await this.status(sender[1]!)) !== 'Success') {
      throw new Error('Sender must use the verified Resend domain');
    }
    const domain = this.scopedDomain ? null : await this.domain();
    const {data, error} = await this.client.emails.send(
      {
        from: address(message.from),
        to: [address(message.to)],
        subject: message.subject,
        html: message.html,
        text: htmlToPlainText(message.html),
        replyTo: message.reply,
        headers: message.headers ?? undefined,
        attachments: message.attachments?.map(a => ({
          filename: a.filename,
          content: a.content,
          contentType: a.contentType,
          contentId: a.disposition === 'inline' ? a.contentId || a.filename : undefined,
        })),
        tags: [{name: 'aragon_source', value: emailId ? 'plunk' : 'preview'}],
      },
      {idempotencyKey: 'plunk/' + (emailId ?? randomUUID())},
    );
    if (error || !data?.id) throw new Error('Resend send failed: ' + (error?.name ?? 'missing id'));
    return {messageId: data.id, tracked: domain ? Boolean(domain.open_tracking || domain.click_tracking) : process.env.RESEND_TRACKING === 'true'};
  }

  verify(payload: Buffer, headers: {timestamp: string; id: string; signature: string}) {
    return this.client.webhooks.verify({payload: payload.toString('utf8'), headers, webhookSecret: this.webhookSecret});
  }
}

// Reuse Plunk's existing suppression, timeline and reputation rules. Resend's
// email_id is the id from emails.send, not the RFC Message-ID.
export function normalizeResendEvent(event: WebhookEventPayload) {
  if (
    !('email_id' in event.data) ||
    !event.data.email_id ||
    !('tags' in event.data) ||
    event.data.tags?.aragon_source !== 'plunk'
  )
    return null;
  const mail = {messageId: event.data.email_id};
  switch (event.type) {
    case 'email.delivered':
      return {mail, eventType: 'Delivery'};
    case 'email.opened':
      return {mail, eventType: 'Open'};
    case 'email.clicked':
      return {mail, eventType: 'Click', click: {link: event.data.click.link}};
    case 'email.complained':
      return {mail, eventType: 'Complaint'};
    case 'email.suppressed':
      return {mail, eventType: 'Bounce', bounce: {bounceSubType: SES_ACCOUNT_SUPPRESSION}};
    case 'email.failed':
      return {mail, eventType: 'Failed'};
    case 'email.bounced': {
      const {type, subType, message} = event.data.bounce;
      const bounceType =
        type.toLowerCase() === 'permanent' ? 'Permanent' : type.toLowerCase() === 'transient' ? 'Transient' : 'Unknown';
      return {
        mail,
        eventType: 'Bounce',
        bounce: {bounceType, bounceSubType: subType, bouncedRecipients: [{diagnosticCode: message}]},
      };
    }
    default:
      return null;
  }
}
