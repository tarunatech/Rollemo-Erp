export type DeliveryChallanStatus =
  | 'DRAFT'
  | 'DISPATCHED'
  | 'PARTIALLY_DELIVERED'
  | 'DELIVERED'
  | 'CANCELLED';

export interface DispatchActorContext {
  userId: string;
  organizationId?: string | null;
  permissions?: string[];
  ipAddress?: string | null;
  userAgent?: string | null;
}
