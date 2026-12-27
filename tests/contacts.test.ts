import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '@/lib/db';
import { backupDir, createBackup, readBackupFile } from '@/lib/backup';
import { createContact, deleteContact, listContacts, updateContact } from '@/lib/contacts';
import { expectApiError, resetDatabase, seedBase, type Fixture } from './helpers';

let fx: Fixture;
const createdBackups: string[] = [];

beforeAll(async () => {
  // nothing
});

afterAll(async () => {
  await prisma.$disconnect();
});

beforeEach(async () => {
  await resetDatabase();
  fx = await seedBase();
});

afterEach(async () => {
  while (createdBackups.length) {
    const name = createdBackups.pop()!;
    await unlink(path.join(backupDir(), name)).catch(() => undefined);
  }
});

describe('important contacts', () => {
  it('creates, searches, updates and deletes a contact', async () => {
    const created = await createContact({
      name: 'Ramesh Courier Desk', category: 'COURIER', role: 'Pickup contact', company: 'Delhivery',
      phone: '+91 98765 43210', altPhone: '', email: '', notes: 'Evening pickup at 5 pm',
    }, fx.admin);
    expect(created.category).toBe('COURIER');
    expect((await listContacts('ramesh')).items).toHaveLength(1);
    expect((await listContacts('bank')).items).toHaveLength(0);

    const updated = await updateContact(created.id, { phone: '9826011122', category: 'OFFICE' }, fx.manager);
    expect(updated.phone).toBe('9826011122');
    expect(updated.category).toBe('OFFICE');

    await expect(deleteContact(created.id, fx.manager)).resolves.toEqual({ ok: true });
    expect(await prisma.importantContact.count()).toBe(0);
  });

  it('blocks staff from changing contacts and rejects a bad phone number', async () => {
    await expectApiError(
      () => createContact({ name: 'Staff Contact', phone: '9876543210' }, fx.staff),
      'FORBIDDEN', 403,
    );
    await expect(createContact({ name: 'Bad Phone', phone: 'call me' }, fx.admin)).rejects.toThrow();
    expect(await prisma.importantContact.count()).toBe(0);
  });

  it('includes important contacts in a backup file', async () => {
    await createContact({ name: 'Office Landline', category: 'OFFICE', phone: '0731 4000000' }, fx.admin);
    const info = await createBackup();
    createdBackups.push(info.fileName);
    const raw = await readBackupFile(info.fileName);
    const payload = JSON.parse(raw) as { tables: Record<string, unknown[]> };
    expect(payload.tables.importantContact).toHaveLength(1);
  });
});