import { z } from 'zod';

import { currencies, expenseCategories, maximumMoney, maximumStock, methods, reportTypes, roles } from './business';
export * from './business';

const id = z.string().min(1).max(64);
const name = z.string().trim().min(1).max(120);
const short = z.string().trim().max(120);
const long = z.string().trim().max(600);
const email = z.email().trim().max(160).transform(value => value.toLowerCase());
const optionalEmail = z.union([email, z.literal('')]);
const password = z.string().min(10).max(72).refine(value => new TextEncoder().encode(value).length <= 72, 'Use at most 72 password bytes.');
const amount = z.number().int().min(0).max(maximumMoney);
const quantity = z.number().int().min(1).max(10_000);
const date = z.iso.date().refine(value => Number(value.slice(0, 4)) >= 1900, 'Choose a date from 1900 onward.');
const empty = z.object({});
const contact = z.object({ id: id.optional(), name, phone: short, email: optionalEmail, address: long });
const saleLine = z.object({ productId: id, quantity });
const range = z.object({ from: date, to: date }).refine(value => value.from <= value.to, 'The end date must follow the start date.');
const listSales = z.object({ from: date, to: date, search: short }).refine(value => value.from <= value.to, 'The end date must follow the start date.');
const settings = z.object({
  business: name, address: long, contact: short, currency: z.enum(currencies),
  taxBps: z.number().int().min(0).max(10_000), prefix: z.string().trim().regex(/^[A-Z0-9]{1,10}$/),
  theme: z.enum(['light', 'dark']), aiEndpoint: z.url().max(300), aiModel: name,
  aiKey: z.string().trim().max(512).optional(), clearKey: z.boolean().optional(),
});

export const schemas = {
  'auth:status': empty,
  'auth:setup': z.object({ name, email, password }),
  'auth:login': z.object({ email, password: z.string().min(1).max(72) }),
  'auth:logout': empty,
  'auth:password': z.object({ current: z.string().min(1).max(72), password }),
  'app:reference': empty,
  'app:theme': z.object({ theme: z.enum(['light', 'dark']) }),
  'dashboard:read': range,
  'catalog:products': empty,
  'catalog:save': z.object({
    id: id.optional(), name, sku: z.string().trim().min(1).max(40).transform(value => value.toUpperCase()),
    barcode: short, categoryId: id, supplierId: id.nullable(), cost: amount, price: amount,
    opening: z.number().int().min(0).max(maximumStock), reorderLevel: z.number().int().min(0).max(maximumStock),
  }),
  'catalog:archive': z.object({ id, archived: z.boolean() }),
  'catalog:category': z.object({ name }),
  'catalog:stock': z.object({ id, delta: z.number().int().min(-maximumStock).max(maximumStock).refine(value => value !== 0, 'Enter a nonzero adjustment.'), note: name }),
  'catalog:movements': z.object({ id }),
  'customers:list': empty,
  'customers:save': contact,
  'customers:archive': z.object({ id, archived: z.boolean() }),
  'customers:detail': z.object({ id }),
  'suppliers:list': empty,
  'suppliers:save': contact.extend({ contact: short }),
  'suppliers:archive': z.object({ id, archived: z.boolean() }),
  'suppliers:detail': z.object({ id }),
  'sales:checkout': z.object({
    requestId: z.uuid(), customerId: id.nullable(), lines: z.array(saleLine).min(1).max(100), discount: amount,
    method: z.enum(methods), expectedTotal: amount, received: z.literal(true),
  }),
  'sales:list': listSales,
  'sales:detail': z.object({ id }),
  'sales:invoice': z.object({ id, print: z.boolean() }),
  'sales:export': listSales,
  'sales:cancel': z.object({ id, reason: name }),
  'purchases:list': empty,
  'purchases:create': z.object({ supplierId: id, lines: z.array(saleLine.extend({ unitCost: amount })).min(1).max(100) }),
  'purchases:receive': z.object({ id }),
  'expenses:list': range,
  'expenses:create': z.object({ title: name, category: z.enum(expenseCategories), amount: amount.min(1), date, description: long, method: z.enum(methods) }),
  'reports:read': range.safeExtend({ type: z.enum(reportTypes) }),
  'reports:export': range.safeExtend({ type: z.enum(reportTypes), format: z.enum(['csv', 'print']) }),
  'users:list': empty,
  'users:save': z.object({ id: id.optional(), name, email, roleCode: z.enum(roles), password: password.optional() }),
  'users:archive': z.object({ id, archived: z.boolean() }),
  'settings:read': empty,
  'settings:save': settings,
  'settings:backup': empty,
  'audit:list': empty,
  'ai:sessions': empty,
  'ai:history': z.object({ id }),
  'ai:ask': z.object({ id: id.optional(), question: z.string().trim().min(1).max(1200) }),
};

export type Channel = keyof typeof schemas;
export type Input<C extends Channel> = z.input<typeof schemas[C]>;
export type Parsed<C extends Channel> = z.output<typeof schemas[C]>;
export type Result<T> = { ok: true; data: T } | { ok: false; error: string };
