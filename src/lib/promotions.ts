/** ใช้เมื่อยังไม่มีเอกสารใน Firestore (หรือโหลดไม่ได้) */
export const DEFAULT_PROMOTIONS: PromotionRule[] = [
  {
    id: 'default-happy-hour',
    name: 'Happy Hour -10%',
    type: 'percent',
    value: 10,
    active: true,
    timeWindows: [{ start: '17:00', end: '20:00' }],
  },
  {
    id: 'default-member',
    name: 'สมาชิก Croco -5%',
    type: 'percent',
    value: 5,
    active: true,
    memberOnly: true,
  },
];

export interface PromotionRule {
  id: string;
  name: string;
  type: 'percent' | 'fixed';
  value: number;
  active: boolean;
  memberOnly?: boolean;
  /** "HH:mm" local time, inclusive start, exclusive end if same day */
  timeWindows?: { start: string; end: string }[];
  daysOfWeek?: number[];
}

function parseHm(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + m;
}

function minutesNow(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

function inTimeWindow(now: Date, tw: { start: string; end: string }): boolean {
  const cur = minutesNow(now);
  const a = parseHm(tw.start);
  const b = parseHm(tw.end);
  if (a <= b) return cur >= a && cur < b;
  return cur >= a || cur < b;
}

export function ruleApplies(rule: PromotionRule, now: Date, isMember: boolean): boolean {
  if (!rule.active) return false;
  if (rule.memberOnly && !isMember) return false;
  if (rule.daysOfWeek?.length && !rule.daysOfWeek.includes(now.getDay())) return false;
  if (rule.timeWindows?.length && !rule.timeWindows.some((tw) => inTimeWindow(now, tw))) return false;
  return true;
}

/** เลือกส่วนลดเดียวที่คุ้มที่สุดจากโปรที่เข้าเงื่อนไข (ไม่ซ้อนหลายโปร) */
export function computePromotionDiscount(
  subtotal: number,
  rules: PromotionRule[],
  now: Date,
  isMember: boolean
): { discount: number; applied: { id: string; name: string; amount: number }[] } {
  const active = rules.filter((r) => ruleApplies(r, now, isMember));
  let best = 0;
  let bestRule: PromotionRule | null = null;

  for (const r of active) {
    let amount = 0;
    if (r.type === 'percent') {
      amount = Math.round((subtotal * r.value) / 100);
    } else {
      amount = Math.min(r.value, subtotal);
    }
    if (amount > best) {
      best = amount;
      bestRule = r;
    }
  }

  if (!bestRule || best <= 0) return { discount: 0, applied: [] };
  return {
    discount: best,
    applied: [{ id: bestRule.id, name: bestRule.name, amount: best }],
  };
}
