import { createClient } from "@supabase/supabase-js";
import { createClient as createInsforgeClient } from "@insforge/sdk";

const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_INSFORGE_URL, VITE_INSFORGE_ANON_KEY } = import.meta.env;

function createAuthAdapter(client) {
  return {
    getCurrentUser: async () => {
      const result = await client.auth.getUser();
      return { data: { user: result.data?.user ?? null }, error: result.error };
    },
    signInWithPassword: (credentials) => client.auth.signInWithPassword(credentials),
    signOut: () => client.auth.signOut(),
    signUp: async ({ email, password, name, redirectTo }) => {
      const result = await client.auth.signUp({
        email,
        password,
        options: { data: name ? { name } : undefined, emailRedirectTo: redirectTo },
      });
      return {
        data: {
          user: result.data?.user,
          accessToken: result.data?.session?.access_token,
          requireEmailVerification: Boolean(result.data?.user && !result.data?.session),
          verifyEmailMethod: "link",
        },
        error: result.error,
      };
    },
    signInWithOAuth: (provider, options) => client.auth.signInWithOAuth({
      provider,
      options: { redirectTo: options?.redirectTo, queryParams: options?.additionalParams },
    }),
    sendResetPasswordEmail: ({ email, redirectTo }) => client.auth.resetPasswordForEmail(email, { redirectTo }),
    exchangeResetPasswordToken: async ({ email, code }) => {
      const result = await client.auth.verifyOtp({ email, token: code, type: "recovery" });
      return { data: { token: result.data?.session?.access_token ?? "" }, error: result.error };
    },
    resetPassword: ({ newPassword }) => client.auth.updateUser({ password: newPassword }),
    verifyEmail: async ({ email, otp }) => {
      const result = await client.auth.verifyOtp({ email, token: otp, type: "signup" });
      return { data: { user: result.data?.user }, error: result.error };
    },
    resendVerificationEmail: ({ email }) => client.auth.resend({ type: "signup", email }),
  };
}

const client = VITE_SUPABASE_URL && VITE_SUPABASE_ANON_KEY
  ? createClient(VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY)
  : null;

export const insforge = client
  ? { database: client, auth: createAuthAdapter(client), functions: client.functions }
  : VITE_INSFORGE_URL && VITE_INSFORGE_ANON_KEY
    ? createInsforgeClient({ baseUrl: VITE_INSFORGE_URL, anonKey: VITE_INSFORGE_ANON_KEY })
    : null;
