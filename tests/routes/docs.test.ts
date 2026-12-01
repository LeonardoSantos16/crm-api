import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";

type Spec = {
  openapi: string;
  paths: Record<string, Record<string, { security?: unknown }>>;
  components: { securitySchemes: Record<string, unknown> };
};

const getSpec = async (app: ReturnType<typeof createApp>) => {
  const res = await request(app).get("/openapi.json");
  return { status: res.status, spec: res.body as Spec };
};

const ROUTES = {
  "/health": ["get"],
  "/api/users": ["get"],
  "/api/opportunities": ["get", "post"],
  "/api/opportunities/{id}": ["get", "patch"],
  "/api/opportunities/{id}/move": ["post"],
  "/api/opportunities/{id}/lose": ["post"],
  "/api/opportunities/{id}/follow-up": ["post"],
  "/api/opportunities/{id}/snooze": ["post"],
  "/api/opportunities/{id}/comments": ["post"],
};

describe("API documentation", () => {
  const app = createApp({ docs: true });

  it("serves an OpenAPI 3.1 document covering every route", async () => {
    const { status, spec } = await getSpec(app);

    expect(status).toBe(200);
    expect(spec.openapi).toBe("3.1.0");
    const documented = Object.fromEntries(
      Object.entries(spec.paths).map(([path, item]) => [
        path,
        Object.keys(item),
      ]),
    );
    expect(documented).toEqual(ROUTES);
  });

  it("requires the X-User-Id header on opportunity routes", async () => {
    const { spec } = await getSpec(app);

    expect(spec.components.securitySchemes.userId).toEqual({
      type: "apiKey",
      in: "header",
      name: "X-User-Id",
    });
    expect(
      spec.paths["/api/opportunities/{id}/move"]?.["post"]?.security,
    ).toEqual([{ userId: [] }]);
  });

  it("serves the Swagger UI at /swagger", async () => {
    const res = await request(app).get("/swagger/");

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/html/);
    expect(res.text).toContain("swagger-ui");
  });

  it("does not force HTTPS for the Swagger UI assets", async () => {
    const res = await request(app).get("/swagger/");

    expect(res.headers["content-security-policy"]).not.toContain(
      "upgrade-insecure-requests",
    );
  });

  it("is not exposed when documentation is disabled", async () => {
    const hidden = createApp({ docs: false });

    const [spec, ui] = await Promise.all([
      request(hidden).get("/openapi.json"),
      request(hidden).get("/swagger/"),
    ]);

    expect(spec.status).toBe(404);
    expect(ui.status).toBe(404);
  });
});
