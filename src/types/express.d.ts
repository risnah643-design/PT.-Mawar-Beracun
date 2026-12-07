import type { DemoUser } from './auth';

declare global {
  namespace Express {
    interface Request {
      authToken: string;
      user: DemoUser;
    }
  }
}

export {};
