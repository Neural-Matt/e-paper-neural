"use client";

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { IPublicClientApplication } from "@azure/msal-browser";
import { CalendarLink } from "@/data/types";
import { eventDraft, eventHash, googleEventBody, microsoftEventBody } from "@/lib/calendar";
import { emailFor, workItems, WorkItem } from "@/lib/reminders";
import { useDemoStore } from "@/state/demo-store";

/**
 * Connects Titan to Google Calendar or Microsoft 365 / Outlook entirely in the browser (OAuth token flows),
 * creates an event per action or task in the connected calendar, and invites the owner so it lands in theirs.
 */

type Provider = "google" | "microsoft";
export type CalendarStatus = "unconfigured" | "disconnected" | "connected" | "reconnect";

interface CalendarApi {
  status: CalendarStatus;
  provider: Provider | null;
  account: string;
  googleClientId: string;
  microsoftClientId: string;
  busy: boolean;
  lastError: string | null;
  /** Open items not yet in the calendar, or changed since the last sync. */
  pending: WorkItem[];
  connect: (provider: Provider) => Promise<boolean>;
  disconnect: () => void;
  syncItems: (items: WorkItem[]) => Promise<{ ok: number; failed: number }>;
  isSynced: (item: WorkItem) => boolean;
}

const CalendarContext = createContext<CalendarApi | null>(null);

const GOOGLE_SCOPE = "https://www.googleapis.com/auth/calendar.events";
const MS_SCOPES = ["Calendars.ReadWrite", "User.Read"];
const GOOGLE_TOKEN_KEY = "titan-google-token-v1";

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken: (options?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: GoogleTokenResponse) => void;
            error_callback?: (error: { type?: string; message?: string }) => void;
          }) => GoogleTokenClient;
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let gisPromise: Promise<void> | null = null;
function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisPromise = null;
      reject(new Error("Could not load Google sign-in. Check your connection."));
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}

function requestGoogleToken(clientId: string, prompt: string): Promise<{ token: string; expiresAt: number }> {
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts!.oauth2!.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_SCOPE,
      callback: (response) => {
        if (response.error || !response.access_token) reject(new Error(response.error_description || response.error || "Google sign-in was cancelled."));
        else resolve({ token: response.access_token, expiresAt: Date.now() + (response.expires_in ?? 3600) * 1000 - 60000 });
      },
      error_callback: (error) => reject(new Error(error.message || (error.type === "popup_closed" ? "Google sign-in window was closed." : "Google sign-in failed."))),
    });
    client.requestAccessToken({ prompt });
  });
}

function readGoogleToken(): { token: string; expiresAt: number } | null {
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_TOKEN_KEY);
    const parsed = raw ? (JSON.parse(raw) as { token: string; expiresAt: number }) : null;
    return parsed && parsed.expiresAt > Date.now() ? parsed : null;
  } catch {
    return null;
  }
}

let msalApp: { clientId: string; app: IPublicClientApplication } | null = null;
async function getMsal(clientId: string): Promise<IPublicClientApplication> {
  if (msalApp?.clientId === clientId) return msalApp.app;
  const { PublicClientApplication } = await import("@azure/msal-browser");
  const app = new PublicClientApplication({
    auth: { clientId, authority: "https://login.microsoftonline.com/common", redirectUri: `${window.location.origin}/auth-redirect.html` },
    cache: { cacheLocation: "localStorage" },
  });
  await app.initialize();
  msalApp = { clientId, app };
  return app;
}

async function microsoftToken(clientId: string, interactive: boolean): Promise<string> {
  const app = await getMsal(clientId);
  const account = app.getActiveAccount() ?? app.getAllAccounts()[0];
  if (account) {
    try {
      const result = await app.acquireTokenSilent({ scopes: MS_SCOPES, account });
      return result.accessToken;
    } catch (error) {
      if (!interactive) throw error;
    }
  }
  if (!interactive) throw new Error("Microsoft sign-in needed.");
  const result = await app.acquireTokenPopup({ scopes: MS_SCOPES, account });
  app.setActiveAccount(result.account);
  return result.accessToken;
}

async function apiError(response: Response, fallback: string) {
  try {
    const body = (await response.json()) as { error?: { message?: string } | string };
    const message = typeof body.error === "string" ? body.error : body.error?.message;
    return new Error(message || `${fallback} (${response.status})`);
  } catch {
    return new Error(`${fallback} (${response.status})`);
  }
}

export function CalendarProvider({ children }: { children: ReactNode }) {
  const { data, settings, updateSettings, upsertRecord } = useDemoStore();
  const cal = settings.calendar;
  const googleClientId = cal.googleClientId.trim() || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";
  const microsoftClientId = cal.microsoftClientId.trim() || process.env.NEXT_PUBLIC_MS_CLIENT_ID || "";
  const provider: Provider | null = cal.provider === "none" ? null : cal.provider;

  const [googleToken, setGoogleToken] = useState<{ token: string; expiresAt: number } | null>(() => (typeof window === "undefined" ? null : readGoogleToken()));
  const [busy, setBusy] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const inFlight = useRef(new Set<string>());

  const status: CalendarStatus = !googleClientId && !microsoftClientId && !provider
    ? "unconfigured"
    : !provider
      ? "disconnected"
      : provider === "google" && !googleToken
        ? "reconnect"
        : "connected";

  const appUrl = typeof window === "undefined" ? "" : window.location.origin;

  // Google access tokens last an hour; drop it when it expires so the UI asks to reconnect.
  useEffect(() => {
    if (!googleToken) return;
    const timer = window.setTimeout(() => setGoogleToken(null), Math.max(0, googleToken.expiresAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [googleToken]);

  const items = useMemo(() => workItems(data), [data]);
  const ownerEmail = useCallback((name: string) => emailFor(data, name, settings.userName, settings.userEmail), [data, settings.userName, settings.userEmail]);
  const inviteEmail = useCallback(
    (item: WorkItem) => (cal.inviteOwners ? ownerEmail(item.owner) : undefined),
    [cal.inviteOwners, ownerEmail],
  );

  const linkOf = (item: WorkItem): CalendarLink | undefined => (item.record as { calendar?: CalendarLink }).calendar;
  const isSynced = useCallback(
    (item: WorkItem) => {
      const link = (item.record as { calendar?: CalendarLink }).calendar;
      return !!link && link.provider === provider && link.hash === eventHash(item, inviteEmail(item));
    },
    [provider, inviteEmail],
  );

  const pending = useMemo(
    () => (provider ? items.filter((item) => (item.done ? !!linkOf(item) && !isSynced(item) : !isSynced(item))) : []),
    [items, provider, isSynced],
  );

  const getToken = useCallback(
    async (interactive: boolean): Promise<string> => {
      if (provider === "google") {
        if (googleToken) return googleToken.token;
        if (!interactive) throw new Error("Google Calendar session expired. Reconnect to keep syncing.");
        await loadGoogleIdentity();
        const fresh = await requestGoogleToken(googleClientId, "");
        window.sessionStorage.setItem(GOOGLE_TOKEN_KEY, JSON.stringify(fresh));
        setGoogleToken(fresh);
        return fresh.token;
      }
      if (provider === "microsoft") return microsoftToken(microsoftClientId, interactive);
      throw new Error("No calendar connected.");
    },
    [provider, googleToken, googleClientId, microsoftClientId],
  );

  const pushOne = useCallback(
    async (item: WorkItem, token: string): Promise<CalendarLink> => {
      const email = inviteEmail(item);
      const draft = eventDraft(item, email, appUrl);
      const existing = linkOf(item);
      const reuse = existing && existing.provider === provider ? existing.eventId : null;
      let eventId: string;

      if (provider === "google") {
        const base = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
        const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
        const body = JSON.stringify(googleEventBody(draft));
        let response = reuse ? await fetch(`${base}/${encodeURIComponent(reuse)}?sendUpdates=all`, { method: "PATCH", headers, body }) : null;
        if (!response || response.status === 404 || response.status === 410) response = await fetch(`${base}?sendUpdates=all`, { method: "POST", headers, body });
        if (!response.ok) throw await apiError(response, "Google Calendar rejected the event");
        eventId = ((await response.json()) as { id: string }).id;
      } else {
        const base = "https://graph.microsoft.com/v1.0/me/events";
        const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
        const body = JSON.stringify(microsoftEventBody(draft, Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"));
        let response = reuse ? await fetch(`${base}/${encodeURIComponent(reuse)}`, { method: "PATCH", headers, body }) : null;
        if (!response || response.status === 404) response = await fetch(base, { method: "POST", headers, body });
        if (!response.ok) throw await apiError(response, "Outlook rejected the event");
        eventId = ((await response.json()) as { id: string }).id;
      }
      return { provider: provider!, eventId, hash: eventHash(item, email), syncedAt: new Date().toISOString() };
    },
    [provider, inviteEmail, appUrl],
  );

  const syncItems = useCallback(
    async (list: WorkItem[], interactive = true) => {
      const todo = list.filter((item) => !inFlight.current.has(item.key));
      if (!todo.length || !provider) return { ok: 0, failed: 0 };
      todo.forEach((item) => inFlight.current.add(item.key));
      setBusy(true);
      setLastError(null);
      let ok = 0;
      let failed = 0;
      try {
        const token = await getToken(interactive);
        for (const item of todo) {
          try {
            const link = await pushOne(item, token);
            upsertRecord(item.collection, { ...item.record, calendar: link } as never);
            ok += 1;
          } catch (error) {
            failed += 1;
            setLastError(error instanceof Error ? error.message : "Calendar sync failed.");
          }
        }
      } catch (error) {
        failed = todo.length;
        setLastError(error instanceof Error ? error.message : "Calendar sign-in failed.");
      } finally {
        todo.forEach((item) => inFlight.current.delete(item.key));
        setBusy(false);
      }
      return { ok, failed };
    },
    [provider, getToken, pushOne, upsertRecord],
  );

  const connect = useCallback(
    async (target: Provider) => {
      setLastError(null);
      setBusy(true);
      try {
        if (target === "google") {
          if (!googleClientId) throw new Error("Add a Google OAuth client ID first.");
          await loadGoogleIdentity();
          const fresh = await requestGoogleToken(googleClientId, "consent");
          window.sessionStorage.setItem(GOOGLE_TOKEN_KEY, JSON.stringify(fresh));
          setGoogleToken(fresh);
          // The primary calendar's summary is the account's email address.
          const response = await fetch("https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=1", { headers: { Authorization: `Bearer ${fresh.token}` } });
          const account = response.ok ? (((await response.json()) as { summary?: string }).summary ?? "Google account") : "Google account";
          updateSettings({ calendar: { ...cal, provider: "google", account } });
        } else {
          if (!microsoftClientId) throw new Error("Add a Microsoft application (client) ID first.");
          const app = await getMsal(microsoftClientId);
          const result = await app.loginPopup({ scopes: MS_SCOPES, prompt: "select_account" });
          app.setActiveAccount(result.account);
          updateSettings({ calendar: { ...cal, provider: "microsoft", account: result.account?.username ?? "Microsoft account" } });
        }
        return true;
      } catch (error) {
        setLastError(error instanceof Error ? error.message : "Could not connect the calendar.");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [cal, googleClientId, microsoftClientId, updateSettings],
  );

  const disconnect = useCallback(() => {
    if (googleToken) window.google?.accounts?.oauth2?.revoke(googleToken.token);
    window.sessionStorage.removeItem(GOOGLE_TOKEN_KEY);
    setGoogleToken(null);
    if (msalApp) {
      const account = msalApp.app.getActiveAccount();
      if (account) void msalApp.app.clearCache({ account });
    }
    updateSettings({ calendar: { ...cal, provider: "none", account: "" } });
  }, [cal, googleToken, updateSettings]);

  // Auto-sync: push changes to items already in the calendar, and new items created after connecting.
  const connectedAt = useRef<number>(0);
  useEffect(() => {
    connectedAt.current = Date.now();
  }, [provider]);
  useEffect(() => {
    if (status !== "connected" || !cal.autoSync || busy) return;
    const candidates = pending.filter((item) => {
      if (linkOf(item)) return true;
      const created = (item.record as { createdAt?: string }).createdAt;
      return !item.done && !!created && new Date(created).getTime() >= connectedAt.current - 5000;
    });
    if (!candidates.length) return;
    const timer = window.setTimeout(() => void syncItems(candidates, false), 800);
    return () => window.clearTimeout(timer);
  }, [status, cal.autoSync, busy, pending, syncItems]);

  const value: CalendarApi = {
    status,
    provider,
    account: cal.account,
    googleClientId,
    microsoftClientId,
    busy,
    lastError,
    pending,
    connect,
    disconnect,
    syncItems: (list) => syncItems(list, true),
    isSynced,
  };

  return <CalendarContext.Provider value={value}>{children}</CalendarContext.Provider>;
}

export function useCalendar() {
  const context = useContext(CalendarContext);
  if (!context) throw new Error("useCalendar must be used within CalendarProvider");
  return context;
}
