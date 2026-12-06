/**
 * The widget: a React component as the default export. The home page passes the
 * `size` prop (the card size) and already leaves the SDK initialized.
 */
import { useCurrentUser, useStats, useWorkerItems, type WidgetHomeProps } from "@mateusseiboth/widgets-aviao";

const ITENS_POR_TAMANHO = { "1/3": 2, "1/2": 3, "2/3": 5, "1/1": 8 } as const;

export default function MeuWidget({ size }: WidgetHomeProps) {
  const { data: eu } = useCurrentUser();
  const { data: totais } = useStats();
  const {
    data: chamados,
    loading,
    error,
    refetch,
  } = useWorkerItems({
    status: "started",
    limit: ITENS_POR_TAMANHO[size],
  });

  if (error) {
    return (
      <p role="alert">
        Could not load the tickets. <button onClick={refetch}>Try again</button>
      </p>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <p style={{ margin: 0 }}>
        Hello, {eu?.first_name || eu?.display_name || "there"}. There are <strong>{totais?.worker_items_open ?? 0}</strong>{" "}
        open tickets.
      </p>
      {loading ? (
        <p style={{ margin: 0, opacity: 0.7 }}>Loading...</p>
      ) : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {chamados?.data.map((chamado) => (
            <li key={chamado.id}>
              #{chamado.sequence_id} {chamado.name}
              {size !== "1/3" && chamado.state && <small style={{ opacity: 0.7 }}> ({chamado.state.name})</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
