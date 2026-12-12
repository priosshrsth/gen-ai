"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/** Copy text to the clipboard; `copied` flips true for a moment afterwards. */
export function useCopy(timeout = 1600) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), timeout);
      } catch {
        // Clipboard unavailable (insecure context / denied permission).
      }
    },
    [timeout],
  );

  return { copied, copy };
}
