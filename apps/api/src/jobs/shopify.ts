import {recoverCheckouts} from '../services/ShopifyRecovery.js';
import {syncShopify} from '../services/ShopifySync.js';
import {defineJob} from './job.js';
import {shopifyQueue} from './queues.js';

export const shopifyJob = defineJob({
  queue: shopifyQueue,
  settings: {concurrency: 1},
  process: async () => ({...(await syncShopify()), recoveryStarts: await recoverCheckouts()}),
  schedule: '*/5 * * * *',
});
