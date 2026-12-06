/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// components
import { CartaoDoPainel } from "@/components/home/painel/cartao";
import { DynamicWidget } from "@/components/widgets/dynamic-widget";
import { buildChaveDeInstalado, readIdDeInstalado, readManifestoDaHome } from "@/components/home/grade/grade-rules";
import type { TPropsDoWidget, TWidgetDaHome } from "@/components/home/grade/tipos";
// hooks
import { useWidgetsInstalados } from "@/hooks/use-widgets-instalados";
// services
import type { IWidget } from "@/services/widget.service";

/**
 * Card of a marketplace widget: the same shell as the native ones, with the package
 * loaded inside. There is a single component for all installed ones (stable
 * identity: changing places does not reload the package); the widget comes from the key.
 */
function WidgetInstalado({ chave, tamanho }: TPropsDoWidget) {
  const id = readIdDeInstalado(chave) ?? "";
  const { data } = useWidgetsInstalados();
  const widget = data?.find((instalado) => instalado.id === id);
  const { titulo } = readManifestoDaHome(widget?.manifest, widget?.name ?? "Widget");

  return (
    <CartaoDoPainel titulo={titulo} subtitulo={widget && `${widget.author} · v${widget.version}`}>
      <DynamicWidget widgetId={id} props={{ size: tamanho }} />
    </CartaoDoPainel>
  );
}

const ORIGEM_PELO_ESCOPO: Record<IWidget["scope"], TWidgetDaHome["origem"]> = { global: "instalado", user: "meu" };

/** An installed widget becomes a catalog entry with the same contract as the native ones. */
export const buildWidgetInstalado = (widget: IWidget): TWidgetDaHome => {
  const { titulo, tamanhoPadrao } = readManifestoDaHome(widget.manifest, widget.name);
  return {
    chave: buildChaveDeInstalado(widget.id),
    titulo,
    descricao: widget.description ?? `Widget by ${widget.author}.`,
    tamanhoPadrao,
    origem: ORIGEM_PELO_ESCOPO[widget.scope] ?? "instalado",
    componente: WidgetInstalado,
  };
};
