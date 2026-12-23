"use client";

import { useEffect, useState } from "react";

export default function CopyEmail({ email }: { email: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 2200);
    return () => window.clearTimeout(id);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(email);
      setCopied(true);
    } catch {
      const area = document.createElement("textarea");
      area.value = email;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
      setCopied(true);
    }
  };

  return (
    <>
      <button type="button" className="copy-btn" data-copy-email="true" onClick={copy}>
        {copied ? "Copied" : "Copy address"}
      </button>
      <div className={`toast ${copied ? "is-on" : ""}`} role="status" aria-live="polite" data-toast="true">
        Address copied
      </div>
    </>
  );
}
