import { createClient } from "@supabase/supabase-js";

const { VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY } = import.meta.env;

function createAuthAdapter(client) {
  return {
    getCurrentUser: async () => {
      const result = await client.auth.getUser();
      return { data: { user: result.data?.user ?? null }, error: result.error };
    },
    getAccessToken: async () => (await client.auth.getSession()).data?.session?.access_token ?? "",
    signInWithPassword: (credentials) => client.auth.signInWithPassword(credentials),
    signOut: () => client.auth.signOut(),
    onAuthStateChange: (callback) => client.auth.onAuthStateChange(callback),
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
    signInWithOAuth: async (provider, options) => {
      const result = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo: options?.redirectTo, queryParams: options?.additionalParams },
      });
      if (result.error) return result;
      if (result.data?.url) window.location.assign(result.data.url);
      return result;
    },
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

// Cliente único de Supabase para base de datos, autenticación y funciones.
export const insforge = client
  ? { database: client, auth: createAuthAdapter(client), functions: client.functions }
  : null;
