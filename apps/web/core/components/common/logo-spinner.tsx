/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// assets
import AviaoMark from "@/app/assets/logos/aviao-mark.svg?url";

/**
 * Inline loading indicator (panels, modals, lists). The full-screen
 * initial loading is `AberturaDoAviao`, in the root layout.
 */
export function LogoSpinner() {
  return (
    <div className="flex items-center justify-center">
      <img src={AviaoMark} alt="Loading" className="aviao-loader__bob h-6 w-auto object-contain sm:h-11" />
    </div>
  );
}
