import { defineConfig, type Plugin } from "vite";
import { readDadosDeTeste } from "./dev/dados-de-teste";

/**
 * In `npm run dev`, answers the gateway routes (/api/v1/widget-sdk/...) with the
 * data from `dev/dados-de-teste.ts`: you can develop without the platform.
 */
const gatewayDeTeste = (): Plugin => ({
  name: "gateway-de-teste",
  configureServer(server) {
    server.middlewares.use("/api/v1/widget-sdk", (req, res) => {
      const rota = new URL(req.url ?? "/", "http://dev").pathname;
      const dados = readDadosDeTeste(rota);
      res.statusCode = dados === undefined ? 404 : 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(dados ?? { detail: `No test data for ${rota}.` }));
    });
  },
});

export default defineConfig({
  plugins: [gatewayDeTeste()],
  esbuild: { jsx: "automatic" },
  build: {
    lib: {
      entry: "src/index.tsx",
      formats: ["es"],
      fileName: () => "widget.js",
    },
    rollupOptions: {
      // The platform provides React and the already-initialized SDK: the widget does not bundle them.
      external: ["react", "react-dom", "react/jsx-runtime", "@mateusseiboth/widgets-aviao"],
    },
  },
});
