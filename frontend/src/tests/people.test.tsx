// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { adminService } from '@/modules/admin/services/admin.service';
import { OperationalEmployeeSelector } from '@/modules/people/components/OperationalEmployeeSelector';
import { EmployeeProfileDetailPage } from '@/modules/people/pages/EmployeeProfileDetailPage';
import { PeopleDirectoryPage } from '@/modules/people/pages/PeopleDirectoryPage';
import { peopleService } from '@/modules/people/services/people.service';
import type { EmployeeProfile } from '@/modules/people/types/people.types';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER_ADMIN_ID = '11111111-1111-4111-8111-111111111101';
const USER_LINKED_ID = '11111111-1111-4111-8111-111111111102';
const EMP_1_ID = '22222222-2222-4222-8222-222222222201';
const EMP_2_ID = '22222222-2222-4222-8222-222222222202';

function buildUser(permissions: string[], roleCode = 'SUPER_ADMIN'): AuthenticatedUser {
  return {
    id: USER_ADMIN_ID,
    email: 'admin@rollamo.in',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-1', code: roleCode, name: roleCode }],
    permissions,
  };
}

function buildEmployee(overrides: Partial<EmployeeProfile> = {}): EmployeeProfile {
  return {
    id: EMP_1_ID,
    userId: USER_LINKED_ID,
    employeeCode: 'EMP-101',
    firstName: 'Ramesh',
    lastName: 'Nair',
    designation: 'Lead CNC Setter',
    department: 'CNC Turning',
    phone: '+91 98765 11111',
    email: 'ramesh@rollamo.in',
    employmentStatus: 'ACTIVE',
    isActive: true,
    joinedAt: '2024-03-15T00:00:00.000Z',
    createdAt: '2026-01-10T08:00:00.000Z',
    updatedAt: '2026-01-10T08:00:00.000Z',
    linkedUser: {
      id: USER_LINKED_ID,
      email: 'ramesh.user@rollamo.in',
      status: 'ACTIVE',
    },
    ...overrides,
  };
}

function setNativeInputValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto =
    el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Module 21A.1 — People & Employee Directory Frontend', () => {
  let container: HTMLDivElement;
  let root: Root;

  const flushPromises = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

  const renderWithRouter = async (ui: React.ReactElement, initialEntries: string[]) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();
  };

  const clickButtonByText = (text: string) => {
    const buttons = Array.from(container.querySelectorAll('button'));
    const btn = buttons.find((b) => b.textContent?.includes(text));
    if (!btn) {
      throw new Error(`Button "${text}" not found`);
    }
    btn.click();
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers /people route and blocks unauthorized users via ProtectedRoute', async () => {
    const peopleNav = MODULE_NAVIGATION.find((n) => n.path === ROUTES.PEOPLE);
    expect(peopleNav).toBeDefined();
    expect(peopleNav?.permissions).toEqual(['admin.employees.view', 'employees.profiles.read']);

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['dashboard.overview.read'], 'OPERATOR'),
    });

    await renderWithRouter(
      <Routes>
        <Route
          element={
            <ProtectedRoute
              requiredPermissions={['admin.employees.view', 'employees.profiles.read']}
              requireAll={false}
            />
          }
        >
          <Route path={ROUTES.PEOPLE} element={<PeopleDirectoryPage />} />
        </Route>
      </Routes>,
      [ROUTES.PEOPLE],
    );

    expect(container.textContent).toContain('Access Denied');
    expect(container.textContent).not.toContain('Add Employee');
  });

  it('renders PeopleDirectoryPage with filters, pagination, read-only RBAC hiding, and retry on error', async () => {
    const listSpy = vi
      .spyOn(peopleService, 'listEmployees')
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValue({
        data: [
          buildEmployee(),
          buildEmployee({
            id: EMP_2_ID,
            userId: null,
            linkedUser: null,
            employeeCode: 'EMP-102',
            firstName: 'Suresh',
            lastName: 'Patel',
            department: 'Tool Room',
            employmentStatus: 'ON_LEAVE',
            isActive: false,
          }),
        ],
        meta: { page: 1, limit: 20, total: 2, totalPages: 1 },
      });

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['employees.profiles.read'], 'HR_VIEWER'),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE} element={<PeopleDirectoryPage />} />
      </Routes>,
      [ROUTES.PEOPLE],
    );

    expect(container.textContent).toContain('Unable to load employee directory');
    await act(async () => {
      clickButtonByText('Retry');
    });
    await flushPromises();

    expect(container.textContent).toContain('Ramesh Nair');
    expect(container.textContent).toContain('EMP-101');
    expect(container.textContent).toContain('Suresh Patel');
    expect(container.textContent).toContain('On Leave');
    // Read-only user must not see Add Employee or Edit actions
    expect(container.textContent).not.toContain('Add Employee');
    expect(container.textContent).not.toContain('Edit');
    expect(listSpy).toHaveBeenCalled();

    const statusSelect = container.querySelector(
      'select[aria-label="Filter by employment status"]',
    ) as HTMLSelectElement;
    await act(async () => {
      setNativeInputValue(statusSelect, 'ON_LEAVE');
    });
    await flushPromises();

    expect(listSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        page: 1,
        employmentStatus: 'ON_LEAVE',
      }),
    );
  });

  it('validates required fields and submits employee creation via /api/v1/people/employees', async () => {
    vi.spyOn(peopleService, 'listEmployees').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });
    vi.spyOn(adminService, 'listUsers').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
    });
    const createSpy = vi.spyOn(peopleService, 'createEmployee').mockResolvedValue(buildEmployee());

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser([
        'employees.profiles.read',
        'employees.profiles.create',
        'admin.users.view',
      ]),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE} element={<PeopleDirectoryPage />} />
      </Routes>,
      [ROUTES.PEOPLE],
    );

    expect(container.textContent).toContain('No employee profiles found');
    await act(async () => {
      clickButtonByText('Add Employee');
    });

    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(container.textContent).toContain('Employee code must be at least 2 characters');
    expect(createSpy).not.toHaveBeenCalled();

    const codeInput = container.querySelector('input[name="employeeCode"]') as HTMLInputElement;
    const firstInput = container.querySelector('input[name="firstName"]') as HTMLInputElement;
    const lastInput = container.querySelector('input[name="lastName"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(codeInput, 'emp-101');
      setNativeInputValue(firstInput, 'Ramesh');
      setNativeInputValue(lastInput, 'Nair');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        employeeCode: 'EMP-101',
        firstName: 'Ramesh',
        lastName: 'Nair',
        employmentStatus: 'ACTIVE',
      }),
    );
  });

  it('renders EmployeeProfileDetailPage with workforce metadata and supports profile editing', async () => {
    vi.spyOn(peopleService, 'getEmployeeById').mockResolvedValue(buildEmployee());
    const updateSpy = vi
      .spyOn(peopleService, 'updateEmployee')
      .mockResolvedValue(buildEmployee({ designation: 'Master CNC Programmer' }));

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['employees.profiles.read', 'employees.profiles.update']),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_DETAIL} element={<EmployeeProfileDetailPage />} />
      </Routes>,
      [ROUTES.peopleDetail(EMP_1_ID)],
    );

    expect(container.textContent).toContain('Ramesh Nair');
    expect(container.textContent).toContain('Lead CNC Setter');
    expect(container.textContent).toContain('ramesh.user@rollamo.in');

    await act(async () => {
      clickButtonByText('Edit Profile');
    });
    const desigInput = container.querySelector('input[name="designation"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(desigInput, 'Master CNC Programmer');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(updateSpy).toHaveBeenCalledWith(
      EMP_1_ID,
      expect.objectContaining({ designation: 'Master CNC Programmer' }),
    );
  });

  it('renders OperationalEmployeeSelector search, loading, empty, error/retry, and ineligible current assignee warning', async () => {
    const lookupSpy = vi
      .spyOn(peopleService, 'listOperationalEmployees')
      .mockRejectedValueOnce(new Error('Lookup service timeout'))
      .mockResolvedValueOnce({
        data: [
          {
            id: EMP_1_ID,
            employeeCode: 'EMP-101',
            firstName: 'Ramesh',
            lastName: 'Nair',
            designation: 'Lead CNC Setter',
            department: 'CNC Turning',
            employmentStatus: 'ACTIVE',
            isActive: true,
          },
        ],
        meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
      })
      .mockResolvedValue({
        data: [],
        meta: { page: 1, limit: 25, total: 0, totalPages: 1 },
      });

    const onSelect = vi.fn();
    await renderWithRouter(
      <OperationalEmployeeSelector
        enabled
        selectedEmployeeId=""
        onSelect={onSelect}
        currentAssignedEmployee={{
          id: EMP_2_ID,
          employeeCode: 'EMP-OLD',
          firstName: 'Former',
          lastName: 'Tech',
          designation: 'Electrician',
        }}
      />,
      ['/'],
    );

    expect(container.textContent).toContain('Lookup service timeout');
    await act(async () => {
      clickButtonByText('Retry');
    });
    await flushPromises();

    expect(container.textContent).toContain('EMP-101');
    expect(container.textContent).toContain('EMP-OLD');
    expect(container.textContent).toContain('not in active operational eligibility');

    await act(async () => {
      const radioBtn = container.querySelector('[role="radio"]') as HTMLButtonElement;
      radioBtn.click();
    });
    expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: EMP_1_ID }));

    const searchInput = container.querySelector(
      'input[name="operationalEmployeeSearch"]',
    ) as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(searchInput, 'NO_MATCH_999');
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 260));
    });
    await flushPromises();
    expect(lookupSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'NO_MATCH_999' }),
    );
    expect(container.textContent).toContain('No active eligible employees match your search');
  });
});
