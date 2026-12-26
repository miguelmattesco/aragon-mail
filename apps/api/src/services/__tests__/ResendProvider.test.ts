import {createHmac, randomUUID} from 'node:crypto';
import {EmailStatus} from '@plunk/db';
import express from 'express';
import request from 'supertest';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {factories, getPrismaClient} from '../../../../../test/helpers';
import {processEmailJob} from '../../jobs/email-processor';
import {Webhooks} from '../../controllers/Webhooks';
import {ResendProvider} from '../ResendProvider';
import {sendRaw, verifyDomain} from '../SESService';
import {buildRawMessage} from '../../utils/mime';

vi.hoisted(() => {
  vi.stubEnv('EMAIL_PROVIDER', 'resend');
  vi.stubEnv('RESEND_API_KEY', 'local-test-only');
  vi.stubEnv('RESEND_DOMAIN_ID', 'test-domain');
  vi.stubEnv('RESEND_WEBHOOK_SECRET', 'whsec_' + Buffer.from('local-test-only').toString('base64'));
});

const msg = {
  from: {email: 'store@example.com', name: 'Test Store'},
  to: {email: 'recipient@example.net'},
  subject: 'Grüße',
  html: '<p>Hallo</p>',
  headers: {'List-Unsubscribe': '<https://example.com/u>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'},
  attachments: [{content: 'aGk=', filename: 'note.txt', contentType: 'text/plain'}],
};
const send = () =>
  sendRaw({
    raw: buildRawMessage(msg),
    source: msg.from.email,
    destination: msg.to.email,
    message: msg,
    emailId: 'mail123',
  });
const app = express();
const controller = new Webhooks();
app.post('/webhooks/resend', express.raw({type: 'application/json'}), controller.receiveResendWebhook.bind(controller));
function hook(type: string, emailId: string, id = randomUUID(), valid = true, tag = 'plunk') {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const payload = JSON.stringify({
    type,
    data: {
      email_id: emailId,
      message_id: 'external',
      tags: {aragon_source: tag},
      click: {link: 'https://example.com'},
      bounce: {type: 'Permanent', subType: 'General', message: 'test'},
    },
  });
  const signature = createHmac('sha256', 'local-test-only').update([id, timestamp, payload].join('.')).digest('base64');
  return request(app)
    .post('/webhooks/resend')
    .set({
      'Content-Type': 'application/json',
      'svix-timestamp': timestamp,
      'svix-id': id,
      'svix-signature': 'v1,' + signature,
    })
    .send(valid ? payload : payload + ' ');
}

describe('Aragon Mail Resend adapter', () => {
  const prisma = getPrismaClient();
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('checks the configured domain, retains unsubscribe and attachment fields, uses a stable idempotency key', async () => {
    const fetch = vi.fn(async (url: string) =>
      Response.json(
        url.endsWith('/domains/test-domain')
          ? {name: 'example.com', status: 'verified', capabilities: {sending: 'enabled'}, click_tracking: true}
          : {id: 'provider-id'},
      ),
    );
    vi.stubGlobal('fetch', fetch);
    await expect(verifyDomain('other.test')).rejects.toThrow('Verify');
    await expect(send()).resolves.toEqual({messageId: 'provider-id', tracked: true});
    await send();
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const args of fetch.mock.calls.slice(1)) {
      const [url, init] = args as unknown as [string, RequestInit];
      expect(url).toBe('https://api.resend.com/emails');
      expect(new Headers(init.headers).get('Idempotency-Key')).toBe('plunk/mail123');
      expect(JSON.parse(String(init.body))).toMatchObject({
        headers: msg.headers,
        subject: msg.subject,
        html: msg.html,
        text: 'Hallo',
        attachments: [{filename: 'note.txt', content: 'aGk='}],
      });
    }
  });
  it('sends a queued row once through the SDK and reconciles its signed delivery', async () => {
    const messageId = randomUUID();
    const fetch = vi.fn(async (url: string) =>
      Response.json(
        url.endsWith('/domains/test-domain')
          ? {name: 'example.com', status: 'verified', capabilities: {sending: 'enabled'}}
          : {id: messageId},
      ),
    );
    vi.stubGlobal('fetch', fetch);
    const {project} = await factories.createUserWithProject();
    const contact = await factories.createContact({projectId: project.id});
    const email = await factories.createEmail({projectId: project.id, contactId: contact.id, from: 'test@example.com'});
    await processEmailJob(email.id);
    await processEmailJob(email.id);
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/emails'))).toHaveLength(1);
    expect(await prisma.email.findUnique({where: {id: email.id}})).toMatchObject({status: 'SENT', messageId});
    await hook('email.delivered', messageId).expect(204);
    expect(await prisma.email.findUnique({where: {id: email.id}})).toMatchObject({status: 'DELIVERED'});
  });
  it('supports a sending-only key and refuses senders from another domain without a network call', async () => {
    const client = new ResendProvider('test', 'domain-id', 'test', 'example.com');
    const fetch = vi.fn(async () => Response.json({id: 'scoped'}));
    vi.stubGlobal('fetch', fetch);
    await expect(client.send({...msg, from: {email: 'store@other.test'}})).rejects.toThrow('verified');
    expect(fetch).not.toHaveBeenCalled();
    await expect(client.send(msg)).resolves.toMatchObject({messageId: 'scoped'});
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith('https://api.resend.com/emails', expect.anything());
  });
  it('rejects tampered payloads and skips unrelated mail', async () => {
    await hook('email.opened', 'missing', randomUUID(), false).expect(403);
    await hook('email.delivered', 'missing', randomUUID(), true, 'preview').expect(204);
  });
  it('retries early delivery and counts the same open once', async () => {
    const id = randomUUID(),
      messageId = randomUUID();
    await hook('email.opened', messageId, id).expect(503);
    const projectId = (await factories.createProject()).id;
    const contactId = (await factories.createContact({projectId})).id;
    await factories.createEmail({projectId, contactId, messageId, status: EmailStatus.SENT});
    await hook('email.opened', messageId, id).expect(204);
    await hook('email.opened', messageId, id).expect(204);
    expect(await prisma.email.findUnique({where: {messageId}})).toMatchObject({opens: 1, status: 'OPENED'});
  });
  it.each([
    ['email.delivered', 'DELIVERED', true],
    ['email.clicked', 'CLICKED', true],
    ['email.bounced', 'BOUNCED', false],
    ['email.complained', 'COMPLAINED', false],
    ['email.suppressed', 'SENT', false],
    ['email.failed', 'FAILED', true],
  ] as const)('handles %s', async (type, status, subscribed) => {
    const projectId = (await factories.createProject()).id;
    const contactId = (await factories.createContact({projectId})).id;
    const messageId = randomUUID();
    await factories.createEmail({projectId, contactId, messageId, status: EmailStatus.SENT});
    await hook(type, messageId).expect(204);
    expect(await prisma.email.findUnique({where: {messageId}})).toMatchObject({status});
    expect(await prisma.contact.findUnique({where: {id: contactId}})).toMatchObject({subscribed});
  });
});
