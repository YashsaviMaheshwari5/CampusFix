import { useCallback, useEffect, useState } from 'react';
import { notificationService } from '../services/notificationService.js';

function Notifications({ onOpenComplaint, onUnreadChange }) {
  const [notifications, setNotifications] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [markingAll, setMarkingAll] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const load = useCallback(async (target = 1, signal) => {
    const data = await notificationService.list(target, 20, signal);
    setNotifications(data.notifications); setUnread(data.unread); onUnreadChange?.(data.unread);
    setPage(data.pagination.page); setPages(data.pagination.pages);
  }, [onUnreadChange]);

  useEffect(() => {
    const controller = new AbortController();
    notificationService.list(1, 20, controller.signal)
      .then((data) => { setNotifications(data.notifications); setUnread(data.unread); onUnreadChange?.(data.unread); setPage(data.pagination.page); setPages(data.pagination.pages); })
      .catch((failure) => { if (failure.name !== 'AbortError') setError(failure.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [onUnreadChange]);

  useEffect(() => {
    let active = true;
    const timer = window.setInterval(() => {
      notificationService.list(page, 20)
        .then((data) => {
          if (!active) return;
          setNotifications(data.notifications); setUnread(data.unread); onUnreadChange?.(data.unread);
          setPages(data.pagination.pages);
        })
        .catch((failure) => { if (active && failure.name !== 'AbortError') setError(failure.message); });
    }, 60000);
    return () => { active = false; window.clearInterval(timer); };
  }, [page, onUnreadChange]);

  const markAsRead = async (id) => {
    setBusyId(id); setError('');
    try {
      const { notification } = await notificationService.read(id);
      setNotifications((current) => current.map((item) => item._id === id ? notification : item));
      const next = Math.max(0, unread - (notifications.find((item) => item._id === id && !item.readAt) ? 1 : 0)); setUnread(next); onUnreadChange?.(next);
    } catch (failure) { setError(failure.message); }
    finally { setBusyId(''); }
  };

  const markAllAsRead = async () => {
    setMarkingAll(true); setError(''); setSuccess('');
    try {
      await notificationService.readAll(); const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || readAt })));
      setUnread(0); onUnreadChange?.(0); setSuccess('All notifications marked as read.');
    } catch (failure) { setError(failure.message); }
    finally { setMarkingAll(false); }
  };

  const dismiss = async (id) => {
    setBusyId(id); setError('');
    try {
      await notificationService.dismiss(id);
      const item = notifications.find((row) => row._id === id);
      setNotifications((current) => current.filter((row) => row._id !== id));
      if (item && !item.readAt) { const next = Math.max(0, unread - 1); setUnread(next); onUnreadChange?.(next); }
      setSuccess('Notification dismissed.');
    } catch (failure) { setError(failure.message); }
    finally { setBusyId(''); }
  };

  const open = async (item) => {
    if (!item.complaint) return;
    if (!item.readAt) await markAsRead(item._id);
    onOpenComplaint?.(String(item.complaint));
  };

  const changePage = async (target) => {
    setLoading(true); setError('');
    try { await load(target); }
    catch (failure) { setError(failure.message); }
    finally { setLoading(false); }
  };

  const refresh = async () => {
    setError('');
    try { await load(page); setSuccess('Notifications refreshed.'); }
    catch (failure) { setError(failure.message); }
  };

  return <div className="notifications-page">
    <div className="page-header"><div><h1>Notifications</h1><p>Complaint updates and operational messages for your account.</p></div><div className="notification-count" aria-live="polite">{unread} unread</div></div>
    {error && <div role="alert" className="login-error">{error}</div>}{success && <p role="status" className="success-message">{success}</p>}
    {!loading && <div className="notification-page-actions"><button className="secondary-btn" onClick={refresh}>Refresh</button>{unread > 0 && <button className="mark-all-btn" disabled={markingAll} onClick={markAllAsRead}>{markingAll ? 'Saving…' : 'Mark all as read'}</button>}</div>}
    {loading && <p role="status">Loading notifications…</p>}
    {!loading && notifications.length === 0 && <div className="empty-notifications"><h2>No notifications</h2><p>You’re all caught up.</p></div>}
    <div className="notification-list">{notifications.map((item) => <article key={item._id} className={`notification-card ${item.readAt ? 'read' : 'unread'}`}>
      <div className="notification-icon" aria-hidden="true">{item.type === 'message' ? '💬' : item.type === 'assignment' ? '📌' : '🔔'}</div>
      <div className="notification-content"><h3>{item.title}</h3><p>{item.message}</p><small>{new Date(item.createdAt).toLocaleString()}</small>
        {item.complaint && <button className="notification-open" onClick={() => open(item)}>Open complaint</button>}
      </div>
      <div className="notification-actions">{!item.readAt && <button className="read-btn" disabled={busyId === item._id} onClick={() => markAsRead(item._id)}>Mark read</button>}<button className="dismiss-btn" disabled={busyId === item._id} onClick={() => dismiss(item._id)}>Dismiss</button></div>
    </article>)}</div>
    {!loading && pages > 1 && <nav className="notification-pagination" aria-label="Notification pages"><button disabled={page <= 1} onClick={() => changePage(page - 1)}>Previous</button><span>Page {page} of {pages}</span><button disabled={page >= pages} onClick={() => changePage(page + 1)}>Next</button></nav>}
  </div>;
}

export default Notifications;
