import { AuthScreen } from '@/components/auth-screen';
import { register } from '@/auth/session';

export default function RegisterScreen() {
  return (
    <AuthScreen
      title="Create account"
      submitLabel="Register"
      alternateHref="/login"
      alternateLabel="Already have an account? Sign in"
      includeDisplayName
      onSubmit={async ({ email, password, displayName }) => {
        await register(email, password, displayName);
      }}
    />
  );
}
