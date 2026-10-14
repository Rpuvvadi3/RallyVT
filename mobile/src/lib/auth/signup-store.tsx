import { createContext, useContext, useState, type ReactNode } from 'react';

import type { AuthUser } from './auth-api';

type SignupState = {
  pid: string;
  setPid: (pid: string) => void;
  // Proof the email was verified (step 2), sent with step 3
  signupToken: string;
  setSignupToken: (token: string) => void;
  user: AuthUser | null;
  setUser: (user: AuthUser | null) => void;
};

const SignupContext = createContext<SignupState | null>(null);

// Holds what the sign up steps share: the PID (step 1), signup token (step 2), and new user (step 3)
export function SignupProvider({ children }: { children: ReactNode }) {
  const [pid, setPid] = useState('');
  const [signupToken, setSignupToken] = useState('');
  const [user, setUser] = useState<AuthUser | null>(null);
  return (
    <SignupContext.Provider value={{ pid, setPid, signupToken, setSignupToken, user, setUser }}>{children}</SignupContext.Provider>
  );
}

export function useSignup() {
  const ctx = useContext(SignupContext);
  if (!ctx) throw new Error('useSignup must be used inside SignupProvider');
  return ctx;
}
