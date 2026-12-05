import { type Parsed, maximumStock } from '../../shared/contracts';
import { audit, invariant, type DB, type Tx, type createWriter } from './database';
import type { MovementKind } from '#prisma-client';

export async function moveStock(db: Tx, input: {
  productId: string; userId: string; kind: MovementKind; delta: number; note: string;
  saleId?: string; purchaseId?: string; createdAt?: Date;
}) {
  const product = await db.product.findUniqueOrThrow({ where: { id: input.productId } });
  const balance = product.stock + input.delta;
  invariant(balance >= 0, 'Insufficient stock for ' + product.name + '. Available: ' + product.stock + '.');
  invariant(balance <= maximumStock, 'The stock limit has been reached for ' + product.name + '.');
  const result = await db.product.updateMany({ where: { id: product.id, stock: product.stock }, data: { stock: balance } });
  invariant(result.count === 1, 'Stock changed during the operation. Try again.');
  await db.stockMovement.create({ data: { ...input, balance } });
}

export function catalog(db: DB, write: ReturnType<typeof createWriter>) {
  async function products(cashier: boolean) {
    const records = await db.product.findMany({
      where: cashier ? { archivedAt: null } : undefined,
      include: { category: true, supplier: { select: { id: true, name: true } } },
      orderBy: { name: 'asc' },
    });
    return records.map(p => ({ ...p, cost: cashier ? null : p.cost, supplierId: cashier ? null : p.supplierId, supplier: cashier ? null : p.supplier }));
  }

  async function save(userId: string, { id, opening, barcode, ...fields }: Parsed<'catalog:save'>) {
    return write(async tx => {
      if (fields.supplierId) {
        const supplier = await tx.supplier.findUnique({ where: { id: fields.supplierId } });
        const previous = id ? await tx.product.findUnique({ where: { id } }) : null;
        invariant(supplier && (!supplier.archivedAt || previous?.supplierId === supplier.id), 'Choose an active supplier.');
      }
      const data = { ...fields, barcode: barcode || null };
      const product = id
        ? await tx.product.update({ where: { id }, data })
        : await tx.product.create({ data });
      if (!id && opening > 0) await moveStock(tx, { productId: product.id, userId, kind: 'OPENING', delta: opening, note: 'Opening balance' });
      await audit(tx, userId, id ? 'Updated product' : 'Created product', 'Product', product.id, product.sku);
      return { id: product.id };
    });
  }

  async function archive(userId: string, { id, archived }: Parsed<'catalog:archive'>) {
    return write(async tx => {
      await tx.product.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await audit(tx, userId, archived ? 'Archived product' : 'Restored product', 'Product', id);
    });
  }

  async function stock(userId: string, { id, delta, note }: Parsed<'catalog:stock'>) {
    return write(async tx => {
      const product = await tx.product.findUniqueOrThrow({ where: { id } });
      invariant(!product.archivedAt, 'Restore this product before adjusting stock.');
      await moveStock(tx, { productId: id, userId, delta, note, kind: 'ADJUSTMENT' });
      await audit(tx, userId, 'Adjusted stock', 'Product', id, String(delta) + ' · ' + note);
    });
  }

  return {
    products, save, archive, stock,
    movements: (id: string) => db.stockMovement.findMany({ where: { productId: id }, include: { user: { select: { name: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    category: (userId: string, name: string) => write(async tx => {
      const previous = await tx.category.findMany({ select: { name: true } });
      invariant(!previous.some(category => category.name.toLowerCase() === name.toLowerCase()), 'A category with this name already exists.');
      const category = await tx.category.create({ data: { name } });
      await audit(tx, userId, 'Created category', 'Category', category.id, name);
      return category;
    }),
  };
}
