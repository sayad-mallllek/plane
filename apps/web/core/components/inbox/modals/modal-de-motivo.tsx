import { useState } from "react";
import { Button } from "@plane/propel/button";
import type { TButtonVariant } from "@plane/propel/button";
import { EModalPosition, EModalWidth, ModalCore } from "@plane/ui";
import type { RegrasDoMotivo } from "@/components/inbox/modals/regras-do-motivo";
import { EditorDeResposta } from "@/components/portal/editor-de-resposta";

type Props = {
  /** Changes with each request: the editor starts blank and the text does not go to the wrong request. */
  editorId: string;
  isOpen: boolean;
  onClose: () => void;
  /** Sends the reason (editor HTML); the server's refusal comes back as an error and shows below it. */
  onSubmit: (motivoHtml: string) => Promise<void>;
  regras: RegrasDoMotivo;
  titulo: string;
  descricao: React.ReactNode;
  rotulo: string;
  placeholder: string;
  botao: { texto: string; enviando: string; variante: TButtonVariant };
};

const EDITOR_VAZIO = "<p></p>";

/**
 * Decision about the request that requires a reason (refuse, not served,
 * reopen): the reason becomes a comment and goes to whoever needs to act, so it is
 * written in the rich text editor, like the comment.
 */
export function ModalDeMotivo(props: Props) {
  const { editorId, isOpen, onClose, onSubmit, regras, titulo, descricao, rotulo, placeholder, botao } = props;
  const [motivo, setMotivo] = useState(EDITOR_VAZIO);
  const [erro, setErro] = useState<string>();
  const [isEnviando, setIsEnviando] = useState(false);
  const pendencia = regras.findPendencia(motivo);

  const handleClose = () => {
    setMotivo(EDITOR_VAZIO);
    setErro(undefined);
    setIsEnviando(false);
    onClose();
  };

  const handleSubmit = async () => {
    setIsEnviando(true);
    setErro(undefined);
    try {
      await onSubmit(motivo);
      setMotivo(EDITOR_VAZIO);
    } catch (e) {
      setErro(regras.readErro(e as Parameters<RegrasDoMotivo["readErro"]>[0]));
    } finally {
      setIsEnviando(false);
    }
  };

  return (
    <ModalCore isOpen={isOpen} handleClose={handleClose} position={EModalPosition.CENTER} width={EModalWidth.XXL}>
      <div className="space-y-3 p-5">
        <h3 className="text-16 font-medium">{titulo}</h3>
        <p className="text-13 text-secondary">{descricao}</p>
        <div>
          <span className="mb-1 block text-12 font-medium text-secondary">{rotulo}</span>
          <EditorDeResposta id={editorId} onChange={setMotivo} placeholder={placeholder} />
          {erro && <span className="mt-1 block text-11 text-danger-primary">{erro}</span>}
        </div>
      </div>
      <div className="flex flex-col-reverse gap-2 border-t-[0.5px] border-subtle px-5 py-4 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={handleClose}>
          Cancel
        </Button>
        <Button
          variant={botao.variante}
          onClick={() => void handleSubmit()}
          loading={isEnviando}
          disabled={Boolean(pendencia) || isEnviando}
          title={pendencia}
        >
          {isEnviando ? botao.enviando : botao.texto}
        </Button>
      </div>
    </ModalCore>
  );
}
