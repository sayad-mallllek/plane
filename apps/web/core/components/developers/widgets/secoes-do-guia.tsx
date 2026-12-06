/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import type { ReactNode } from "react";
import Link from "next/link";
import { Download } from "lucide-react";
import type { TReferencia } from "@mateusseiboth/widgets-aviao/referencia-tipos";
import type { TComandosDoSdk } from "@/components/developers/widgets/comandos-do-sdk";
import { BlocoDeCodigo, Pilula, Secao, Tabela, TextoComCodigo } from "@/components/developers/widgets/blocos";
import { TabelaDeCampos } from "@/components/developers/widgets/secoes-da-api";

const BOTAO_DE_DOWNLOAD =
  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-13 font-medium focus-visible:ring-2 focus-visible:ring-accent-strong focus-visible:outline-none";

export function SecaoInstalar({ comandos, versao }: { comandos: TComandosDoSdk; versao: string }) {
  return (
    <Secao id="instalar" titulo="Install the SDK">
      <p>
        The package <Pilula>@mateusseiboth/widgets-aviao</Pilula> is not on npm: this instance serves the SDK. In the
        widget project, run:
      </p>
      <BlocoDeCodigo codigo={comandos.npmInstall} />
      <p>To pin version {versao} so the project does not change when the instance updates:</p>
      <BlocoDeCodigo codigo={comandos.npmInstallDaVersao} />
      <div className="flex flex-wrap gap-2">
        <a href={comandos.tarball} download className={`${BOTAO_DE_DOWNLOAD} bg-accent-primary text-on-color`}>
          <Download aria-hidden className="size-3.5" /> Download SDK
        </a>
        <a
          href={comandos.exemplo}
          download
          className={`${BOTAO_DE_DOWNLOAD} border border-subtle text-primary hover:bg-layer-1`}
        >
          <Download aria-hidden className="size-3.5" /> Download example
        </a>
      </div>
      <h3 className="text-15 font-semibold text-primary">From the repository</h3>
      <p>
        npm does not install a monorepo subfolder straight from git:{" "}
        <Pilula>{`npm install ${comandos.git.urlNpm}`}</Pilula> would install the repository root, not the SDK. That is why the
        file served by the instance is the recommended path. To use the repository code, build the package and
        install the generated file:
      </p>
      <BlocoDeCodigo codigo={comandos.git.passos.join("\n")} />
    </Secao>
  );
}

function Passo({ numero, titulo, children }: { numero: number; titulo: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent-subtle text-12 font-semibold text-accent-primary"
      >
        {numero}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <h3 className="text-14 font-semibold text-primary">{titulo}</h3>
        {children}
      </div>
    </li>
  );
}

export function SecaoTutorial({ comandos, workspaceSlug }: { comandos: TComandosDoSdk; workspaceSlug: string }) {
  return (
    <Secao id="tutorial" titulo="Tutorial: from zero to the home page">
      <ol className="flex flex-col gap-5">
        <Passo numero={1} titulo="Create the project from the example">
          <p>
            The example is a Vite project with the SDK in <Pilula>vendor/</Pilula>, a ready-made widget and test data.
          </p>
          <BlocoDeCodigo
            codigo={`curl -O ${comandos.exemplo}\nunzip widget-exemplo.zip && cd widget-exemplo\nnpm install`}
          />
        </Passo>
        <Passo numero={2} titulo="Develop with test data">
          <p>
            The development server answers the SDK routes with <Pilula>dev/dados-de-teste.ts</Pilula>: no
            platform needed. Edit <Pilula>src/index.tsx</Pilula> and see the widget in each card size.
          </p>
          <BlocoDeCodigo codigo="npm run dev" />
        </Passo>
        <Passo numero={3} titulo="Adjust the manifest">
          <p>
            In <Pilula>manifest.json</Pilula>, change <Pilula>name</Pilula>, <Pilula>author</Pilula> and request only the
            permissions the widget uses. The fields are in <a href="#manifesto">Manifest</a>.
          </p>
        </Passo>
        <Passo numero={4} titulo="Package it">
          <p>
            Builds and bundles the manifest and <Pilula>widget.js</Pilula> into <Pilula>widget.zip</Pilula>.
          </p>
          <BlocoDeCodigo codigo="npm run empacotar" />
        </Passo>
        <Passo numero={5} titulo="Upload as my widget">
          <p>
            On the{" "}
            <Link href={`/${workspaceSlug}/`} className="text-accent-primary hover:underline">
              home page
            </Link>
            , open <strong>Manage widgets</strong> and use <strong>Upload my widget</strong>. No administrator
            is needed.
          </p>
        </Passo>
        <Passo numero={6} titulo="See it on the home page">
          <p>
            The widget goes to the end of the grid, only for you. Move, resize and hide it like the other cards. To
            change the version, increase <Pilula>version</Pilula> in the manifest and upload again.
          </p>
        </Passo>
        <Passo numero={7} titulo="Ask to make it global">
          <p>
            Whoever administers the instance (or is on the IT team) opens <strong>Settings &gt; Widgets &gt; From users</strong> and
            uses <strong>Make global</strong>. From then on the widget appears for everyone.
          </p>
        </Passo>
      </ol>
    </Secao>
  );
}

export function SecaoManifesto({ manifesto }: { manifesto: TReferencia["manifesto"] }) {
  return (
    <Secao id="manifesto" titulo="Manifest">
      <p className="whitespace-pre-line">
        <TextoComCodigo texto={manifesto.descricao} />
      </p>
      <TabelaDeCampos campos={manifesto.campos} />
      <BlocoDeCodigo rotulo="manifest.json" codigo={manifesto.exemplo} />
    </Secao>
  );
}

export function SecaoPermissoes({ permissoes }: { permissoes: TReferencia["permissoes"] }) {
  return (
    <Secao id="permissoes" titulo="Permissions">
      <p>
        The gateway only answers calls whose permissions the manifest declared. Notices, interface and local storage
        need no permission.
      </p>
      <Tabela
        cabecalhos={["Permission", "What it unlocks", "Used by"]}
        linhas={permissoes.map((permissao) => [
          <Pilula key="chave">{permissao.chave}</Pilula>,
          <TextoComCodigo key="libera" texto={permissao.libera} />,
          <span key="uso" className="flex flex-wrap gap-1">
            {permissao.usadaPor.map((nome) => (
              <Pilula key={nome}>{nome}</Pilula>
            ))}
          </span>,
        ])}
      />
    </Secao>
  );
}

export function SecaoCicloDeVida({ etapas }: { etapas: TReferencia["cicloDeVida"] }) {
  return (
    <Secao id="ciclo-de-vida" titulo="Lifecycle">
      <ol className="flex flex-col gap-3">
        {etapas.map((etapa, indice) => (
          <Passo key={etapa.etapa} numero={indice + 1} titulo={etapa.etapa}>
            <p>
              <TextoComCodigo texto={etapa.descricao} />
            </p>
          </Passo>
        ))}
      </ol>
      <BlocoDeCodigo
        rotulo="Received props"
        codigo={`import type { WidgetHomeProps } from "@mateusseiboth/widgets-aviao";\n\nexport default function MeuWidget({ size }: WidgetHomeProps) {\n  return <p>Card in {size}</p>;\n}`}
      />
    </Secao>
  );
}

export function SecaoEventos({ eventos }: { eventos: TReferencia["eventos"] }) {
  return (
    <Secao id="eventos" titulo="Events">
      <Tabela
        cabecalhos={["Event", "Fired by", "Data", "What it is for"]}
        linhas={eventos.map((evento) => [
          <Pilula key="nome">{evento.nome}</Pilula>,
          <Pilula key="origem">{evento.origem}</Pilula>,
          <Pilula key="payload">{evento.payload}</Pilula>,
          <TextoComCodigo key="descricao" texto={evento.descricao} />,
        ])}
      />
    </Secao>
  );
}

export function SecaoErros({ erros }: { erros: TReferencia["erros"] }) {
  return (
    <Secao id="erros" titulo="Errors and codes">
      <p>
        Every error response carries <Pilula>{"{ detail }"}</Pilula> with the message. In hooks it arrives in{" "}
        <Pilula>error</Pilula>; in the APIs, the promise is rejected with that message.
      </p>
      <Tabela
        cabecalhos={["Code", "When"]}
        linhas={erros.map((erro) => [
          <Pilula key="status">{String(erro.status)}</Pilula>,
          <TextoComCodigo key="quando" texto={erro.quando} />,
        ])}
      />
    </Secao>
  );
}

const formatValorDoLimite = (nome: string, valor: number | string) =>
  nome.endsWith("Bytes") && typeof valor === "number" ? `${valor / 1024 / 1024} MB` : String(valor);

export function SecaoLimites({ limites }: { limites: TReferencia["limites"] }) {
  return (
    <Secao id="limites" titulo="Limits">
      <Tabela
        cabecalhos={["Limit", "Value", "Description"]}
        linhas={limites.map((limite) => [
          <Pilula key="nome">{limite.nome}</Pilula>,
          <Pilula key="valor">{formatValorDoLimite(limite.nome, limite.valor)}</Pilula>,
          <TextoComCodigo key="descricao" texto={limite.descricao} />,
        ])}
      />
    </Secao>
  );
}
