import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SignIn } from './sign-in';

export const metadata: Metadata = { title: 'Sign in' };

export default function LoginPage() {
  return (
    <main>
      <h1>Sign in</h1>
      <Suspense>
        <SignIn />
      </Suspense>
    </main>
  );
}
