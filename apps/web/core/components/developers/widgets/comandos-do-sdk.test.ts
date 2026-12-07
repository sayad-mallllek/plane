/**
 * The widgets SDK is not on npm: the instance itself serves the tarball at
 * /sdk/. The commands on the developers page are built from the origin the
 * page is opened on. Run with `bun test core/components/developers`.
 */
import { describe, expect, it } from "bun:test";
import { buildComandosDoSdk, buildUrlSshDoGit } from "@/components/developers/widgets/comandos-do-sdk";

const PACOTE = {
  versao: "1.4.0",
  repositorio: "git+https://github.com/mateusseiboth/plane.git",
  diretorio: "packages/widget-sdk",
};

describe("buildComandosDoSdk", () => {
  it("builds npm install with the tarball served by the current origin", () => {
    const comandos = buildComandosDoSdk("https://chamados.qualitysistemas.com.br", PACOTE);
    expect(comandos.npmInstall).toBe("npm install https://chamados.qualitysistemas.com.br/sdk/widgets-aviao.tgz");
  });

  it("ignores the trailing slash of the origin", () => {
    const comandos = buildComandosDoSdk("http://localhost:3000/", PACOTE);
    expect(comandos.tarball).toBe("http://localhost:3000/sdk/widgets-aviao.tgz");
  });

  it("offers the pinned version, so the project does not change on its own", () => {
    const comandos = buildComandosDoSdk("https://x.com.br", PACOTE);
    expect(comandos.tarballDaVersao).toBe("https://x.com.br/sdk/widgets-aviao-1.4.0.tgz");
    expect(comandos.npmInstallDaVersao).toBe("npm install https://x.com.br/sdk/widgets-aviao-1.4.0.tgz");
  });

  it("points the sample project at the same origin", () => {
    expect(buildComandosDoSdk("https://x.com.br", PACOTE).exemplo).toBe("https://x.com.br/sdk/widget-exemplo.zip");
  });

  it("from the repository: clones, builds the package and installs the generated file", () => {
    const { git } = buildComandosDoSdk("https://x.com.br", PACOTE);
    expect(git.urlNpm).toBe("git+ssh://git@github.com/mateusseiboth/plane.git");
    expect(git.passos).toEqual([
      "git clone --depth 1 git@github.com:mateusseiboth/plane.git",
      "cd plane/packages/widget-sdk && npm install && npm run build",
      "npm install /caminho/do/clone/plane/packages/widget-sdk/dist/publico/widgets-aviao.tgz",
    ]);
  });
});

describe("buildUrlSshDoGit", () => {
  it("converts the https URL of package.json to ssh", () => {
    expect(buildUrlSshDoGit("git+https://github.com/mateusseiboth/plane.git")).toBe(
      "git@github.com:mateusseiboth/plane.git"
    );
  });

  it("keeps the URL that is already ssh", () => {
    expect(buildUrlSshDoGit("git+ssh://git@gitlab.empresa.com/time/plane.git")).toBe(
      "git@gitlab.empresa.com:time/plane.git"
    );
  });
});
