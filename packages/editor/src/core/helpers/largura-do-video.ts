/**
 * Video width in the attachment block. The height follows the proportion of the
 * video itself: only the width is stored (the attachment `width` attribute).
 */
export const LARGURA_DO_VIDEO = { MINIMA: 200, PADRAO: 480 } as const;

/** Dragged width, within the minimum and the width available in the editor. */
export const clampLarguraDoVideo = (largura: number, larguraDoEditor: number): number =>
  Math.round(Math.min(Math.max(largura, LARGURA_DO_VIDEO.MINIMA), Math.max(larguraDoEditor, LARGURA_DO_VIDEO.MINIMA)));

export const parseLarguraDoVideo = (valor: string | null): number | null => {
  const numero = Number(valor);
  return valor && Number.isFinite(numero) && numero > 0 ? numero : null;
};
