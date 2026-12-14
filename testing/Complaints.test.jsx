import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import Complaints from '../frontend/src/pages/Complaints.jsx';
import { complaintService } from '../frontend/src/services/complaintService.js';

jest.mock('../frontend/src/services/complaintService.js', () => ({
  complaintService: {
    list: jest.fn(),
  },
}));

const mockComplaints = [
  {
    _id: 'c1',
    title: 'Streetlight out near gate',
    location: 'Main Gate',
    category: 'Electricity',
    priority: 'High',
    status: 'Submitted',
  },
  {
    _id: 'c2',
    title: 'Water cooler filter alert',
    location: 'Block C',
    category: 'Water',
    priority: 'Low',
    status: 'Resolved',
  },
];

describe('Complaints Page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('1. renders student title by default and staff title when staffView is true', async () => {
    complaintService.list.mockResolvedValue({
      complaints: [],
      pagination: { page: 1, pages: 1, total: 0 },
    });

    const { rerender } = render(<Complaints complaints={[]} onSelectComplaint={jest.fn()} />);
    expect(screen.getByRole('heading', { name: /All Complaints/i })).toBeInTheDocument();
    await screen.findByText(/No complaints yet/i);

    rerender(<Complaints complaints={[]} onSelectComplaint={jest.fn()} staffView />);
    expect(screen.getByRole('heading', { name: /Manage Complaints/i })).toBeInTheDocument();
    await screen.findByText(/No complaints yet/i);
    expect(complaintService.list).toHaveBeenCalled();
  });

  test('2. loads and renders complaints from complaintService.list', async () => {
    complaintService.list.mockResolvedValueOnce({
      complaints: mockComplaints,
      pagination: { page: 1, pages: 1, total: 2 },
    });

    render(<Complaints complaints={[]} onSelectComplaint={jest.fn()} />);

    await waitFor(() => {
      expect(screen.getByText('Streetlight out near gate')).toBeInTheDocument();
      expect(screen.getByText('Water cooler filter alert')).toBeInTheDocument();
    });
  });

  test('3. requests filtered complaints when clicking a status filter button', async () => {
    complaintService.list
      .mockResolvedValueOnce({
        complaints: mockComplaints,
        pagination: { page: 1, pages: 1, total: 2 },
      })
      .mockResolvedValueOnce({
        complaints: [mockComplaints[1]],
        pagination: { page: 1, pages: 1, total: 1 },
      });

    render(<Complaints complaints={[]} onSelectComplaint={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Streetlight out near gate')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Awaiting Confirmation' }));

    await waitFor(() => {
      expect(complaintService.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: '', status: 'Resolved', page: 1, limit: 10, sort: 'priority' }),
        expect.any(Object)
      );
      expect(screen.getByText('Water cooler filter alert')).toBeInTheDocument();
    });
  });

  test('4. debounces search input and queries complaintService.list', async () => {
    jest.useFakeTimers();
    complaintService.list.mockResolvedValue({
      complaints: [mockComplaints[0]],
      pagination: { page: 1, pages: 1, total: 1 },
    });

    render(<Complaints complaints={[]} onSelectComplaint={jest.fn()} />);

    await act(async () => {
      jest.runAllTimers();
      await Promise.resolve();
    });
    await waitFor(() => expect(complaintService.list).toHaveBeenCalledTimes(1));
    await screen.findByText('Streetlight out near gate');

    fireEvent.change(screen.getByPlaceholderText('Enter title or ID'), {
      target: { value: 'Streetlight' },
    });

    await act(async () => {
      jest.advanceTimersByTime(250);
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(complaintService.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'Streetlight', status: '', page: 1, limit: 10, sort: 'priority' }),
        expect.any(Object)
      );
      expect(screen.queryByText('Loading complaints…')).not.toBeInTheDocument();
    });
  });

  test('5. supports pagination Next button and selecting a complaint card', async () => {
    complaintService.list
      .mockResolvedValueOnce({
        complaints: [mockComplaints[0]],
        pagination: { page: 1, pages: 2, total: 12 },
      })
      .mockResolvedValueOnce({
        complaints: [mockComplaints[1]],
        pagination: { page: 2, pages: 2, total: 12 },
      });
    const onSelectComplaint = jest.fn();

    render(<Complaints complaints={[]} onSelectComplaint={onSelectComplaint} />);

    await waitFor(() => expect(screen.getByText('Page 1 of 2 · 12 complaints')).toBeInTheDocument());
    fireEvent.click(screen.getByText('Streetlight out near gate'));
    expect(onSelectComplaint).toHaveBeenCalledWith(mockComplaints[0]);

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(complaintService.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: '', status: '', page: 2, limit: 10, sort: 'priority' }),
        expect.any(Object)
      );
      expect(screen.getByText('Page 2 of 2 · 12 complaints')).toBeInTheDocument();
    });
  });
});
