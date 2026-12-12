import { useEffect, useState } from 'react';
import { adminAnalyticsService, saveReportBlob } from '../services/adminAnalyticsService.js';
import { analyticsBucketDateRange } from '../utils/dashboardData.js';
import { aiService } from '../services/aiService.js';

const statusOptions = ['Submitted', 'Acknowledged', 'In Progress', 'Resolved', 'Reopened', 'Closed', 'Rejected'];
const categoryOptions = ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'];
const priorityOptions = ['Low', 'Medium', 'High'];
const colors = ['#684bbb', '#2b8a79', '#d28a29', '#cf635b', '#4382ad', '#805d78', '#6d8b40'];
const pad = (value) => String(value).padStart(2, '0');
const utcDate = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
function defaultFilters() {
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 86400000);
  return { from: utcDate(from), to: utcDate(to), bucket: 'day', departmentId: '', category: '', status: '', priority: '', compare: true };
}
const serializeFilters = (filters) => ({ ...filters, compare: String(filters.compare) });

function Metric({ label, value, hint, onClick }) {
  const content = <><span>{label}</span><strong>{value}</strong>{hint && <small>{hint}</small>}</>;
  return onClick ? <button type="button" className="analytics-metric" onClick={onClick}>{content}</button> : <div className="analytics-metric">{content}</div>;
}

function BarChart({ title, rows, labelKey, onSelect, empty = 'No matching data for this period.' }) {
  const max = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
  return <section className="analytics-panel"><h2>{title}</h2>{rows.length ? <div className="analytics-bars">{rows.map((row, index) => <button type="button" key={`${row[labelKey]}-${index}`} className="analytics-bar-row" onClick={() => onSelect?.(row)}>
    <span className="analytics-bar-label">{row[labelKey]}</span><span className="analytics-bar-track"><span style={{ width: `${Math.max(row.count ? 2 : 0, 100 * ((Number(row.count) || 0) / max))}%`, backgroundColor: colors[index % colors.length] }} /></span><strong>{row.count}</strong>
  </button>)}</div> : <p className="analytics-empty">{empty}</p>}</section>;
}

function TrendChart({ rows, bucket, onSelect }) {
  const width = 820;
  const height = 210;
  const left = 34;
  const bottom = 30;
  const plotWidth = width - left - 14;
  const plotHeight = height - bottom - 12;
  const max = Math.max(1, ...rows.map((row) => row.count || 0));
  const slot = rows.length ? plotWidth / rows.length : plotWidth;
  const barWidth = Math.max(1, Math.min(16, slot * 0.72));
  return <section className="analytics-panel analytics-wide"><h2>New complaints over time</h2>{rows.length ? <>
    <div className="analytics-svg-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${bucket} new complaint counts. Select a bar to open that period's complaints.`}>
      {[0, 0.5, 1].map((ratio) => <g key={ratio}><line x1={left} x2={width - 10} y1={12 + plotHeight * ratio} y2={12 + plotHeight * ratio} stroke="#e7e2ef" /><text x="2" y={16 + plotHeight * ratio} fontSize="9" fill="#777">{Math.round(max * (1 - ratio))}</text></g>)}
      {rows.map((row, index) => {
        const x = left + index * slot + (slot - barWidth) / 2;
        const barHeight = plotHeight * (row.count / max);
        const range = analyticsBucketDateRange(row.bucket, rows[0].bucket, rows.at(-1).bucket, bucket);
        const label = `${row.bucket}: ${row.count} complaints`;
        return <g key={row.bucket} className="analytics-svg-bar" role="button" tabIndex="0" aria-label={label} onClick={() => onSelect({ ...row, range })} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') onSelect({ ...row, range }); }}>
          <rect x={x} y={12 + plotHeight - barHeight} width={barWidth} height={Math.max(1, barHeight)} rx="2" fill="#684bbb" />
          <rect className="analytics-hit-area" x={left + index * slot} y="8" width={slot} height={plotHeight + 8} fill="transparent" />
        </g>;
      })}
      <text x={left} y={height - 6} fontSize="9" fill="#777">{rows[0].bucket}</text><text x={width - 78} y={height - 6} fontSize="9" fill="#777">{rows.at(-1).bucket}</text>
    </svg></div>
    <p className="analytics-chart-hint">{rows.length} time buckets · UTC · bars open their date range</p>
  </> : <p className="analytics-empty">No new complaints in this period.</p>}</section>;
}

function CategoryTrendChart({ rows, from, to, onSelect }) {
  const categories = [...new Set(rows.map((row) => row.category))];
  const buckets = [...new Set(rows.map((row) => row.bucket))].sort();
  const width = 820; const height = 220; const left = 38; const top = 14; const right = 16; const bottom = 30;
  const max = Math.max(1, ...rows.map((row) => Number(row.count) || 0));
  const series = categories.map((category, seriesIndex) => {
    const categoryRows = new Map(rows.filter((row) => row.category === category).map((row) => [row.bucket, row.count]));
    const values = buckets.map((bucket) => categoryRows.get(bucket) || 0);
    const points = values.map((value, index) => `${left + (buckets.length <= 1 ? 0 : index * (width - left - right) / (buckets.length - 1))},${top + (height - top - bottom) * (1 - value / max)}`).join(' ');
    return { category, points, color: colors[seriesIndex % colors.length] };
  });
  return <section className="analytics-panel analytics-wide"><h2>Category trends</h2>{rows.length ? <>
    <div className="analytics-svg-scroll"><svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Complaint counts over time by current category classification">
      {[0, 0.5, 1].map((ratio) => <line key={ratio} x1={left} x2={width - right} y1={top + (height - top - bottom) * ratio} y2={top + (height - top - bottom) * ratio} stroke="#e7e2ef" />)}
      {series.map((line) => <polyline key={line.category} points={line.points} fill="none" stroke={line.color} strokeWidth="2.5" />)}
      <text x={left} y={height - 7} fontSize="9" fill="#777">{buckets[0]}</text><text x={width - 78} y={height - 7} fontSize="9" fill="#777">{buckets.at(-1)}</text>
    </svg></div>
    <div className="analytics-legend">{series.map((line) => <button type="button" key={line.category} onClick={() => onSelect({ category: line.category, from, to })}><i style={{ backgroundColor: line.color }} />{line.category}</button>)}</div>
  </> : <p className="analytics-empty">No category trend data for this period.</p>}</section>;
}

function StaffTable({ rows, onSelect }) {
  return <section className="analytics-panel analytics-wide"><h2>Staff workload and resolution contributions</h2><p className="analytics-muted">Current assignment counts are separate from historical resolution submissions. Rework indicates a requested workflow cycle, not individual fault.</p>
    {rows.length ? <div className="analytics-table-scroll"><table className="analytics-table"><thead><tr><th>Staff member</th><th>Current assigned</th><th>Backlog</th><th>Reopened</th><th>Issues submitted</th><th>Resolution cycles</th><th>Confirmed cycles</th><th>Issues with confirmed cycle</th><th>Rework cycles</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><th scope="row">{row.name}{row.active === false && <small>Inactive account</small>}</th><td><button type="button" className="analytics-table-link" disabled={!row.currentAssigned} onClick={() => onSelect({ assignedTo: row.id })}>{row.currentAssigned}</button></td><td>{row.currentBacklog}</td><td>{row.currentReopened}</td><td><button type="button" className="analytics-table-link" disabled={!row.uniqueComplaintsWithSubmissions} onClick={() => onSelect({ resolutionSubmittedBy: row.id })}>{row.uniqueComplaintsWithSubmissions}</button></td><td>{row.resolutionCycles}</td><td>{row.confirmedResolutionCycles}</td><td>{row.uniqueComplaintsWithConfirmedCycles}</td><td>{row.reworkRequestedCycles}</td></tr>)}</tbody></table></div> : <p className="analytics-empty">No staff assignments or resolution contributions in this cohort.</p>}
  </section>;
}

export default function AdminAnalytics({ onOpenComplaints }) {
  const [filters, setFilters] = useState(defaultFilters);
  const [appliedFilters, setAppliedFilters] = useState(defaultFilters);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState('');
  const [exportMessage, setExportMessage] = useState('');
  const [aiInsights, setAiInsights] = useState(null);
  const [aiInsightsError, setAiInsightsError] = useState('');
  const [aiInsightsLoading, setAiInsightsLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    adminAnalyticsService.overview(serializeFilters(appliedFilters), controller.signal)
      .then((data) => { setAnalytics(data); setError(''); })
      .catch((err) => { if (err.name !== 'AbortError') setError(err.status === 409 ? `${err.message} The report may have changed; retry to refresh.` : err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [appliedFilters]);

  const update = (key, value) => setFilters((current) => ({ ...current, [key]: value }));
  const apply = (event) => {
    event.preventDefault();
    const from = new Date(`${filters.from}T00:00:00.000Z`);
    const to = new Date(`${filters.to}T00:00:00.000Z`);
    if (!filters.from || !filters.to || from > to || (to - from) / 86400000 >= 365) {
      setError('Choose a valid UTC date range of no more than 365 days.');
      return;
    }
    setError(''); setLoading(true); setAppliedFilters({ ...filters });
  };
  const reset = () => { const defaults = defaultFilters(); setFilters(defaults); setError(''); setLoading(true); setAppliedFilters(defaults); };

  const openList = (extra = {}) => {
    if (!onOpenComplaints) return;
    const departmentId = appliedFilters.departmentId;
    const base = { ...appliedFilters };
    delete base.departmentId;
    delete base.bucket;
    delete base.compare;
    const next = { ...base, ...extra };
    if (extra.statusGroup) next.status = '';
    if (extra.unmappedDepartment) {
      delete next.departmentId;
      next.department = '';
      next.category = '';
      next.unmappedDepartment = true;
    }
    if (departmentId && !extra.departmentId) next.department = departmentId;
    if (extra.departmentId) { next.department = extra.departmentId; delete next.departmentId; }
    onOpenComplaints(next);
  };
  const openBucket = (row) => openList({ ...row.range, from: row.range.from, to: row.range.to });
  const doExport = async (kind) => {
    setExporting(kind); setExportMessage('');
    try {
      const params = serializeFilters(appliedFilters);
      const blob = kind === 'CSV' ? await adminAnalyticsService.downloadCsv(params) : await adminAnalyticsService.downloadPdf(params);
      const extension = kind.toLowerCase();
      saveReportBlob(blob, `campusfix-${kind === 'CSV' ? 'complaints' : 'analytics'}-${appliedFilters.from}-${appliedFilters.to}.${extension}`);
      setExportMessage(`${kind} report downloaded.`);
    } catch (err) { setExportMessage(`Could not download the ${kind} report: ${err.message}`); }
    finally { setExporting(''); }
  };
  const generateAiInsights = async () => {
    setAiInsightsLoading(true); setAiInsightsError(''); setAiInsights(null);
    try { setAiInsights(await aiService.adminInsights(serializeFilters(appliedFilters))); }
    catch (err) { setAiInsightsError(err.message || 'AI insights are unavailable.'); }
    finally { setAiInsightsLoading(false); }
  };

  const summary = analytics?.summary;
  const comparison = analytics?.previousPeriodComparison;
  const statusRows = analytics?.statusDistribution?.map((row) => ({ name: row.status === 'Resolved' ? 'Awaiting confirmation' : row.status, count: row.count, filter: { status: row.status } })) || [];
  const categoryRows = analytics?.categoryDistribution?.map((row) => ({ name: row.category, count: row.count, filter: { category: row.category } })) || [];
  const priorityRows = analytics?.priorityDistribution?.map((row) => ({ name: row.priority, count: row.count, filter: { priority: row.priority } })) || [];
  const departmentRows = analytics?.departmentComparison?.map((row) => ({ name: row.name, count: row.total, filter: row.id ? { departmentId: row.id } : { unmappedDepartment: true } })) || [];
  const cycleRows = analytics?.resolutionOutcomes?.map((row) => ({ name: row.decision.replaceAll('_', ' '), count: row.cycles, filter: { resolutionDecision: row.decision } })) || [];

  return <div className="admin-analytics-page">
    <header className="page-header analytics-page-header"><div><span className="dashboard-label">ADMINISTRATION</span><h1>Analytics &amp; Reports</h1><p>Understand complaint trends, resolution performance and current staff workload.</p></div><div className="analytics-export-actions"><button type="button" className="resolution-secondary-button" disabled={loading || !analytics || Boolean(exporting)} onClick={() => doExport('CSV')}>{exporting === 'CSV' ? 'Preparing CSV…' : 'Download CSV'}</button><button type="button" className="submit-btn" disabled={loading || !analytics || Boolean(exporting)} onClick={() => doExport('PDF')}>{exporting === 'PDF' ? 'Preparing PDF…' : 'Download PDF'}</button></div></header>

    <form className="analytics-filter-panel" onSubmit={apply}>
      <label><span>From (UTC)</span><input required type="date" value={filters.from} max={filters.to} onChange={(event) => update('from', event.target.value)} /></label>
      <label><span>To (UTC)</span><input required type="date" value={filters.to} min={filters.from} onChange={(event) => update('to', event.target.value)} /></label>
      <label><span>Time bucket</span><select value={filters.bucket} onChange={(event) => update('bucket', event.target.value)}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select></label>
      <label><span>Department</span><select value={filters.departmentId} onChange={(event) => update('departmentId', event.target.value)}><option value="">All departments</option>{(analytics?.departmentOptions || []).map((department) => <option key={department.id} value={department.id}>{department.name} ({department.code})</option>)}</select></label>
      <label><span>Category</span><select value={filters.category} onChange={(event) => update('category', event.target.value)}><option value="">All categories</option>{categoryOptions.map((category) => <option key={category}>{category}</option>)}</select></label>
      <label><span>Status</span><select value={filters.status} onChange={(event) => update('status', event.target.value)}><option value="">All statuses</option>{statusOptions.map((status) => <option key={status}>{status}</option>)}</select></label>
      <label><span>Priority</span><select value={filters.priority} onChange={(event) => update('priority', event.target.value)}><option value="">All priorities</option>{priorityOptions.map((priority) => <option key={priority}>{priority}</option>)}</select></label>
      <label className="analytics-compare-option"><input type="checkbox" checked={filters.compare} onChange={(event) => update('compare', event.target.checked)} /> Compare with previous period</label>
      <div className="analytics-filter-actions"><button type="submit" className="submit-btn" disabled={loading}>Apply filters</button><button type="button" className="resolution-secondary-button" onClick={reset}>Reset</button></div>
      <small className="analytics-filter-note">Maximum range: 365 days. All date boundaries and time buckets use UTC.</small>
    </form>

    <section className="analytics-panel ai-insights-panel" aria-labelledby="ai-insights-title">
      <div className="ai-insights-heading"><div><h2 id="ai-insights-title">AI operational insights</h2><p className="analytics-muted">Generated only from aggregate data using the currently applied filters. Suggestions are advisory and may be empty when counts do not support an insight.</p></div><button type="button" className="resolution-secondary-button" onClick={generateAiInsights} disabled={aiInsightsLoading || loading || !analytics}>{aiInsightsLoading ? 'Analyzing…' : aiInsights ? 'Refresh insights' : 'Generate insights'}</button></div>
      {aiInsightsLoading && <p role="status">Generating insights for {appliedFilters.from} through {appliedFilters.to}…</p>}
      {aiInsightsError && <p className="login-error" role="alert">{aiInsightsError} <button type="button" onClick={generateAiInsights} disabled={aiInsightsLoading}>Retry</button></p>}
      {aiInsights && <><p className="analytics-muted">Range: {aiInsights.range.from} – {aiInsights.range.to} · Sample: {aiInsights.sample.uniqueComplaints} unique complaints</p>{aiInsights.insights.length ? <div className="ai-insights-list">{aiInsights.insights.map((item, index) => <article className="ai-insight-card" key={`${item.type}-${index}`}><span>{item.type.replaceAll('-', ' ')}</span><h3>{item.title}</h3><p>{item.description}</p><small>Data basis: {item.dataBasis}</small></article>)}</div> : <p className="analytics-empty">No sufficiently supported insights were returned for this filter.</p>}</>}
    </section>

    {error && <div className="login-error" role="alert">{error} <button type="button" onClick={() => { setLoading(true); setAppliedFilters({ ...appliedFilters }); }}>Retry</button></div>}
    {exportMessage && <p className={exportMessage.startsWith('Could not') ? 'login-error' : 'department-notice'} role={exportMessage.startsWith('Could not') ? 'alert' : 'status'}>{exportMessage}</p>}
    {loading && <div className="analytics-loading" role="status">Loading analytics…</div>}
    {!loading && !error && analytics && <>
      <section className="analytics-summary-grid" aria-label="Complaint summary">
        <Metric label="Total complaints" value={summary.total} onClick={() => openList()} hint="Unique complaints in the created cohort" />
        <Metric label="Open backlog" value={summary.backlog} onClick={() => openList({ statusGroup: 'openBacklog' })} hint="Submitted, acknowledged, in progress, reopened" />
        <Metric label="Awaiting confirmation" value={summary.awaitingConfirmation} onClick={() => openList({ status: 'Resolved' })} hint="Resolved; student decision pending" />
        <Metric label="Closed" value={summary.closed} onClick={() => openList({ status: 'Closed' })} hint="Student-confirmed resolutions" />
        <Metric label="Rejected" value={summary.rejected} onClick={() => openList({ status: 'Rejected' })} />
        <Metric label="Reopened" value={summary.reopened} onClick={() => openList({ status: 'Reopened' })} />
        <Metric label="Resolution rate" value={`${summary.resolutionRatePercent}%`} hint={`${summary.closed} closed / ${summary.total} complaints`} />
        <Metric label="Avg. acknowledgement" value={summary.acknowledgementSampleCount ? `${(summary.averageAcknowledgementMilliseconds / 86400000).toFixed(1)} days` : 'No sample'} hint={`Sample: ${summary.acknowledgementSampleCount}`} />
        <Metric label="Avg. time to first proposal" value={summary.resolutionTimeSampleCount ? `${(summary.averageTimeToFirstResolutionMilliseconds / 86400000).toFixed(1)} days` : 'No sample'} hint={`Sample: ${summary.resolutionTimeSampleCount}`} />
      </section>

      {comparison && <section className="analytics-comparison"><strong>Previous period comparison</strong><span>{comparison.from} – {comparison.to}</span><span>Total: {comparison.total.difference >= 0 ? '+' : ''}{comparison.total.difference}</span><span>Closed: {comparison.closed.difference >= 0 ? '+' : ''}{comparison.closed.difference}</span><span>Resolution rate: {comparison.resolutionRatePercent.difference >= 0 ? '+' : ''}{comparison.resolutionRatePercent.difference} pp</span><span>Avg. acknowledgement: {comparison.averageAcknowledgementMilliseconds.difference >= 0 ? '+' : ''}{(comparison.averageAcknowledgementMilliseconds.difference / 86400000).toFixed(1)} days</span><span>Avg. first proposal: {comparison.averageTimeToFirstResolutionMilliseconds.difference >= 0 ? '+' : ''}{(comparison.averageTimeToFirstResolutionMilliseconds.difference / 86400000).toFixed(1)} days</span></section>}
      {summary.total === 0 && <div className="analytics-empty-state"><h2>No complaints match this filter</h2><p>Try widening the date range or clearing one or more filters.</p></div>}

      <div className="analytics-chart-grid">
        <TrendChart rows={analytics.trends.newComplaints} bucket={analytics.filters.bucket} onSelect={openBucket} />
        <BarChart title="Current status distribution" rows={statusRows} labelKey="name" onSelect={(row) => openList(row.filter)} />
        <BarChart title="Category distribution (current classification)" rows={categoryRows} labelKey="name" onSelect={(row) => openList(row.filter)} />
        <CategoryTrendChart rows={analytics.trends.byCategory} from={analytics.filters.from} to={analytics.filters.to} onSelect={openList} />
        <BarChart title="Priority distribution" rows={priorityRows} labelKey="name" onSelect={(row) => openList(row.filter)} />
        <section className="analytics-panel"><h2>Department comparison (current category mapping)</h2><p className="analytics-muted">Counts reflect current department/category mappings, not historical ownership.</p>{departmentRows.length ? <div className="analytics-table-scroll"><table className="analytics-table"><thead><tr><th>Department</th><th>Total</th><th>Closed</th><th>Resolution rate</th><th>Backlog</th><th>Awaiting</th><th>Rejected</th></tr></thead><tbody>{analytics.departmentComparison.map((row) => <tr key={row.id || 'unmapped'}><th scope="row">{row.name}</th><td><button type="button" className="analytics-table-link" onClick={() => openList(row.id ? { departmentId: row.id } : { unmappedDepartment: true })}>{row.total}</button></td><td>{row.closed}</td><td>{row.resolutionRatePercent}%</td><td>{row.pending}</td><td>{row.awaitingConfirmation}</td><td>{row.rejected}</td></tr>)}</tbody></table></div> : <p className="analytics-empty">No department data for this filter.</p>}</section>
        <BarChart title="Resolution outcomes (cycle counts)" rows={cycleRows} labelKey="name" onSelect={(row) => openList(row.filter)} />
        <StaffTable rows={analytics.staff} onSelect={openList} />
        {analytics.unassigned.currentAssigned > 0 && <Metric label="Unassigned in selected cohort" value={analytics.unassigned.currentAssigned} onClick={() => openList({ assignment: 'unassigned' })} />}
      </div>

      <details className="analytics-methodology"><summary>Metric and history notes</summary><ul>{Object.entries(analytics.metricDefinitions).map(([key, definition]) => <li key={key}><strong>{key.replaceAll(/([A-Z])/g, ' $1')}:</strong> {definition}</li>)}</ul><p>Report exports use the same filters as this page. CSV excludes complaint descriptions and evidence metadata; PDF includes summaries and chart snapshots.</p></details>
    </>}
  </div>;
}
