/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { APP_NAME, SUPPORT_EMAIL } from "@plane/constants";

export function MaintenanceMessage() {
  const linkMap = [
    {
      key: "mail_to",
      label: "Contact support",
      value: `mailto:${SUPPORT_EMAIL}`,
    },
  ];

  return (
    <>
      <div className="flex flex-col gap-2.5">
        <h1 className="text-left text-18 font-semibold text-primary">
          &#x1F6A7; Looks like {APP_NAME} did not start correctly!
        </h1>
        <span className="text-left text-14 font-medium text-secondary">
          Some services may not have started. Check the container logs to identify and fix the
          problem. If you need help, contact our support team.
        </span>
      </div>
      <div className="mt-1 flex items-center justify-start gap-6">
        {linkMap.map((link) => (
          <div key={link.key}>
            <a
              href={link.value}
              target="_blank"
              rel="noopener noreferrer"
              className="text-13 text-accent-primary hover:underline"
            >
              {link.label}
            </a>
          </div>
        ))}
      </div>
    </>
  );
}
