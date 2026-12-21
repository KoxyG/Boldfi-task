import { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { bearer, DEMO, tokenFor } from './auth';
import { uniq } from './factories';

/** Random amount, so tests don't flag each other as possible duplicates (same debtor, amount and date). */
export const randomAmount = (): string =>
  `${1000 + Math.floor(Math.random() * 9_000_000)}.${String(Math.floor(Math.random() * 100)).padStart(2, '0')}`;

export const newInvoice = (debtorId: string, overrides: Record<string, unknown> = {}) => ({
  debtorId,
  invoiceNumber: `INV-${uniq()}`,
  amount: randomAmount(),
  currency: 'NGN',
  issueDate: '2026-01-10',
  dueDate: '2099-03-10',
  ...overrides,
});

export const newDocument = () => ({
  type: 'INVOICE',
  uri: `https://files.test.local/${uniq()}.pdf`,
  sha256: randomBytes(32).toString('hex'),
});

export const financingPayload = (overrides: Record<string, unknown> = {}) => ({
  advanceAmount: '500.00',
  feeRate: '0.025',
  currency: 'NGN',
  reference: `FIN-${uniq()}`,
  ...overrides,
});

export const settlementPayload = (amountPaid: string, overrides: Record<string, unknown> = {}) => ({
  amountPaid,
  currency: 'NGN',
  paidAt: new Date().toISOString(),
  payerReference: `PAY-${uniq()}`,
  ...overrides,
});

const HAPPY_PATH = ['SUBMITTED', 'UNDER_VERIFICATION', 'VERIFICATION_COMPLETED', 'APPROVED', 'FINANCED'] as const;
type HappyStatus = (typeof HAPPY_PATH)[number];

/** Drives receivables through the API as the demo users. */
export class Receivables {
  constructor(private readonly app: INestApplication) {}

  private api = () => request(this.app.getHttpServer());
  private auth = async (email: string) => bearer(await tokenFor(this.app, email));

  async create(email: string, body: object) {
    return this.api().post('/api/v1/receivables').set(await this.auth(email)).send(body);
  }

  async get(email: string, id: string) {
    return this.api().get(`/api/v1/receivables/${id}`).set(await this.auth(email));
  }

  async list(email: string, query = '') {
    return this.api().get(`/api/v1/receivables${query}`).set(await this.auth(email));
  }

  async patch(email: string, id: string, body: object) {
    return this.api().patch(`/api/v1/receivables/${id}`).set(await this.auth(email)).send(body);
  }

  async addDocument(email: string, id: string, body: object = newDocument()) {
    return this.api().post(`/api/v1/receivables/${id}/documents`).set(await this.auth(email)).send(body);
  }

  async addVerification(id: string, outcome: 'PASSED' | 'FAILED' = 'PASSED') {
    return this.api()
      .post(`/api/v1/receivables/${id}/verifications`)
      .set(await this.auth(DEMO.admin))
      .send({ outcome, findings: 'Checked against the debtor ledger' });
  }

  async move(email: string, id: string, toStatus: string, extra: object = {}) {
    return this.api()
      .post(`/api/v1/receivables/${id}/transitions`)
      .set(await this.auth(email))
      .send({ toStatus, reason: `test move to ${toStatus}`, ...extra });
  }

  /** Creates a DRAFT and returns its id. */
  async createDraft(debtorId: string, owner: string = DEMO.originator1, overrides: Record<string, unknown> = {}): Promise<string> {
    const res = await this.create(owner, newInvoice(debtorId, overrides));
    if (res.status !== 201) throw new Error(`create failed: ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.id;
  }

  /** Moves a DRAFT along the happy path until it reaches `target`. */
  async advanceTo(
    id: string,
    target: HappyStatus,
    opts: { owner?: string; partner?: string; approve?: object } = {},
  ): Promise<void> {
    const owner = opts.owner ?? DEMO.originator1;
    for (const step of HAPPY_PATH) {
      let res: request.Response;
      if (step === 'SUBMITTED') {
        await this.addDocument(owner, id);
        res = await this.move(owner, id, step);
      } else if (step === 'VERIFICATION_COMPLETED') {
        await this.addVerification(id);
        res = await this.move(DEMO.admin, id, step);
      } else if (step === 'APPROVED') {
        res = await this.move(DEMO.admin, id, step, opts.approve ?? {});
      } else if (step === 'FINANCED') {
        res = await this.move(opts.partner ?? DEMO.partner1, id, step, { financing: financingPayload() });
      } else {
        res = await this.move(DEMO.admin, id, step);
      }
      if (res.status !== 200) throw new Error(`${step} failed: ${res.status} ${JSON.stringify(res.body)}`);
      if (step === target) return;
    }
  }
}
