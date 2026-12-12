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

describe('Register Flow', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('1. switches to registration mode when clicking Create an account', () => {
    render(<Login selectedRole="student" onLogin={jest.fn()} onBack={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /New to CampusFix\? Create an account/i }));

    expect(screen.getByRole('heading', { name: 'Create your account' })).toBeInTheDocument();
    expect(screen.getByLabelText('Full Name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create Account/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Already have an account\? Sign in/i })).toBeInTheDocument();
  });

  test('2. validates full name length before calling authService.register', () => {
    const { container } = render(<Login selectedRole="student" onLogin={jest.fn()} onBack={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /New to CampusFix\? Create an account/i }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'A' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'student@campusfix.edu' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Student@1234' } });

    fireEvent.submit(container.querySelector('form'));

    expect(screen.getByRole('alert')).toHaveTextContent('Name must contain 2–100 characters.');
    expect(authService.register).not.toHaveBeenCalled();
  });

  test('3. validates password length before calling authService.register', () => {
    const { container } = render(<Login selectedRole="student" onLogin={jest.fn()} onBack={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /New to CampusFix\? Create an account/i }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'New Student' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'student@campusfix.edu' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'short' } });

    fireEvent.submit(container.querySelector('form'));

    expect(screen.getByRole('alert')).toHaveTextContent('Password must be 8–128 characters.');
    expect(authService.register).not.toHaveBeenCalled();
  });

  test('4. submits valid registration details and calls onLogin with new student user', async () => {
    const createdUser = { id: 'u2', name: 'New Student', email: 'student.new@campusfix.edu', role: 'student' };
    authService.register.mockResolvedValueOnce({ user: createdUser });
    const onLogin = jest.fn();

    render(<Login selectedRole="student" onLogin={onLogin} onBack={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /New to CampusFix\? Create an account/i }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: '  New Student  ' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: '  student.new@campusfix.edu  ' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Student@1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(authService.register).toHaveBeenCalledWith({
        name: 'New Student',
        email: 'student.new@campusfix.edu',
        password: 'Student@1234',
      });
      expect(onLogin).toHaveBeenCalledWith(createdUser);
    });
  });

  test('5. displays server error alert when registration fails', async () => {
    authService.register.mockRejectedValueOnce(new Error('An account with this email already exists.'));
    const onLogin = jest.fn();

    render(<Login selectedRole="student" onLogin={onLogin} onBack={jest.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: /New to CampusFix\? Create an account/i }));
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'New Student' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'existing@campusfix.edu' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'Student@1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(onLogin).not.toHaveBeenCalled();
      expect(screen.getByRole('alert')).toHaveTextContent('An account with this email already exists.');
    });
  });
});
