/** "Attachment" option of the "/" menu in the document editor. */
import { Paperclip } from "lucide-react";
import { insertAttachment } from "@/helpers/editor-commands";
import type { CommandProps } from "@/types";
import type { TSlashCommandAdditionalOption } from "../slash-commands/root";

export const ATTACHMENT_SLASH_COMMAND: TSlashCommandAdditionalOption = {
  commandKey: "attachment",
  key: "attachment",
  title: "Attachment",
  icon: <Paperclip className="size-3.5" />,
  description: "Upload a file to the page",
  searchTerms: ["anexo", "arquivo", "documento", "pdf", "planilha", "file", "upload", "attachment"],
  command: ({ editor, range }: CommandProps) => insertAttachment({ editor, event: "insert", range }),
  section: "general",
  pushAfter: "image",
};
