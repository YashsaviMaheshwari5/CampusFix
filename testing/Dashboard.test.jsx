import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import Dashboard from '../frontend/src/pages/Dashboard.jsx';
import { complaintService } from '../frontend/src/services/complaintService.js';
import { operationalDashboardService } from '../frontend/src/services/operationalDashboardService.js';

jest.mock('../frontend/src/services/complaintService.js', () => ({
  complaintService: {
    stats: jest.fn(),
    list: jest.fn(),
  },
}));

jest.mock('../frontend/src/services/operationalDashboardService.js', () => ({
  operationalDashboardService: {
    staff: jest.fn(),
    admin: jest.fn(),
  },
}));

const sampleComplaints = [
  {
    _id: 'c1',
    title: 'Broken AC in Room 204',
    location: 'Block A',
    category: 'Maintenance',
    priority: 'High',
    status: 'In Progress',
  },
  {
    _id: 'c2',
    title: 'Wi-Fi down in Library',
    location: 'Central Library',
    category: 'Internet',
    priority: 'Medium',
    status: 'Resolved',
  },
];

describe('Dashboard Page', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  test('1. renders personalized greeting, computed initials, and user role', async () => {
    operationalDashboardService.staff.mockResolvedValueOnce({
      summary: {
        total: 2,
        byStatus: {
          Submitted: 0,
          Acknowledged: 0,
          'In Progress': 1,
          Resolved: 1,
          Reopened: 0,
          Closed: 0,
          Rejected: 0,
        },
        assigned: 2,
        assignedToMe: 2,
        newAssignments: 1,
      },
      breakdowns: { priority: [] },
      worklists: {
        assigned: [],
        newAssignments: [],
        pendingAcknowledgement: [],
        acknowledged: [],
        inProgress: [],
        awaitingConfirmation: [],
        reopened: [],
        recentlyUpdated: [],
      },
      newAssignmentWindow: { from: '2026-12-01T00:00:00.000Z' },
      generatedAt: '2026-12-13T00:00:00.000Z',
      ageing: [],
      lastUpdateAgeing: [],
      productivity: {
        uniqueComplaintsWithSubmissions: 0,
        resolutionSubmissions: 0,
        confirmedResolutionCycles: 0,
        uniqueComplaintsWithConfirmedCycles: 0,
        reworkRequestedCycles: 0,
        sampleCount: 0,
        averageComplaintAgeAtFirstSubmissionMilliseconds: 0,
      },
    });

    render(
      <Dashboard
        complaints={sampleComplaints}
        onSelectComplaint={jest.fn()}
        user={{ name: 'Staff Admin', role: 'staff' }}
      />
    );

    expect(screen.getByText(/Welcome back, Staff Admin!/i)).toBeInTheDocument();
    expect(screen.getByText('SA')).toBeInTheDocument();
    expect(screen.getByText('staff')).toBeInTheDocument();
    await waitFor(() => expect(operationalDashboardService.staff).toHaveBeenCalled());
  });

  test('2. displays statistics fetched from complaintService.stats', async () => {
    complaintService.stats.mockResolvedValueOnce({
      total: 12,
      byStatus: {
        Submitted: 3,
        Acknowledged: 2,
        'In Progress': 4,
        Resolved: 2,
        Reopened: 0,
        Closed: 0,
        Rejected: 1,
      },
    });

    render(
      <Dashboard
        complaints={sampleComplaints}
        onSelectComplaint={jest.fn()}
        user={{ name: 'Yashsavi', role: 'student' }}
      />
    );

    const totals = screen.getByLabelText('Complaint totals');
    await waitFor(() => {
      expect(within(totals).getByRole('button', { name: /Total complaints/i })).toHaveTextContent('12');
      expect(within(totals).getByRole('button', { name: /Submitted/i })).toHaveTextContent('3');
      expect(within(totals).getByRole('button', { name: /Acknowledged/i })).toHaveTextContent('2');
      expect(within(totals).getByRole('button', { name: /In Progress/i })).toHaveTextContent('4');
      expect(within(totals).getByRole('button', { name: /Awaiting Confirmation/i })).toHaveTextContent('2');
      expect(within(totals).getByRole('button', { name: /Rejected/i })).toHaveTextContent('1');
    });
  });

  test('3. filters recent complaints by search text', async () => {
    complaintService.stats.mockResolvedValueOnce({
      total: 2,
      submitted: 0,
      acknowledged: 0,
      inProgress: 1,
      resolved: 1,
      rejected: 0,
    });

    render(
      <Dashboard
        complaints={sampleComplaints}
        onSelectComplaint={jest.fn()}
        user={{ name: 'Yashsavi', role: 'student' }}
      />
    );

    fireEvent.change(screen.getByPlaceholderText(/Title or complaint ID/i), {
      target: { value: 'Library' },
    });

    expect(screen.getByText('Wi-Fi down in Library')).toBeInTheDocument();
    expect(screen.queryByText('Broken AC in Room 204')).not.toBeInTheDocument();
    await waitFor(() => expect(complaintService.stats).toHaveBeenCalled());
  });

  test('4. filters complaints by status buttons and shows empty state when none match', async () => {
    complaintService.stats.mockResolvedValueOnce({
      total: 2,
      submitted: 0,
      acknowledged: 0,
      inProgress: 1,
      resolved: 1,
      rejected: 0,
    });

    render(
      <Dashboard
        complaints={sampleComplaints}
        onSelectComplaint={jest.fn()}
        user={{ name: 'Yashsavi', role: 'student' }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Awaiting Confirmation' }));
    expect(screen.getByText('Wi-Fi down in Library')).toBeInTheDocument();
    expect(screen.queryByText('Broken AC in Room 204')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    expect(screen.getByText('No complaints match this view')).toBeInTheDocument();
    await waitFor(() => expect(complaintService.stats).toHaveBeenCalled());
  });

  test('5. invokes onSelectComplaint on card click and shows error when stats fail', async () => {
    complaintService.stats.mockRejectedValueOnce(new Error('Stats service unavailable'));
    const onSelectComplaint = jest.fn();

    render(
      <Dashboard
        complaints={sampleComplaints}
        onSelectComplaint={onSelectComplaint}
        user={{ name: 'Yashsavi', role: 'student' }}
      />
    );

    fireEvent.click(screen.getByText('Broken AC in Room 204'));
    expect(onSelectComplaint).toHaveBeenCalledWith(sampleComplaints[0]);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Stats service unavailable');
    });
  });
});
