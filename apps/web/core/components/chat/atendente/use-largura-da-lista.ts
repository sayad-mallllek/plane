/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useCallback, useEffect, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { CHAVE_DA_LARGURA, clampLargura, readLarguraSalva } from "@/components/chat/atendente/largura-da-lista";

const readDoNavegador = () =>
  readLarguraSalva(typeof window === "undefined" ? null : window.localStorage.getItem(CHAVE_DA_LARGURA));

/**
 * Width of the service list and the handle drag. The width is saved in the
 * browser when the mouse is released.
 */
export function useLarguraDaLista() {
  const [largura, setLargura] = useState(readDoNavegador);
  const [arrastando, setArrastando] = useState(false);

  useEffect(() => {
    if (arrastando) return;
    window.localStorage.setItem(CHAVE_DA_LARGURA, String(largura));
  }, [arrastando, largura]);

  const onPointerDown = useCallback(
    (evento: ReactPointerEvent<HTMLElement>) => {
      evento.preventDefault();
      const inicioX = evento.clientX;
      const inicial = largura;
      setArrastando(true);
      const onMove = (e: PointerEvent) => setLargura(clampLargura(inicial, e.clientX - inicioX));
      const onUp = () => {
        setArrastando(false);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [largura]
  );

  return { largura, arrastando, onPointerDown };
}
