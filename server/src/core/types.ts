import type { PermissionMap } from './permissions';

export interface AuthContext {
  userId: string;
  name: string;
  email: string;
  roleKey: string;
  permissions: PermissionMap;
  restaurantId: string;
  branchIds: string[];
  allBranches: boolean;
  sessionId?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
      branchId?: string;
    }
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Filter = Record<string, any>;
