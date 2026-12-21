/**
 * Demo data: one user per role plus the organisations they belong to.
 * Idempotent (upserts). Every password comes from SEED_PASSWORD; none is committed.
 * Seed rows are bootstrap data and are not written to the audit log.
 */
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

type Org = { companyName: string; registrationNumber: string; country: string; contactName: string; contactEmail: string };

const org = (companyName: string, registrationNumber: string, country: string, contact: string): Org => ({
  companyName,
  registrationNumber,
  country,
  contactName: contact,
  contactEmail: `${contact.toLowerCase().replace(/\s+/g, '.')}@demo.local`,
});

async function main(): Promise<void> {
  const env = process.env.NODE_ENV;
  if (env !== 'development' && env !== 'test') {
    throw new Error(`Refusing to seed demo users: NODE_ENV must be "development" or "test" (got "${env ?? 'unset'}")`);
  }
  const password = process.env.SEED_PASSWORD ?? '';
  if (password.length < 12) throw new Error('SEED_PASSWORD must be set and at least 12 characters');
  const passwordHash = await bcrypt.hash(password, Number(process.env.BCRYPT_COST ?? 12));

  const byKey = (o: Org) => ({ registrationNumber: o.registrationNumber, country: o.country });

  const o1 = org('Demo Originator One Ltd', 'RC-ORIG-0001', 'NG', 'Ada Obi');
  const o2 = org('Demo Originator Two Ltd', 'RC-ORIG-0002', 'NG', 'Tunde Bello');
  const d1 = org('Demo Debtor Plc', 'RC-DEBT-0001', 'NG', 'Ngozi Eze');
  const p1 = org('Demo Capital Partners', 'RC-FP-0001', 'NG', 'Kemi Ade');
  const p2 = org('Demo Credit Fund', 'RC-FP-0002', 'GB', 'Sam Hart');

  const originator1 = await prisma.originator.upsert({ where: { registrationNumber_country: byKey(o1) }, update: {}, create: o1 });
  const originator2 = await prisma.originator.upsert({ where: { registrationNumber_country: byKey(o2) }, update: {}, create: o2 });
  const debtor1 = await prisma.debtor.upsert({ where: { registrationNumber_country: byKey(d1) }, update: {}, create: d1 });
  const partner1 = await prisma.financingPartner.upsert({ where: { registrationNumber_country: byKey(p1) }, update: {}, create: p1 });
  const partner2 = await prisma.financingPartner.upsert({ where: { registrationNumber_country: byKey(p2) }, update: {}, create: p2 });

  const users: { email: string; role: Role; originatorId?: string; debtorId?: string; financingPartnerId?: string }[] = [
    { email: 'admin@demo.local', role: Role.ADMIN },
    { email: 'originator1@demo.local', role: Role.ORIGINATOR, originatorId: originator1.id },
    { email: 'originator2@demo.local', role: Role.ORIGINATOR, originatorId: originator2.id },
    { email: 'debtor1@demo.local', role: Role.DEBTOR, debtorId: debtor1.id },
    { email: 'partner1@demo.local', role: Role.FINANCING_PARTNER, financingPartnerId: partner1.id },
    { email: 'partner2@demo.local', role: Role.FINANCING_PARTNER, financingPartnerId: partner2.id },
  ];

  for (const u of users) {
    const data = {
      role: u.role,
      passwordHash,
      isActive: true,
      originatorId: u.originatorId ?? null,
      debtorId: u.debtorId ?? null,
      financingPartnerId: u.financingPartnerId ?? null,
    };
    // Never touch an existing user: a re-run must not reset credentials, role or a deactivation.
    await prisma.user.upsert({ where: { email: u.email }, update: {}, create: { email: u.email, ...data } });
  }

  console.log(`Seeded ${users.length} demo users (password from SEED_PASSWORD).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
