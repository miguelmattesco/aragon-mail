import {createHmac} from 'node:crypto';
import {z} from 'zod';
import {prisma} from '../database/prisma.js';

const money = z.object({
  shopMoney: z.object({amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/), currencyCode: z.literal('EUR')}),
});
const pageSchema = z.object({
  shop: z.object({myshopifyDomain: z.string(), currencyCode: z.literal('EUR')}),
  abandonedCheckoutsCount: z.object({count: z.number().int(), precision: z.literal('EXACT')}),
  orders: z.object({
    pageInfo: z.object({hasNextPage: z.boolean(), endCursor: z.string().nullable()}),
    nodes: z.array(
      z.object({
        id: z.string(),
        test: z.boolean(),
        email: z.string().nullish(),
        cancelledAt: z.string().nullable(),
        createdAt: z.coerce.date(),
        updatedAt: z.coerce.date(),
        displayFinancialStatus: z.string().nullable(),
        totalReceivedSet: money,
        totalRefundedSet: money,
      }),
    ),
  }),
});

const query = `query MailOrders($after:String,$filter:String!){
  shop { myshopifyDomain currencyCode }
  abandonedCheckoutsCount(query:"status:open recovery_state:not_recovered",limit:null){ count precision }
  orders(first:100,after:$after,sortKey:UPDATED_AT,query:$filter) {
    pageInfo {hasNextPage endCursor}
    nodes { id test email createdAt updatedAt cancelledAt displayFinancialStatus
      totalReceivedSet {shopMoney {amount currencyCode}}
      totalRefundedSet {shopMoney {amount currencyCode}}
    }
  }
}`;

export function buyerHash(projectId: string, email: string) {
  const secret = process.env.SHOPIFY_MATCH_SECRET;
  if (!secret) throw new Error('Shopify matching key missing');
  return createHmac('sha256', secret)
    .update(projectId + '|' + email.trim().toLowerCase())
    .digest('hex');
}

function cents(m: z.infer<typeof money>) {
  const [units, fraction = ''] = m.shopMoney.amount.split('.');
  return BigInt(units!) * 100n + BigInt(fraction.padEnd(2, '0'));
}

let cached: {shop: string; token: string; expires: number} | undefined;
export async function shopifyRead(
  shop: string,
  document: string,
  variables: Record<string, unknown>,
): Promise<unknown> {
  const {SHOPIFY_CLIENT_ID: client_id, SHOPIFY_CLIENT_SECRET: client_secret} = process.env;
  if (!client_id || !client_secret || !/^[a-z0-9-]+\.myshopify\.com$/.test(shop))
    throw new Error('Invalid Shopify configuration');
  const root = 'https://' + shop + '/admin/';
  if (!cached || cached.shop !== shop || cached.expires <= Date.now()) {
    const r = await fetch(root + 'oauth/access_token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({grant_type: 'client_credentials', client_id, client_secret}),
    });
    if (!r.ok) throw new Error('Shopify auth HTTP ' + r.status);
    const auth = z.object({access_token: z.string(), expires_in: z.number()}).parse(await r.json());
    cached = {shop, token: auth.access_token, expires: Date.now() + (auth.expires_in - 300) * 1000};
  }
  const response = await fetch(root + 'api/2026-10/graphql.json', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: {'X-Shopify-Access-Token': cached.token, 'Content-Type': 'application/json'},
    body: JSON.stringify({query: document, variables}),
  });
  if (response.status === 401) cached = undefined;
  if (!response.ok) throw new Error('Shopify read HTTP ' + response.status);
  const payload = (await response.json()) as {errors?: unknown[]; data?: unknown};
  if (payload.errors?.length) throw new Error('Shopify returned invalid or incomplete order data');
  return payload.data;
}

async function requestPage(shop: string, filter: string, after: string | null): Promise<z.infer<typeof pageSchema>> {
  const page = pageSchema.safeParse(await shopifyRead(shop, query, {filter, after}));
  // Do not log raw customer payloads, including on validation errors.
  if (!page.success || page.data.shop.myshopifyDomain !== shop)
    throw new Error('Shopify returned invalid or incomplete order data');
  return page.data;
}

// Shopify snapshots are cumulative. Replaying a refund must replace the amount, never add to it.
export async function syncShopify() {
  const {SHOPIFY_PROJECT_ID: projectId, SHOPIFY_SHOP: shop} = process.env;
  if (!projectId || !shop) throw new Error('Missing Shopify mapping');
  const previous = await prisma.shopifySync.findUnique({where: {projectId}});
  if (previous && previous.shop !== shop) throw new Error('Shopify project already bound to another store');
  const now = new Date();
  const day = 86400000;
  const full = !previous || now.getTime() - previous.reconciledAt.getTime() >= day;
  const since = full ? now.getTime() - 60 * day : previous.syncedAt.getTime() - 15 * 60000;
  const filter = "updated_at:>='" + new Date(since).toISOString() + "'";
  let after: string | null = null,
    openCheckouts = 0,
    scanned = 0;
  for (;;) {
    const {orders, abandonedCheckoutsCount} = await requestPage(shop, filter, after);
    openCheckouts = abandonedCheckoutsCount.count;
    for (const o of orders.nodes) {
      if (o.test) continue;
      const orderId = o.id;
      const data = {
        buyerHash: o.email ? buyerHash(projectId, o.email) : null,
        placedAt: o.createdAt,
        modifiedAt: o.updatedAt,
        paid: ['PAID', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(o.displayFinancialStatus ?? ''),
        cancelled: !!o.cancelledAt,
        receivedCents: cents(o.totalReceivedSet),
        refundedCents: cents(o.totalRefundedSet),
      };
      await prisma.shopifyOrder.upsert({
        where: {projectId_orderId: {projectId, orderId}},
        create: {projectId, orderId, ...data},
        update: data,
      });
      scanned++;
    }
    if (!orders.pageInfo.hasNextPage) break;
    if (!orders.pageInfo.endCursor || orders.pageInfo.endCursor === after) throw new Error('Invalid Shopify cursor');
    after = orders.pageInfo.endCursor;
  }
  const data = {shop, syncedAt: now, reconciledAt: full ? now : previous.reconciledAt, openCheckouts};
  await prisma.shopifySync.upsert({where: {projectId}, create: {projectId, ...data}, update: data});
  return {scanned, openCheckouts};
}
