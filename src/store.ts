// State of each received email (processed_emails): what was done, what failed and is retried.
import { logger } from '@duckpage/famulus';
import { and, eq, gte, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm';
import { processedEmails as emails } from './schema';

// Rows changed by an update or a delete (better-sqlite3 reports `changes`).
const changed = (res: any) => Number(res?.changes ?? res?.rowCount ?? 0);
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

export enum EmailStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
  SKIPPED = 'skipped',
}

export class EmailStore {
  MAX_RETRIES = 5;
  PROCESSING_TIMEOUT_MINUTES = 10;
  private ready: Promise<void> | null = null;

  /** `db` is the core's Drizzle instance (ctx.db); the table comes from this module's migrations. */
  constructor(private db: any) {}

  // The emails a previous process left half done (the table itself is created by the migrations).
  init(): Promise<void> {
    if (!this.ready) {
      this.ready = (async () => {
        const res = await this.db.update(emails)
          .set({ status: EmailStatus.FAILED, errorMessage: 'interrupted by a restart', updatedAt: new Date() })
          .where(eq(emails.status, EmailStatus.PROCESSING));
        if (changed(res)) logger.warning(`email: ${changed(res)} email(s) left 'processing' by a restart marked as failed`);
      })();
      this.ready.catch(() => { this.ready = null; }); // retry on the next call
    }
    return this.ready;
  }

  async insertEmail(email: any): Promise<void> {
    await this.db.insert(emails).values({
      uid: email.uid,
      messageId: email.messageId ?? null,
      sender: email.fromAddr,
      recipient: email.toAddr,
      subject: email.subject,
      receivedAt: email.date == null ? null : String(email.date),
      status: EmailStatus.PENDING,
    }).onConflictDoNothing({ target: emails.uid });
  }

  async updateStatus(uid: number, status: EmailStatus, error?: string): Promise<void> {
    await this.db.update(emails).set({ status, errorMessage: error || null, updatedAt: new Date() }).where(eq(emails.uid, uid));
  }

  async markProcessing(uid: number): Promise<void> {
    await this.db.update(emails).set({ status: EmailStatus.PROCESSING, errorMessage: null, updatedAt: new Date() }).where(eq(emails.uid, uid));
  }

  async markFailed(uid: number, error: string): Promise<void> {
    await this.db.update(emails)
      .set({ status: EmailStatus.FAILED, errorMessage: error, retryCount: sql`${emails.retryCount} + 1`, updatedAt: new Date() })
      .where(eq(emails.uid, uid));
  }

  async markSkipped(uid: number, reason: string): Promise<void> {
    await this.db.update(emails).set({ status: EmailStatus.SKIPPED, errorMessage: reason, updatedAt: new Date() }).where(eq(emails.uid, uid));
  }

  async getStatus(uid: number): Promise<EmailStatus | null> {
    const [row] = await this.db.select({ status: emails.status }).from(emails).where(eq(emails.uid, uid));
    return row ? (row.status as EmailStatus) : null;
  }

  async saveAiAnalysis(uid: number, analysis: string, jsonData?: string): Promise<void> {
    const now = new Date();
    await this.db.update(emails)
      .set({ aiAnalysis: analysis, aiJsonData: jsonData || null, processedAt: now, status: EmailStatus.COMPLETED, updatedAt: now })
      .where(eq(emails.uid, uid));
  }

  // Failed emails still worth a retry; emails stuck in 'processing' past the timeout count as failed.
  async getFailedUids(): Promise<number[]> {
    await this.db.update(emails)
      .set({ status: EmailStatus.FAILED, errorMessage: 'timeout: stuck in processing', updatedAt: new Date() })
      .where(and(eq(emails.status, EmailStatus.PROCESSING), lt(emails.updatedAt, minutesAgo(this.PROCESSING_TIMEOUT_MINUTES))));
    const rows = await this.db.select({ uid: emails.uid }).from(emails)
      .where(and(eq(emails.status, EmailStatus.FAILED), lt(emails.retryCount, this.MAX_RETRIES)));
    return rows.map((r: any) => r.uid);
  }

  async getAbandonedUids(): Promise<number[]> {
    const rows = await this.db.select({ uid: emails.uid }).from(emails)
      .where(and(eq(emails.status, EmailStatus.FAILED), gte(emails.retryCount, this.MAX_RETRIES)));
    return rows.map((r: any) => r.uid);
  }

  async cleanupOldRecords(days: number): Promise<number> {
    const res = await this.db.delete(emails).where(and(
      inArray(emails.status, [EmailStatus.COMPLETED, EmailStatus.FAILED, EmailStatus.SKIPPED]),
      isNotNull(emails.processedAt),
      lte(emails.processedAt, minutesAgo(days * 24 * 60)),
    ));
    return changed(res);
  }
}
