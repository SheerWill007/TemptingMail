/**
 * Regression tests for messages and timings that used to lose mail or hide content.
 * Needs a migrated database: TEST_DATABASE_URL=postgresql://... npm run test:integration
 */
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)('mail edge cases (integration)', async () => {
  if (!databaseUrl) return;
  process.env.DATABASE_URL = databaseUrl;
  process.env.REALTIME_PG_NOTIFY = 'false';

  const { createApp } = await import('../../src/api/app.js');
  const { markRead, storeIncomingMessage } = await import('../../src/services/mailStore.js');
  const { prisma } = await import('../../src/lib/prisma.js');

  const app = createApp();
  const prefix = `edge-${Date.now()}`;
  const address = (name: string) => `${prefix}-${name}@mail.test`;
  const message = (...lines: string[]) => Buffer.from(lines.join('\r\n'));

  afterAll(async () => {
    await prisma.mailbox.deleteMany({ where: { address: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it('stores messages containing NUL characters, which Postgres text columns reject', async () => {
    const raw = message(
      'From: =?utf-8?Q?Al=00ice?= <a@example.com>',
      'Subject: =?utf-8?Q?Nul=00l?=',
      'Content-Type: text/plain; charset=utf-8',
      'Content-Transfer-Encoding: quoted-printable',
      '',
      'be=00fore',
    );
    await storeIncomingMessage(raw, [address('nul')]);

    const { body } = await request(app).get(`/api/mailboxes/${prefix}-nul`);
    expect(body.messages[0]).toMatchObject({ subject: 'Null', preview: 'before' });
    expect(body.messages[0].from).toContain('Alice');
  });

  it('lists related attachments the HTML never references as downloadable files', async () => {
    const part = (type: string, cid: string, filename: string) => [
      '--b',
      `Content-Type: ${type}; name="${filename}"`,
      `Content-ID: <${cid}>`,
      `Content-Disposition: attachment; filename="${filename}"`,
      'Content-Transfer-Encoding: base64',
      '',
      'aGVsbG8=',
    ];
    const raw = message(
      'From: a@example.com',
      'Subject: Invoice',
      'MIME-Version: 1.0',
      'Content-Type: multipart/related; boundary="b"',
      '',
      '--b',
      'Content-Type: text/html',
      '',
      '<p>See attached <img src="cid:logo@x"></p>',
      ...part('image/png', 'logo@x', 'logo.png'),
      ...part('application/pdf', 'invoice@x', 'invoice.pdf'),
      '--b--',
      '',
    );
    const { ids } = await storeIncomingMessage(raw, [address('related')]);

    const inbox = await request(app).get(`/api/mailboxes/${prefix}-related`);
    expect(inbox.body.messages[0].hasAttachments).toBe(true);
    const detail = await request(app).get(`/api/mailboxes/${prefix}-related/messages/${ids[0]}`);
    expect(detail.body.attachments.map((a: { filename: string; inline: boolean }) => [a.filename, a.inline])).toEqual([
      ['logo.png', true],
      ['invoice.pdf', false],
    ]);
  });

  it('delivers concurrent messages to the same recipients in any order without deadlocking', async () => {
    const raw = message('From: a@example.com', 'Subject: Race', '', 'x');
    const recipients = Array.from({ length: 8 }, (_, i) => address(`race${i}`));
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) => storeIncomingMessage(raw, i % 2 ? recipients : [...recipients].reverse())),
    );
    expect(results.filter((r) => r.status === 'rejected')).toEqual([]);
  });

  it('ignores marking a message read after it was deleted', async () => {
    await expect(markRead('already-deleted')).resolves.toBeUndefined();
  });
});
