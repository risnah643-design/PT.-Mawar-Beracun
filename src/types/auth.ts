export type UserRole = 'CASHIER' | 'RETAIL_MANAGER' | 'OWNER';

export interface DemoUser {
  username: string;
  role: UserRole;
  retail_id: string | null;
  name: string;
}
