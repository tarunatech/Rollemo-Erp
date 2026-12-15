import { Badge } from '@/components/ui';
import type {
  DfmFeasibilityOutcome,
  DfmObservationResolutionStatus,
  DfmObservationSeverity,
  DfmReviewStatus,
  DfmRiskLevel,
  DrawingRevisionStatus,
} from '../types/engineering.types';
import { formatEngineeringLabel } from '../utils/engineeringFormat';

export function DfmReviewStatusBadge({ status }: { status: DfmReviewStatus }) {
  const tone = (() => {
    switch (status) {
      case 'DRAFT':
        return 'neutral';
      case 'IN_REVIEW':
        return 'info';
      case 'CLARIFICATION_REQUIRED':
        return 'gold';
      case 'SUBMITTED_FOR_APPROVAL':
        return 'gold';
      case 'APPROVED':
        return 'success';
      case 'REJECTED':
      case 'CANCELLED':
        return 'danger';
      case 'SUPERSEDED':
      default:
        return 'neutral';
    }
  })();

  return <Badge tone={tone}>{formatEngineeringLabel(status)}</Badge>;
}

export function DfmFeasibilityBadge({
  outcome,
}: {
  outcome: DfmFeasibilityOutcome | null | undefined;
}) {
  if (!outcome) {
    return <Badge tone="neutral">Pending Outcome</Badge>;
  }
  const tone = (() => {
    switch (outcome) {
      case 'FEASIBLE':
        return 'success';
      case 'FEASIBLE_WITH_CONDITIONS':
        return 'gold';
      case 'NOT_FEASIBLE':
      default:
        return 'danger';
    }
  })();

  return <Badge tone={tone}>{formatEngineeringLabel(outcome)}</Badge>;
}

export function DfmRiskBadge({ risk }: { risk: DfmRiskLevel | null | undefined }) {
  if (!risk) {
    return <Badge tone="neutral">Unassessed</Badge>;
  }
  const tone = (() => {
    switch (risk) {
      case 'LOW':
        return 'success';
      case 'MEDIUM':
        return 'info';
      case 'HIGH':
        return 'gold';
      case 'CRITICAL':
      default:
        return 'danger';
    }
  })();

  return <Badge tone={tone}>{risk} RISK</Badge>;
}

export function DrawingRevisionStatusBadge({ status }: { status: DrawingRevisionStatus }) {
  const tone = (() => {
    switch (status) {
      case 'ACTIVE':
        return 'success';
      case 'SUPERSEDED':
        return 'neutral';
      case 'VOIDED':
      default:
        return 'danger';
    }
  })();

  return <Badge tone={tone}>{formatEngineeringLabel(status)}</Badge>;
}

export function ObservationSeverityBadge({ severity }: { severity: DfmObservationSeverity }) {
  const tone = (() => {
    switch (severity) {
      case 'INFO':
        return 'neutral';
      case 'MINOR':
        return 'info';
      case 'MAJOR':
        return 'gold';
      case 'CRITICAL':
      default:
        return 'danger';
    }
  })();

  return <Badge tone={tone}>{severity}</Badge>;
}

export function ObservationResolutionBadge({
  status,
}: {
  status: DfmObservationResolutionStatus;
}) {
  const tone = (() => {
    switch (status) {
      case 'OPEN':
        return 'gold';
      case 'ADDRESSED':
      case 'CLOSED':
        return 'success';
      case 'WAIVED':
      default:
        return 'info';
    }
  })();

  return <Badge tone={tone}>{formatEngineeringLabel(status)}</Badge>;
}
