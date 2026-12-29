import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatReportAxisAmount, formatReportMoney } from '../../lib/report-money.ts'
import type { AgingBucketRow, TimeSeriesPoint } from './api.ts'

export function RevenueCollectionsChart({
  revenue,
  collections,
  currencyCode,
}: {
  revenue: TimeSeriesPoint[]
  collections: TimeSeriesPoint[]
  currencyCode: string
}) {
  const byBucket = new Map<string, { bucket: string; revenue: number; collections: number }>()
  for (const pt of revenue) {
    byBucket.set(pt.bucket, { bucket: pt.bucket, revenue: pt.amount, collections: 0 })
  }
  for (const pt of collections) {
    const existing = byBucket.get(pt.bucket)
    if (existing) {
      existing.collections = pt.amount
    } else {
      byBucket.set(pt.bucket, { bucket: pt.bucket, revenue: 0, collections: pt.amount })
    }
  }
  const data = [...byBucket.values()].sort((a, b) => a.bucket.localeCompare(b.bucket))
  if (data.length === 0) return null

  return (
    <div className="h-64 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--bf-border)" />
          <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
          <YAxis
            tick={{ fontSize: 11 }}
            tickFormatter={(v: number) => formatReportAxisAmount(v, currencyCode)}
          />
          <Tooltip
            formatter={(value) => formatReportMoney(Number(value ?? 0), currencyCode)}
          />
          <Legend />
          <Bar dataKey="revenue" name="Invoiced" fill="#2563eb" radius={[3, 3, 0, 0]} />
          <Bar dataKey="collections" name="Collected" fill="#16a34a" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function SingleSeriesBarChart({
  points,
  seriesName,
  color,
  currencyCode,
}: {
  points: TimeSeriesPoint[]
  seriesName: string
  color: string
  currencyCode: string
}) {
  if (points.length === 0) return null
  return (
    <div className="h-60 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--bf-border)" />
          <XAxis dataKey="bucket" tick={{ fontSize: 11 }} />
          <YAxis
            tick={{ fontSize: 11 }}
            tickFormatter={(v: number) => formatReportAxisAmount(v, currencyCode)}
          />
          <Tooltip
            formatter={(value) => formatReportMoney(Number(value ?? 0), currencyCode)}
          />
          <Bar dataKey="amount" name={seriesName} fill={color} radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

export function AgingBucketsChart({
  buckets,
  currencyCode,
}: {
  buckets: AgingBucketRow[]
  currencyCode: string
}) {
  if (buckets.length === 0) return null
  return (
    <div className="h-60 w-full min-w-0">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={buckets} margin={{ top: 8, right: 12, left: 4, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--bf-border)" />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
          <YAxis
            tick={{ fontSize: 11 }}
            tickFormatter={(v: number) => formatReportAxisAmount(v, currencyCode)}
          />
          <Tooltip
            formatter={(value) => formatReportMoney(Number(value ?? 0), currencyCode)}
          />
          <Bar dataKey="outstandingAmount" name="Outstanding" fill="#d97706" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
