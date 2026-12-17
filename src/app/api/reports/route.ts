import { NextResponse } from 'next/server';
import { requireApiUser } from '@/lib/auth';
import { ApiError, jsonError, parseSearchParams } from '@/lib/http';
import { parseDateRange } from '@/lib/dashboard';
import { generateReportPdf, REPORT_TYPES, runReport } from '@/lib/reports';
import { buildXlsx, toCsv } from '@/lib/tabular';
import { can } from '@/lib/permissions';
import { dateStamp } from '@/lib/numbering';

export const maxDuration = 60;

export async function GET(request: Request) {
  try {
    const user = await requireApiUser(request, { permission: 'reports.read' });
    const q = parseSearchParams(request.url);
    const type = q.get('type', 'inventory-current');
    const meta = REPORT_TYPES.find((r) => r.type === type);
    if (!meta) throw new ApiError(422, `Unknown report type "${type}". Valid types: ${REPORT_TYPES.map((r) => r.type).join(', ')}.`, 'INVALID_REPORT');
    if (meta.financial && !can(user.role, 'reports.financial')) {
      throw new ApiError(403, 'Your role cannot view financial reports.', 'FORBIDDEN');
    }
    const range = parseDateRange(q.get('from'), q.get('to'), 30);
    const report = await runReport(type, { ...range, search: q.get('search') });
    const format = q.get('format', 'json').toLowerCase();
    const base = `zivbelle-${type}-${dateStamp()}`;
    if (format === 'json') return NextResponse.json(report);
    if (format === 'csv') {
      return new Response(toCsv(report.columns, report.rows), {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${base}.csv"`,
        },
      });
    }
    if (format === 'xlsx' || format === 'excel') {
      const buffer = await buildXlsx(report.columns, report.rows, report.title);
      return new Response(new Uint8Array(buffer), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${base}.xlsx"`,
        },
      });
    }
    if (format === 'pdf') {
      const company = await import('@/lib/db').then((m) => m.prisma.setting.findUnique({ where: { key: 'company_info' } }));
      const companyName = (company?.value as { name?: string } | null)?.name || 'ZIVBELLE LIFESTYLE PRIVATE LIMITED';
      const pdf = await generateReportPdf(report, companyName);
      return new Response(Buffer.from(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${base}.pdf"`,
        },
      });
    }
    throw new ApiError(422, 'format must be json, csv, xlsx or pdf.', 'INVALID_FORMAT');
  } catch (error) {
    return jsonError(error);
  }
}
