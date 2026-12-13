import { useEffect, useState } from "react";
import { API_BASE_URL } from "../services/api";
import { complaintService } from "../services/complaintService";
import StatusUpdatePanel from "../components/StatusUpdatePanel.jsx";
import ComplaintAssignmentPanel from "../components/ComplaintAssignmentPanel.jsx";
import ResolutionWorkflowPanel from "../components/ResolutionWorkflowPanel.jsx";
import { canManageComplaints } from "../utils/complaintStatus.js";
import { complaintStatusLabel } from "../utils/resolutionWorkflow.js";
import ComplaintConversation from "../components/ComplaintConversation.jsx";

function ComplaintDetails({ complaint, user, onUpdated, onBack }) {
  const [loadedComplaint, setLoadedComplaint] = useState(null);
  const [loading, setLoading] = useState(Boolean(complaint?._id));
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!complaint?._id) return undefined;
    const controller = new AbortController();
    complaintService.get(complaint._id, controller.signal)
      .then(({ complaint: result }) => { setLoadedComplaint(result); setError(""); })
      .catch((loadError) => { if (loadError.name !== "AbortError") setError(loadError.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [complaint?._id, attempt]);

  const details = loadedComplaint || complaint;
  const currentAssigneeId = details?.assignedTo?.id || details?.assignedTo?._id || details?.assignedTo;
  const isCurrentAssignee = String(currentAssigneeId || "") === String(user?.id || user?._id || "");
  const updateComplaint = (updatedComplaint) => {
    setLoadedComplaint(updatedComplaint);
    onUpdated?.(updatedComplaint);
  };
  const reloadComplaint = async () => {
    const { complaint: refreshed } = await complaintService.get(complaint._id);
    updateComplaint(refreshed);
  };
  if (loading) return <div className="details-page"><p role="status">Loading complaint details…</p></div>;
  if (error) return <div className="details-page"><p role="alert" className="login-error">{error}</p><button className="submit-btn" onClick={() => { setError(""); setLoading(true); setAttempt((value) => value + 1); }}>Try again</button><button className="back-btn" onClick={onBack}>← Back to Complaints</button></div>;

  // Safety check
  if (!details) {
    return (
      <div className="details-page">
        <h2>Complaint not found.</h2>

        <button
          className="submit-btn"
          onClick={onBack}
        >
          ← Back
        </button>
      </div>
    );
  }


  const statusHistory = details.statusHistory || [];
  const timeline = statusHistory.map((event, index) => ({
    title: index === statusHistory.length - 1 ? complaintStatusLabel(event.status, details) : event.status,
    description: event.note || `Complaint status changed to ${event.status}.`,
    completed: true,
    date: event.changedAt ? new Date(event.changedAt).toLocaleString() : "",
  }));
  if (!timeline.length) timeline.push({ title: complaintStatusLabel(details.status, details), description: "Current complaint status.", completed: true, date: "" });

  const statusClass = ({
    Submitted: "pending-badge",
    Acknowledged: "pending-badge",
    "In Progress": "progress-badge",
    Resolved: "resolved-badge",
    Closed: "resolved-badge",
    Reopened: "progress-badge",
    Rejected: "progress-badge",
  })[details.status] || "progress-badge";


  return (
    <div className="details-page">

      {/* ==================================
          BACK BUTTON
      ================================== */}

      <button
        className="back-btn"
        onClick={onBack}
      >
        ← Back to Complaints
      </button>


      {/* ==================================
          HEADER
      ================================== */}

      <div className="details-header">

        <div>

          <span className="dashboard-label">
            COMPLAINT DETAILS
          </span>

          <h1>
            {details.title}
          </h1>

          <p>
            📍 {details.location}
          </p>

        </div>


        {/* Status */}

        <span className={statusClass}>{complaintStatusLabel(details.status, details)}</span>

      </div>


      {/* ==================================
          DETAILS GRID
      ================================== */}

      <div className="details-grid">

        {/* Main Information */}

        <div className="details-main">

          {/* Description */}

          <div className="details-card">

            <h2>
              Description
            </h2>

            <p className="description-text">
              {details.description}
            </p>

          </div>

          {user?.role === "admin" && !["Resolved", "Closed", "Rejected"].includes(details.status) && <ComplaintAssignmentPanel key={`assign:${details._id}`} complaint={details} onUpdated={updateComplaint} onReload={reloadComplaint} />}
          {(user?.role === "admin" || user?.role === "staff") && <div className="details-card assignment-history-card">
            <h2>Assignment history</h2>
            {(details.assignmentHistory || []).length ? <ol className="assignment-history-list">{details.assignmentHistory.map((entry, index) => <li key={`${entry.assignedAt || index}-${index}`}>
              <strong>{entry.newAssignee?.name || "Staff member"}</strong> assigned by {entry.assignedBy?.name || "Administrator"}
              {entry.previousAssignee && <span> (previously {entry.previousAssignee.name || "another staff member"})</span>}
              {entry.assignedAt && <small>{new Date(entry.assignedAt).toLocaleString()}</small>}
            </li>)}</ol> : <p>No assignment changes have been recorded.</p>}
          </div>}
          {user?.role === "staff" && details.assignedTo && <div className="details-card assignment-summary-card">
            <h2>Assigned staff member</h2><p>{details.assignedTo.name || "Staff member"}{details.assignedTo.email && ` · ${details.assignedTo.email}`}</p>
          </div>}
          {canManageComplaints(user?.role) && (user.role === "admin" || isCurrentAssignee)
            ? <StatusUpdatePanel key={`${details._id}:${details.status}`} role={user.role} complaint={details} onUpdated={updateComplaint} />
            : user?.role === "staff" && <div className="details-card status-update-card"><h2>Update complaint status</h2><p>{details.assignedTo ? "Only the assigned staff member can update this complaint." : "This complaint must be assigned before staff can update its status."}</p></div>}

          <ResolutionWorkflowPanel complaint={details} user={user} onUpdated={updateComplaint} onReload={reloadComplaint} />

          <ComplaintConversation key={`conversation:${details._id}`} complaintId={details._id} complaint={details} user={user} />

          {details.attachments?.length > 0 && <div className="details-card">
            <h2>Attachments</h2>
            {details.attachments.map((file) => <p key={file.filename}><a href={`${API_BASE_URL}/complaints/${details._id}/attachments/${encodeURIComponent(file.filename)}`} target="_blank" rel="noreferrer">{file.originalName || "Open attachment"}</a></p>)}
          </div>}


          {/* Timeline */}

          <div className="details-card">

            <h2>
              Complaint Timeline
            </h2>

            <div className="timeline">

              {timeline.map((item, index) => (

                <div
                  className="timeline-item"
                  key={index}
                >

                  <div
                    className={
                      item.completed
                        ? "timeline-dot completed"
                        : "timeline-dot"
                    }
                  >
                    {item.completed ? "✓" : ""}
                  </div>


                  <div className="timeline-content">

                    <h3>
                      {item.title}
                    </h3>

                    <p>
                      {item.description}
                    </p>
                    {item.date && <small>{item.date}</small>}

                  </div>

                </div>

              ))}

            </div>

          </div>

        </div>


        {/* Side Information */}

        <div className="details-side">

          <div className="details-card">

            <h2>
              Complaint Information
            </h2>


            <div className="detail-row">

              <span>
                Category
              </span>

              <strong>
                {details.category || "Maintenance"}
              </strong>

            </div>


            <div className="detail-row">

              <span>
                Priority
              </span>

              <strong>
                {details.priority}
              </strong>

            </div>


            <div className="detail-row">

              <span>
                Status
              </span>

              <strong>
                {details.status}
              </strong>

            </div>

            {details.assignedTo?.name && <div className="detail-row">
              <span>Assigned to</span>
              <strong>{details.assignedTo.name}</strong>
            </div>}


            <div className="detail-row">

              <span>
                Location
              </span>

              <strong>
                {details.location}
              </strong>

            </div>

          </div>


          {/* Help card */}

          <div className="details-help">

            <div className="info-icon">
              💡
            </div>

            <h3>
              Need more help?
            </h3>

            <p>
              If the issue has not been resolved,
              please contact the campus administration.
            </p>

          </div>

        </div>

      </div>

    </div>
  );
}

export default ComplaintDetails;
