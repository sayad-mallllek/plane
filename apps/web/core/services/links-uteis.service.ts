/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Useful links of the workspace (portal, customer chat, work with us, TV
// panels, integrations). Contract in apps/api-ts/src/modules/links-uteis and
// `.claude/links-uteis.md`.
//
// The API returns a relative PATH: the full address is built on the screen, with the
// origin it is open on (see components/links-uteis/helpers.ts).

import { API_BASE_URL } from "@plane/constants";
import { APIService } from "@/services/api.service";

/** Fragment the person fills in or picks before copying the link. */
export type TCampoDoLink = {
  rotulo: string;
  exemplo: string;
  prefixo: string;
  sufixo: string;
  /** Empty = free field. */
  opcoes: { valor: string; rotulo: string }[];
};

export type TCartaoDeLink = {
  chave: string;
  titulo: string;
  descricao: string;
  quemUsa: string;
  caminho: string;
  campo: TCampoDoLink | null;
  aviso: string | null;
};

export type TGrupoDeLinks = { chave: string; titulo: string; cartoes: TCartaoDeLink[] };

const rethrow = (err: any) => {
  throw err?.response?.data;
};

export class LinksUteisService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  async list(slug: string): Promise<TGrupoDeLinks[]> {
    return this.get(`/api/workspaces/${slug}/links-uteis/`)
      .then((res) => (res?.data?.grupos ?? []) as TGrupoDeLinks[])
      .catch(rethrow);
  }
}

const linksUteisService = new LinksUteisService();
export default linksUteisService;
