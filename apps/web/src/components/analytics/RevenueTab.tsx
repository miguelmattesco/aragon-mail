import {Skeleton} from '@plunk/ui';
import {type AnalyticsFilters, useAnalyticsData} from '../../lib/hooks/useAnalytics';
import {Panel, PanelEmpty, PanelError} from './primitives';

type Totals = {orders: number; net: number; received: number; refunds: number};
type Revenue =
  | {connected: false}
  | {
      connected: true;
      syncedAt: string;
      stale: boolean;
      shop: string;
      store: Totals;
      attributed: Totals;
      openCheckouts: number;
      sources: Array<Omit<Totals, 'net'> & {name: string | null; step: string | null; source: string}>;
    };
const euros = new Intl.NumberFormat('de-DE', {style: 'currency', currency: 'EUR'});
const money = (cents: number) => euros.format(cents / 100);

export function RevenueTab({filters}: {filters: AnalyticsFilters}) {
  const {data, error, mutate} = useAnalyticsData<Revenue>('revenue', filters);
  if (error) return <PanelError onRetry={() => void mutate()} />;
  if (!data) return <Skeleton className="h-56 w-full" />;
  if (!data.connected)
    return (
      <Panel title="Shopify">
        <PanelEmpty>No completed Shopify sync for this project yet.</PanelEmpty>
      </Panel>
    );
  const {store, attributed, sources} = data;
  const stale = data.stale;
  const metrics = [
    [
      'Email revenue',
      money(attributed.net),
      attributed.orders === 1 ? '1 attributed order' : attributed.orders + ' attributed orders',
    ],
    ['Store revenue', money(store.net), store.orders + ' paid orders · all channels'],
    [
      'Share of store revenue',
      store.net > 0 ? ((attributed.net / store.net) * 100).toFixed(1) + '%' : '—',
      'After refunds',
    ],
    ['Open checkouts', String(data.openCheckouts), 'Unrecovered · current snapshot'],
  ];
  return (
    <div className="space-y-6">
      <Panel
        title="Shopify"
        description={data.shop}
        actions={
          <span className={stale ? 'text-xs text-amber-700' : 'text-xs text-neutral-500'}>
            {stale ? 'Sync delayed · ' : ''}Last sync {new Date(data.syncedAt).toLocaleString()}
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-px border-t border-neutral-200 bg-neutral-200 sm:grid-cols-2 xl:grid-cols-4">
          {metrics.map(([label, value, note]) => (
            <div className="bg-white px-5 py-4" key={label}>
              <div className="text-xs font-medium text-neutral-500">{label}</div>
              <div className="my-1 text-2xl font-semibold tracking-tight tabular-nums text-neutral-950">{value}</div>
              <div className="text-xs text-neutral-500">{note}</div>
            </div>
          ))}
        </div>
      </Panel>
      <Panel
        title="Revenue by email source"
        description="The last eligible store link clicked by the buyer in the 7 days before the order gets credit. Opens do not count."
      >
        {!sources.length ? (
          <PanelEmpty>No purchases matched an email click in this period.</PanelEmpty>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm tabular-nums">
              <thead className="bg-neutral-50 text-xs text-neutral-600">
                <tr>
                  <th className="px-5 py-3 text-left">Source</th>
                  {['Orders', 'Received', 'Refunded', 'Net revenue'].map(key => (
                    <th key={key} className="px-4 py-3 whitespace-nowrap">
                      {key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sources.map((row, i) => (
                  <tr key={i} className="border-t border-neutral-100">
                    <td className="min-w-44 px-5 py-3 text-left">
                      <div className="font-medium">{row.name ?? row.source}</div>
                      <div className="text-xs text-neutral-500">{row.step ?? row.source.toLowerCase()}</div>
                    </td>
                    <td className="px-4 py-3">{row.orders}</td>
                    <td className="px-4 py-3">{money(row.received)}</td>
                    <td className="px-4 py-3">{money(row.refunds)}</td>
                    <td className="px-4 py-3 font-medium">{money(row.received - row.refunds)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-neutral-100 px-5 py-3 text-xs leading-5 text-neutral-500">
          Orders use the date they were placed. Amounts include shipping and tax, minus refunds. Cancelled and test
          orders are excluded. Stream filters apply only to email revenue.
        </p>
      </Panel>
    </div>
  );
}
