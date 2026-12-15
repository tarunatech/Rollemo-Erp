import { Badge } from '@/components/ui';
import type { CustomerType } from '../types/customers.types';

export function CustomerStatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <Badge tone={isActive ? 'success' : 'danger'}>
      {isActive ? 'Active' : 'Inactive'}
    </Badge>
  );
}

export function CustomerTypeBadge({ customerType }: { customerType: CustomerType }) {
  return (
    <Badge tone={customerType === 'ACTIVE_CUSTOMER' ? 'info' : 'gold'}>
      {customerType === 'ACTIVE_CUSTOMER' ? 'Active Customer' : 'Prospect'}
    </Badge>
  );
}
