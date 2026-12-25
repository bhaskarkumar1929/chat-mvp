import { AuthScreen } from '@/components/auth-screen';
import { login } from '@/auth/session';

export default function LoginScreen() {
  return (
    <AuthScreen
      title="Sign in"
      submitLabel="Sign in"
      alternateHref="/register"
      alternateLabel="Create an account"
      prefillSeededAccount
      onSubmit={async ({ email, password }) => {
        await login(email, password);
      }}
    />
  );
}
