import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Dashboard from '../frontend/src/pages/Dashboard.jsx';
import { complaintService } from '../frontend/src/services/complaintService.js';

jest.mock('../frontend/src/services/complaintService.js', () => ({
  complaintService: {
    stats: jest.fn(),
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
    jest.clearAllMocks();
  });

  test('1. renders personalized greeting, computed initials, and user role', async () => {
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
        user={{ name: 'Staff Admin', role: 'staff' }}
      />
    );

    expect(screen.getByText(/Welcome back, Staff Admin!/i)).toBeInTheDocument();
    expect(screen.getByText('SA')).toBeInTheDocument();
    expect(screen.getByText('staff')).toBeInTheDocument();
    await waitFor(() => expect(complaintService.stats).toHaveBeenCalled());
  });

  test('2. displays statistics fetched from complaintService.stats', async () => {
    complaintService.stats.mockResolvedValueOnce({
      total: 12,
      submitted: 3,
      acknowledged: 2,
      inProgress: 4,
      resolved: 2,
      rejected: 1,
    });

    render(
      <Dashboard
        complaints={sampleComplaints}
        onSelectComplaint={jest.fn()}
        user={{ name: 'Yashsavi', role: 'student' }}
      />
    );

    await waitFor(() => {
      expect(screen.getByText('12')).toBeInTheDocument();
      expect(screen.getByText('5')).toBeInTheDocument(); // submitted (3) + acknowledged (2)
      expect(screen.getByText('4')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
      expect(screen.getByText('1')).toBeInTheDocument();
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

    fireEvent.change(screen.getByPlaceholderText(/Search complaints/i), {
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

    fireEvent.click(screen.getByRole('button', { name: 'Resolved' }));
    expect(screen.getByText('Wi-Fi down in Library')).toBeInTheDocument();
    expect(screen.queryByText('Broken AC in Room 204')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Rejected' }));
    expect(screen.getByText('No complaints found')).toBeInTheDocument();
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
