import React, { useCallback, useState } from 'react';
import { BarChart3, Loader2, RefreshCw } from 'lucide-react';
import * as api from '../api/client';
import { cn, formatCurrency } from '../lib/utils';

function localYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** วันที่ใน timezone เครื่อง — กันบั๊ก toISOString() เป็นวัน UTC */
function parseYmdLocal(ymd: string, endOfDay: boolean): Date | null {
  const p = ymd.split('-').map((x) => parseInt(x, 10));
  if (p.length !== 3 || p.some((n) => Number.isNaN(n))) return null;
  const [y, mo, d] = p;
  return endOfDay ? new Date(y, mo - 1, d, 23, 59, 59, 999) : new Date(y, mo - 1, d, 0, 0, 0, 0);
}

export function ReportsPanel() {
  const [from, setFrom] = useState(() => {
    const t = new Date();
    t.setDate(t.getDate() - 7);
    return localYmd(t);
  });
  const [to, setTo] = useState(() => localYmd(new Date()));
  const [data, setData] = useState<api.ReportInsights | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const fromDate = parseYmdLocal(from, false);
      const toDate = parseYmdLocal(to, true);
      if (!fromDate || !toDate || fromDate.getTime() > toDate.getTime()) {
        setErr('เลือกช่วงวันที่ให้ถูกต้อง (วันเริ่มต้องไม่หลังวันสิ้นสุด)');
        setData(null);
        return;
      }
      const res = await api.getReportInsights({
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
      });
      setData(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  const peakHour = data
    ? data.ordersByHour.reduce(
        (best, h) => (h.orderCount > best.orderCount ? h : best),
        data.ordersByHour[0] ?? { hour: 0, orderCount: 0 }
      )
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2 text-stone-700">
          <BarChart3 className="h-5 w-5 text-orange-500" />
          <span className="font-bold">รายงานวิเคราะห์</span>
          <span className="text-xs text-stone-400">(เฉพาะบิลชำระแล้ว)</span>
        </div>
        <label className="flex flex-col gap-1 text-xs font-semibold text-stone-600">
          ตั้งแต่
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-lg border border-stone-200 px-2 py-1.5 text-sm"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-semibold text-stone-600">
          ถึง
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-lg border border-stone-200 px-2 py-1.5 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-sm font-bold text-white',
            loading && 'opacity-60'
          )}
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          โหลดรายงาน
        </button>
      </div>

      {!data && !err && !loading && (
        <p className="text-center text-sm text-stone-400">กด «โหลดรายงาน» เพื่อดึงข้อมูลจากเซิร์ฟเวอร์</p>
      )}

      {err && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{err}</p>
      )}

      {data && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-bold text-stone-500">สรุปช่องทาง</h3>
            <p className="mt-1 text-2xl font-black text-stone-900">{data.paidOrderCount} บิล</p>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-stone-50 p-3">
                <p className="text-xs font-bold text-stone-500">หน้าร้าน</p>
                <p className="text-lg font-bold">{data.byChannel.dine_in.orders} ออเดอร์</p>
                <p className="text-sm text-emerald-700">{formatCurrency(data.byChannel.dine_in.total)}</p>
              </div>
              <div className="rounded-xl bg-orange-50/80 p-3">
                <p className="text-xs font-bold text-orange-800">เดลิเวอรี</p>
                <p className="text-lg font-bold">{data.byChannel.delivery.orders} ออเดอร์</p>
                <p className="text-sm text-emerald-700">{formatCurrency(data.byChannel.delivery.total)}</p>
              </div>
            </div>
          </section>

          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <h3 className="text-sm font-bold text-stone-500">ช่วงเวลาที่ลูกค้าเยอะ (เวลาไทย)</h3>
            {peakHour && (
              <p className="mt-2 text-lg font-bold text-stone-900">
                พีคชั่วโมง {peakHour.hour}:00–{peakHour.hour + 1}:00 — {peakHour.orderCount} บิล
              </p>
            )}
            <div className="mt-4 flex h-28 items-end gap-0.5">
              {data.ordersByHour.map((h) => {
                const max = Math.max(1, ...data.ordersByHour.map((x) => x.orderCount));
                const pct = (h.orderCount / max) * 100;
                return (
                  <div
                    key={h.hour}
                    title={`${h.hour}:00 — ${h.orderCount} บิล`}
                    className="min-w-0 flex-1 rounded-t bg-orange-400/90 hover:bg-orange-500"
                    style={{ height: `${Math.max(4, pct)}%` }}
                  />
                );
              })}
            </div>
            <p className="mt-1 text-center text-[10px] text-stone-400">0–23 น. (แท่ง = สัดส่วนต่อพีคในช่วงที่เลือก)</p>
          </section>

          <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm lg:col-span-2">
            <h3 className="text-sm font-bold text-stone-500">เมนูขายดี (จำนวนจาน/แก้ว)</h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <thead>
                  <tr className="border-b border-stone-100 text-xs text-stone-500">
                    <th className="py-2 pr-2">#</th>
                    <th className="py-2 pr-2">เมนู</th>
                    <th className="py-2 pr-2 text-right">จำนวน</th>
                    <th className="py-2 text-right">รายได้รวม</th>
                  </tr>
                </thead>
                <tbody>
                  {data.topMenus.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-stone-400">
                        ไม่มีข้อมูลในช่วงนี้
                      </td>
                    </tr>
                  ) : (
                    data.topMenus.map((m, i) => (
                      <tr key={m.menuItemId} className="border-b border-stone-50">
                        <td className="py-2 pr-2 text-stone-400">{i + 1}</td>
                        <td className="py-2 pr-2 font-medium">{m.name}</td>
                        <td className="py-2 pr-2 text-right tabular-nums">{m.quantity}</td>
                        <td className="py-2 text-right tabular-nums font-semibold text-emerald-800">
                          {formatCurrency(m.revenue)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
