import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import EditPartForm from '../EditPartForm';
import { hasPermission as realHasPermission } from '../../utils/permissions';

let mockRole = 'tech';
jest.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'u', role: mockRole },
    hasPermission: (p: string) => realHasPermission(mockRole, p),
  }),
}));

jest.mock('react-redux', () => ({
  useDispatch: () => jest.fn(),
}));

jest.mock('../ManagePartSuppliers', () => ({
  __esModule: true,
  default: () => null,
}));

const mockGet = jest.fn();
jest.mock('../../utils/axios', () => ({
  __esModule: true,
  default: {
    get: (...args: unknown[]) => mockGet(...args),
    put: jest.fn(),
    post: jest.fn(),
  },
}));

const renderAs = (role: string) => {
  mockRole = role;
  return render(
    <MemoryRouter initialEntries={['/parts/3/edit']}>
      <Routes>
        <Route path="/parts/:id/edit" element={<EditPartForm />} />
      </Routes>
    </MemoryRouter>
  );
};

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockGet.mockImplementation((url: string) => {
    if (url === '/api/v1/parts/3') {
      return Promise.resolve({
        data: { part_id: 3, name: 'Resistor', quantity: 12, minimum_quantity: 2, internal_part_number: 'R-1' },
      });
    }
    return Promise.resolve({ data: [] });
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('a tech sees the quantity as read-only, with where to change it', async () => {
  renderAs('tech');
  const qty = await screen.findByRole('spinbutton', { name: /^Quantity/ });
  expect(qty).toBeDisabled();
  expect(screen.getByText('Use Check Out or Return Parts')).toBeInTheDocument();
});

test('an admin can still change the quantity', async () => {
  renderAs('admin');
  expect(await screen.findByRole('spinbutton', { name: /^Quantity/ })).toBeEnabled();
  expect(screen.queryByText('Use Check Out or Return Parts')).not.toBeInTheDocument();
});
