import { Award, CalendarDays, Clock, UserCheck, Users } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

export function PeopleWorkspaceNav() {
  const user = useAuthStore((s) => s.user);
  const { pathname } = useLocation();

  const items = [
    {
      label: 'Directory',
      to: ROUTES.PEOPLE,
      icon: Users,
      show: hasAnyPermission(user, ['admin.employees.view', 'employees.profiles.read']),
      active:
        pathname === ROUTES.PEOPLE ||
        (pathname.startsWith('/people/') &&
          !pathname.startsWith('/people/shifts') &&
          !pathname.startsWith('/people/calendars') &&
          !pathname.startsWith('/people/assignments') &&
          !pathname.startsWith('/people/skills')),
    },
    {
      label: 'Shifts & Breaks',
      to: ROUTES.PEOPLE_SHIFTS,
      icon: Clock,
      show: hasAnyPermission(user, ['people.shifts.read']),
      active: pathname.startsWith('/people/shifts'),
    },
    {
      label: 'Shift Calendars',
      to: ROUTES.PEOPLE_CALENDARS,
      icon: CalendarDays,
      show: hasAnyPermission(user, ['people.shift_calendars.read']),
      active: pathname.startsWith('/people/calendars'),
    },
    {
      label: 'Shift Assignments',
      to: ROUTES.PEOPLE_ASSIGNMENTS,
      icon: UserCheck,
      show: hasAnyPermission(user, [
        'people.shift_assignments.read',
        'people.shift_assignments.read_self',
      ]),
      active: pathname.startsWith('/people/assignments'),
    },
    {
      label: 'Skill Matrix',
      to: ROUTES.PEOPLE_SKILLS,
      icon: Award,
      show: hasAnyPermission(user, [
        'people.skills.read',
        'people.skills.verify',
        'people.skills.read_self',
      ]),
      active: pathname.startsWith('/people/skills'),
    },
  ].filter((item) => item.show);

  if (items.length <= 1) return null;

  return (
    <nav
      aria-label="People and Workforce sections"
      className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E5E2DA] bg-[#FAF9F5] p-1.5"
    >
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            className={
              item.active
                ? 'inline-flex items-center gap-1.5 rounded-md bg-[#1E1F22] px-3 py-1.5 text-xs font-semibold text-[#F5B800] shadow-xs'
                : 'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[#5C5F66] hover:bg-white hover:text-[#1E1F22]'
            }
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
