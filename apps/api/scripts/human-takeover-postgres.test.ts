import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PostgresStore } from '../src/store-postgres.js';

const DATABASE_URL = 'postgres://xianyu:xianyu_dev_only@127.0.0.1:5432/xianyu_agent';

test('PostgreSQL persists manual takeover and only resumes AI after the idle lease expires', async () => {
  const store = new PostgresStore(DATABASE_URL);
  const admin = await store.createAdmin({
    email: `human-takeover-${randomUUID()}@example.test`,
    passwordHash: 'fixture',
    displayName: 'Human takeover PG',
  });
  const account = await store.createAccount({
    adminId: admin.id,
    platform: 'xianyu',
    sellerRef: `human-takeover-${randomUUID()}`,
  });
  const conversation = await store.createConversation({
    adminId: admin.id,
    accountId: account.id,
    buyerRef: 'buyer-1',
    buyerDisplayName: 'Buyer',
    externalConversationRef: `human-takeover-${randomUUID()}`,
  });
  const base = Date.now();
  try {
    const aiMessage = await store.createMessage({
      adminId: admin.id,
      conversationId: conversation.id,
      direction: 'outbound',
      senderRole: 'agent',
      bodyType: 'text',
      bodyText: 'AI reply',
      source: 'ai',
      createdAt: new Date(base).toISOString(),
    });
    assert.equal(aiMessage.message.handlingMode, 'ai');
    assert.equal((await store.getConversation(admin.id, conversation.id))?.handlingMode, 'ai');

    const humanMessage = await store.createMessage({
      adminId: admin.id,
      conversationId: conversation.id,
      direction: 'outbound',
      senderRole: 'agent',
      bodyType: 'text',
      bodyText: 'Manual reply',
      source: 'human',
      createdAt: new Date(base + 1_000).toISOString(),
    });
    assert.equal(humanMessage.message.handlingMode, 'human');
    assert.equal((await store.getConversation(admin.id, conversation.id))?.handlingMode, 'human');

    const stillActive = await store.resumeAiHandlingIfIdle({
      adminId: admin.id,
      conversationId: conversation.id,
      idleMs: 60_000,
      observedAt: new Date(base + 30_000).toISOString(),
    });
    assert.equal(stillActive, undefined);
    assert.equal((await store.getConversation(admin.id, conversation.id))?.handlingMode, 'human');

    const resumed = await store.resumeAiHandlingIfIdle({
      adminId: admin.id,
      conversationId: conversation.id,
      idleMs: 60_000,
      observedAt: new Date(base + 61_001).toISOString(),
    });
    assert.equal(resumed?.handlingMode, 'ai');
    assert.equal((await store.getConversation(admin.id, conversation.id))?.handlingMode, 'ai');

    const secondHumanMessage = await store.createMessage({
      adminId: admin.id,
      conversationId: conversation.id,
      direction: 'outbound',
      senderRole: 'agent',
      bodyType: 'image',
      bodyText: 'Manual image',
      source: 'human',
      createdAt: new Date(base + 120_000).toISOString(),
    });
    assert.equal(secondHumanMessage.message.handlingMode, 'human');
    assert.equal((await store.getConversation(admin.id, conversation.id))?.handlingMode, 'human');
  } finally {
    const ops = await store.pool.query("select to_regclass('ops.notification_events') as table_name");
    if (ops.rows[0]?.table_name) {
      await store.pool.query('delete from ops.notification_events where account_id=$1', [account.id]);
    }
    await store.pool.query('delete from messages.events where account_id=$1', [account.id]);
    await store.pool.query('delete from messages.messages where account_id=$1', [account.id]);
    await store.pool.query('delete from messages.conversations where account_id=$1', [account.id]);
    await store.pool.query('delete from auth.account_scopes where account_id=$1', [account.id]);
    await store.pool.query('delete from accounts.accounts where id=$1', [account.id]);
    await store.pool.query('delete from auth.admins where id=$1', [admin.id]);
    await store.close();
  }
});
