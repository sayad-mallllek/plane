/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

/**
 * Sound and browser notice of the chat.
 *
 * They were born inside the agent screen. Now a service also reaches whoever
 * is on another screen of the system, and the alert must be the SAME in both places:
 * two different beeps for the same event confuse more than they warn.
 */

/** Short beep of an incoming service. If the audio failed, the visual notice does the job. */
export function playAlert() {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g);
    g.connect(ctx.destination);
    o.frequency.value = 880;
    g.gain.value = 0.1;
    o.start();
    setTimeout(() => {
      o.stop();
      ctx.close();
    }, 350);
  } catch {
    /* ignora */
  }
}

/**
 * System operating-system notice, only when permission was ALREADY granted.
 *
 * Whoever never answered is not asked here: the browser prompt appearing
 * on opening the system, without context, gets refused and then cannot be requested
 * again. The chat screen is the place to ask.
 *
 * Outside HTTPS the browser already marks the permission as denied, and there is
 * nothing to do in code.
 */
export function notifyDesktop(title: string, body: string, tag = "plane-chat") {
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
    const aviso = new Notification(title, { body, icon: "/favicon.ico", tag });
    aviso.addEventListener("click", () => {
      window.focus();
      aviso.close();
    });
  } catch {
    /* ignora */
  }
}
