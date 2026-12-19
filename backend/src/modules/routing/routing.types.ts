import type { AuthenticatedUser } from '../../types/api.types.js';

export type RoutingRevisionStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'ACTIVE'
  | 'SUPERSEDED'
  | 'INACTIVE';

export type RoutingTimeUnit = 'SECONDS' | 'MINUTES' | 'HOURS';
export type RoutingExpectedOutputBasis = 'PER_PIECE' | 'PER_CYCLE' | 'PER_BATCH';

export interface RoutingActorContext {
  userId: string;
  organizationId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  authenticatedUser?: AuthenticatedUser;
}

export interface RoutingOperationInput {
  operationSequence: number;
  operationCode: string;
  operationName: string;
  workInstructions?: string | null;
  machineCategoryId?: string | null;
  setupTime?: number | null;
  cycleTime?: number | null;
  timeUnit?: RoutingTimeUnit;
  expectedOutputBasis?: RoutingExpectedOutputBasis;
  expectedOutputQty?: number;
  inputOutputRatio?: number;
  dependsOnOperationSequence?: number | null;
  isQcRequired?: boolean;
  checkpointType?: string;
  qualityGateId?: string | null;
  inspectionPlanId?: string | null;
  operationNotes?: string | null;
  isActive?: boolean;
  eligibleMachines?: Array<{
    machineId: string;
    isPreferred?: boolean;
    notes?: string | null;
  }>;
  requiredSkills?: Array<{
    skillId: string;
    minimumLevelId?: string | null;
    isMandatory?: boolean;
    notes?: string | null;
  }>;
}
