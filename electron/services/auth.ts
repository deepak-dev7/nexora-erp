import bcrypt from 'bcryptjs';
import { roles, roleNames, type Parsed, type Role } from '../../shared/contracts';
import { audit, invariant, type DB, type createWriter } from './database';

const userFields = { id: true, name: true, email: true, roleCode: true, mustChange: true, demo: true, archivedAt: true, createdAt: true } as const;
const dummyHash = bcrypt.hashSync('NoAccountPassword', 12);

export function authentication(db: DB, write: ReturnType<typeof createWriter>, demo: boolean) {
  let userId: string | undefined;
  let failures = 0;
  let retryAt = 0;

  async function current() {
    if (!userId) return null;
    const user = await db.user.findUnique({ where: { id: userId }, select: userFields });
    if (!user || user.archivedAt || !roles.includes(user.roleCode as Role)) return null;
    return { ...user, roleCode: user.roleCode as Role, mustChange: user.mustChange && !(demo && user.demo) };
  }

  async function requireUser(allowed?: readonly Role[]) {
    const user = await current();
    invariant(user, 'Sign in to continue.');
    invariant(!user.mustChange, 'Change your temporary password to continue.');
    invariant(!allowed || allowed.includes(user.roleCode), 'You do not have permission for this action.');
    return user;
  }

  async function status() {
    const [count, user, settings] = await Promise.all([db.user.count(), current(), db.setting.findUnique({ where: { id: 1 } })]);
    return { user, needsSetup: count === 0, demo, theme: settings?.theme ?? 'light' };
  }

  async function setup(input: Parsed<'auth:setup'>) {
    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await write(async tx => {
      invariant(await tx.user.count() === 0, 'An administrator already exists.');
      for (const code of roles) await tx.role.upsert({ where: { code }, create: { code, label: roleNames[code] }, update: {} });
      await tx.setting.upsert({ where: { id: 1 }, create: {}, update: {} });
      const account = await tx.user.create({ data: { name: input.name, email: input.email, passwordHash, roleCode: 'ADMIN' } });
      await audit(tx, account.id, 'Account initialized', 'User', account.id);
      return account;
    });
    userId = user.id;
    return status();
  }

  async function login(input: Parsed<'auth:login'>) {
    invariant(Date.now() >= retryAt, 'Too many failed sign-ins. Try again in 30 seconds.');
    const user = await db.user.findUnique({ where: { email: input.email } });
    const correct = await bcrypt.compare(input.password, user?.passwordHash ?? dummyHash);
    if (!user || !correct || user.archivedAt || (user.demo && !demo)) {
      failures += 1;
      if (failures >= 5) {
        retryAt = Date.now() + 30_000;
        failures = 0;
      }
      invariant(false, 'Invalid email or password.');
    }
    failures = 0;
    retryAt = 0;
    await write(tx => audit(tx, user.id, 'Signed in', 'User', user.id));
    userId = user.id;
    return status();
  }

  async function change(input: Parsed<'auth:password'>) {
    const user = await current();
    invariant(user, 'Sign in to continue.');
    const record = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    invariant(await bcrypt.compare(input.current, record.passwordHash), 'Your current password is incorrect.');
    invariant(input.password !== input.current, 'Choose a different password.');
    const passwordHash = await bcrypt.hash(input.password, 12);
    await write(async tx => {
      const changed = await tx.user.updateMany({ where: { id: user.id, passwordHash: record.passwordHash }, data: { passwordHash, mustChange: false } });
      invariant(changed.count === 1, 'The password has changed. Sign in again.');
      await audit(tx, user.id, 'Changed password', 'User', user.id);
    });
    return status();
  }

  async function save(actor: string, { id, password, ...input }: Parsed<'users:save'>) {
    const passwordHash = password ? await bcrypt.hash(password, 12) : undefined;
    return write(async tx => {
      invariant(id || passwordHash, 'Set a temporary password for the new user.');
      const previous = id ? await tx.user.findUniqueOrThrow({ where: { id } }) : null;
      invariant(id !== actor || (input.roleCode === 'ADMIN' && !passwordHash), 'Use your profile to change your own password. Your administrator role must stay active.');
      const user = id
        ? await tx.user.update({ where: { id }, data: { ...input, ...(passwordHash ? { passwordHash, mustChange: true } : {}) }, select: userFields })
        : await tx.user.create({ data: { ...input, passwordHash: passwordHash!, mustChange: true }, select: userFields });
      await audit(tx, actor, !previous ? 'Created user' : previous.roleCode !== user.roleCode ? 'Changed user role' : 'Updated user', 'User', user.id, user.roleCode);
      return user;
    });
  }

  async function archive(actor: string, { id, archived }: Parsed<'users:archive'>) {
    invariant(id !== actor, 'You cannot archive your own account.');
    return write(async tx => {
      await tx.user.update({ where: { id }, data: { archivedAt: archived ? new Date() : null } });
      await audit(tx, actor, archived ? 'Archived user' : 'Restored user', 'User', id);
    });
  }

  return { status, setup, login, logout: () => { userId = undefined; }, change, requireUser, save, archive,
    list: () => db.user.findMany({ select: userFields, orderBy: { name: 'asc' } }) };
}
