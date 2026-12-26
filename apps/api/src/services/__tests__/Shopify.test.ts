import express from 'express';
import request from 'supertest';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {factories, getPrismaClient} from '../../../../../test/helpers';
import {syncShopify, buyerHash} from '../ShopifySync';
import {tagShopLinks, followStoreLink} from '../ShopifyLinks';
import {shopifyRevenue} from '../ShopifyRevenue';

import {processEmailJob} from '../../jobs/email-processor';
import {sendRaw} from '../SESService';

vi.mock('../SESService.js', () => ({
  sendRaw: vi.fn(async () => ({messageId: 'local-delivery', tracked: false})),
  getSendingQuota: vi.fn(async () => null),
}));
const db = getPrismaClient();
const app = express();
app.get('/store-link/:id', followStoreLink);
const shop = 'unit.myshopify.com';
const email = 'buyer@example.test';
const day = 86400000;
const money = (amount: string) => ({shopMoney: {amount, currencyCode: 'EUR'}});
const order = (id: string, at: Date) => ({
  id,
  email,
  test: false,
  cancelledAt: null,
  createdAt: at.toISOString(),
  updatedAt: at.toISOString(),
  displayFinancialStatus: 'PAID',
  totalReceivedSet: money('119.97'),
  totalRefundedSet: money('0.00'),
});
const page = (nodes: unknown[], cursor: string | null = null) => ({
  data: {
    shop: {myshopifyDomain: shop, currencyCode: 'EUR'},
    abandonedCheckoutsCount: {count: 6, precision: 'EXACT'},
    orders: {nodes, pageInfo: {hasNextPage: !!cursor, endCursor: cursor}},
  },
});
function mock(...pages: unknown[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      Response.json(url.endsWith('access_token') ? {access_token: 'fixture', expires_in: 8000} : pages.shift()),
    ),
  );
}
async function setup() {
  const projectId = (await factories.createProject()).id;
  const contactId = (await factories.createContact({projectId, email})).id;
  const campaignId = (await factories.createCampaign({projectId, name: 'Recovery'})).id;
  const msg = await factories.createEmail({
    projectId,
    contactId,
    campaignId,
    sentAt: new Date(Date.now() - day),
    status: 'SENT',
  });
  for (const [name, v] of Object.entries({
    PROJECT_ID: projectId,
    SHOP: shop,
    MATCH_SECRET: 'unit',
    CLIENT_ID: 'unit',
    CLIENT_SECRET: 'unit',
    LINK_HOSTS: 'shop.example,go.shop.example',
  }))
    vi.stubEnv('SHOPIFY_' + name, v);
  return {
    projectId,
    emailId: msg.id,
    contactId,
    query: {
      projectId,
      from: new Date(Date.now() - 20 * day),
      to: new Date(Date.now() + 20 * day),
      tz: 'UTC',
      stream: 'ALL' as const,
    },
  };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
describe('Shopify attribution', () => {
  it('attributes a purchase after the actual worker renders a marketing link with mocked transport', async () => {
    const {projectId, contactId, query} = await setup();
    const campaign = await factories.createCampaign({projectId, status: 'SENDING', name: 'Welcome'});
    const outgoing = await factories.createEmail({
      projectId,
      contactId,
      campaignId: campaign.id,
      body: '<a href="https://shop.example/products/cream">Buy</a>',
    });
    await processEmailJob(outgoing.id);
    const html = vi.mocked(sendRaw).mock.calls.at(-1)![0].message!.html;
    const path = html.match(/\/store-link\/[a-z0-9-]+/)![0];
    await request(app).get(path).expect(302).expect('Location', 'https://shop.example/products/cream');
    mock(page([order('paid', new Date(Date.now() + 1000))]));
    await syncShopify();
    expect(await shopifyRevenue(query)).toMatchObject({
      attributed: {orders: 1, net: 11997},
      sources: [{name: 'Welcome'}],
    });
  });
  it('preserves signed query strings, refuses unrelated targets and ignores prefetch', async () => {
    const {projectId, emailId} = await setup();
    const src = '<a href="https://go.shop.example/?offer=one-3&amp;ref=x" title="Shop">Shop</a>';
    const rest =
      '<a href="https://shop.example.evil/">No</a><a href="https://shop.example/unsubscribe">Out</a><img src="https://shop.example/a" />';
    const tagged = await tagShopLinks(src + rest, projectId, emailId, email);
    expect(tagged).toContain('" title="Shop">Shop</a>' + rest);
    const path = tagged.match(/\/store-link\/[a-z0-9-]+/)![0];
    await request(app).head(path).expect(302);
    await request(app).get(path).set('Purpose', 'prefetch').expect(302);
    await request(app).get('/store-link/fake').expect(404);
    expect(await db.shopifyClick.count()).toBe(0);
    await request(app)
      .get(path + '?next=https://evil.test')
      .expect(302)
      .expect('Location', 'https://go.shop.example/?offer=one-3&ref=x');
    expect(await db.shopifyClick.count()).toBe(1);
    expect(await tagShopLinks(src, 'other', emailId, email)).toBe(src);
  });
  it('deduplicates pages, ignores tests and cancellations, subtracts cumulative refunds only once', async () => {
    const {projectId, emailId, query} = await setup();
    const placed = new Date(Date.now() + 1000);
    const paid = order('1', placed);
    const refund = {...paid, totalRefundedSet: money('20.10'), displayFinancialStatus: 'PARTIALLY_REFUNDED'};
    mock(
      page([paid, {...paid, id: '2', test: true}], 'next'),
      page([{...paid, id: '3', cancelledAt: placed.toISOString()}]),
      page([refund]),
      page([refund]),
    );
    await syncShopify();
    expect(await shopifyRevenue(query)).toMatchObject({store: {orders: 1, net: 11997}, attributed: {orders: 0}});
    expect(JSON.stringify(await db.shopifyOrder.findMany({select: {buyerHash: true}}))).not.toContain(email);
    await db.shopifyClick.create({data: {projectId, emailId, buyerHash: buyerHash(projectId, email.toUpperCase())}});
    await syncShopify();
    await syncShopify();
    expect(await shopifyRevenue(query)).toMatchObject({
      openCheckouts: 6,
      store: {orders: 1, net: 9987},
      attributed: {orders: 1, net: 9987, refunds: 2010},
      sources: [{name: 'Recovery'}],
    });
    expect(await shopifyRevenue({...query, to: placed})).toMatchObject({store: {orders: 0}});
    expect(await shopifyRevenue({...query, projectId: 'other'})).toEqual({connected: false});
  });
  it('credits only the last eligible click before filtering the stream', async () => {
    const {projectId, emailId, contactId, query} = await setup();
    const last = await factories.createEmail({
      projectId,
      contactId,
      sourceType: 'WORKFLOW',
      sentAt: new Date(Date.now() - day),
    });
    const now = Date.now(),
      hash = buyerHash(projectId, email);
    await db.shopifyClick.createMany({
      data: [
        {projectId, emailId, buyerHash: hash, clickedAt: new Date(now - 10000)},
        {projectId, emailId: last.id, buyerHash: hash, clickedAt: new Date(now - 5000)},
      ],
    });
    mock(
      page([
        order('1', new Date(now)),
        order('late', new Date(now + 8 * day)),
        order('early', new Date(now - day)),
        {...order('other', new Date(now)), email: 'second@example.test'},
      ]),
    );
    await syncShopify();
    expect(await shopifyRevenue(query)).toMatchObject({
      store: {orders: 4},
      attributed: {orders: 1},
      sources: [{source: 'WORKFLOW'}],
    });
    expect(await shopifyRevenue({...query, stream: 'CAMPAIGN'})).toMatchObject({attributed: {net: 0}});
  });
  it('fails closed on another currency or incomplete pages and keeps the previous cursor', async () => {
    const {projectId} = await setup();
    mock(
      page([]),
      page([], 'next'),
      {errors: [{}]},
      page([{...order('1', new Date()), totalReceivedSet: {shopMoney: {currencyCode: 'USD', amount: '1.00'}}}]),
    );
    await syncShopify();
    const before = await db.shopifySync.findUnique({where: {projectId}});
    await expect(syncShopify()).rejects.toThrow('incomplete');
    await expect(syncShopify()).rejects.toThrow('incomplete');
    expect(await db.shopifySync.findUnique({where: {projectId}})).toEqual(before);
  });
});
