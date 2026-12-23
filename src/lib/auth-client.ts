import { createAuthClient } from "better-auth/react";
import { twoFactorClient } from "better-auth/client/plugins";

/** Talks to /api/auth on this site. Only useful when shared mode is configured. */
export const authClient = createAuthClient({ plugins: [twoFactorClient()] });
