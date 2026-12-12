import { useAuth } from '../contexts/AuthContext';
import { useLicense } from '../contexts/LicenseContext';
import { can, type Permission } from './rbac';

export function usePermission(permission: Permission) {
  const { role, profile } = useAuth();
  const { readOnly } = useLicense();
  const permitted = can(role, permission);
  return {
    permitted,
    readOnly,
    writable: permitted && !readOnly,
    role,
    profile,
    reason: !permitted
      ? `Your role does not have the "${permission}" permission.`
      : readOnly
        ? 'The system is in read-only mode until a perpetual license is activated.'
        : null,
  };
}
