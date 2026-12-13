import { useCallback, useEffect, useState } from 'react';
import { complaintService } from '../services/complaintService.js';

const fetchConversationPage = (complaintId, page, signal) => complaintService.messages(complaintId, page, 30, signal);

function ComplaintConversation({ complaintId, user, complaint }) {
  const [messages, setMessages] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const userId = String(user?.id || user?._id || '');
  const assigneeId = String(complaint?.assignedTo?.id || complaint?.assignedTo?._id || complaint?.assignedTo || '');
  const canSend = user?.role === 'admin' || (user?.role === 'student' && String(complaint?.submittedBy?.id || complaint?.submittedBy?._id || complaint?.submittedBy) === userId) || (user?.role === 'staff' && assigneeId === userId);

  const loadPage = useCallback(async (targetPage, append = false, signal) => {
    const data = await complaintService.messages(complaintId, targetPage, 30, signal);
    setMessages((current) => append ? [...data.messages.reverse(), ...current] : data.messages.reverse());
    setPage(data.pagination.page);
    setPages(data.pagination.pages);
  }, [complaintId]);

  useEffect(() => {
    const controller = new AbortController();
    fetchConversationPage(complaintId, 1, controller.signal)
      .then((data) => { setMessages(data.messages.reverse()); setPage(data.pagination.page); setPages(data.pagination.pages); })
      .catch((failure) => { if (failure.name !== 'AbortError') setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [complaintId]);

  useEffect(() => {
    let active = true;
    const timer = window.setInterval(() => {
      fetchConversationPage(complaintId, 1)
        .then((data) => {
          if (!active) return;
          setMessages((current) => {
            const merged = new Map([...current, ...data.messages].map((message) => [String(message._id), message]));
            return [...merged.values()].sort((left, right) => new Date(left.createdAt) - new Date(right.createdAt));
          });
          setPages(data.pagination.pages);
        })
        .catch((failure) => { if (active && failure.name !== 'AbortError') setError(failure.message); });
    }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [complaintId]);

  const loadOlder = async () => {
    setLoadingOlder(true); setError('');
    try { await loadPage(page + 1, true); }
    catch (failure) { setError(failure.message); }
    finally { setLoadingOlder(false); }
  };

  const send = async (event) => {
    event.preventDefault();
    const text = body.trim();
    if (!text || text.length > 4000 || sending) { if (!text) setError('Enter a message before sending.'); return; }
    setSending(true); setError(''); setSuccess('');
    try {
      const { message } = await complaintService.sendMessage(complaintId, text);
      setMessages((current) => [...current, message]); setBody(''); setSuccess('Message sent.');
    } catch (failure) { setError(failure.status === 403 ? 'You no longer have permission to reply to this complaint.' : failure.message); }
    finally { setSending(false); }
  };

  return <section className="details-card conversation-card" aria-labelledby="conversation-title">
    <div className="conversation-header"><div><h2 id="conversation-title">Complaint conversation</h2><p>Messages are visible to the complaint owner, authorized department staff, and administrators. New messages refresh automatically.</p></div><span>{messages.length} loaded</span></div>
    {error && <p role="alert" className="login-error">{error}</p>}{success && <p role="status" className="success-message">{success}</p>}
    {loading ? <p role="status">Loading conversation…</p> : <>
      {page < pages && <button className="secondary-btn" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? 'Loading…' : 'Load older messages'}</button>}
      <div className="conversation-messages" aria-live="polite">{messages.length === 0 ? <p className="conversation-empty">No messages yet. Start the conversation when you need to share an update.</p> : messages.map((item) => <article className={`conversation-message ${String(item.sender?._id || item.sender?.id) === userId ? 'own-message' : ''}`} key={item._id}><header><strong>{item.sender?.name || 'CampusFix user'}</strong><span>{item.sender?.role || 'user'}</span><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></header><p>{item.body}</p></article>)}</div>
    </>}
    {canSend ? <form className="conversation-compose" onSubmit={send}><label htmlFor={`message-${complaintId}`}>Write a message</label><textarea id={`message-${complaintId}`} value={body} maxLength={4000} rows={3} onChange={(event) => setBody(event.target.value)} placeholder="Share a helpful update…" disabled={sending} /><div><small>{body.trim().length}/4000</small><button className="submit-btn" disabled={sending || !body.trim()}>{sending ? 'Sending…' : 'Send message'}</button></div></form> : user?.role === 'staff' ? <p className="conversation-readonly">Only the assigned staff member can reply. You can still read this department conversation.</p> : null}
  </section>;
}

export default ComplaintConversation;
