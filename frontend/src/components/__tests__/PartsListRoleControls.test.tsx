import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import PartsList from '../PartsList';
import { hasPermission as realHasPermission } from '../../utils/permissions';

let mockRole = 'tech';
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'u', role: mockRole },
    badgeConfig: { enabled: false, idleMinutes: 3 },
    badgeConfigLoaded: true,
    logout: jest.fn(),
    hasPermission: (p: string) => realHasPermission(mockRole, p),
  }),
}));

const mockGet = jest.fn();
jest.mock('../../utils/axios', () => ({
  __esModule: true,
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    put: jest.fn(),
    post: jest.fn(),
    delete: jest.fn(),
  },
}));

const resistor = {
  part_id: 3,
  name: 'Resistor',
  description: '',
  manufacturer_part_number: 'R-1',
  quantity: 12,
  minimum_quantity: 2,
  location: '',
  unit_cost: 1,
  status: 'active',
};

const renderAs = (role: string) => {
  mockRole = role;
  return render(
    <MemoryRouter>
      <PartsList />
    </MemoryRouter>
  );
};

const openEditOnFirstRow = async () => {
  await screen.findByText('Resistor');
  // The Actions column is hidden by default; turn it on from the columns menu.
  fireEvent.click(screen.getByTitle('Show/hide columns'));
  fireEvent.click(await screen.findByText('Actions'));
  fireEvent.click(screen.getAllByTestId('edit-button')[0]);
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  mockGet.mockImplementation((url: string) => {
    if (url.startsWith('/api/v1/parts?')) {
      return Promise.resolve({ data: { items: [resistor], total: 1 } });
    }
    return Promise.resolve({ data: [] });
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('a tech does not see Import', async () => {
  renderAs('tech');
  await screen.findByText('Resistor');
  expect(screen.queryByRole('button', { name: /^Import$/ })).not.toBeInTheDocument();
});

test('an admin sees Import', async () => {
  renderAs('admin');
  await screen.findByText('Resistor');
  expect(screen.getByRole('button', { name: /^Import$/ })).toBeInTheDocument();
});

test('a tech editing a part sees the quantity as read-only', async () => {
  renderAs('tech');
  await openEditOnFirstRow();
  expect(await screen.findByRole('spinbutton', { name: /^Quantity/ })).toBeDisabled();
  expect(screen.getByText('Use Check Out or Return Parts')).toBeInTheDocument();
});

test('an admin editing a part can change the quantity', async () => {
  renderAs('admin');
  await openEditOnFirstRow();
  expect(await screen.findByRole('spinbutton', { name: /^Quantity/ })).toBeEnabled();
});
