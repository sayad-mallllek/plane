/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useEffect, useState } from "react";
import { CircularBarSpinner } from "@plane/ui";
import { cn } from "@plane/utils";

/**
 * "Consulting the AI…" — only when the wait is noticeable.
 *
 * The query goes out at every pause in typing and usually comes back in about one
 * second. Showing the indicator immediately would make a little light blink nonstop
 * beside the field, which is precisely the annoyance we just removed from the ghost
 * text. That is why it only appears after half a second of waiting: whoever gets a
 * fast answer never sees it; whoever is waiting understands that the system did not
 * freeze.
 */
const ATRASO_MS = 500;

type Props = {
  consultando: boolean;
  /** `true` shrinks to just the spinner, with no text (fits inside a field). */
  compacto?: boolean;
  className?: string;
};

export const IndicadorDeConsulta = ({ consultando, compacto = false, className }: Props) => {
  const [visivel, setVisivel] = useState(false);

  useEffect(() => {
    if (!consultando) {
      setVisivel(false);
      return;
    }
    const relogio = setTimeout(() => setVisivel(true), ATRASO_MS);
    return () => clearTimeout(relogio);
  }, [consultando]);

  if (!visivel) return null;

  return (
    <span
      aria-live="polite"
      className={cn("inline-flex items-center gap-1.5 text-11 text-secondary-text", className)}
    >
      <CircularBarSpinner height="12px" width="12px" />
      {!compacto && "Consulting the AI…"}
    </span>
  );
};
