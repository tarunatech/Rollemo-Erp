import type { AuthenticatedUser } from '../../types/api.types.js';

export const SHIFT_CATEGORIES = ['GENERAL', 'MORNING', 'EVENING', 'CUSTOM'] as const;
export type ShiftCategory = (typeof SHIFT_CATEGORIES)[number];

export const SHIFT_REVISION_STATUSES = ['ACTIVE', 'SUPERSEDED'] as const;
export type ShiftRevisionStatus = (typeof SHIFT_REVISION_STATUSES)[number];

export const SHIFT_PRODUCTION_DATE_ANCHORS = ['SHIFT_START_DATE'] as const;
export type ShiftProductionDateAnchor = (typeof SHIFT_PRODUCTION_DATE_ANCHORS)[number];

export interface ShiftActorContext {
  userId: string;
  authenticatedUser?: AuthenticatedUser;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface ShiftBreakIntervalRecord {
  id: string;
  shiftRevisionId: string;
  breakName: string;
  startTime: string;
  endTime: string;
  startOffsetMinutes: number;
  endOffsetMinutes: number;
  durationMinutes: number;
  isPaid: boolean;
  displayOrder: number;
  createdAt: Date;
}

export interface ShiftRevisionRecord {
  id: string;
  shiftDefinitionId: string;
  revisionNumber: number;
  status: ShiftRevisionStatus;
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  timezone: string;
  productionDateAnchor: ShiftProductionDateAnchor;
  grossDurationMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  netWorkingMinutes: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  changeReason: string | null;
  supersededAt: Date | null;
  supersededBy: string | null;
  createdBy: string | null;
  createdAt: Date;
  breaks: ShiftBreakIntervalRecord[];
}

export interface ShiftDefinitionSummary {
  id: string;
  shiftCode: string;
  shiftName: string;
  category: ShiftCategory;
  description: string | null;
  currentRevisionId: string | null;
  isActive: boolean;
  deactivatedEffectiveDate?: string | null;
  deactivatedAt: Date | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  currentRevision: ShiftRevisionRecord | null;
}

export type ShiftDefinitionDetail = ShiftDefinitionSummary;

export interface ListShiftsFilters {
  page: number;
  limit: number;
  search?: string;
  category?: ShiftCategory;
  isActive?: boolean;
  isOvernight?: boolean;
  asOfDate?: string;
}

export interface ResolvedShiftWindow {
  productionDate: string;
  endLocalDate: string;
  productionDateAnchor: ShiftProductionDateAnchor;
  timezone: string;
  isOvernight: boolean;
  startsAtUtc: Date;
  endsAtUtc: Date;
  nominalGrossMinutes: number;
  elapsedUtcMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  netWorkingMinutes: number;
}
