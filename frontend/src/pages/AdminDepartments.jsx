import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../services/api.js';

const categories = ['Maintenance', 'Cleanliness', 'Electricity', 'Internet', 'Water', 'Other'];
const emptyForm = { code: '', name: '', description: '', categoryCodes: [] };

function AdminDepartments() {
  const [departments, setDepartments] = useState([]);
  const [staff, setStaff] = useState([]);
  const [selectedStaff, setSelectedStaff] = useState('');
  const [selectedDepartments, setSelectedDepartments] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const [deactivateTarget, setDeactivateTarget] = useState(null);

  const activeStaff = useMemo(() => staff.filter((user) => user.active !== false), [staff]);
  useEffect(() => {
    let active = true;
    Promise.all([apiRequest('/admin/departments'), apiRequest('/admin/users')])
      .then(([departmentData, staffData]) => {
        if (active) {
          setDepartments(departmentData.departments);
          setStaff(staffData.users);
        }
      })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retryKey]);
  const selectStaff = (id) => {
    const user = staff.find((item) => item._id === id);
    setSelectedStaff(id);
    setSelectedDepartments((user?.departmentMemberships || []).filter((item) => item.active && item.department?.active).map((item) => item.department._id));
  };

  const toggleCategory = (category) => setForm((current) => ({
    ...current,
    categoryCodes: current.categoryCodes.includes(category)
      ? current.categoryCodes.filter((item) => item !== category)
      : [...current.categoryCodes, category],
  }));

  const saveDepartment = async (event) => {
    event.preventDefault();
    setSaving(true); setError(''); setNotice('');
    try {
      const result = await apiRequest(editingId ? `/admin/departments/${editingId}` : '/admin/departments', {
        method: editingId ? 'PATCH' : 'POST', body: form,
      });
      setDepartments((items) => editingId
        ? items.map((item) => item._id === editingId ? result.department : item)
        : [...items, result.department].sort((a, b) => a.name.localeCompare(b.name)));
      setForm(emptyForm); setEditingId(null); setNotice(editingId ? 'Department updated.' : 'Department created.');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const editDepartment = (department) => {
    setDeactivateTarget(null);
    setEditingId(department._id);
    setForm({ code: department.code, name: department.name, description: department.description || '', categoryCodes: department.categoryCodes || [] });
    setNotice(''); setError('');
  };

  const deactivate = async (department) => {
    setSaving(true); setError(''); setNotice('');
    try {
      const result = await apiRequest(`/admin/departments/${department._id}/deactivate`, { method: 'POST' });
      setDepartments((items) => items.map((item) => item._id === department._id ? result.department : item));
      setDeactivateTarget(null);
      setNotice(`${department.name} deactivated. Existing references were preserved.`);
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  const saveMemberships = async (event) => {
    event.preventDefault();
    if (!selectedStaff) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const result = await apiRequest(`/admin/users/${selectedStaff}/departments`, { method: 'PATCH', body: { departmentIds: selectedDepartments } });
      setStaff((items) => items.map((item) => item._id === selectedStaff ? result.user : item));
      setNotice('Staff department memberships saved.');
    } catch (err) { setError(err.message); }
    finally { setSaving(false); }
  };

  return <section className="settings-page">
    <div className="page-header"><div><span className="dashboard-label">ADMINISTRATION</span><h1>Departments</h1><p>Create departments and manage staff membership.</p></div></div>
    {error && <div role="alert" className="login-error">{error}{!loading && <button type="button" className="retry-inline-button" onClick={() => { setLoading(true); setError(''); setRetryKey((value) => value + 1); }}>Refresh department data</button>}</div>}
    {notice && <p role="status" className="department-notice">{notice}</p>}
    {loading ? <p role="status">Loading department management…</p> : <div className="department-admin-grid">
      <div className="settings-card">
        <h2>{editingId ? 'Edit department' : 'Create department'}</h2>
        <form onSubmit={saveDepartment}>
          <div className="form-group"><label htmlFor="department-code">Code</label><input id="department-code" required maxLength={20} pattern="[A-Za-z0-9][A-Za-z0-9_-]{1,19}" value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></div>
          <div className="form-group"><label htmlFor="department-name">Name</label><input id="department-name" required minLength={2} maxLength={100} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></div>
          <div className="form-group"><label htmlFor="department-description">Description</label><textarea id="department-description" maxLength={1000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div>
          <fieldset className="department-categories"><legend>Complaint categories</legend>{categories.map((category) => <label key={category}><input type="checkbox" checked={form.categoryCodes.includes(category)} onChange={() => toggleCategory(category)} /> {category}</label>)}</fieldset>
          <button className="submit-btn" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create department'}</button>
          {editingId && <button type="button" className="department-secondary" onClick={() => { setEditingId(null); setForm(emptyForm); }}>Cancel</button>}
        </form>
      </div>
      <div className="settings-card">
        <h2>Staff memberships</h2>
        {activeStaff.length === 0 ? <p>No active staff accounts are available.</p> : <form onSubmit={saveMemberships}>
          <div className="form-group"><label htmlFor="staff-account">Staff account</label><select id="staff-account" value={selectedStaff} onChange={(event) => selectStaff(event.target.value)}><option value="">Choose a staff member</option>{activeStaff.map((user) => <option key={user._id} value={user._id}>{user.name} — {user.email}</option>)}</select></div>
          {selectedStaff && departments.filter((item) => item.active).map((department) => <label className="department-membership-option" key={department._id}><input type="checkbox" checked={selectedDepartments.includes(department._id)} onChange={() => setSelectedDepartments((items) => items.includes(department._id) ? items.filter((id) => id !== department._id) : [...items, department._id])} /> {department.name}</label>)}
          <button className="submit-btn" disabled={!selectedStaff || saving}>Save memberships</button>
        </form>}
      </div>
      <div className="settings-card department-list-card">
        <h2>All departments</h2>
        {departments.length === 0 ? <p>No departments created yet.</p> : <div className="department-list">{departments.map((department) => <article className="department-row" key={department._id}>
          <div><strong>{department.name}</strong><span className={`department-state ${department.active ? 'is-active' : ''}`}>{department.active ? 'Active' : 'Inactive'}</span><p>{department.code} · {(department.categoryCodes || []).join(', ') || 'No categories'}</p>{department.description && <p>{department.description}</p>}</div>
          {deactivateTarget === department._id ? <div className="inline-confirmation" role="group" aria-label={`Confirm deactivation of ${department.name}`}><p>New staff memberships will no longer use this department. Existing references remain.</p><button type="button" className="department-secondary" disabled={saving} onClick={() => setDeactivateTarget(null)}>Cancel</button><button type="button" className="danger-button" disabled={saving} onClick={() => deactivate(department)}>{saving ? 'Deactivating…' : 'Confirm deactivation'}</button></div> : <div className="department-actions"><button type="button" className="department-secondary" onClick={() => editDepartment(department)}>Edit</button>{department.active && <button type="button" className="danger-button" disabled={saving} onClick={() => setDeactivateTarget(department._id)}>Deactivate</button>}</div>}
        </article>)}</div>}
      </div>
    </div>}
  </section>;
}

export default AdminDepartments;
