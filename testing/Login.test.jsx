import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Login from '../frontend/src/pages/Login.jsx';
import { authService } from '../frontend/src/services/authService.js';

jest.mock('../frontend/src/services/authService.js', () => ({
  authService: {
    login: jest.fn(),
    register: jest.fn(),
    logout: jest.fn(),
    me: jest.fn(),
  },
}));

describe('Login Page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('1. renders student login portal with registration toggle by default', () => {
    render(<Login onLogin={jest.fn()} onBack={jest.fn()} />);

    expect(screen.getByRole('heading', { name: 'Student Login' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email Address')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New to CampusFix\? Create an account/i })).toBeInTheDocument();
  });

  test('2. renders staff login portal and hides public registration', () => {
    render(<Login selectedRole="staff" onLogin={jest.fn()} onBack={jest.fn()} />);

    expect(screen.getByRole('heading', { name: 'Staff Login' })).toBeInTheDocument();
    expect(screen.getByText('STAFF PORTAL')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create an account/i })).not.toBeInTheDocument();
  });

  test('3. toggles password visibility when clicking the eye button', () => {
    render(<Login onLogin={jest.fn()} onBack={jest.fn()} />);

    const passwordInput = screen.getByLabelText('Password');
    expect(passwordInput).toHaveAttribute('type', 'password');

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(passwordInput).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  test('4. submits valid student credentials and calls onLogin with backend user', async () => {
    const studentUser = { id: 'u1', name: 'Yashsavi', email: 'yashsavi@gmail.com', role: 'student' };
    authService.login.mockResolvedValueOnce({ user: studentUser });
    const onLogin = jest.fn();

    render(<Login selectedRole="student" onLogin={onLogin} onBack={jest.fn()} />);

    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: ' yashsavi@gmail.com ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Student@123' } });
    fireEvent.click(screen.getByRole('button', { name: /Login/i }));

    await waitFor(() => {
      expect(authService.login).toHaveBeenCalledWith({
        email: 'yashsavi@gmail.com',
        password: 'Student@123',
      });
      expect(onLogin).toHaveBeenCalledWith(studentUser);
    });
  });

  test('5. blocks student account from staff portal and logs out session', async () => {
    authService.login.mockResolvedValueOnce({
      user: { id: 'u1', name: 'Yashsavi', email: 'yashsavi@gmail.com', role: 'student' },
    });
    authService.logout.mockResolvedValueOnce({ message: 'Signed out.' });
    const onLogin = jest.fn();

    render(<Login selectedRole="staff" onLogin={onLogin} onBack={jest.fn()} />);

    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'yashsavi@gmail.com' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Student@123' } });
    fireEvent.click(screen.getByRole('button', { name: /Login/i }));

    await waitFor(() => {
      expect(authService.logout).toHaveBeenCalled();
      expect(onLogin).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Unauthorized access! This account is not registered as Staff.'
      );
    });
  });
});
