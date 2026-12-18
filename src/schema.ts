// The module's table. A change here is followed by `npm run db:generate <name>`, which writes the migration into drizzle/.
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

// Milliseconds since the epoch, read back as a Date.
const time = (name: string) => integer(name, { mode: 'timestamp_ms' });
const now = () => new Date();

/** Every email the module took from the mailbox: what was done, what failed and is retried. */
export const processedEmails = sqliteTable('processed_emails', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  uid: integer('uid').notNull().unique(),
  messageId: text('message_id'),
  sender: text('sender').notNull(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  receivedAt: text('received_at'),
  processedAt: time('processed_at'),
  aiAnalysis: text('ai_analysis'),
  aiJsonData: text('ai_json_data'),
  status: text('status').notNull().default('pending'),
  errorMessage: text('error_message'),
  retryCount: integer('retry_count').notNull().default(0),
  createdAt: time('created_at').notNull().$defaultFn(now),
  updatedAt: time('updated_at').notNull().$defaultFn(now),
}, (t) => [
  index('idx_emails_status').on(t.status),
  index('idx_emails_received').on(t.receivedAt),
  index('idx_emails_sender').on(t.sender),
]);
