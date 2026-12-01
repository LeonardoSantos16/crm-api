import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.ts";
import type { User } from "../../src/generated/prisma/client.ts";
import {
  errorResponse,
  healthResponse,
  opportunityBoardResponse,
  opportunityDetailResponse,
  userListResponse,
} from "../../src/schemas/response.schemas.ts";
import { resetDatabase } from "../helpers/database.ts";
import { createUser } from "../helpers/factories.ts";

const start = new Date("2026-10-15T12:00:00-03:00").getTime();
let minutes = 0;
const app = createApp({ clock: () => new Date(start + minutes++ * 60_000) });

let ana: User;

const as = (user: User) => ({
  get: (path: string) =>
    request(app).get(path).set("X-User-Id", String(user.id)),
  post: (path: string, body: object) =>
    request(app).post(path).set("X-User-Id", String(user.id)).send(body),
});

describe("responses match the documented contract", () => {
  beforeEach(async () => {
    await resetDatabase();
    const manager = await createUser({ name: "Marcos", role: "MANAGER" });
    ana = await createUser({ name: "Ana", managerId: manager.id });
  });

  it("GET /health", async () => {
    const res = await request(app).get("/health");

    expect(() => healthResponse.parse(res.body)).not.toThrow();
  });

  it("GET /api/users", async () => {
    const res = await request(app).get("/api/users");

    expect(() => userListResponse.parse(res.body)).not.toThrow();
  });

  it("error responses", async () => {
    const res = await as(ana).get("/api/opportunities/999");

    expect(res.status).toBe(404);
    expect(() => errorResponse.parse(res.body)).not.toThrow();
  });

  it("opportunity detail through every timeline entry type, and the board", async () => {
    const created = await as(ana).post("/api/opportunities", {
      companyName: "Tech Alpha Ltda",
      contactName: "Paula",
      contactEmail: "paula@techalpha.com",
      item: { description: "Caneca", quantity: 300, unitValue: 15 },
      estimatedValue: 4500,
    });
    expect(created.status).toBe(201);
    const { id } = opportunityDetailResponse.parse(created.body);
    const base = `/api/opportunities/${id}`;

    const responses = [
      created,
      await as(ana).post(`${base}/follow-up`, {
        channel: "CALL",
        summary: "Pediu orçamento",
        nextDate: "2026-10-20",
      }),
      await as(ana).post(`${base}/comments`, { body: "Cliente animado" }),
      await as(ana).post(`${base}/move`, { toStage: "BUDGET_PRESENTATION" }),
      await as(ana).post(`${base}/snooze`, { until: "2026-10-18" }),
      await as(ana).post(`${base}/snooze`, { until: "2026-10-19" }),
      await as(ana).get(base),
      await as(ana).post(`${base}/lose`, { reason: "PRICE" }),
    ];

    const types = new Set<string>();
    for (const res of responses) {
      expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
      const detail = opportunityDetailResponse.parse(res.body);
      detail.timeline.forEach((entry) => types.add(entry.type));
    }
    expect([...types].sort()).toEqual([
      "COMMENT",
      "CREATED",
      "ESCALATED",
      "FOLLOW_UP",
      "LOST",
      "SNOOZE",
      "STAGE_CHANGE",
    ]);

    const board = await as(ana).get("/api/opportunities?includeLost=true");
    expect(
      opportunityBoardResponse.parse(board.body).opportunities,
    ).toHaveLength(1);
  });
});
