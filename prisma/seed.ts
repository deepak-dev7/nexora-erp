import { addDays, addHours, startOfDay, subDays } from 'date-fns';
import bcrypt from 'bcryptjs';
import type { Customer, Product, Supplier, User } from '#prisma-client';
import { resolve } from 'node:path';
import { roles, roleNames, methods, expenseCategories } from '../shared/contracts';
import { saleTotals } from '../shared/format';
import { audit, openDatabase, createWriter, invariant, type DB } from '../electron/services/database';
import { moveStock } from '../electron/services/catalog';
import { recordSale, receivePurchase } from '../electron/services/transactions';

const collections = [
  ['Coffee & Tea', 'House Blend Coffee', 'Vanilla Cold Brew', 'Masala Chai', 'Earl Grey Tea', 'Matcha Powder'],
  ['Pantry', 'Wildflower Honey', 'Artisan Granola', 'Sourdough Crackers', 'Raw Almonds', 'Extra Virgin Olive Oil'],
  ['Beverages', 'Sparkling Lime Water', 'Ginger Kombucha', 'Mango Nectar', 'Orange Press', 'Oat Milk'],
  ['Home & Living', 'Stoneware Mug', 'Bamboo Tray', 'Beeswax Candle', 'Linen Kitchen Towel', 'Reed Diffuser'],
  ['Stationery', 'Dot Grid Notebook', 'Graphite Pencil Set', 'Desk Planner', 'Washi Tape Set', 'Canvas Pencil Pouch'],
  ['Personal Care', 'Citrus Hand Wash', 'Oat Body Bar', 'Mint Lip Balm', 'Lavender Bath Salts', 'Neem Shampoo Bar'],
];
const names = ['Aarav Mehta', 'Isha Nair', 'Dev Patel', 'Ananya Reddy', 'Kabir Shah', 'Mira Menon', 'Arjun Rao', 'Dia Kapoor', 'Rohan Joshi', 'Sana Thomas', 'Amar Das', 'Nisha Bose', 'Mehul Jain', 'Tara Singh', 'Zoya Khan', 'Neil Verma', 'Ria Kumar', 'Yash Sethi', 'Ira Sinha', 'Kiran Iyer'];
const userData = [
  ['Deepak S.', 'admin@nexora.example'], ['Mira Shah', 'manager@nexora.example'], ['Aarav Rao', 'cashier@nexora.example'],
];
export const demoPassword = 'NexoraDemo!2026';

export async function seedDemo(db: DB, today = new Date()) {
  const existing = await db.setting.findUnique({ where: { id: 1 } });
  if (existing?.demo) return;
  invariant(await db.user.count() === 0, 'Demo data can only be loaded into an empty database.');
  const passwordHash = await bcrypt.hash(demoPassword, 12);
  const periodStart = subDays(startOfDay(today), 39);
  const prices = [64900, 25900, 32900, 45900, 84900, 48900, 38900, 21900, 54900, 129900, 12900, 19900, 18900, 16900, 27900, 69900, 119900, 59900, 47900, 89900, 49900, 26900, 79900, 31900, 59900, 41900, 25900, 17900, 54900, 38900];
  const plan = Array.from({ length: 100 }, (_, i) => {
    const back = Math.floor(Math.pow((99 - i) / 99, 1.75) * 36);
    const hour = 9 + (i % 9);
    const date = new Date(Math.min(addHours(subDays(startOfDay(today), back), hour).getTime(), today.getTime() - (100 - i) * 15_000));
    const indexes = [...new Set([(i * 7 + Math.floor(i / 5)) % 30, (i * 11 + 3) % 30, ...(i % 3 ? [] : [i % 5])])];
    const items = indexes.map((index, row) => ({ index, quantity: 1 + (i + index + row) % 4 }));
    return { date, items };
  }).sort((a, b) => a.date.getTime() - b.date.getTime());

  await createWriter(db)(async tx => {
    const settings = await tx.setting.create({ data: { demo: true, business: 'Nexora Demo Store', address: '42 Market Street, Chennai, Tamil Nadu', contact: 'hello@nexora.example', currency: 'INR', taxBps: 500, prefix: 'NX' } });
    const users: User[] = [];
    for (const [index, code] of roles.entries()) {
      await tx.role.create({ data: { code, label: roleNames[code] } });
      users.push(await tx.user.create({ data: { name: userData[index][0], email: userData[index][1], passwordHash, roleCode: code, mustChange: true, demo: true, createdAt: periodStart } }));
    }
    const [admin, manager, cashier] = users;
    const suppliers: Supplier[] = [];
    for (const [index, name] of ['Brass Leaf Traders', 'Juniper Supply Co.', 'Southline Distribution', 'Good Grain Wholesale', 'Paper & Pine Studio'].entries()) {
      suppliers.push(await tx.supplier.create({ data: { name, contact: names[index], email: 'orders' + index + '@supplier.example', address: (18 + index) + ' Harbor Road, Chennai', phone: '+91 00000 0010' + index, createdAt: periodStart } }));
    }
    const customers: Customer[] = [];
    for (const [index, name] of names.entries()) {
      customers.push(await tx.customer.create({ data: { name, phone: '+91 00000 002' + String(index).padStart(2, '0'), email: 'buyer' + index + '@customer.example', address: (3 + index) + ' Orchard Lane, Chennai', createdAt: periodStart } }));
    }
    const products: Product[] = [];
    for (const [group, [categoryName, ...productNames]] of collections.entries()) {
      const category = await tx.category.create({ data: { name: categoryName, createdAt: periodStart } });
      for (const [position, name] of productNames.entries()) {
        const index = group * 5 + position;
        const price = prices[index];
        const cost = Math.round(price * (53 + index % 12) / 10000) * 100;
        const product = await tx.product.create({ data: { name, categoryId: category.id, supplierId: suppliers[group % 5].id, sku: ['CF', 'PN', 'BV', 'HM', 'ST', 'PC'][group] + '-' + String(101 + position), barcode: String(8901000000000 + index), price, cost, reorderLevel: 8, createdAt: periodStart } });
        const sold = plan.flatMap(sale => sale.items).filter(item => item.index === index).reduce((sum, item) => sum + item.quantity, 0);
        const finalStock = index % 7 === 0 ? index % 5 : 15 + index * 7 % 31;
        products.push(product);
        await moveStock(tx, { productId: product.id, userId: admin.id, kind: 'OPENING', delta: sold + finalStock, note: 'Demo opening balance', createdAt: periodStart });
      }
    }
    for (let index = 0; index < 5; index++) {
      const product = products.find(p => p.supplierId === suppliers[index].id && !['CF-101', 'PN-103', 'BV-105', 'ST-102', 'PC-104'].includes(p.sku))!;
      const purchase = await tx.purchase.create({ data: { number: 'PO-' + String(index + 1).padStart(6, '0'), supplierId: suppliers[index].id, userId: manager.id, total: product.cost * 8, createdAt: addDays(periodStart, 1), items: { create: { productId: product.id, name: product.name, quantity: 8, unitCost: product.cost } } } });
      if (index < 4) await receivePurchase(tx, manager.id, purchase.id, addDays(periodStart, 2));
    }
    await tx.setting.update({ where: { id: 1 }, data: { nextOrder: 6 } });
    for (const [index, sale] of plan.entries()) {
      const subtotal = sale.items.reduce((sum, item) => sum + products[item.index].price * item.quantity, 0);
      const discount = index % 7 === 0 ? 5000 : 0;
      await recordSale(tx, index % 5 === 0 ? admin.id : cashier.id, {
        requestId: crypto.randomUUID(), customerId: index % 4 ? customers[index % 20].id : null, received: true,
        lines: sale.items.map(item => ({ productId: products[item.index].id, quantity: item.quantity })),
        discount, method: methods[(index + Math.floor(index / 4)) % 3],
        expectedTotal: saleTotals(subtotal, discount, settings.taxBps).total,
      }, sale.date);
    }
    const titles = ['Market unit rent', 'Power bill', 'Store team wages', 'Supplier delivery', 'Local flyers', 'Shelf repairs', 'Packing supplies'];
    for (let index = 0; index < 14; index++) {
      const date = subDays(startOfDay(today), index * 2);
      const expense = await tx.expense.create({ data: { title: titles[index % titles.length], category: expenseCategories[index % expenseCategories.length], currency: 'INR', amount: (index % 7 ? 350 + index * 220 : 8200) * 100, method: methods[index % 3], userId: manager.id, date, description: 'Demonstration expense', createdAt: date } });
      await audit(tx, manager.id, 'Recorded expense', 'Expense', expense.id, expense.category, date);
    }
  });
}

if (require.main === module) {
  const db = openDatabase(resolve(process.argv[2] ?? '.local/demo.db'), resolve('prisma/migrations'));
  seedDemo(db).then(() => console.log('Demo database is ready.')).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.$disconnect());
}
