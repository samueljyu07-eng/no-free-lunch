"use client";

/** Last resort when the root layout itself fails. Must render its own <html> and <body>. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ background: "#09090b", color: "#f4f4f5", fontFamily: "system-ui, sans-serif", textAlign: "center", padding: "4rem 1rem" }}>
        <h1 style={{ fontSize: "1.5rem", fontWeight: 900 }}>Something went wrong</h1>
        <p style={{ opacity: 0.6 }}>We&apos;ve logged the problem. Your balance and runs are safe.</p>
        <button onClick={() => retry()} style={{ marginTop: "1.5rem", padding: "0.5rem 1rem", borderRadius: 8, fontWeight: 600 }}>
          Try again
        </button>
      </body>
    </html>
  );
}
