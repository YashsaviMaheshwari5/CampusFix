import { useEffect, useState } from 'react';
import { complaintService } from '../services/complaintService.js';

const idOf = (user) => user && (user.id || user._id || user);

export default function ComplaintAssignmentPanel({ complaint, onUpdated, onReload }) {
  const [eligibleStaff, setEligibleStaff] = useState([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [showReassign, setShowReassign] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [conflict, setConflict] = useState(false);

  const currentAssigneeId = idOf(complaint.assignedTo);

  useEffect(() => {
    const controller = new AbortController();
    complaintService.eligibleStaff(complaint._id, controller.signal)
      .then(({ staff }) => {
        setEligibleStaff(staff);
        if (!currentAssigneeId && staff.length === 1) {
          setSelectedStaffId(staff[0].id);
        }
        setError('');
      })
      .catch((requestError) => { if (requestError.name !== 'AbortError') setError(requestError.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [complaint._id, currentAssigneeId]);
  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (!selectedStaffId) {
      setError('Select an eligible staff member.');
      return;
    }
    if (selectedStaffId === String(currentAssigneeId || '')) {
      setError('Choose a different staff member to reassign this complaint.');
      return;
    }
    setSaving(true);
    try {
      const { complaint: updated } = await complaintService.assign(complaint._id, selectedStaffId);
      onUpdated?.(updated);
      setSelectedStaffId('');
      setShowReassign(false);
      setSuccess('Complaint assignment saved.');
      setConflict(false);
    } catch (requestError) {
      setConflict(requestError.status === 409);
      setError(requestError.status === 409
        ? 'The assignment changed or eligibility is no longer valid. Reload the complaint and try again.'
        : requestError.message);
    } finally {
      setSaving(false);
    }
  };

  const reloadLatest = async () => {
    setSaving(true);
    setError('');
    try {
      await onReload?.();
      const { staff } = await complaintService.eligibleStaff(complaint._id);
      setEligibleStaff(staff);
      setSelectedStaffId('');
      setConflict(false);
      setSuccess('Latest complaint assignment and eligible staff loaded.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="details-card assignment-card" aria-labelledby="assignment-heading">
      <h2 id="assignment-heading">Complaint assignment</h2>
      <p>Current assignee: <strong>{complaint.assignedTo?.name || 'Unassigned'}</strong>{complaint.assignedTo?.email && <span> · {complaint.assignedTo.email}</span>}</p>
      {currentAssigneeId && !showReassign ? (
        <div className="form-actions">
          {success && <p role="status" className="success-message">{success}</p>}
          <button type="button" className="resolution-secondary-button" onClick={() => setShowReassign(true)}>
            Reassign complaint
          </button>
        </div>
      ) : loading ? <p role="status">Loading eligible staff…</p> : error && !eligibleStaff.length ? <p role="alert" className="login-error">{error}</p> : (
        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="complaint-assignee">Eligible staff</label>
            <select id="complaint-assignee" value={selectedStaffId} onChange={(event) => { setSelectedStaffId(event.target.value); setError(''); setSuccess(''); }} disabled={saving}>
              <option value="">Select a staff member</option>
              {eligibleStaff.map((staff) => <option key={staff.id} value={staff.id}>{staff.name} · {staff.email}{staff.id === String(currentAssigneeId || '') ? ' (current)' : ''}</option>)}
            </select>
          </div>
          {error && <p role="alert" className="login-error">{error}</p>}
          {conflict && <button type="button" className="department-secondary" disabled={saving} onClick={reloadLatest}>Reload latest assignment</button>}
          {success && <p role="status" className="success-message">{success}</p>}
          {eligibleStaff.length === 0 && <p>No active staff memberships are eligible for this complaint category.</p>}
          <button className="submit-btn" type="submit" disabled={saving || !selectedStaffId || selectedStaffId === String(currentAssigneeId || '')}>
            {saving ? 'Saving assignment…' : currentAssigneeId ? 'Reassign complaint' : 'Assign complaint'}
          </button>
        </form>
      )}
    </section>
  );
}
