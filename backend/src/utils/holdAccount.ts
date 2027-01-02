// Added for Mistwarden on 2027-01-01.
import type { Prisma } from '@prisma/client';

/** The account was deleted while its own request was on the way: answered 401, as its next request is. */
export class AccountGoneError extends Error {
  constructor() {
    super('Your account was deleted.');
  }
}

/**
 * Keep an account from being deleted until the transaction ends. Taken before anything else, as deleting an account takes
 * it (services/accountDeletion.ts): a join held its invitation and then waited for the account its new membership names,
 * while the deletion held the account and waited for the invitation, and PostgreSQL ended one of the two.
 * False for an account that is gone.
 */
export async function holdAccount(tx: Prisma.TransactionClient, userId: string): Promise<boolean> {
  return (await tx.$queryRaw<unknown[]>`SELECT 1 FROM "User" WHERE id = ${userId} FOR KEY SHARE`).length > 0;
}
