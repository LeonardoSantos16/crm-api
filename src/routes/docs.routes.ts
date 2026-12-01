import { Router } from "express";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import { createOpenApiDocument } from "../docs/openapi.ts";

export function createDocsRoutes() {
  const document = createOpenApiDocument();
  const routes = Router();

  routes.get("/openapi.json", (_req, res) => {
    res.json(document);
  });
  routes.use(
    "/swagger",
    helmet.contentSecurityPolicy({
      directives: { upgradeInsecureRequests: null },
    }),
    swaggerUi.serve,
    swaggerUi.setup(document),
  );

  return routes;
}
