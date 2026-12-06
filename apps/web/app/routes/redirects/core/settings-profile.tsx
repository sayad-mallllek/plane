/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// Profile settings only exist per tab (/settings/profile/:aba); the bare
// address used to 404, and it shows up in copied links and in history.
//
// It must be its OWN FILE: `mergeRoutes` indexes routes by file path, so
// reusing `profile-settings.tsx` (which serves /profile/*) would make one of
// the two entries silently disappear from the manifest.
import { redirect } from "react-router";

export const clientLoader = ({ request }: { request: Request }) => {
  const searchParams = new URL(request.url).searchParams.toString();
  throw redirect(`/settings/profile/general/${searchParams ? `?${searchParams}` : ""}`);
};

export default function SettingsProfileRedirect() {
  return null;
}
