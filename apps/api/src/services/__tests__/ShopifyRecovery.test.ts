import {afterEach, describe, expect, it, vi} from 'vitest';
import {factories, getPrismaClient} from '../../../../../test/helpers';
import {processEmailJob} from '../../jobs/email-processor';
import {allowRecoverySend, recoverCheckouts} from '../ShopifyRecovery';
import {WorkflowExecutionService} from '../WorkflowExecutionService';
import {sendRaw} from '../SESService';
import {buyerHash} from '../ShopifySync';

vi.mock('../SESService.js', () => ({
  sendRaw: vi.fn(async () => ({messageId: 'mock-recovery', tracked: false})),
  getSendingQuota: vi.fn(async () => null),
}));
const db = getPrismaClient();
const email = 'buyer@example.test';
const url = 'https://shop.test/123/checkouts/ac/abc/recover?key=demo&locale=de';
async function setup() {
  const {project} = await factories.createUserWithProject();
  const projectId = project.id;
  const wf = await factories.createWorkflow({projectId, enabled: true, allowReentry: true, triggerType: 'MANUAL'});
  const workflowId = wf.id;
  const now = Date.now();
  await db.workflow.update({
    where: {id: workflowId},
    data: {throttleWindowSeconds: 604800, updatedAt: new Date(now - 7200000)},
  });
  const t = await factories.createTemplate({
    projectId,
    type: 'MARKETING',
    body: '<a href="{{event.recoveryUrl}}">Zur Kasse</a>',
  });
  const trigger = await db.workflowStep.findFirstOrThrow({where: {workflowId}});
  const delay = await factories.createWorkflowStep({workflowId, type: 'DELAY', config: {amount: 1, unit: 'hours'}});
  const send = await factories.createWorkflowStep({workflowId, type: 'SEND_EMAIL', templateId: t.id});
  await db.workflowTransition.createMany({
    data: [
      {fromStepId: trigger.id, toStepId: delay.id},
      {fromStepId: delay.id, toStepId: send.id},
    ],
  });
  for (const [k, v] of Object.entries({
    PROJECT_ID: projectId,
    SHOP: 'shop.myshopify.com',
    CLIENT_ID: 'fixture',
    CLIENT_SECRET: 'fixture',
    MATCH_SECRET: 'test',
    LINK_HOSTS: 'shop.test',
    RECOVERY_WORKFLOW_ID: workflowId,
    RECOVERY_PRODUCT_ID: 'breeze',
  }))
    vi.stubEnv('SHOPIFY_' + k, v);
  const checkout = {
    id: 'ab1',
    createdAt: new Date(now - 600000).toISOString(),
    completedAt: null as string | null,
    abandonedCheckoutUrl: url,
    subtotalPriceSet: {shopMoney: {amount: '49.99', currencyCode: 'EUR'}},
    totalPriceSet: {shopMoney: {amount: '59.99', currencyCode: 'EUR'}},
    customer: {
      firstName: 'Petra' as string | null,
      locale: 'de-CH',
      lastOrder: null as null | {createdAt: string},
      defaultEmailAddress: {emailAddress: email, marketingState: 'SUBSCRIBED'},
    },
    lineItems: {nodes: [{title: 'Magnesium Breeze', quantity: 1, variantTitle: '1 Tiegel', product: {id: 'breeze'}}]},
  };
  const fetch = vi.fn(async (href: string) =>
    Response.json(
      href.endsWith('access_token')
        ? {access_token: 'mock', expires_in: 9000}
        : {data: {abandonedCheckouts: {nodes: [checkout], pageInfo: {hasNextPage: false, endCursor: null}}}},
    ),
  );
  vi.stubGlobal('fetch', fetch);
  return {projectId, workflowId, send, checkout, fetch};
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe('Shopify recovery', () => {
  it('waits, deduplicates and renders a tracked link only for the original recipient', async () => {
    const {send, projectId} = await setup();
    expect(await recoverCheckouts()).toBe(1);
    expect(await recoverCheckouts()).toBe(0);
    const run = await db.workflowExecution.findFirstOrThrow();
    expect(run.status).toBe('WAITING');
    expect(await db.email.count()).toBe(0);
    await WorkflowExecutionService.processStepExecution(run.id, send.id);
    const mail = await db.email.findFirstOrThrow();
    expect(await allowRecoverySend(run.id, projectId, 'other@example.test', mail.body)).toBe(false);
    await processEmailJob(mail.id);
    expect(sendRaw).toHaveBeenCalledOnce();
    expect(vi.mocked(sendRaw).mock.calls[0]![0].message!.html).toContain('/store-link/');
    expect((await db.shopifyLink.findFirstOrThrow()).destination).toBe(url);
  });
  it('exits during the delay if the buyer unsubscribes', async () => {
    const {send} = await setup();
    await recoverCheckouts();
    const run = await db.workflowExecution.findFirstOrThrow();
    await db.contact.update({where: {id: run.contactId}, data: {subscribed: false}});
    await WorkflowExecutionService.processStepExecution(run.id, send.id);
    expect(await db.email.count()).toBe(0);
    expect((await db.workflowExecution.findUniqueOrThrow({where: {id: run.id}})).status).toBe('CANCELLED');
  });
  it('skips a disabled workflow without reading any customer details', async () => {
    const {workflowId, fetch} = await setup();
    await db.workflow.update({where: {id: workflowId}, data: {enabled: false}});
    expect(await recoverCheckouts()).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });
  it('recovers non-subscribed, null marketing-state and multi-item checkouts with personalization and free-shipping link', async () => {
    const {checkout, send} = await setup();
    checkout.customer.defaultEmailAddress = {emailAddress: email, marketingState: 'NOT_SUBSCRIBED'};
    checkout.lineItems.nodes.push({title: 'Addon', quantity: 1, variantTitle: 'Extra', product: {id: 'addon'}});
    expect(await recoverCheckouts()).toBe(1);
    const run = await db.workflowExecution.findFirstOrThrow();
    expect(run.context).toMatchObject({
      firstName: 'Petra',
      greeting: 'Hallo Petra,',
      subjectPrefix: 'Petra, ',
      cartItemLabel: '1 Tiegel',
      cartPrice: '49,99 €',
      cartSummary: '1 Tiegel · 49,99 €',
      freeShippingUrl: `${url}&discount=VERSANDFREI`,
    });
    await WorkflowExecutionService.processStepExecution(run.id, send.id);
    const mail = await db.email.findFirstOrThrow();
    checkout.customer.defaultEmailAddress = {emailAddress: email, marketingState: null as unknown as string};
    await processEmailJob(mail.id);
    expect(sendRaw).toHaveBeenCalledOnce();
    expect(vi.mocked(sendRaw).mock.calls[0]![0].message!.html).toContain('/store-link/');
  });
  it('ignores historical carts, explicit opt-outs, unrelated products, unsafe destinations and other languages', async () => {
    const {checkout} = await setup();
    const original = structuredClone(checkout);
    for (const change of [
      {createdAt: new Date(0).toISOString()},
      {abandonedCheckoutUrl: 'https://other.test/checkouts/ac/a/recover'},
      {customer: {...checkout.customer, locale: 'en-GB'}},
      {completedAt: new Date().toISOString()},
      {customer: {...checkout.customer, defaultEmailAddress: {emailAddress: email, marketingState: 'UNSUBSCRIBED'}}},
      {customer: {...checkout.customer, defaultEmailAddress: {emailAddress: email, marketingState: 'REDACTED'}}},
      {customer: {...checkout.customer, defaultEmailAddress: {emailAddress: email, marketingState: 'INVALID'}}},
      {lineItems: {...checkout.lineItems, nodes: [{product: {id: 'another'}}]}},
    ]) {
      Object.assign(checkout, original, change);
      expect(await recoverCheckouts()).toBe(0);
    }
    expect(await db.contact.count()).toBe(0);
  });
  it('never opts a suppressed contact back in', async () => {
    const {projectId} = await setup();
    const c = await factories.createContact({projectId, email, subscribed: false});
    expect(await recoverCheckouts()).toBe(0);
    expect((await db.contact.findUniqueOrThrow({where: {id: c.id}})).subscribed).toBe(false);
  });
  it.each([
    'purchase',
    'unsubscribe',
    'shopify-optout',
    'checkout-completed',
    'paid-locally',
    'disabled',
    'different-url',
  ])('blocks queued mail after %s', async reason => {
    const {checkout, send, projectId, workflowId} = await setup();
    await recoverCheckouts();
    const run = await db.workflowExecution.findFirstOrThrow();
    await WorkflowExecutionService.processStepExecution(run.id, send.id);
    const mail = await db.email.findFirstOrThrow();
    if (reason === 'purchase') checkout.customer.lastOrder = {createdAt: new Date().toISOString()};
    if (reason === 'shopify-optout') checkout.customer.defaultEmailAddress.marketingState = 'UNSUBSCRIBED';
    if (reason === 'unsubscribe') await db.contact.update({where: {id: run.contactId}, data: {subscribed: false}});
    if (reason === 'disabled') await db.workflow.update({where: {id: workflowId}, data: {enabled: false}});
    if (reason === 'checkout-completed') checkout.completedAt = new Date().toISOString();
    if (reason === 'different-url') checkout.abandonedCheckoutUrl += '1';
    if (reason === 'paid-locally')
      await db.shopifyOrder.create({
        data: {
          projectId,
          orderId: 'order1',
          paid: true,
          cancelled: false,
          receivedCents: 5000n,
          refundedCents: 0n,
          placedAt: new Date(),
          modifiedAt: new Date(),
          buyerHash: buyerHash(projectId, email),
        },
      });
    await processEmailJob(mail.id);
    expect(sendRaw).not.toHaveBeenCalled();
    expect((await db.email.findUniqueOrThrow({where: {id: mail.id}})).status).toBe('CANCELLED');
  });
});
