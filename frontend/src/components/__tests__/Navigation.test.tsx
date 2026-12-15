import React from 'react';
import { render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import Navigation from '../Navigation';

const mockUseAuth = jest.fn();
jest.mock('../../contexts/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => mockUseAuth(),
}));

const adminAuthContext = {
  user: { id: 1, username: 'admin', name: 'Admin User', role: 'ADMIN' },
  logout: jest.fn(),
  hasPermission: () => true,
  isAuthenticated: true,
  loading: false,
  userRole: 'ADMIN',
};

const unauthContext = {
  user: null,
  logout: jest.fn(),
  hasPermission: () => false,
  isAuthenticated: false,
  loading: false,
  userRole: null,
};

const renderNav = () =>
  render(
    <BrowserRouter>
      <Navigation><div>content</div></Navigation>
    </BrowserRouter>
  );

describe('Navigation Component', () => {
  beforeEach(() => {
    mockUseAuth.mockReturnValue(adminAuthContext);
  });

  test('renders AppBar with IMMS brand name', () => {
    renderNav();
    expect(screen.getAllByText('IMMS').length).toBeGreaterThanOrEqual(1);
  });

  test('renders navigation links', () => {
    renderNav();
    expect(screen.getByText('PARTS')).toBeInTheDocument();
    expect(screen.getByText('PARTS USAGE HISTORY')).toBeInTheDocument();
    expect(screen.getByText('MACHINES')).toBeInTheDocument();
    expect(screen.getByText('DASHBOARD')).toBeInTheDocument();
  });

  test('"MAINTENANCE SYSTEM" renders as an external anchor with target="_blank"', () => {
    renderNav();
    const link = screen.getByText(/MAINTENANCE SYSTEM/i).closest('a');
    expect(link).not.toBeNull();
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  test('"MAINTENANCE SYSTEM" href points to MCS base URL with token fragment', () => {
    renderNav();
    const link = screen.getByText(/MAINTENANCE SYSTEM/i).closest('a');
    const href = link?.getAttribute('href') ?? '';
    expect(href).toMatch(/localhost:3003/);
    expect(href).toContain('#token=');
    expect(href).toContain('&user=');
  });

  test('"MAINTENANCE SYSTEM" is hidden when user has no permissions', () => {
    mockUseAuth.mockReturnValue(unauthContext);
    renderNav();
    expect(screen.queryByText(/MAINTENANCE SYSTEM/i)).not.toBeInTheDocument();
  });

  test('"MAINTENANCE CALLS" internal route is not in the nav', () => {
    renderNav();
    expect(screen.queryByText(/^MAINTENANCE CALLS$/i)).not.toBeInTheDocument();
  });

  test('renders username in AppBar', () => {
    renderNav();
    expect(screen.getByText(/admin/i)).toBeInTheDocument();
  });
});

const badgeAuthContext = (technician_name = 'Jane Smith') => ({
  ...adminAuthContext,
  user: { id: 4, username: 'tech', role: 'tech', auth: 'badge', technician_id: 7, technician_name, badge_id: 'B-1' },
  userRole: 'tech',
  loginWithBadge: jest.fn(),
  endBadgeSession: jest.fn(),
});

// jsdom has no matchMedia. MUI's useMediaQuery reads it, so answering every query with a match simulates a narrow screen.
const asNarrowScreen = () => {
  window.matchMedia = jest.fn().mockImplementation((query: string) => ({
    matches: true, media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(),
    addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn(),
  }));
};

describe('top bar during a badge session', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => { window.matchMedia = realMatchMedia; });

  test('shows the tech name on its own, after "Checking out as"', () => {
    mockUseAuth.mockReturnValue(badgeAuthContext());
    renderNav();
    expect(screen.getByText('Checking out as')).toBeInTheDocument();
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not you? Log out' })).toBeInTheDocument();
  });

  test('keeps the name and the log-out button on a narrow screen', () => {
    asNarrowScreen();
    mockUseAuth.mockReturnValue(badgeAuthContext());
    renderNav();
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Not you? Log out' })).toBeInTheDocument();
    // The narrow layout ran: icon-only log-out (no visible label) and the caption stacked above the name
    expect(screen.queryByText('Not you? Log out')).not.toBeInTheDocument();
    expect(getComputedStyle(screen.getByText('Checking out as').parentElement as HTMLElement).flexDirection).toBe('column');
  });

  test('shows the next tech name once a swipe switches the session', () => {
    mockUseAuth.mockReturnValue(badgeAuthContext('Jane Smith'));
    const { rerender } = renderNav();
    mockUseAuth.mockReturnValue(badgeAuthContext('Ben Ortiz'));
    rerender(<BrowserRouter><Navigation><div>content</div></Navigation></BrowserRouter>);
    expect(screen.getByText('Ben Ortiz')).toBeInTheDocument();
    expect(screen.queryByText('Jane Smith')).not.toBeInTheDocument();
  });
});

test('an admin top bar has no "Checking out as" and keeps Sign Out', () => {
  mockUseAuth.mockReturnValue(adminAuthContext);
  renderNav();
  expect(screen.queryByText('Checking out as')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sign Out' })).toBeInTheDocument();
});
