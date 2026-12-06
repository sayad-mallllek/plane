/**
 * The "/banco" bank picker in the editor: the editor command opens it and says
 * what to do with the chosen bank; the modal shows the search.
 *
 * One picker PER EDITOR, mounted alongside it: inside the request modal, the
 * picker must be in the modal's tree, otherwise a click on it counts as
 * "click outside" and closes the modal with the text. The global counter tells the peek that
 * there is a picker on screen (it opens outside the peek and clicking it is not leaving).
 */
import { action, computed, makeObservable, observable } from "mobx";
import type { TBancoAnexoAttrs } from "@plane/editor";

type TAoEscolher = (attrs: TBancoAnexoAttrs) => void;

class SeletoresAbertos {
  quantidade = 0;

  constructor() {
    makeObservable(this, { quantidade: observable, add: action, remove: action, hasAlgum: computed });
  }

  add = () => {
    this.quantidade += 1;
  };

  remove = () => {
    this.quantidade = Math.max(0, this.quantidade - 1);
  };

  get hasAlgum(): boolean {
    return this.quantidade > 0;
  }
}

export const seletoresDeBancoAbertos = new SeletoresAbertos();

export class SeletorDeBanco {
  isOpen = false;
  private aoEscolher: TAoEscolher | null = null;

  constructor() {
    makeObservable(this, { isOpen: observable, open: action, close: action });
  }

  open = (aoEscolher: TAoEscolher) => {
    this.aoEscolher = aoEscolher;
    if (!this.isOpen) seletoresDeBancoAbertos.add();
    this.isOpen = true;
  };

  close = () => {
    this.aoEscolher = null;
    if (this.isOpen) seletoresDeBancoAbertos.remove();
    this.isOpen = false;
  };

  choose = (attrs: TBancoAnexoAttrs) => {
    this.aoEscolher?.(attrs);
    this.close();
  };
}
