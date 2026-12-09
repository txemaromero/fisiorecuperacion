import { SetMetadata } from '@nestjs/common';
import type { Role } from '@e-rehab/shared';

export const ROLES_KEY = 'roles';

/** Restringeix una ruta (o un controlador) als rols indicats. */
export const Roles = (...roles: Role[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
