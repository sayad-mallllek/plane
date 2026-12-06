/**
 * Design system select built from a list of options.
 *
 * It exists to get rid of two problems of the native `<select>`, which
 * was still scattered across several screens:
 *
 *   1. **it cannot be searched**: in a list of 8, 20, 269 items the user
 *      has to scroll looking by eye;
 *   2. **it ignores the theme**: the browser paints the option list white, and in
 *      dark mode the white text disappears on the white background.
 *
 * Search comes from `CustomSelect` itself, which shows it automatically when the list is
 * long. `searchable` forces it either way.
 */
import type { ReactNode } from "react";
import { CustomSelect } from "@plane/ui";
import { cn } from "@plane/utils";

export type TOpcaoSelect<T> = {
  value: T;
  label: string;
  /** Second line of the option (city, type, code). Also included in the search. */
  descricao?: string;
  disabled?: boolean;
};

type Props<T> = {
  value: T;
  onChange: (valor: T) => void;
  opcoes: TOpcaoSelect<T>[];
  /** Button label when nothing is selected. */
  placeholder?: string;
  /** When provided, adds an option at the top that clears the selection. */
  opcaoVazia?: { value: T; label: string };
  label?: ReactNode;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  maxHeight?: "sm" | "rg" | "md" | "lg" | "xl" | "2xl";
};

export function SelectPesquisavel<T extends string | number | null>(props: Props<T>) {
  const {
    value,
    onChange,
    opcoes,
    placeholder = "Select",
    opcaoVazia,
    label,
    disabled = false,
    className,
    buttonClassName,
    searchable,
    searchPlaceholder,
    maxHeight = "lg",
  } = props;

  const selecionada = opcoes.find((o) => o.value === value);
  const rotulo = label ?? (selecionada?.label ?? (opcaoVazia?.value === value ? opcaoVazia.label : placeholder));

  return (
    <CustomSelect
      value={value}
      onChange={onChange}
      disabled={disabled}
      className={className}
      maxHeight={maxHeight}
      searchable={searchable}
      searchPlaceholder={searchPlaceholder}
      buttonClassName={cn(
        "h-9 w-full rounded border border-subtle bg-surface-2 px-3 text-13 text-primary",
        !selecionada && "text-secondary",
        buttonClassName
      )}
      label={<span className="truncate">{rotulo}</span>}
      input
    >
      {opcaoVazia && (
        <CustomSelect.Option value={opcaoVazia.value} query={opcaoVazia.label}>
          <span className="text-secondary">{opcaoVazia.label}</span>
        </CustomSelect.Option>
      )}
      {opcoes.map((opcao) => (
        <CustomSelect.Option
          key={String(opcao.value)}
          value={opcao.value}
          query={`${opcao.label} ${opcao.descricao ?? ""}`}
          className={cn(opcao.disabled && "pointer-events-none opacity-50")}
        >
          <div className="min-w-0">
            <p className="truncate">{opcao.label}</p>
            {opcao.descricao && <p className="truncate text-11 text-secondary">{opcao.descricao}</p>}
          </div>
        </CustomSelect.Option>
      ))}
    </CustomSelect>
  );
}
