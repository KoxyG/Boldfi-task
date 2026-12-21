import { NotFoundException } from '@nestjs/common';
import { Prisma, Receivable } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Every write to a receivable or its child rows runs here (§5): one transaction that first locks
 * the receivable row. All ownership, role and status checks use the locked row, so two writes
 * to the same receivable run one after the other and the second sees the first one's result.
 */
export function withLockedReceivable<T>(
  prisma: PrismaService,
  id: string,
  fn: (tx: Prisma.TransactionClient, row: Receivable) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM receivable WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Receivable not found');
      const row = await tx.receivable.findUniqueOrThrow({ where: { id } });
      return fn(tx, row);
    },
    { timeout: 10_000, maxWait: 5_000 },
  );
}
