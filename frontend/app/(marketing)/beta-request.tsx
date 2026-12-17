"use client";

import { useState, type FormEvent } from "react";
import styles from "./landing.module.css";

export default function BetaRequest() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "invalid" | "error">("idle");

  async function request(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "sending") return;
    const email = (event.currentTarget.elements.namedItem("email") as HTMLInputElement).value.trim();
    setState("sending");
    try {
      const response = await fetch("/api/beta-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
        signal: AbortSignal.timeout(12000),
      });
      setState(response.status === 202 ? "sent" : response.status === 422 ? "invalid" : "error");
    } catch {
      setState("error");
    }
  }

  return (
    <div className={styles.request}>
      {state !== "sent" && (
        <form onSubmit={request} method="post" aria-label="Request beta access">
          <input type="email" name="email" required maxLength={254} autoComplete="email"
            aria-label="Email address" placeholder="Email address" readOnly={state === "sending"}
            aria-invalid={state === "invalid"} aria-describedby="beta-status"
            onChange={() => { if (state === "invalid" || state === "error") setState("idle"); }} />
          <button className={styles.cta} disabled={state === "sending"}>
            {state === "sending" ? "Requesting…" : "Request beta access"}
          </button>
        </form>
      )}
      <div role="status" id="beta-status">
        {state === "sent" && <>Request received. We’ll email you if a spot opens.</>}
        {state === "invalid" && "Check your email address and try again."}
        {state === "error" && "We couldn’t save your request. Please try again."}
      </div>
    </div>
  );
}
