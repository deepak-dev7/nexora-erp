export function money(cents: number, currency = 'INR') {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-GB', { style: 'currency', currency }).format(cents / 100);
}

export function toMinor(value: string | number) {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter a valid amount with up to two decimal places.');
  const [whole, fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

export function saleTotals(subtotal: number, discount: number, taxBps: number) {
  const net = subtotal - discount;
  const tax = Math.round(net * taxBps / 10_000);
  return { subtotal, discount, net, tax, total: net + tax };
}

export function paymentName(method: string) {
  return method === 'UPI' ? 'UPI' : method.charAt(0) + method.slice(1).toLowerCase();
}
