/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import React from "react";
import { observer } from "mobx-react";
// helpers
import { formatDateRange, getDateTime } from "@plane/utils";

type Props = {
  startDate: Date | string | null | undefined;
  endDate: Date | string | null | undefined;
  className?: string;
};

/**
 * Formats merged date range display with smart formatting
 * - Single date: "24 Jan 2025"
 * - Same year, same month: "24 - 28 Jan 2025"
 * - Same year, different month: "24 Jan - 06 Feb 2025"
 * - Different year: "28 Dec 2024 - 04 Jan 2025"
 * - End with a set time: "24 - 28 Jan 2025 · 14:00"
 */
export const MergedDateDisplay = observer(function MergedDateDisplay(props: Props) {
  const { startDate, endDate, className = "" } = props;

  // `getDateTime`, not `getDate`: the latter cuts the string at 10 characters,
  // which besides throwing the time away gets the day wrong when the due date is a UTC instant
  // (Sep 30 23:59 in UTC-3 arrives as "2026-10-01T02:59:00Z" and became Oct 1).
  // Date-only values — those of cycles and modules — take the same path as before.
  const parsedStartDate = getDateTime(startDate);
  const parsedEndDate = getDateTime(endDate);

  const displayText = formatDateRange(parsedStartDate, parsedEndDate);

  if (!displayText) {
    return null;
  }

  return <span className={className}>{displayText}</span>;
});
