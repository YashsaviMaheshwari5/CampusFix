const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 42;

function ascii(value) {
  return String(value ?? '').normalize('NFKD').replace(/[^\x20-\x7E]/g, '?');
}
function pdfString(value) { return ascii(value).replaceAll('\\', '\\\\').replaceAll('(', '\\(').replaceAll(')', '\\)'); }
function number(value) { return Number.isFinite(value) ? Number(value.toFixed(2)) : 0; }

function createPage() {
  const operations = [];
  return {
    operations,
    text(x, y, value, size = 10, bold = false, color = '0.18 0.16 0.23') {
      operations.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${color} rg 1 0 0 1 ${number(x)} ${number(y)} Tm (${pdfString(value)}) Tj ET`);
    },
    rect(x, y, width, height, color = '0.43 0.32 0.72') { operations.push(`${color} rg ${number(x)} ${number(y)} ${number(width)} ${number(height)} re f`); },
    line(x1, y1, x2, y2, color = '0.85 0.83 0.88') { operations.push(`${color} RG 0.6 w ${number(x1)} ${number(y1)} m ${number(x2)} ${number(y2)} l S`); },
  };
}

function drawBarChart(page, title, rows, y, maxRows = 8) {
  page.text(MARGIN, y, title, 14, true);
  const shown = rows.slice(0, maxRows);
  if (!shown.length) { page.text(MARGIN, y - 20, 'No records in this filter range.', 9); return y - 42; }
  const max = Math.max(1, ...shown.map((row) => Number(row.count) || 0));
  shown.forEach((row, index) => {
    const rowY = y - 23 - index * 19;
    const label = ascii(row.name).slice(0, 27);
    page.text(MARGIN, rowY, label, 8);
    page.rect(MARGIN + 165, rowY - 2, Math.max(2, 250 * ((Number(row.count) || 0) / max)), 9, '0.46 0.36 0.74');
    page.text(MARGIN + 425, rowY, row.count, 8, true);
  });
  if (rows.length > maxRows) page.text(MARGIN, y - 23 - maxRows * 19, `${rows.length - maxRows} more groups are included in the CSV export.`, 8);
  return y - 36 - shown.length * 19;
}

function drawTimeChart(page, title, rows, y) {
  page.text(MARGIN, y, title, 14, true);
  if (!rows.length) { page.text(MARGIN, y - 20, 'No records in this filter range.', 9); return y - 42; }
  const baseline = y - 102;
  const chartWidth = PAGE_WIDTH - MARGIN * 2 - 4;
  const barSlot = chartWidth / rows.length;
  const barWidth = Math.max(0.7, Math.min(8, barSlot * 0.72));
  const max = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
  rows.forEach((row, index) => {
    const height = Math.max(row.count ? 1 : 0, 70 * ((Number(row.count) || 0) / max));
    const x = MARGIN + 2 + index * barSlot;
    page.rect(x, baseline + 16, barWidth, height, '0.46 0.36 0.74');
    const labelStride = Math.max(1, Math.ceil(rows.length / 8));
    if (index % labelStride === 0 || index === rows.length - 1) page.text(x, baseline, ascii(row.bucket).slice(-10), 6);
  });
  page.line(MARGIN, baseline + 15, PAGE_WIDTH - MARGIN, baseline + 15, '0.75 0.73 0.79');
  return baseline - 22;
}

function drawTable(page, title, columns, rows, y, maxRows = 22) {
  page.text(MARGIN, y, title, 14, true);
  const columnX = columns.map((column) => column.x);
  page.rect(MARGIN, y - 18, PAGE_WIDTH - MARGIN * 2, 18, '0.92 0.90 0.95');
  columns.forEach((column, index) => page.text(columnX[index], y - 12, column.label, 8, true));
  const shown = rows.slice(0, maxRows);
  shown.forEach((row, index) => {
    const rowY = y - 34 - index * 17;
    columns.forEach((column, columnIndex) => page.text(columnX[columnIndex], rowY, ascii(column.value(row)).slice(0, column.max || 25), 8));
    page.line(MARGIN, rowY - 4, PAGE_WIDTH - MARGIN, rowY - 4, '0.92 0.91 0.94');
  });
  if (rows.length > maxRows) page.text(MARGIN, y - 34 - shown.length * 17, `${rows.length - maxRows} more rows are available in the CSV export.`, 8);
  return y - 42 - shown.length * 17;
}

export function buildAnalyticsPdf(analytics) {
  const pages = [];
  let page = createPage();
  pages.push(page);
  page.text(MARGIN, PAGE_HEIGHT - 52, 'CampusFix | Admin Analytics Report', 20, true, '0.28 0.20 0.46');
  page.text(MARGIN, PAGE_HEIGHT - 72, `Created cohort: ${analytics.filters.from} through ${analytics.filters.to} UTC | Bucket: ${analytics.filters.bucket}`, 9);
  page.text(MARGIN, PAGE_HEIGHT - 87, `Filters: ${analytics.filters.departmentId ? 'selected department' : 'all active departments'}; category ${analytics.filters.category || 'all'}; status ${analytics.filters.status || 'all'}; priority ${analytics.filters.priority || 'all'}`, 8);
  let y = PAGE_HEIGHT - 119;

  const cards = [
    ['Total complaints', analytics.summary.total], ['Open backlog', analytics.summary.backlog],
    ['Awaiting confirmation', analytics.summary.awaitingConfirmation], ['Closed', analytics.summary.closed],
    ['Rejected', analytics.summary.rejected], ['Reopened', analytics.summary.reopened],
  ];
  cards.forEach(([label, value], index) => {
    const col = index % 3; const row = Math.floor(index / 3);
    const x = MARGIN + col * 170; const cardY = y - row * 55;
    page.rect(x, cardY - 34, 158, 45, '0.96 0.95 0.98');
    page.text(x + 10, cardY - 7, label, 8);
    page.text(x + 10, cardY - 25, value, 16, true, '0.28 0.20 0.46');
  });
  y -= 125;
  page.text(MARGIN, y, `Resolution rate: ${analytics.summary.resolutionRatePercent}% (${analytics.summary.closed}/${analytics.summary.total} unique complaints in the selected cohort)`, 10, true);
  y -= 19;
  const ackDays = analytics.summary.averageAcknowledgementMilliseconds / 86_400_000;
  const resolutionDays = analytics.summary.averageTimeToFirstResolutionMilliseconds / 86_400_000;
  page.text(MARGIN, y, `Average acknowledgement: ${analytics.summary.acknowledgementSampleCount ? `${ackDays.toFixed(1)} days` : 'no sample'}; sample ${analytics.summary.acknowledgementSampleCount}.`, 9);
  y -= 15;
  page.text(MARGIN, y, `Average time to first resolution proposal: ${analytics.summary.resolutionTimeSampleCount ? `${resolutionDays.toFixed(1)} days` : 'no sample'}; sample ${analytics.summary.resolutionTimeSampleCount}.`, 9);
  if (analytics.previousPeriodComparison) {
    y -= 15;
    const comparison = analytics.previousPeriodComparison;
    const ackDeltaDays = comparison.averageAcknowledgementMilliseconds.difference / 86_400_000;
    const proposalDeltaDays = comparison.averageTimeToFirstResolutionMilliseconds.difference / 86_400_000;
    page.text(MARGIN, y, `Previous period (${comparison.from} to ${comparison.to}): total ${comparison.total.difference >= 0 ? '+' : ''}${comparison.total.difference}; closed ${comparison.closed.difference >= 0 ? '+' : ''}${comparison.closed.difference}; rate ${comparison.resolutionRatePercent.difference >= 0 ? '+' : ''}${comparison.resolutionRatePercent.difference} pp; avg acknowledgement ${ackDeltaDays >= 0 ? '+' : ''}${ackDeltaDays.toFixed(1)}d; avg proposal ${proposalDeltaDays >= 0 ? '+' : ''}${proposalDeltaDays.toFixed(1)}d.`, 8);
  }
  y -= 25;
  const statusRows = analytics.statusDistribution.map((row) => ({ name: row.status, count: row.count }));
  y = drawBarChart(page, 'Status distribution', statusRows, y, 7) - 10;
  drawTimeChart(page, 'New complaints over time', analytics.trends.newComplaints, y - 10);

  page = createPage();
  pages.push(page);
  page.text(MARGIN, PAGE_HEIGHT - 52, 'Category and department detail', 19, true, '0.28 0.20 0.46');
  page.text(MARGIN, PAGE_HEIGHT - 72, 'Department grouping uses current active category mappings; legacy history may be unattributed.', 8);
  y = PAGE_HEIGHT - 106;
  y = drawBarChart(page, 'Category distribution (current classification)', analytics.categoryDistribution.map((row) => ({ name: row.category, count: row.count })), y, 6) - 10;
  y = drawBarChart(page, 'Priority distribution', analytics.priorityDistribution.map((row) => ({ name: row.priority, count: row.count })), y, 3) - 14;
  y = drawTable(page, 'Department comparison', [
    { label: 'Department', x: MARGIN, max: 28, value: (row) => row.name },
    { label: 'Total', x: 275, value: (row) => row.total },
    { label: 'Closed', x: 320, value: (row) => row.closed },
    { label: 'Rate', x: 365, value: (row) => `${row.resolutionRatePercent}%` },
    { label: 'Pending', x: 415, value: (row) => row.pending },
    { label: 'Awaiting', x: 485, value: (row) => row.awaitingConfirmation },
  ], analytics.departmentComparison, y, 22) - 25;

  page = createPage();
  pages.push(page);
  page.text(MARGIN, PAGE_HEIGHT - 52, 'Staff workload and resolution contributions', 19, true, '0.28 0.20 0.46');
  page.text(MARGIN, PAGE_HEIGHT - 72, 'Current assignment workload is separated from historical resolution-cycle authorship.', 8);
  y = PAGE_HEIGHT - 106;
  y = drawTable(page, 'Current assignment and historical resolution contributions', [
    { label: 'Staff', x: MARGIN, max: 25, value: (row) => row.name },
    { label: 'Current', x: 205, value: (row) => row.currentAssigned },
    { label: 'Cycles', x: 265, value: (row) => row.resolutionCycles },
    { label: 'Confirmed', x: 325, value: (row) => row.confirmedResolutionCycles },
    { label: 'Done issues', x: 395, value: (row) => row.uniqueComplaintsWithConfirmedCycles },
    { label: 'Rework', x: 465, value: (row) => row.reworkRequestedCycles },
    { label: 'Issues', x: 520, value: (row) => row.uniqueComplaintsWithSubmissions },
  ], analytics.staff, y, 28) - 20;
  drawTable(page, 'Resolution cycle outcomes (cycle counts)', [
    { label: 'Decision', x: MARGIN, max: 28, value: (row) => row.decision },
    { label: 'Cycles', x: 230, value: (row) => row.cycles },
  ], analytics.resolutionOutcomes, y, 6);

  const objects = [];
  const addObject = (body) => { objects.push(body); return objects.length; };
  const catalogId = addObject('');
  const pagesId = addObject('');
  const regularFontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldFontId = addObject('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds = [];
  for (const reportPage of pages) {
    const content = reportPage.operations.join('\n');
    const contentId = addObject(`<< /Length ${Buffer.byteLength(content, 'ascii')} >>\nstream\n${content}\nendstream`);
    const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  let document = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(document, 'ascii'));
    document += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(document, 'ascii');
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) document += `${String(offset).padStart(10, '0')} 00000 n \n`;
  document += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(document, 'ascii');
}
