import {syncShopify} from '../services/ShopifySync.js';
import {defineJob} from './job.js';
import {shopifyQueue} from './queues.js';

export const shopifyJob = defineJob({
  queue: shopifyQueue,
  settings: {concurrency: 1},
  process: () => syncShopify(),
  schedule: '*/5 * * * *',
});
