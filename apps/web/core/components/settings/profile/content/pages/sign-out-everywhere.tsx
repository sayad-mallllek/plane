/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import { LogOut } from "lucide-react";
// plane imports
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
// services
import { AuthService } from "@/services/auth.service";

const authService = new AuthService();

/** Ends the session in all browsers and devices, including this one. */
export function SignOutEverywhere() {
  const [isSubmitting, setIsSubmitting] = useState(false);

  const onConfirm = async () => {
    if (!window.confirm("Sign out everywhere? You will need to sign in again.")) return;
    setIsSubmitting(true);
    try {
      await authService.signOutEverywhere();
      window.location.href = "/";
    } catch {
      setToast({
        type: TOAST_TYPE.ERROR,
        title: "Error",
        message: "Could not end the sessions. Try again.",
      });
      setIsSubmitting(false);
    }
  };

  return (
    <div className="mt-10 flex flex-col gap-3 border-t border-subtle pt-6">
      <div>
        <h4 className="text-14 font-medium text-primary">Sign out everywhere</h4>
        <p className="text-13 text-secondary">Ends the session in all browsers and devices, including this one.</p>
      </div>
      <div>
        <Button variant="secondary" size="lg" onClick={onConfirm} loading={isSubmitting}>
          <LogOut className="mr-1 size-4" /> Sign out everywhere
        </Button>
      </div>
    </div>
  );
}
