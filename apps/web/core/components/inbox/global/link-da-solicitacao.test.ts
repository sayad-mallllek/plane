/**
 * The address of a request: the global Triage with the drawer open. The system
 * triage list does not carry every situation (the portal and ombudsman one
 * starts "In service"), and through it the first of the list opened instead of the right one.
 */
import { describe, expect, it } from "bun:test";
import {
  buildLinkDaSolicitacao,
  buildLinkDaTriagemGlobal,
  readSolicitacaoDoLink,
} from "@/components/inbox/global/link-da-solicitacao";

const solicitacao = { projectId: "p1", issueId: "i1" };

describe("buildLinkDaSolicitacao", () => {
  it("opens the request in the global triage", () => {
    expect(buildLinkDaSolicitacao("quality", solicitacao)).toBe("/quality/global-intake/?projectId=p1&inboxIssueId=i1");
  });
});

describe("buildLinkDaTriagemGlobal", () => {
  it("the list, with no request open", () => {
    expect(buildLinkDaTriagemGlobal("quality")).toBe("/quality/global-intake/");
  });
});

describe("readSolicitacaoDoLink", () => {
  const read = (link: string) => readSolicitacaoDoLink(new URL(link, "http://plane.local").searchParams);

  it("reads the request back from the link", () => {
    expect(read(buildLinkDaSolicitacao("quality", solicitacao))).toEqual(solicitacao);
  });

  it("old link, with the tab, opens the same request", () => {
    expect(read("/quality/global-intake/?projectId=p1&inboxIssueId=i1&currentTab=open")).toEqual(solicitacao);
  });

  it("only the system, or only the ticket, does not open a request", () => {
    expect(read("/quality/global-intake/?projectId=p1")).toBeNull();
    expect(read("/quality/global-intake/?inboxIssueId=i1")).toBeNull();
    expect(read("/quality/global-intake/")).toBeNull();
  });
});
