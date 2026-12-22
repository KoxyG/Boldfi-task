import { NotFoundException } from '@nestjs/common';
import { Prisma, Receivable } from '@prisma/client';
import { Idempotency, runIdempotent } from '../idempotency/idempotency';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Every write to a receivable or its child rows runs here (§5): one transaction that first locks
 * the receivable row. All ownership, role and status checks use the locked row, so two writes
 * to the same receivable run one after the other and the second sees the first one's result.
 * With an Idempotency-Key the key is claimed before the lock, so a retry replays instead of
 * waiting on the lock and failing the status check (idempotency design §5.3).
 */
export function withLockedReceivable<T>(
  prisma: PrismaService,
  id: string,
  fn: (tx: Prisma.TransactionClient, row: Receivable) => Promise<T>,
  idem?: Idempotency,
): Promise<T> {
  return prisma.$transaction(
    (tx) =>
      runIdempotent(tx, idem, async () => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM receivable WHERE id = ${id}::uuid FOR UPDATE`;
        if (locked.length === 0) throw new NotFoundException('Receivable not found');
        const row = await tx.receivable.findUniqueOrThrow({ where: { id } });
        return fn(tx, row);
      }),
    { timeout: 10_000, maxWait: 5_000 },
  );
}
