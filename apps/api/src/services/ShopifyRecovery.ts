import {z} from 'zod';
import {prisma} from '../database/prisma.js';
import {buyerHash, shopifyRead} from './ShopifySync.js';
import {WorkflowTriggerService} from './WorkflowTriggerService.js';

const hour = 3600000;
const BLOCKED_MARKETING_STATES = new Set(['UNSUBSCRIBED', 'REDACTED', 'INVALID']);
const FREE_SHIPPING_CODE = 'VERSANDFREI';
const doc = `query Recovery($filter:String!,$after:String){
  abandonedCheckouts(first:25,query:$filter,sortKey:CREATED_AT,reverse:true,after:$after){
    pageInfo{hasNextPage endCursor}
    nodes{id createdAt completedAt abandonedCheckoutUrl
      subtotalPriceSet{shopMoney{amount currencyCode}}
      totalPriceSet{shopMoney{amount currencyCode}}
      customer{firstName locale lastOrder{createdAt} defaultEmailAddress{emailAddress marketingState}}
      lineItems(first:10){nodes{title quantity variantTitle product{id}}}
    }
  }
}`;
const money = z.object({amount: z.string(), currencyCode: z.string()});
const checkout = z.object({
  id: z.string(),
  createdAt: z.coerce.date(),
  completedAt: z.string().nullable(),
  abandonedCheckoutUrl: z.string().nullable(),
  subtotalPriceSet: z.object({shopMoney: money}).nullable().optional(),
  totalPriceSet: z.object({shopMoney: money}).nullable().optional(),
  customer: z
    .object({
      firstName: z.string().nullable().optional(),
      locale: z.string().nullable(),
      lastOrder: z.object({createdAt: z.coerce.date()}).nullable(),
      defaultEmailAddress: z.object({emailAddress: z.string(), marketingState: z.string().nullable()}).nullable(),
    })
    .nullable(),
  lineItems: z.object({
    nodes: z.array(
      z.object({
        title: z.string().nullable().optional(),
        quantity: z.number().int().positive().optional(),
        variantTitle: z.string().nullable().optional(),
        product: z.object({id: z.string()}).nullable(),
      }),
    ),
  }),
});
const result = z.object({
  abandonedCheckouts: z.object({
    nodes: z.array(checkout),
    pageInfo: z.object({hasNextPage: z.boolean(), endCursor: z.string().nullable()}),
  }),
});

function cleanFirstName(raw: string | null | undefined) {
  const cleaned = (raw ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned || cleaned.length > 40 || /[<>@{}[\]"]/.test(cleaned)) return '';
  return cleaned;
}

function formatEur(set: {shopMoney: {amount: string; currencyCode: string}} | null | undefined) {
  if (!set?.shopMoney) return '';
  const value = Number(set.shopMoney.amount);
  if (!Number.isFinite(value) || value <= 0) return '';
  const formatted = value.toFixed(2).replace('.', ',');
  return set.shopMoney.currencyCode === 'EUR' ? `${formatted} €` : `${formatted} ${set.shopMoney.currencyCode}`;
}

export function buildFreeShippingUrl(url: string) {
  return `${url}${url.includes('?') ? '&' : '?'}discount=${FREE_SHIPPING_CODE}`;
}

// Shopify can mark recovery mail as sent even if a checkout remains open.
export async function* openCheckouts(from: Date, to: Date) {
  const shop = process.env.SHOPIFY_SHOP;
  if (!shop) throw new Error('Missing recovery shop');
  const filter = `status:open recovery_state:not_recovered email_state:not_sent created_at:>='${from.toISOString()}' created_at:<'${to.toISOString()}'`;
  let after: string | null = null;
  do {
    const parsed = result.safeParse(await shopifyRead(shop, doc, {filter, after}));
    if (!parsed.success) throw new Error('Incomplete Shopify recovery data');
    const {nodes, pageInfo} = parsed.data.abandonedCheckouts;
    yield* nodes;
    if (!pageInfo.hasNextPage) break;
    if (!pageInfo.endCursor || after === pageInfo.endCursor) throw new Error('Invalid checkout cursor');
    after = pageInfo.endCursor;
  } while (after);
}

export function eligible(c: z.infer<typeof checkout>, since: Date) {
  const address = c.customer?.defaultEmailAddress;
  const marketingState = address?.marketingState?.trim().toUpperCase();
  if (
    !address ||
    (marketingState && BLOCKED_MARKETING_STATES.has(marketingState)) ||
    !/^de(?:[-_](DE|AT|CH))?$/i.test(c.customer?.locale ?? '')
  )
    return null;
  if (c.completedAt || c.createdAt <= since || (c.customer?.lastOrder && c.customer.lastOrder.createdAt >= c.createdAt))
    return null;
  const targetProductId = process.env.SHOPIFY_RECOVERY_PRODUCT_ID;
  const matchedItem = targetProductId
    ? c.lineItems.nodes.find(item => item.product?.id === targetProductId)
    : undefined;
  if (!matchedItem) return null;
  const url = c.abandonedCheckoutUrl;
  if (!url || !URL.canParse(url)) return null;
  const link = new URL(url);
  if (
    link.protocol !== 'https:' ||
    link.username ||
    link.password ||
    link.port ||
    !process.env.SHOPIFY_LINK_HOSTS?.split(',').includes(link.hostname) ||
    !link.pathname.includes('/checkouts/') ||
    !link.pathname.endsWith('/recover')
  )
    return null;
  const email = address.emailAddress.trim().toLowerCase();
  if (!z.string().email().safeParse(email).success) return null;
  const firstName = cleanFirstName(c.customer?.firstName);
  const variant = (matchedItem.variantTitle ?? '').trim();
  const qty = matchedItem.quantity ?? 1;
  const cartItemLabel = variant
    ? qty > 1
      ? `${qty}× ${variant}`
      : variant
    : qty > 1
      ? `${qty}× Magnesium Breeze`
      : '60 g pro Tiegel';
  const cartPrice = formatEur(c.subtotalPriceSet ?? c.totalPriceSet);
  const cartSummary = cartPrice ? `${cartItemLabel} · ${cartPrice}` : cartItemLabel;
  return {
    email,
    url,
    freeShippingUrl: buildFreeShippingUrl(url),
    firstName,
    greeting: firstName ? `Hallo ${firstName},` : 'Guten Tag,',
    subjectPrefix: firstName ? `${firstName}, ` : '',
    cartItemLabel,
    cartPrice,
    cartSummary,
  };
}

async function bought(projectId: string, email: string, placedAt: Date) {
  return !!(await prisma.shopifyOrder.findFirst({
    where: {projectId, buyerHash: buyerHash(projectId, email), placedAt: {gte: placedAt}},
    select: {orderId: true},
  }));
}

export async function recoverCheckouts() {
  const {SHOPIFY_PROJECT_ID: projectId, SHOPIFY_RECOVERY_WORKFLOW_ID: id} = process.env;
  if (!id || !projectId) return 0;
  const flow = await prisma.workflow.findFirst({
    where: {projectId, id, enabled: true, triggerType: 'MANUAL', project: {disabled: false}},
    include: {steps: {select: {id: true, type: true}}},
  });
  if (
    !flow ||
    !flow.throttleWindowSeconds ||
    flow.throttleWindowSeconds < 7 * 86400 ||
    flow.throttleKey ||
    !flow.allowReentry
  )
    return 0;
  const now = new Date(),
    from = new Date(Math.max(flow.updatedAt.getTime(), now.getTime() - 3 * hour));
  const seen = new Set<string>();
  let started = 0;
  for await (const c of openCheckouts(from, now)) {
    const selection = eligible(c, from);
    if (!selection || seen.has(selection.email)) continue;
    const {
      email,
      url,
      freeShippingUrl,
      firstName,
      greeting,
      subjectPrefix,
      cartItemLabel,
      cartPrice,
      cartSummary,
    } = selection;
    seen.add(email);
    if (await bought(projectId, email, c.createdAt)) continue;
    // Never re-subscribe a suppressed or snoozed Plunk contact.
    const contact = await prisma.contact.upsert({
      where: {projectId_email: {projectId, email}},
      create: {projectId, email, subscribed: true, data: firstName ? {locale: 'de', firstName} : {locale: 'de'}},
      update: {},
    });
    if (!contact.subscribed || contact.snoozedUntil) continue;
    const {entry, run} = await WorkflowTriggerService.start(flow, contact.id, {
      shopifyRecovery: true,
      checkoutId: c.id,
      createdAt: c.createdAt.toISOString(),
      recoveryUrl: url,
      freeShippingUrl,
      firstName,
      greeting,
      subjectPrefix,
      cartItemLabel,
      cartPrice,
      cartSummary,
    });
    await run;
    if (entry.entered) started++;
  }
  return started;
}

// The email may have spent hours in a queue. Re-read consent, purchase and the original
// Shopify destination at dispatch time. No fallback to a stale customer snapshot.
export async function allowRecoverySend(executionId: string, projectId: string, recipient: string, body: string) {
  const run = await prisma.workflowExecution.findUnique({
    where: {id: executionId},
    include: {workflow: true, contact: true},
  });
  if (!run) return false;
  const configured = process.env.SHOPIFY_RECOVERY_WORKFLOW_ID;
  if (run.workflowId !== configured)
    return !z.object({shopifyRecovery: z.literal(true)}).safeParse(run.context).success;
  const ctx = z
    .object({
      shopifyRecovery: z.literal(true),
      checkoutId: z.string(),
      createdAt: z.string().datetime(),
      recoveryUrl: z.string(),
    })
    .safeParse(run.context);
  if (
    !ctx.success ||
    projectId !== process.env.SHOPIFY_PROJECT_ID ||
    run.workflow.projectId !== projectId ||
    !run.workflow.enabled ||
    ['FAILED', 'CANCELLED', 'EXITED'].includes(run.status) ||
    !run.contact.subscribed ||
    run.contact.snoozedUntil ||
    run.contact.email !== recipient ||
    run.contact.projectId !== projectId
  )
    return false;
  const {checkoutId, createdAt, recoveryUrl} = ctx.data;
  const created = new Date(createdAt);
  if (
    Date.now() - created.getTime() > 96 * hour ||
    !body.replaceAll('&amp;', '&').includes(recoveryUrl) ||
    (await bought(projectId, recipient, created))
  )
    return false;
  for await (const c of openCheckouts(new Date(created.getTime() - 60000), new Date(created.getTime() + 60000))) {
    if (c.id !== checkoutId) continue;
    const target = eligible(c, run.workflow.updatedAt);
    return target?.email === recipient && target.url === recoveryUrl;
  }
  return false;
}
