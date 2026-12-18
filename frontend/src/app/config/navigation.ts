import type { LucideIcon } from "lucide-react";
import {
  Bell,
  Box,
  Briefcase,
  Building2,
  Calculator,
  ClipboardList,
  Cog,
  FileCheck2,
  FileSearch,
  FileSpreadsheet,
  GitBranch,
  Hash,
  Layers,
  LayoutDashboard,
  PackageCheck,
  Shield,
  ShieldCheck,
  Sliders,
  Truck,
  UserCog,
  Users,
  Wrench,
} from "lucide-react";
import { ROUTES } from "@/app/router/routes";
export type NavGroup =
  | "Commercial"
  | "Engineering"
  | "Production"
  | "Supply Chain"
  | "Quality"
  | "Delivery & Finance"
  | "Enablement";

export interface ModuleNavItem {
  id: string;
  label: string;
  path: string;
  group: NavGroup;
  icon: LucideIcon;
  permission?: string;
  permissions?: readonly string[];
}

/**
 * Centralized module navigation registry.
 * UI visibility checks via `permission` / `permissions` are UX hints only; backend APIs enforce RBAC authoritatively.
 */
export const MODULE_NAVIGATION: readonly ModuleNavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    path: ROUTES.DASHBOARD,
    group: "Commercial",
    icon: LayoutDashboard,
  },
  {
    id: "customers",
    label: "Customers",
    path: ROUTES.CUSTOMERS,
    group: "Commercial",
    icon: Briefcase,
    permission: "crm.customers.read",
  },
  {
    id: "enquiries",
    label: "Enquiries",
    path: ROUTES.ENQUIRIES,
    group: "Commercial",
    icon: ClipboardList,
    permission: "enquiries.records.read",
  },
  {
    id: "rfqs",
    label: "RFQs",
    path: ROUTES.RFQS,
    group: "Commercial",
    icon: FileSpreadsheet,
    permission: "rfqs.records.read",
  },
  {
    id: "engineering",
    label: "Engineering / DFM",
    path: ROUTES.ENGINEERING_QUEUE,
    group: "Engineering",
    icon: Wrench,
    permission: "engineering.dfm.read",
  },
  {
    id: 'costing',
    label: 'Costing & Estimation',
    path: ROUTES.COSTING_QUEUE,
    group: 'Commercial',
    icon: Calculator,
    permission: 'costing.sheets.read',
  },
  {
    id: "quotations",
    label: "Quotations",
    path: ROUTES.QUOTATIONS,
    group: "Commercial",
    icon: FileCheck2,
    permission: "quotations.records.read",
  },
  {
    id: 'sales-orders',
    label: 'Sales Orders',
    path: ROUTES.SALES_ORDERS,
    group: 'Commercial',
    icon: PackageCheck,
    permission: 'sales_orders.records.read',
  },
  {
    id: 'machines',
    label: 'Machines',
    path: ROUTES.MACHINES,
    group: 'Production',
    icon: Cog,
    permission: 'machines.master.read',
  },
  {
    id: 'machine-maintenance',
    label: 'Maintenance',
    path: ROUTES.MACHINES_MAINTENANCE,
    group: 'Production',
    icon: Wrench,
    permission: 'machines.maintenance.read',
  },
  {
    id: "vendors",
    label: "Vendors",
    path: ROUTES.VENDORS,
    group: "Supply Chain",
    icon: Truck,
    permissions: ["vendors.vendor.view", "purchase.vendors.read"],
  },
  {
    id: "raw-materials",
    label: "Raw Materials",
    path: ROUTES.ITEM_MASTER_RAW_MATERIALS,
    group: "Engineering",
    icon: Layers,
    permission: "item_master.raw_materials.view",
  },
  {
    id: "parts",
    label: "Parts",
    path: ROUTES.ITEM_MASTER_PARTS,
    group: "Engineering",
    icon: Box,
    permission: "item_master.parts.view",
  },
  {
    id: "boms",
    label: "Bills of Materials",
    path: ROUTES.BOMS,
    group: "Engineering",
    icon: GitBranch,
    permission: "bom.header.view",
  },
  {
    id: "organization",
    label: "Organization",
    path: ROUTES.ADMIN_ORGANIZATION,
    group: "Enablement",
    icon: Building2,
    permissions: ["admin.organization.view", "settings.system.read"],
  },
  {
    id: "users",
    label: "User Management",
    path: ROUTES.ADMIN_USERS,
    group: "Enablement",
    icon: Users,
    permissions: ["admin.users.view", "settings.users.read"],
  },
  {
    id: "employees",
    label: "Employee Profiles",
    path: ROUTES.ADMIN_EMPLOYEES,
    group: "Enablement",
    icon: UserCog,
    permissions: ["admin.employees.view", "employees.profiles.read"],
  },
  {
    id: "roles",
    label: "Roles & RBAC",
    path: ROUTES.ADMIN_ROLES,
    group: "Enablement",
    icon: Shield,
    permissions: ["admin.roles.view", "settings.roles.read"],
  },
  {
    id: "settings",
    label: "System Settings",
    path: ROUTES.ADMIN_SETTINGS,
    group: "Enablement",
    icon: Sliders,
    permissions: ["admin.settings.view", "settings.system.read"],
  },
  {
    id: "document-sequences",
    label: "Document Numbering",
    path: ROUTES.ADMIN_DOCUMENT_SEQUENCES,
    group: "Enablement",
    icon: Hash,
    permissions: [
      "admin.document_sequences.view",
      "admin.settings.view",
      "settings.system.read",
    ],
  },
  {
    id: "audit-logs",
    label: "Audit Logs",
    path: ROUTES.ADMIN_AUDIT_LOGS,
    group: "Enablement",
    icon: FileSearch,
    permissions: ["admin.audit_logs.view", "settings.security_events.read"],
  },
  {
    id: "notifications",
    label: "Notifications",
    path: ROUTES.ADMIN_NOTIFICATIONS,
    group: "Enablement",
    icon: Bell,
  },
  {
    id: "sessions",
    label: "Active Sessions",
    path: ROUTES.SESSIONS,
    group: "Enablement",
    icon: ShieldCheck,
  },
];
