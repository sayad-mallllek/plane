/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Install commands of the widget SDK. The package is not on npm: the web build
 * copies the tarball and the example project to `/sdk/`, and the page builds
 * the addresses from the origin it is open on.
 */

type TPacoteDoSdk = { versao: string; repositorio: string; diretorio: string };

/** `git+https://host/owner/repo.git` or `git+ssh://git@host/owner/repo.git` to `git@host:owner/repo.git`. */
export function buildUrlSshDoGit(url: string): string {
  const { host, pathname } = new URL(url.replace(/^git\+/, ""));
  return `git@${host}:${pathname.replace(/^\//, "")}`;
}

const readNomeDoRepositorio = (url: string) => (url.split("/").pop() ?? "repositorio").replace(/\.git$/, "");

export function buildComandosDoSdk(origem: string, pacote: TPacoteDoSdk) {
  const base = `${origem.replace(/\/+$/, "")}/sdk`;
  const tarball = `${base}/widgets-aviao.tgz`;
  const tarballDaVersao = `${base}/widgets-aviao-${pacote.versao}.tgz`;
  const ssh = buildUrlSshDoGit(pacote.repositorio);
  const pastaDoPacote = `${readNomeDoRepositorio(pacote.repositorio)}/${pacote.diretorio}`;

  return {
    tarball,
    tarballDaVersao,
    exemplo: `${base}/widget-exemplo.zip`,
    npmInstall: `npm install ${tarball}`,
    npmInstallDaVersao: `npm install ${tarballDaVersao}`,
    git: {
      /** The address npm would accept, but it would install the repository root, not the SDK folder. */
      urlNpm: `git+ssh://${ssh.replace(":", "/")}`,
      passos: [
        `git clone --depth 1 ${ssh}`,
        `cd ${pastaDoPacote} && npm install && npm run build`,
        `npm install /caminho/do/clone/${pastaDoPacote}/dist/publico/widgets-aviao.tgz`,
      ],
    },
  };
}

export type TComandosDoSdk = ReturnType<typeof buildComandosDoSdk>;
