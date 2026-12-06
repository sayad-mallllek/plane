/**
 * The five whys (Part 2 of Lesson 18-3), when the root cause is not clear.
 *
 * The contract says the list only comes filled in that case — so an empty list
 * is a list that is not drawn, not even as a title.
 */
import { cn } from "@plane/utils";

type TCincoPorquesProps = {
  porques: string[];
  className?: string;
};

export const CincoPorques = (props: TCincoPorquesProps) => {
  const { porques, className } = props;

  if (porques.length === 0) return null;

  return (
    <div className={cn("space-y-1.5", className)}>
      <p className="text-11 font-medium text-tertiary">Five whys</p>
      <ol className="space-y-1">
        {porques.map((porque, indice) => (
          <li key={porque} className="flex gap-2 text-12 text-secondary">
            <span className="shrink-0 text-placeholder">{indice + 1}.</span>
            <span className="min-w-0">{porque}</span>
          </li>
        ))}
      </ol>
    </div>
  );
};
