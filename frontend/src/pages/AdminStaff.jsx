import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../services/api.js';

const initialForm = { name: '', email: '', password: '', confirmPassword: '' };
const idOf = (department) => typeof department === 'string' ? department : department?._id;

function AdminStaff() {
  const [staff, setStaff] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [form, setForm] = useState(initialForm);
  const [departmentIds, setDepartmentIds] = useState([]);
  const [editingId, setEditingId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [deactivateTarget, setDeactivateTarget] = useState(null);
  const activeDepartments = useMemo(() => departments.filter((department) => department.active), [departments]);

  useEffect(() => {
    let active = true;
    Promise.all([apiRequest('/admin/users'), apiRequest('/admin/departments')])
      .then(([staffData, departmentData]) => {
        if (active) {
          setStaff(staffData.users);
          setDepartments(departmentData.departments);
        }
      })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retryKey]);

  const clearForm = () => {
    setEditingId('');
    setDeactivateTarget(null);
    setForm(initialForm);
    setDepartmentIds([]);
  };

  const editStaff = (user) => {
    setDeactivateTarget(null);
    setEditingId(user._id);
    setForm({ name: user.name, email: user.email, password: '', confirmPassword: '' });
    setDepartmentIds((user.departmentMemberships || [])
      .filter((membership) => membership.active && membership.department?.active)
      .map((membership) => idOf(membership.department)));
    setError(''); setNotice('');
  };

  const toggleDepartment = (id) => setDepartmentIds((current) => current.includes(id)
    ? current.filter((value) => value !== id)
    : [...current, id]);

  const saveStaff = async (event) => {
    event.preventDefault();
    setError(''); setNotice('');
    if (!editingId && form.password !== form.confirmPassword) {
      setError('Temporary password and confirmation do not match.');
      return;
    }
    setSaving(true);
    try {
      const body = editingId
        ? { name: form.name, email: form.email, departmentIds }
        : { name: form.name, email: form.email, password: form.password, departmentIds };
      const result = await apiRequest(editingId ? `/admin/users/${editingId}` : '/admin/users', {
        method: editingId ? 'PATCH' : 'POST', body,
      });
      setStaff((current) => editingId
        ? current.map((user) => user._id === editingId ? result.user : user)
        : [...current, result.user].sort((left, right) => left.name.localeCompare(right.name)));
      setNotice(editingId ? 'Staff account updated.' : 'Staff account created. They can now sign in through Staff Login.');
      clearForm();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const deactivateStaff = async (user) => {
    setSaving(true); setError(''); setNotice('');
    try {
      const result = await apiRequest(`/admin/users/${user._id}/deactivate`, { method: 'POST' });
      setStaff((current) => current.map((item) => item._id === user._id ? result.user : item));
      setNotice(`${user.name}'s account was deactivated.`);
      setDeactivateTarget(null);
      if (editingId === user._id) clearForm();
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  return <section className="settings-page">
    <div className="page-header"><div><span className="dashboard-label">ADMINISTRATION</span><h1>Manage Staff</h1><p>Create staff accounts, update details, assign departments, and deactivate access.</p></div></div>
    {error && <div role="alert" className="login-error">{error}{!loading && <button type="button" className="retry-inline-button" onClick={() => { setLoading(true); setError(''); setRetryKey((value) => value + 1); }}>Refresh staff data</button>}</div>}
    {notice && <p role="status" className="department-notice">{notice}</p>}
    {loading ? <p role="status">Loading staff accounts…</p> : <div className="staff-admin-grid">
      <div className="settings-card">
        <h2>{editingId ? 'Update staff account' : 'Add Staff'}</h2>
        <form onSubmit={saveStaff}>
          <div className="form-group"><label htmlFor="staff-name">Full name</label><input id="staff-name" autoComplete="name" required minLength={2} maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
          <div className="form-group"><label htmlFor="staff-email">Email address</label><input id="staff-email" type="email" autoComplete="email" required value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></div>
          {!editingId && <>
            <div className="form-group"><label htmlFor="staff-password">Temporary password</label><input id="staff-password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></div>
            <div className="form-group"><label htmlFor="staff-confirm-password">Confirm password</label><input id="staff-confirm-password" type="password" autoComplete="new-password" required minLength={8} maxLength={128} value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} /></div>
          </>}
          <fieldset className="department-categories staff-departments"><legend>Department memberships</legend>
            {activeDepartments.length ? activeDepartments.map((department) => <label key={department._id}><input type="checkbox" checked={departmentIds.includes(department._id)} disabled={saving || (editingId && staff.find((user) => user._id === editingId)?.active === false)} onChange={() => toggleDepartment(department._id)} /> {department.name}</label>) : <p>No active departments are available.</p>}
          </fieldset>
          <div className="staff-form-actions"><button className="submit-btn" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save staff changes' : 'Create staff account'}</button>{editingId && <button type="button" className="department-secondary" disabled={saving} onClick={clearForm}>Cancel</button>}</div>
        </form>
      </div>
      <div className="settings-card staff-list-card">
        <h2>Staff accounts</h2>
        {staff.length === 0 ? <p>No staff accounts yet. Add the first staff member using the form.</p> : <div className="department-list">{staff.map((user) => {
          const memberships = (user.departmentMemberships || []).filter((membership) => membership.active).map((membership) => (
            membership.department?.name || departments.find((department) => department._id === idOf(membership.department))?.name || 'Department'
          ));
          return <article className="department-row" key={user._id}>
            <div><strong>{user.name}</strong><span className={`department-state ${user.active ? 'is-active' : ''}`}>{user.active ? 'Active' : 'Inactive'}</span><p>{user.email}</p><p>{memberships.length ? memberships.join(', ') : 'No active department memberships'}</p></div>
            {deactivateTarget === user._id ? <div className="inline-confirmation" role="group" aria-label={`Confirm deactivation of ${user.name}`}><p>Deactivate this account? Active sessions will be revoked.</p><button type="button" className="department-secondary" disabled={saving} onClick={() => setDeactivateTarget(null)}>Cancel</button><button type="button" className="danger-button" disabled={saving} onClick={() => deactivateStaff(user)}>{saving ? 'Deactivating…' : 'Confirm deactivation'}</button></div> : <div className="department-actions"><button type="button" className="department-secondary" disabled={saving} onClick={() => editStaff(user)}>Edit</button>{user.active && <button type="button" className="danger-button" disabled={saving} onClick={() => setDeactivateTarget(user._id)}>Deactivate</button>}</div>}
          </article>;
        })}</div>}
      </div>
    </div>}
  </section>;
}

export default AdminStaff;
