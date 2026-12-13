import { useEffect, useState } from 'react';
import { complaintService } from '../services/complaintService.js';
import {
  canAdminIntervene,
  canStartResolutionRequest,
  canRespondToResolution,
  canSubmitResolution,
  latestPendingResolution,
  resolutionApiError,
  validateEvidenceFiles,
  validateInterventionReason,
  validateResolutionSummary,
  validateReworkNote,
} from '../utils/resolutionWorkflow.js';

function displayDate(value) {
  return value ? new Date(value).toLocaleString() : 'Date unavailable';
}

function decisionLabel(decision) {
  return ({ pending: 'Awaiting student confirmation', confirmed: 'Confirmed by student', rework_requested: 'More work requested' })[decision] || 'Decision unavailable';
}

function EvidenceDownloads({ complaintId, cycle }) {
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');
  const evidence = cycle.evidence || [];

  const download = async (item) => {
    if (!canStartResolutionRequest(Boolean(downloading))) return;
    setDownloading(String(item._id));
    setError('');
    try {
      const blob = await complaintService.downloadResolutionEvidence(complaintId, cycle._id, item._id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = item.originalName || 'resolution-evidence';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (downloadError) {
      setError(resolutionApiError(downloadError, 'download this evidence'));
    } finally {
      setDownloading('');
    }
  };

  if (!evidence.length) return null;
  return <div className="resolution-evidence-list" aria-label="Resolution evidence">
    {evidence.map((item) => <div className="resolution-evidence-item" key={item._id}>
      <div><strong>{item.originalName || 'Evidence image'}</strong><small>{item.mimeType || 'Image'} · {Math.ceil((item.size || 0) / 1024)} KB</small></div>
      <button type="button" className="resolution-secondary-button" onClick={() => download(item)} disabled={Boolean(downloading)}>
        {downloading === String(item._id) ? 'Downloading…' : 'Download'}
      </button>
    </div>)}
    {error && <p role="alert" className="login-error">{error}</p>}
  </div>;
}

function ResolutionHistory({ complaint }) {
  const cycles = complaint.resolutionHistory || [];
  if (!cycles.length) return <p>No resolution cycles have been recorded.</p>;
  return <ol className="resolution-history-list">
    {cycles.map((cycle, index) => <li key={cycle._id || `${cycle.submittedAt}-${index}`}>
      <div className="resolution-cycle-heading">
        <strong>Resolution cycle {index + 1}</strong>
        <span className={`resolution-decision resolution-decision-${cycle.decision || 'unknown'}`}>{decisionLabel(cycle.decision)}</span>
      </div>
      <p className="resolution-cycle-summary">{cycle.summary}</p>
      <small>Submitted {displayDate(cycle.submittedAt)}</small>
      {cycle.respondedAt && <small className="resolution-response-date">Student response {displayDate(cycle.respondedAt)}</small>}
      {cycle.reworkNote && <div className="resolution-rework-note"><strong>Rework note</strong><p>{cycle.reworkNote}</p></div>}
      <EvidenceDownloads complaintId={complaint._id} cycle={cycle} />
    </li>)}
  </ol>;
}

function StudentResponse({ complaint, user, onUpdated, onReload, onNotice }) {
  const pending = latestPendingResolution(complaint);
  const [mode, setMode] = useState('');
  const [reworkNote, setReworkNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  if (!canRespondToResolution(complaint, user)) return null;

  const respond = async (decision) => {
    if (!canStartResolutionRequest(saving)) return;
    const validationError = decision === 'request_rework' ? validateReworkNote(reworkNote) : '';
    if (validationError) { setError(validationError); return; }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const result = await complaintService.respondToResolution(complaint._id, {
        resolutionId: pending._id,
        decision,
        ...(decision === 'request_rework' ? { reworkNote: reworkNote.trim() } : {}),
      });
      onUpdated?.(result.complaint);
      setMode('');
      setReworkNote('');
      setSuccess(decision === 'confirm' ? 'Resolution confirmed. This complaint is now closed.' : 'More work was requested. The complaint has been reopened.');
      onNotice?.({ message: decision === 'confirm' ? 'Resolution confirmed. This complaint is now closed.' : 'More work was requested. The complaint has been reopened.' });
    } catch (responseError) {
      setError(resolutionApiError(responseError, 'submit your response'));
      if (responseError.status === 409) {
        onNotice?.({ message: resolutionApiError(responseError, 'submit your response'), error: true });
        try { await onReload?.(); } catch { /* Keep the conflict visible if refresh is also unavailable. */ }
      }
    } finally {
      setSaving(false);
    }
  };

  return <section className="details-card resolution-response-card" aria-labelledby="resolution-response-heading">
    <span className="dashboard-label">YOUR RESPONSE</span>
    <h2 id="resolution-response-heading">Review the proposed resolution</h2>
    <p>{pending.summary}</p>
    <small>Submitted {displayDate(pending.submittedAt)}</small>
    <EvidenceDownloads complaintId={complaint._id} cycle={pending} />
    {mode === 'rework' ? <form onSubmit={(event) => { event.preventDefault(); respond('request_rework'); }}>
      <div className="form-group">
        <label htmlFor="resolution-rework-note">What still needs attention?</label>
        <textarea id="resolution-rework-note" rows={4} maxLength={1000} value={reworkNote} onChange={(event) => setReworkNote(event.target.value)} disabled={saving} />
        <small>{reworkNote.trim().length}/1000 characters (minimum 3)</small>
      </div>
      {error && <p role="alert" className="login-error">{error}</p>}
      <div className="resolution-actions">
        <button className="submit-btn" type="submit" disabled={saving}>{saving ? 'Sending request…' : 'Request More Work'}</button>
        <button className="resolution-secondary-button" type="button" onClick={() => { setMode(''); setError(''); }} disabled={saving}>Cancel</button>
      </div>
    </form> : <div className="resolution-actions">
      <button className="submit-btn" type="button" onClick={() => respond('confirm')} disabled={saving}>{saving ? 'Submitting…' : 'Confirm Resolution'}</button>
      <button className="resolution-secondary-button" type="button" onClick={() => { setMode('rework'); setError(''); setSuccess(''); }} disabled={saving}>Request More Work</button>
    </div>}
    {error && mode !== 'rework' && <p role="alert" className="login-error">{error}</p>}
    {success && <p role="status" className="success-message">{success}</p>}
    {saving && <p role="status" aria-live="polite">Saving your decision…</p>}
  </section>;
}

function StaffSubmission({ complaint, user, onUpdated, onReload, onNotice }) {
  const [summary, setSummary] = useState('');
  const [evidence, setEvidence] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => () => evidence.forEach(({ preview }) => URL.revokeObjectURL(preview)), [evidence]);

  if (!canSubmitResolution(complaint, user)) return null;

  const selectEvidence = (event) => {
    const files = Array.from(event.target.files || []);
    const validationError = validateEvidenceFiles(files);
    if (validationError) setError(validationError);
    else { setEvidence(files.map((file) => ({ file, preview: URL.createObjectURL(file) }))); setError(''); }
    event.target.value = '';
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!canStartResolutionRequest(saving)) return;
    const files = evidence.map(({ file }) => file);
    const validationError = validateResolutionSummary(summary) || validateEvidenceFiles(files);
    if (validationError) { setError(validationError); return; }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const result = await complaintService.submitResolution(complaint._id, { summary: summary.trim(), evidence: files });
      onUpdated?.(result.complaint);
      setSummary('');
      setEvidence([]);
      setSuccess('Resolution submitted for student review.');
      onNotice?.({ message: 'Resolution submitted for student review.' });
    } catch (submitError) {
      setError(resolutionApiError(submitError, 'submit the resolution'));
      if (submitError.status === 409) {
        onNotice?.({ message: resolutionApiError(submitError, 'submit the resolution'), error: true });
        try { await onReload?.(); } catch { /* Keep the conflict visible if refresh is unavailable. */ }
      }
    } finally {
      setSaving(false);
    }
  };

  return <section className="details-card resolution-submission-card" aria-labelledby="resolution-submission-heading">
    <span className="dashboard-label">ASSIGNED STAFF</span>
    <h2 id="resolution-submission-heading">Submit resolution</h2>
    <p>Describe the work completed for the student. The complaint moves to Resolved for their review.</p>
    <form onSubmit={submit}>
      <div className="form-group">
        <label htmlFor="resolution-summary">Resolution summary</label>
        <textarea id="resolution-summary" rows={5} maxLength={3000} value={summary} onChange={(event) => setSummary(event.target.value)} disabled={saving} />
        <small>{summary.trim().length}/3000 characters</small>
      </div>
      <div className="form-group">
        <label htmlFor="resolution-evidence">Evidence images (optional)</label>
        <input id="resolution-evidence" type="file" accept="image/jpeg,image/png,image/gif,image/webp,.jpg,.jpeg,.png,.gif,.webp" multiple onChange={selectEvidence} disabled={saving} />
        <small>Up to 3 images, 5 MiB each. JPEG, PNG, GIF, or WebP.</small>
      </div>
      {evidence.length > 0 && <div className="resolution-preview-grid" aria-label="Selected evidence previews">
        {evidence.map(({ file, preview }) => <div className="resolution-preview" key={`${file.name}-${file.lastModified}`}>
          <img src={preview} alt={`Preview of ${file.name}`} />
          <span title={file.name}>{file.name}</span>
          <button type="button" className="resolution-text-button" onClick={() => setEvidence((current) => current.filter((item) => item.file !== file).map(({ file: keptFile }) => ({ file: keptFile, preview: URL.createObjectURL(keptFile) })))} disabled={saving}>Remove</button>
        </div>)}
      </div>}
      {error && <p role="alert" className="login-error">{error}</p>}
      {success && <p role="status" className="success-message">{success}</p>}
      <button className="submit-btn" type="submit" disabled={saving}>{saving ? 'Uploading and submitting…' : 'Submit Resolution'}</button>
      {saving && <p role="status" aria-live="polite">Uploading evidence and saving the resolution…</p>}
    </form>
  </section>;
}

function AdminIntervention({ complaint, user, onUpdated, onReload, onNotice }) {
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  if (!canAdminIntervene(complaint, user)) return null;

  const submit = async (event) => {
    event.preventDefault();
    if (!canStartResolutionRequest(saving)) return;
    const validationError = validateInterventionReason(reason);
    if (validationError) { setError(validationError); return; }
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const result = await complaintService.intervene(complaint._id, { action: 'reopen', reason: reason.trim() });
      onUpdated?.(result.complaint);
      setReason('');
      setSuccess('Complaint reopened. The assigned eligible staff member can resume work.');
      onNotice?.({ message: 'Complaint reopened. The assigned eligible staff member can resume work.' });
    } catch (interventionError) {
      setError(resolutionApiError(interventionError, 'reopen the complaint'));
      if (interventionError.status === 409) {
        onNotice?.({ message: resolutionApiError(interventionError, 'reopen the complaint'), error: true });
        try { await onReload?.(); } catch { /* Keep the conflict visible if refresh is unavailable. */ }
      }
    } finally {
      setSaving(false);
    }
  };

  return <section className="details-card admin-intervention-card" aria-labelledby="admin-intervention-heading">
    <span className="dashboard-label">ADMIN INTERVENTION</span>
    <h2 id="admin-intervention-heading">Reopen this complaint</h2>
    <p>Reopening preserves all previous resolution decisions and returns the complaint to assigned staff.</p>
    <form onSubmit={submit}>
      <div className="form-group">
        <label htmlFor="intervention-reason">Reason for reopening</label>
        <textarea id="intervention-reason" rows={4} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} disabled={saving} />
        <small>{reason.trim().length}/1000 characters (minimum 3)</small>
      </div>
      {error && <p role="alert" className="login-error">{error}</p>}
      {success && <p role="status" className="success-message">{success}</p>}
      <button className="submit-btn" type="submit" disabled={saving || reason.trim().length < 3}>{saving ? 'Reopening…' : 'Reopen Complaint'}</button>
    </form>
  </section>;
}

function InterventionHistory({ complaint, user }) {
  if (user?.role !== 'admin') return null;
  const entries = complaint.interventionHistory || [];
  return <section className="details-card intervention-history-card">
    <h2>Admin intervention history</h2>
    {!entries.length ? <p>No administrator interventions have been recorded.</p> : <ol className="intervention-history-list">
      {entries.map((entry, index) => <li key={entry._id || `${entry.at}-${index}`}>
        <strong>{entry.action === 'reopen' ? 'Complaint reopened' : entry.action}</strong>
        <p>{entry.reason}</p>
        <small>{entry.actor?.name || 'Administrator'} · {entry.previousStatus} → {entry.resultingStatus} · {displayDate(entry.at)}</small>
      </li>)}
    </ol>}
  </section>;
}

export default function ResolutionWorkflowPanel({ complaint, user, onUpdated, onReload }) {
  const [notice, setNotice] = useState(null);
  const hasHistory = (complaint.resolutionHistory || []).length > 0;
  const hasStudentDecision = canRespondToResolution(complaint, user);
  const hasStaffForm = canSubmitResolution(complaint, user);
  const hasIntervention = canAdminIntervene(complaint, user);
  const showAdminClosePolicy = user?.role === 'admin' && complaint.status === 'Resolved';

  return <div className="resolution-workflow">
    {notice && <p role={notice.error ? 'alert' : 'status'} className={notice.error ? 'login-error' : 'success-message'}>{notice.message}</p>}
    {hasStudentDecision && <StudentResponse complaint={complaint} user={user} onUpdated={onUpdated} onReload={onReload} onNotice={setNotice} />}
    {hasStaffForm && <StaffSubmission complaint={complaint} user={user} onUpdated={onUpdated} onReload={onReload} onNotice={setNotice} />}
    {hasIntervention && <AdminIntervention complaint={complaint} user={user} onUpdated={onUpdated} onReload={onReload} onNotice={setNotice} />}
    {showAdminClosePolicy && <p className="resolution-policy-note">Admins cannot directly close a pending resolution. The complaint owner must confirm it.</p>}
    {(hasHistory || user?.role === 'admin') && <section className="details-card resolution-history-card">
      <h2>Resolution history</h2>
      <ResolutionHistory complaint={complaint} />
    </section>}
    <InterventionHistory complaint={complaint} user={user} />
  </div>;
}
