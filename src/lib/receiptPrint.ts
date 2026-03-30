import { formatCurrency } from './utils';

export type ReceiptLine = {
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
};

export type ReceiptOrderInput = {
  id: string;
  tableName?: string;
  createdAt: string | null;
  items: ReceiptLine[];
  subtotal: number;
  discount: number;
  total: number;
  paymentMethod?: string;
  orderChannel?: 'dine_in' | 'delivery';
};

export type ShopReceiptConfig = {
  name: string;
  address: string;
  taxId: string;
  phone: string;
};

export function getShopReceiptConfig(): ShopReceiptConfig {
  return {
    name: (import.meta.env.VITE_SHOP_NAME as string) || 'Croco Hill',
    address: (import.meta.env.VITE_SHOP_ADDRESS as string) || '',
    taxId: (import.meta.env.VITE_SHOP_TAX_ID as string) || '',
    phone: (import.meta.env.VITE_SHOP_PHONE as string) || '',
  };
}

/** ภาษีรวมในราคา (VAT 7%) */
function vatFromInclusive(total: number): { base: number; vat: number } {
  const base = total / 1.07;
  const vat = total - base;
  return { base, vat };
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildReceiptHtml(
  order: ReceiptOrderInput,
  kind: 'abbrev' | 'full',
  shop: ShopReceiptConfig
): string {
  const when = order.createdAt
    ? new Date(order.createdAt).toLocaleString('th-TH', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '';
  const channel =
    order.orderChannel === 'delivery' ? 'เดลิเวอรี' : 'หน้าร้าน';
  const pay =
    order.paymentMethod === 'promptpay'
      ? 'PromptPay'
      : order.paymentMethod === 'cash'
        ? 'เงินสด'
        : order.paymentMethod ?? '—';

  const linesHtml = order.items
    .map(
      (l) =>
        `<tr><td>${esc(l.name)}</td><td style="text-align:center">${l.quantity}</td><td style="text-align:right">${formatCurrency(l.unitPrice)}</td><td style="text-align:right">${formatCurrency(l.totalPrice)}</td></tr>`
    )
    .join('');

  const { base, vat } = vatFromInclusive(order.total);

  const fullBlock =
    kind === 'full'
      ? `<div class="box" style="margin-top:10px;font-size:11px;line-height:1.5">
          <strong>ใบกำกับภาษีอย่างเต็มอุปกรณ์</strong><br/>
          ${shop.taxId ? `เลขประจำตัวผู้เสียภาษี: ${esc(shop.taxId)}<br/>` : ''}
          ฐานภาษี (ประมาณ): ${formatCurrency(base)}<br/>
          ภาษีมูลค่าเพิ่ม 7%: ${formatCurrency(vat)}<br/>
          <span style="color:#666">ยอดขายรวมภาษีแล้วตามที่แสดงด้านบน</span>
        </div>`
      : `<div class="box" style="margin-top:8px;font-size:11px;color:#444">
          ใบกำกับภาษีอย่างย่อ — ข้อมูลร้านครบถ้วนในแบบเต็มเมื่อต้องการ
        </div>`;

  return `<!DOCTYPE html><html lang="th"><head><meta charset="utf-8"/><title>ใบเสร็จ</title>
  <style>
    body{font-family:'Sarabun',Tahoma,sans-serif;padding:16px;max-width:400px;margin:0 auto;color:#111;font-size:13px}
    h1{font-size:16px;margin:0 0 4px}
    .muted{color:#666;font-size:11px}
    table{width:100%;border-collapse:collapse;margin:10px 0}
    th,td{padding:4px 2px;border-bottom:1px solid #ddd;font-size:12px}
    th{text-align:left;font-size:11px;color:#555}
    .tot{font-size:13px;margin-top:8px}
    .box{border:1px solid #ccc;border-radius:6px;padding:8px}
  </style></head><body>
    <h1>${esc(shop.name)}</h1>
    <div class="muted">${esc(shop.address)}</div>
    ${shop.phone ? `<div class="muted">โทร ${esc(shop.phone)}</div>` : ''}
    <div class="box" style="margin-top:10px">
      <div><strong>เลขที่</strong> ${esc(order.id.slice(0, 8))}…</div>
      <div><strong>โต๊ะ / อ้างอิง</strong> ${esc(order.tableName ?? '—')}</div>
      <div><strong>เวลา</strong> ${esc(when)}</div>
      <div><strong>ช่องทาง</strong> ${esc(channel)} · <strong>ชำระ</strong> ${esc(pay)}</div>
    </div>
    <table><thead><tr><th>รายการ</th><th>จำนวน</th><th>ต่อหน่วย</th><th>รวม</th></tr></thead><tbody>${linesHtml}</tbody></table>
    <div class="tot">ยอดก่อนส่วนลด ${formatCurrency(order.subtotal)}</div>
    <div class="tot">ส่วนลด −${formatCurrency(order.discount)}</div>
    <div class="tot"><strong>รวมทั้งสิ้น ${formatCurrency(order.total)}</strong></div>
    ${fullBlock}
    <p class="muted" style="margin-top:16px;text-align:center">ขอบคุณที่ใช้บริการ</p>
  </body></html>`;
}

/**
 * พิมพ์ผ่าน iframe ในแท็บเดียวกัน — หลีกเลี่ยง (1) window.open + noopener ที่คืนค่า null
 * (2) การเปิดป๊อปอัปหลัง await ที่ถูกบล็อกเป็นสแปม
 */
export function openReceiptPrint(order: ReceiptOrderInput, kind: 'abbrev' | 'full', shop?: ShopReceiptConfig): void {
  const cfg = shop ?? getShopReceiptConfig();
  const html = buildReceiptHtml(order, kind, cfg);
  const iframe = document.createElement('iframe');
  iframe.setAttribute(
    'style',
    'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  );
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = iframe.contentDocument;
  if (!win || !doc) {
    iframe.remove();
    alert('พิมพ์ใบเสร็จไม่สำเร็จ — ลองใหม่อีกครั้ง');
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const cleanup = () => {
    iframe.remove();
  };
  const doPrint = () => {
    try {
      win.focus();
      win.print();
    } finally {
      setTimeout(cleanup, 800);
    }
  };
  setTimeout(doPrint, 150);
}
