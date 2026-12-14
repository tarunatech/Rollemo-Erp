export { customerRoutes, createCustomerRoutes, type CustomerRoutesDependencies } from './customer.routes.js';
export { customerController, createCustomerController } from './customer.controller.js';
export { customerService, createCustomerService, type CustomerServiceDependencies } from './customer.service.js';
export {
  customerRepository,
  createCustomerRepository,
  type CustomerType,
  type CustomerSortField,
  type SortDirection,
  type CustomerRecord,
  type CustomerContactRecord,
  type CustomerDetailRecord,
  type CustomerListFilters,
  type CustomerContactListFilters,
  type CreateCustomerInput,
  type UpdateCustomerInput,
  type CreateCustomerContactInput,
  type UpdateCustomerContactInput,
  type CustomerRepositoryContract,
} from './customer.repository.js';
