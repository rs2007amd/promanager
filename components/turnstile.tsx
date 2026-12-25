"use client";

import { useEffect, useRef, useState } from "react";
import { FormMessage } from "./form-status";

// Must be loaded from this exact address; Cloudflare doesn't allow copies
const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string | undefined;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let loading: Promise<TurnstileApi> | undefined;

function loadTurnstile(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = () => {
      loading = undefined; // let the next form try again
      script.remove();
      reject(new Error("Turnstile did not load"));
    };
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

// Bot check for one form. With no site key it renders nothing and `ready` is
// always true. A token works once, so a new one is fetched after each submit.
export function useTurnstile(siteKey: string | undefined, pending: boolean) {
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);
  const [wasPending, setWasPending] = useState(pending);
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | undefined>(undefined);

  // The submit that just finished used up the token
  if (wasPending !== pending) {
    setWasPending(pending);
    if (!pending) setToken("");
  }

  const submitted = useRef(false);
  useEffect(() => {
    if (submitted.current && !pending && widgetId.current) window.turnstile?.reset(widgetId.current);
    submitted.current = pending;
  }, [pending]);

  useEffect(() => {
    if (!siteKey) return;
    let cancelled = false;

    loadTurnstile().then(
      (turnstile) => {
        if (cancelled || !container.current) return;
        widgetId.current = turnstile.render(container.current, {
          sitekey: siteKey,
          size: "flexible",
          "response-field": false,
          callback: (value: string) => {
            setToken(value);
            setFailed(false);
          },
          "expired-callback": () => setToken(""),
          "error-callback": () => {
            setToken("");
            setFailed(true);
          },
        });
      },
      () => {
        if (!cancelled) setFailed(true);
      }
    );

    return () => {
      cancelled = true;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = undefined;
    };
  }, [siteKey]);

  const widget = siteKey ? (
    <div className="space-y-3">
      <input type="hidden" name="turnstileToken" value={token} />
      <div ref={container} className="min-h-[65px]" />
      {failed && (
        <FormMessage error="The security check didn't work. Turn off any ad blocker for this page, then reload it." />
      )}
    </div>
  ) : null;

  return { widget, ready: !siteKey || token !== "" };
}
