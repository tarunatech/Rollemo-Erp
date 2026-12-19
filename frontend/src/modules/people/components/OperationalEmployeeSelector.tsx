import { CheckCircle2, RefreshCw, Search, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useOperationalEmployeesListQuery } from '../hooks/usePeople';
import type { OperationalEmployeeSummary } from '../types/people.types';

export interface AssignedEmployeeContext {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation?: string | null;
}

interface OperationalEmployeeSelectorProps {
  enabled: boolean;
  selectedEmployeeId: string;
  onSelect: (employee: OperationalEmployeeSummary) => void;
  currentAssignedEmployee?: AssignedEmployeeContext | null;
  error?: string | null;
}

export function OperationalEmployeeSelector({
  enabled,
  selectedEmployeeId,
  onSelect,
  currentAssignedEmployee,
  error,
}: OperationalEmployeeSelectorProps) {
  const [searchInput, setSearchInput] = useState('');
  const [departmentInput, setDepartmentInput] = useState('');
  const debouncedSearch = useDebounce(searchInput, 200);
  const debouncedDepartment = useDebounce(departmentInput, 200);

  const query = useOperationalEmployeesListQuery(
    {
      page: 1,
      limit: 25,
      search: debouncedSearch || undefined,
      department: debouncedDepartment || undefined,
    },
    { enabled },
  );

  if (!enabled) {
    return (
      <div
        role="alert"
        className="flex items-start gap-2.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div>
          <p className="font-semibold">Operational directory access required</p>
          <p className="mt-0.5">
            Selecting an eligible technician requires{' '}
            <code>people.operational_directory.read</code> permission.
          </p>
        </div>
      </div>
    );
  }

  const candidates = query.data?.data ?? [];
  const totalMatches = query.data?.meta?.total ?? candidates.length;
  const hasSearchFilter = Boolean(debouncedSearch.trim() || debouncedDepartment.trim());
  const currentInActiveList =
    currentAssignedEmployee && candidates.some((c) => c.id === currentAssignedEmployee.id);
  const showCurrentIneligibleWarning =
    Boolean(currentAssignedEmployee) &&
    query.isSuccess &&
    !hasSearchFilter &&
    !currentInActiveList &&
    totalMatches <= candidates.length;

  return (
    <div className="space-y-3">
      {currentAssignedEmployee && (
        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#1E1F22]">
          <span className="font-semibold uppercase tracking-wide text-[#5C5F66]">
            Currently Assigned:{' '}
          </span>
          <span className="font-mono font-bold">{currentAssignedEmployee.employeeCode}</span> —{' '}
          {currentAssignedEmployee.firstName} {currentAssignedEmployee.lastName}
          {currentAssignedEmployee.designation ? ` (${currentAssignedEmployee.designation})` : ''}
          {showCurrentIneligibleWarning && (
            <p className="mt-1 text-amber-800">
              Current assignee is not in active operational eligibility; choose an active
              employee below to reassign.
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#8E929B]" />
          <input
            type="text"
            name="operationalEmployeeSearch"
            aria-label="Search active employees by code or name"
            placeholder="Search code, first or last name..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-8 pr-2.5 text-xs text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
        </div>
        <input
          type="text"
          name="operationalEmployeeDepartment"
          aria-label="Filter employees by department"
          placeholder="Filter department (optional)..."
          value={departmentInput}
          onChange={(e) => setDepartmentInput(e.target.value)}
          className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-2.5 text-xs text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
        />
      </div>

      {query.isLoading ? (
        <div className="rounded-md border border-[#E5E2DA] bg-white px-3 py-4 text-center text-xs text-[#5C5F66]">
          Loading eligible active employees...
        </div>
      ) : query.isError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700"
        >
          <span>
            {query.error instanceof Error
              ? query.error.message
              : 'Unable to load eligible employees.'}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={<RefreshCw className="h-3 w-3" />}
            onClick={() => void query.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : candidates.length === 0 ? (
        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-4 text-center text-xs text-[#5C5F66]">
          No active eligible employees match your search.
        </div>
      ) : (
        <div
          role="radiogroup"
          aria-label="Eligible active employees"
          className="max-h-56 divide-y divide-[#E5E2DA] overflow-y-auto rounded-md border border-[#E5E2DA] bg-white"
        >
          {candidates.map((emp) => {
            const isSelected = selectedEmployeeId === emp.id;
            return (
              <button
                key={emp.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => onSelect(emp)}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                  isSelected ? 'bg-[#FEF3C7] text-[#1E1F22]' : 'hover:bg-[#FAF9F5] text-[#1E1F22]'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-bold">{emp.employeeCode}</span>
                    <span className="font-semibold">
                      {emp.firstName} {emp.lastName}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-[#5C5F66]">
                    {emp.designation || 'No designation'}
                    {emp.department ? ` • ${emp.department}` : ''}
                  </p>
                </div>
                {isSelected && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#B45309]" />}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}
