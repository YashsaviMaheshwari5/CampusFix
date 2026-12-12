import Complaint from '../models/Complaint.js';
import Department from '../models/Department.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { buildAdminComplaintMatch, getAdminAnalytics } from '../services/adminAnalytics.js';
import { buildAnalyticsPdf } from '../services/analyticsPdf.js';
import { validateAnalyticsQuery } from '../utils/analyticsRequestRules.js';

export function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function csvRow(values) { return `${values.map(csvCell).join(',')}\r\n`; }
function closedAtOf(history = []) {
  return [...history].reverse().find((event) => event.status === 'Closed')?.changedAt || '';
}

export async function overview(req, res) {
  const filters = validateAnalyticsQuery(req.query);
  const analytics = await getAdminAnalytics(filters);
  res.json({ success: true, data: analytics });
}

export async function exportCsv(req, res) {
  const filters = validateAnalyticsQuery(req.query);
  const departments = await Department.find({ active: true }).select('name categoryCodes').lean();
  const filter = buildAdminComplaintMatch(filters, departments);
  const departmentForCategory = new Map(departments.flatMap((department) => (department.categoryCodes || []).map((category) => [category, department.name])));
  const cursor = Complaint.find(filter)
    .select('_id title category priority status createdAt assignedTo statusHistory.status statusHistory.changedAt')
    .populate('assignedTo', 'name role')
    .sort({ createdAt: -1 })
    .lean()
    .cursor();
  res.status(200);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="campusfix-complaints-${filters.from}-${filters.to}.csv"`);
  try {
    const rows = Readable.from((async function* csvRows() {
      yield csvRow(['Complaint ID', 'Title', 'Category', 'Current department classification', 'Priority', 'Current status', 'Created at (UTC)', 'Closed at (UTC)', 'Current assignee']);
      for await (const complaint of cursor) {
        yield csvRow([
          String(complaint._id), complaint.title, complaint.category,
          departmentForCategory.get(complaint.category) || 'Unmapped / inactive department',
          complaint.priority, complaint.status, complaint.createdAt?.toISOString?.() || '', closedAtOf(complaint.statusHistory),
          complaint.assignedTo?.role === 'staff' ? complaint.assignedTo.name : '',
        ]);
      }
    })());
    await pipeline(rows, res);
  } catch (error) {
    await cursor.close().catch(() => {});
    if (res.headersSent) res.destroy(error);
    else throw error;
  }
}

export async function exportPdf(req, res) {
  const filters = validateAnalyticsQuery(req.query);
  const analytics = await getAdminAnalytics(filters);
  const pdf = buildAnalyticsPdf(analytics);
  res.status(200);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="campusfix-analytics-${filters.from}-${filters.to}.pdf"`);
  res.setHeader('Content-Length', String(pdf.length));
  res.end(pdf);
}`n