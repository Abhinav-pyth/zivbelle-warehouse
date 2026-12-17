import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { jsonError, readJson } from '@/lib/http';
import { checkBankStatement } from '@/lib/accounts-extra';

const schema = z.object({
  bankAccountId: z.string().trim().min(1),
  csv: z.string().min(1).max(2_000_000),
});

export async function POST(request: Request) {
  try {
    await requireApiUser(request, { permission: 'reports.financial' });
    const body = schema.parse(await readJson(request));
    const result = await checkBankStatement(body.bankAccountId, body.csv);
    return NextResponse.json(result);
  } catch (error) {
    return jsonError(error);
  }
}
