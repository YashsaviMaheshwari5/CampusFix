import { getAdminWorkload, getStaffOperationalDashboard } from '../services/operationalDashboard.js';
import { validateAdminWorkloadQuery } from '../utils/workloadRequestRules.js';

export async function staffOperations(req, res) {
  const data = await getStaffOperationalDashboard(req.user._id);
  res.json({ success: true, data });
}

export async function adminWorkload(req, res) {
  const filters = validateAdminWorkloadQuery(req.query);
  const data = await getAdminWorkload(filters);
  res.json({ success: true, data });
}
