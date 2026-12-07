/**
 * The embedded chat page (`/client`).
 *
 * Two decisions that live in the served HTML:
 *
 *  - The customer does NOT pick an agent. Picking left conversations stuck in the inbox
 *    of someone who was busy (or off hours) while the rest of the team
 *    was free. Every conversation goes into the queue and the weighted distribution decides.
 *  - The satisfaction survey only appears when the SERVER asks for it
 *    (`rating.request`). The page showed the form on every closing,
 *    even for someone who was never served.
 */
import { describe, expect, it } from "bun:test";
import { clientPage } from "@/client-page";

const html = clientPage();
const contem = (trecho: string) => html.includes(trecho);

describe("pre-chat", () => {
  it("has no agent selector", () => {
    expect(contem("pc-att-list")).toBe(false);
    expect(contem("Any available agent")).toBe(false);
  });

  it("does not query the public list of agents", () => {
    expect(contem("public/attendants")).toBe(false);
  });

  it("does not send a chosen agent when opening the conversation", () => {
    expect(contem("attendant_id:")).toBe(false); // the POST body field
    expect(contem("pcAttendant")).toBe(false);
  });

  it("still asks for name and system", () => {
    expect(contem('id="pc-name"')).toBe(true);
    expect(contem('id="pc-project"')).toBe(true);
  });
});

describe("closing", () => {
  it("opens the survey when the server asks for it", () => {
    expect(contem("rating.request")).toBe(true);
  });

  it("does not open the survey on its own when closing", () => {
    expect(contem("showEnded()")).toBe(false);
  });
});
