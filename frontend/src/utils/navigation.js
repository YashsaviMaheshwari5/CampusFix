
import { canManageComplaints } from "./complaintStatus.js";

const studentMenuItems = [
  { id: "dashboard", label: "Dashboard", icon: "🏠" },
  { id: "complaints", label: "Complaints", icon: "📋" },
  { id: "report", label: "Report Issue", icon: "📝" },
  { id: "notifications", label: "Notifications", icon: "🔔" },
  { id: "knowledge", label: "Knowledge Base", icon: "📚" },
  { id: "feedback", label: "Feedback", icon: "💬" }
];

const staffMenuItems = [
  { id: "dashboard", label: "Dashboard", icon: "🏠" },
  { id: "staff-complaints", label: "Manage Complaints", icon: "🛠️" },
  { id: "notifications", label: "Notifications", icon: "🔔" },
  { id: "knowledge", label: "Knowledge Base", icon: "📚" },
  { id: "feedback", label: "Feedback", icon: "💬" }
];

export function getSidebarMenuItems(role) {
  const items = canManageComplaints(role) ? [...staffMenuItems] : [...studentMenuItems];
  if (role === 'admin') items.push(
    { id: 'admin-analytics', label: 'Analytics & Reports', icon: '📊' },
    { id: 'admin-staff', label: 'Manage Staff', icon: '👥' },
    { id: 'admin-departments', label: 'Departments', icon: '🏢' },
  );
  return items;
}
