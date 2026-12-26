import {prisma} from '../database/prisma.js';
import type {AnalyticsQuery} from './AnalyticsService.js';

interface RevenueRow {
  source: string | null;
  sourceId: string | null;
  name: string | null;
  step: string | null;
  orders: number;
  received: number;
  refunds: number;
}

// Pick one winner across ALL streams before applying the UI filter. Otherwise a workflow and a
// campaign could each take credit for the same purchase. Refunds adjust the original order cohort.
export async function shopifyRevenue({projectId, from, to, stream}: AnalyticsQuery) {
  const sync = await prisma.shopifySync.findUnique({where: {projectId}});
  if (!sync) return {connected: false};
  const rows = await prisma.$queryRaw<RevenueRow[]>`
    SELECT e."sourceType"::text AS source,
      COALESCE(e."campaignId",w."workflowId",e."templateId") AS "sourceId",
      COALESCE(c.name,f.name,t.name) AS name, s.name AS step,
      COUNT(*)::int AS orders, SUM(o."receivedCents")::float8 AS received,
      SUM(o."refundedCents")::float8 AS refunds
    FROM shopify_orders o
    LEFT JOIN LATERAL (
      SELECT h."emailId" FROM shopify_clicks h
      WHERE h."projectId" = o."projectId" AND h."buyerHash" = o."buyerHash"
        AND h."clickedAt" BETWEEN o."placedAt" - interval '7 days' AND o."placedAt"
      ORDER BY h."clickedAt" DESC, h.id DESC LIMIT 1
    ) winner ON true
    LEFT JOIN emails e ON e.id=winner."emailId" AND e."projectId"=o."projectId" AND NOT e.simulated
    LEFT JOIN campaigns c ON c.id=e."campaignId"
    LEFT JOIN workflow_executions w ON w.id=e."workflowExecutionId"
    LEFT JOIN workflows f ON f.id=w."workflowId"
    LEFT JOIN workflow_step_executions se ON se.id=e."workflowStepExecutionId"
    LEFT JOIN workflow_steps s ON s.id=se."stepId"
    LEFT JOIN templates t ON t.id=e."templateId"
    WHERE o."projectId"=${projectId} AND o.paid AND NOT o.cancelled
      AND o."placedAt">=${from} AND o."placedAt"<${to}
    GROUP BY 1,2,3,4,se."stepId" ORDER BY SUM(o."receivedCents"-o."refundedCents") DESC`;
  const sources = rows.filter(row => row.source && (stream === 'ALL' || row.source === stream));
  const total = (items: RevenueRow[]) =>
    items.reduce(
      (a, b) => ({
        orders: a.orders + b.orders,
        received: a.received + b.received,
        refunds: a.refunds + b.refunds,
        net: a.net + b.received - b.refunds,
      }),
      {orders: 0, received: 0, refunds: 0, net: 0},
    );
  return {
    connected: true,
    shop: sync.shop,
    syncedAt: sync.syncedAt,
    stale: Date.now() - sync.syncedAt.getTime() > 15 * 60_000,
    openCheckouts: sync.openCheckouts,
    currency: 'EUR',
    store: total(rows),
    attributed: total(sources),
    sources,
  };
}
