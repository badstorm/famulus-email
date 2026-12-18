// Base for "email -> run in the sender's workspace -> reply" modules: a project implements only its domain logic
// (the abstract hooks below). The core queues and runs the work, keeps the thread as a conversation, and hands the
// finished run back to onRunFinished, also after a restart.
import * as fs from 'fs';
import * as path from 'path';
import { BaseModule, logger, loadAllSkills, userSkillsDir } from '@duckpage/famulus';
import type { ModuleContext, Run, SkillInfo } from '@duckpage/famulus';
import { EmailStatus } from './store';
import type { EmailPipelineContext } from './types';

export type { SkillInfo };

/** What the reply needs from the email, saved next to it as email.json: the run may finish after a restart. */
export interface EmailMeta {
  uid: number;
  messageId: string | null;
  fromAddr: string;
  subject: string;
  /** The thread's Message-IDs, oldest first. */
  references: string[];
}

const META_FILE = 'email.json';

export function slugify(s: string, max = 48): string {
  return (s || 'soggetto')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max) || 'soggetto';
}

// Estrae l'indirizzo da un header "Nome <indirizzo>" (o l'header intero se non nel formato atteso).
/** What afterRun reports when the email does not end as completed. */
export interface AfterRunOutcome {
  status: EmailStatus;
  note?: string;
}

export function senderAddr(fromAddr: string): string {
  const m = (fromAddr || '').match(/<([^>]+)>/);
  return (m ? m[1] : fromAddr || '').trim().toLowerCase();
}

// Estrae il nome visualizzato da un header "Nome <indirizzo>" (stringa vuota se assente).
export function senderDisplayName(fromAddr: string): string {
  const m = (fromAddr || '').match(/^(.*?)\s*<([^>]*)>$/);
  return (m ? m[1] : '').replace(/^"|"$/g, '').trim();
}

/** The Message-IDs an email answers, nearest first: In-Reply-To, then References from the last. */
export function threadKeys(email: { inReplyTo?: string | null; references?: string[] }): string[] {
  const keys = [email.inReplyTo || '', ...[...(email.references || [])].reverse()].map((k) => k.trim()).filter(Boolean);
  return Array.from(new Set(keys));
}

export abstract class EmailRunModule extends BaseModule {
  protected moduleCtx: ModuleContext | null = null;

  // Takes every email that reaches it in the pipeline (after @duckpage/famulus-odoo, priority 10).
  hooks = { 'email.received': (ctx: any) => this.onEmail(ctx) };

  async setup(_config: any, ctx?: ModuleContext): Promise<void> {
    this.moduleCtx = ctx || null;
    if (!ctx?.runs) {
      logger.warning(`${this.name}: the core has no runs (it needs its database): emails are not handled`);
      return;
    }
    // The origin of this module's runs is its name: the finished ones come back here.
    ctx.runs.onFinished(this.name, (run) => this.onRunFinished(run));
    logger.info(`${this.name}: on`);
  }

  /** Contenuto di email.md: generico (metadati + testo + allegati), override-abile se un fork vuole un formato diverso. */
  protected buildEmailMd(email: any): string {
    const lines = [
      `# Email`,
      ``,
      `- **Da**: ${email.fromAddr || ''}`,
      `- **A**: ${email.toAddr || ''}`,
      `- **Oggetto**: ${email.subject || ''}`,
      `- **Data**: ${email.date || ''}`,
      `- **UID**: ${email.uid}`,
      ``,
      `## Testo`,
      ``,
      email.body || '(nessun testo)',
      ``,
    ];
    if (email.attachments?.length) {
      lines.push(`## Allegati`, ``);
      for (const a of email.attachments) {
        lines.push(`- \`${a.filename}\` (${a.size} byte)`);
      }
      lines.push(``, `I file sono in \`attachments/\`.`);
    }
    return lines.join('\n');
  }

  /** The workspace of the email: by default one per sender address. A fork may group by company (CRM lookup). */
  protected workspaceKey(email: any, _clientName: string): string {
    return `email:${senderAddr(email.fromAddr) || 'unknown'}`;
  }

  /** Nome del cliente, che dà il nome alla cartella di lavoro (lookup CRM, dominio, ecc.: a carico del fork). */
  protected abstract resolveClientName(ctx: EmailPipelineContext, email: any): Promise<string>;

  /** Contenuto di AGENTS.md (istruzioni di dominio per l'agente): a carico del fork. */
  protected abstract buildAgentsMd(clientName: string, skills: SkillInfo[]): string;

  /** The run's prompt: a fork names the email's folder and what to produce. */
  protected abstract initialPromptText(emailSlug: string, email: any, clientName: string): string;

  /** Punto di estensione opzionale per scrivere file extra nella cartella di lavoro (es. tool CLI custom). No-op di default. */
  protected async extraProjectFiles(_workspaceDir: string): Promise<void> {
    // no-op
  }

  /** The file, relative to the workspace, where the agent writes its reply: it becomes the run's answer. None by default. */
  protected answerFile(_emailSlug: string): string | undefined {
    return undefined;
  }

  /**
   * After a run that ended well (the reply, Odoo...): no-op by default. A throw marks the email failed, to retry; an
   * outcome with a status (e.g. skipped: the owner did not approve the reply) is recorded as the email's state.
   */
  protected async afterRun(_run: Run, _emailDir: string, _email: EmailMeta): Promise<AfterRunOutcome | void> {
    // no-op
  }

  async onEmail(ctx: EmailPipelineContext): Promise<void> {
    const runs = this.moduleCtx?.runs;
    if (!runs || ctx.handled) return;
    const email = ctx.email as any;

    const clientName = await this.resolveClientName(ctx, email);
    const workspace = await runs.workspaces.get(this.workspaceKey(email, clientName), { name: clientName });
    const stamp = (email.date ? new Date(email.date) : new Date())
      .toISOString()
      .replace(/[-:]/g, '')
      .slice(0, 15);
    const emailSlug = `email-${stamp}-${email.uid}-${slugify(email.subject)}`;
    const emailDir = path.join(workspace.path, emailSlug);

    try {
      // 1) the workspace's own files, rewritten at every email (idempotent); the harness reads the skills in place
      fs.writeFileSync(path.join(workspace.path, 'AGENTS.md'), this.buildAgentsMd(clientName, loadAllSkills(userSkillsDir())));
      await this.extraProjectFiles(workspace.path);

      // 2) the email in a folder of its own
      fs.mkdirSync(path.join(emailDir, 'attachments'), { recursive: true });
      for (const f of fs.readdirSync(ctx.inputDir)) {
        const src = path.join(ctx.inputDir, f);
        if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(emailDir, 'attachments', f));
      }
      fs.writeFileSync(path.join(emailDir, 'email.md'), this.buildEmailMd(email));
      const meta: EmailMeta = {
        uid: email.uid, messageId: email.messageId || null, fromAddr: email.fromAddr || '', subject: email.subject || '',
        references: [...(email.references || []), ...(email.inReplyTo && !(email.references || []).includes(email.inReplyTo) ? [email.inReplyTo] : [])],
      };
      fs.writeFileSync(path.join(emailDir, META_FILE), JSON.stringify(meta, null, 2));

      // 3) the thread is the conversation: a reply finds the one its earlier messages started
      const conversation = (await runs.conversations.find(workspace, threadKeys(email)))
        || await runs.conversations.get(workspace, email.messageId || `uid:${email.uid}`, { title: email.subject || undefined });

      // 4) the run: queued, executed by the core; the reply leaves from onRunFinished
      const id = await runs.request({
        workspace, conversation, origin: this.name, ref: String(email.uid),
        prompt: this.initialPromptText(emailSlug, email, clientName),
        title: `Email from ${clientName}: ${email.subject || 'no subject'}`,
        files: emailSlug,
        requester: `email:${senderAddr(email.fromAddr) || 'unknown'}`,
        principal: 'owner',
        answerFile: this.answerFile(emailSlug),
      });

      ctx.handled = true;
      ctx.handlerName = this.name;
      ctx.note = `run ${id} in ${workspace.name}/${emailSlug}`;
      logger.info(`${this.name}: email UID ${email.uid} -> ${ctx.note}`);
    } catch (exc: any) {
      // Not handled: the email is marked failed and retried.
      logger.error(`${this.name}: errore su email UID ${email.uid}: ${exc?.message}`);
      throw exc;
    }
  }

  /** A finished run of this module: the reply when it is done, a retry of the email otherwise. */
  async onRunFinished(run: Run): Promise<void> {
    const uid = Number(run.ref);
    const emailDir = path.join(run.workspace.path, run.files || '');
    const store = (this.moduleCtx?.modules.get('imap') as any)?.store ?? null;
    let meta: EmailMeta | null = null;
    try {
      meta = JSON.parse(fs.readFileSync(path.join(emailDir, META_FILE), 'utf8'));
    } catch {
      logger.error(`${this.name}: run ${run.id}: ${META_FILE} not found in ${emailDir}`);
    }
    if (run.status !== 'done' || !meta) {
      const reason = run.status !== 'done' ? `run ${run.id} ${run.status}: ${run.error || ''}` : `run ${run.id}: ${META_FILE} missing`;
      if (store && Number.isFinite(uid)) await store.markFailed(uid, reason);
      logger.warning(`${this.name}: email UID ${run.ref} not answered (${reason})`);
      return;
    }
    try {
      const outcome = await this.afterRun(run, emailDir, meta);
      if (store) await store.updateStatus(uid, outcome?.status ?? EmailStatus.COMPLETED, outcome?.note ?? `run ${run.id} done`);
    } catch (exc: any) {
      logger.error(`${this.name}: email UID ${uid} after run ${run.id}: ${exc?.message || exc}`);
      if (store) await store.markFailed(uid, String(exc?.message || exc));
    }
  }
}
